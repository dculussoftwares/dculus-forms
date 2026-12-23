import type { Subscription as PrismaSubscription } from '#prisma-client';
import {
  createCheckoutHostedPage,
  createAddonCheckoutHostedPage,
  getAvailableAddons,
  getSubscriptionBillingCycle,
  isChargebeeSubscriptionMissing,
  ensureChargebeeCustomer,
  createPortalSession,
  getAvailablePlans,
  getEnterpriseCheckoutUrl,
  syncFromHostedPage,
} from '../../services/chargebeeService.js';
import {
  getSubscriptionByOrganization,
  getOrganizationById,
  getOrganizationOwnerMember,
} from '../../services/subscriptionService.js';
import { requireAuth, requireOrganizationMembership, type BetterAuthContext } from '../../middleware/better-auth-middleware.js';
import { GraphQLError } from '#graphql-errors';
import { GraphQLError as BaseGraphQLError } from 'graphql';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { createGraphQLError } from '../../lib/graphqlErrors.js';
import { logger } from '../../lib/logger.js';
import { provisionOrganizationSubscription } from '../../services/subscriptionProvisioning.js';

/**
 * Subscription GraphQL Resolvers
 * Handles subscription data for organizations
 */

const requireBillingOwner = async (auth: BetterAuthContext, organizationId: string) => {
  const membership = await requireOrganizationMembership(auth, organizationId);
  if (membership?.role !== 'owner') {
    throw createGraphQLError(
      'Access denied: only the organization owner can manage billing',
      GRAPHQL_ERROR_CODES.NO_ACCESS
    );
  }
};

export const subscriptionResolvers = {
  Query: {
    /**
     * Get available subscription plans with pricing
     * Fetches from Chargebee dynamically
     */
    availablePlans: async (_: any, __: any, context: { auth: BetterAuthContext }) => {
      requireAuth(context.auth);
      return await getAvailablePlans();
    },

    /** Add-ons customers can buy (active items with at least one active price). */
    availableAddons: async (_: any, __: any, context: { auth: BetterAuthContext }) => {
      requireAuth(context.auth);
      const addons = await getAvailableAddons();

      // Resolve each add-on's unit price for THIS org's subscription (currency + period).
      let cycle: { currency: string; period: 'month' | 'year' } | null = null;
      const organizationId = context.auth.session?.activeOrganizationId;
      if (organizationId) {
        const subscription = await getSubscriptionByOrganization(organizationId);
        if (subscription?.chargebeeSubscriptionId) {
          try {
            cycle = await getSubscriptionBillingCycle(subscription.chargebeeSubscriptionId);
          } catch (error) {
            logger.warn('[Subscription Resolver] Could not resolve billing cycle for add-on prices', error);
          }
        }
      }
      return addons.map((addon) => ({
        ...addon,
        unitPrice:
          addon.prices.find((p) => p.currency === cycle?.currency && p.period === cycle?.period) ?? null,
      }));
    },
  },

  Mutation: {
    /**
     * Create a Chargebee checkout session
     * Returns a hosted page URL for the user to complete payment
     */
    createCheckoutSession: async (
      _: any,
      { itemPriceId }: { itemPriceId: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);

      if (!itemPriceId || !/^[a-zA-Z0-9_-]{1,100}$/.test(itemPriceId)) {
        throw new GraphQLError('Invalid item price ID format');
      }

      // Get active organization
      const session = context.auth.session;
      if (!session?.activeOrganizationId) {
        throw new GraphQLError('No active organization');
      }

      // 🔒 SECURITY: Billing changes are owner-only
      await requireBillingOwner(context.auth, session.activeOrganizationId);

      // 🔒 SECURITY: Only publicly purchasable prices may be checked out
      // (excludes hidden/archived plans and per-organization enterprise deals).
      const plans = await getAvailablePlans();
      const selectedPrice = plans
        .flatMap((plan: { prices: { id: string; currency?: string }[] }) => plan.prices)
        .find((price) => price.id === itemPriceId);
      if (!selectedPrice) {
        throw createGraphQLError(
          'Invalid item price ID',
          GRAPHQL_ERROR_CODES.BAD_USER_INPUT
        );
      }

      // Get subscription to find Chargebee customer ID
      const subscription = await getSubscriptionByOrganization(session.activeOrganizationId);

      if (!subscription) {
        throw new GraphQLError('No subscription found for organization');
      }

      try {
        // Upgrade the org's existing Chargebee subscription in place; a
        // dead (cancelled/paused) one can't be modified, so start a new one.
        let reusableSubscriptionId =
          subscription.status === 'cancelled' || subscription.status === 'expired'
            ? null
            : subscription.chargebeeSubscriptionId;

        // The stored subscription may no longer exist in Chargebee; start over then.
        if (reusableSubscriptionId && (await isChargebeeSubscriptionMissing(reusableSubscriptionId))) {
          logger.warn('[Subscription Resolver] Stored subscription is missing in Chargebee', {
            organizationId: session.activeOrganizationId,
            subscriptionId: reusableSubscriptionId,
          });
          reusableSubscriptionId = null;
        }

        // Chargebee can't change the currency of an existing subscription. A free
        // org (every new org starts on a USD free subscription) checks out a new
        // subscription in the chosen currency instead; the old free one is
        // cancelled when the new one takes over (see syncSubscriptionFromWebhook).
        // A paid subscription keeps its currency.
        if (reusableSubscriptionId && selectedPrice.currency) {
          let cycle: { currency: string } | null = null;
          try {
            cycle = await getSubscriptionBillingCycle(reusableSubscriptionId);
          } catch (error) {
            logger.warn('[Subscription Resolver] Could not read subscription currency before checkout', error);
          }
          if (cycle?.currency && cycle.currency !== selectedPrice.currency.toUpperCase()) {
            if (subscription.planId === 'free') {
              reusableSubscriptionId = null;
            } else {
              throw createGraphQLError(
                `Your subscription is billed in ${cycle.currency}. Choose a ${cycle.currency} price to upgrade.`,
                GRAPHQL_ERROR_CODES.BAD_USER_INPUT
              );
            }
          }
        }

        if (!reusableSubscriptionId) {
          const organization = await getOrganizationById(session.activeOrganizationId);
          await ensureChargebeeCustomer(
            session.activeOrganizationId,
            organization?.name ?? '',
            context.auth.user!.email
          );
        }

        const result = await createCheckoutHostedPage(
          subscription.chargebeeCustomerId,
          itemPriceId,
          reusableSubscriptionId
        );

        return {
          url: result.url,
          hostedPageId: result.id,
        };
      } catch (error: any) {
        if (error instanceof BaseGraphQLError) throw error;
        logger.error('[Subscription Resolver] Error creating checkout session:', error);
        if (error?.chargebeeErrorCode === 'no_applicable_gateway') {
          // The Chargebee site has no payment gateway for this currency: a billing
          // configuration problem, not something the customer can fix by retrying.
          logger.error(
            '[Subscription Resolver] Chargebee has no payment gateway for this checkout — configure one in Chargebee (Settings → Payment Gateways)',
            { itemPriceId, currency: selectedPrice.currency }
          );
          throw createGraphQLError(
            'Online payment is not available right now. Please contact support to upgrade.',
            GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR
          );
        }
        throw createGraphQLError(
          'Failed to create checkout session',
          GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR
        );
      }
    },

    /**
     * Checkout for extra units of an add-on on the org's current subscription.
     * Owner-only; paid, in-good-standing, non-enterprise plans only (enterprise limits
     * are admin-set per org, so an add-on would have no effect there).
     */
    createAddonCheckoutSession: async (
      _: any,
      { addonId, quantity }: { addonId: string; quantity: number },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);

      if (!addonId || !/^[a-z0-9][a-z0-9-]{1,48}$/.test(addonId)) {
        throw new GraphQLError('Invalid add-on ID format');
      }
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
        throw createGraphQLError('Quantity must be a whole number between 1 and 1000', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }

      const session = context.auth.session;
      if (!session?.activeOrganizationId) {
        throw new GraphQLError('No active organization');
      }
      await requireBillingOwner(context.auth, session.activeOrganizationId);

      // 🔒 Only publicly purchasable add-ons (excludes archived add-ons and plans).
      const addons = await getAvailableAddons();
      if (!addons.some((addon) => addon.id === addonId)) {
        throw createGraphQLError('Invalid add-on', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }

      const subscription = await getSubscriptionByOrganization(session.activeOrganizationId);
      if (!subscription?.chargebeeSubscriptionId) {
        throw new GraphQLError('No subscription found for organization');
      }
      if (subscription.planId === 'free' || subscription.planId === 'enterprise') {
        throw createGraphQLError(
          'Add-ons are available on paid plans',
          GRAPHQL_ERROR_CODES.BAD_USER_INPUT
        );
      }
      if (subscription.status !== 'active') {
        throw createGraphQLError(
          'Add-ons can only be purchased while your subscription is active',
          GRAPHQL_ERROR_CODES.BAD_USER_INPUT
        );
      }

      try {
        const result = await createAddonCheckoutHostedPage(
          subscription.chargebeeSubscriptionId,
          addonId,
          quantity
        );
        return { url: result.url, hostedPageId: result.id };
      } catch (error: any) {
        logger.error('[Subscription Resolver] Error creating add-on checkout session:', error);
        throw createGraphQLError('Failed to create checkout session', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },

    /**
     * Create a Chargebee portal session
     * Returns a portal URL for the user to manage their subscription
     */
    createPortalSession: async (
      _: any,
      __: any,
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);

      // Get active organization
      const session = context.auth.session;
      if (!session?.activeOrganizationId) {
        throw new GraphQLError('No active organization');
      }

      // 🔒 SECURITY: Billing changes are owner-only
      await requireBillingOwner(context.auth, session.activeOrganizationId);

      // Get subscription to find Chargebee customer ID
      const subscription = await getSubscriptionByOrganization(session.activeOrganizationId);

      if (!subscription) {
        throw new GraphQLError('No subscription found for organization');
      }

      try {
        const url = await createPortalSession(subscription.chargebeeCustomerId);

        return { url };
      } catch (error: any) {
        logger.error('[Subscription Resolver] Error creating portal session:', error);
        throw createGraphQLError(
          'Failed to create portal session',
          GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR
        );
      }
    },

    /**
     * Regenerate a Chargebee checkout hosted page for the active org's pending
     * (unpaid) Enterprise deal. Admins set enterprise deals via
     * adminSetEnterprisePlan, which returns a checkout URL that is emailed to
     * the owner and shown to the admin — but that URL is never persisted (it
     * expires) and the org owner has no other in-product way to retrieve or
     * resume it. This lets the org owner regenerate a fresh one on
     * demand, same as self-serve checkout/portal below.
     */
    completeEnterprisePayment: async (
      _: any,
      __: any,
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);

      const session = context.auth.session;
      if (!session?.activeOrganizationId) {
        throw createGraphQLError('No active organization', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }

      // 🔒 SECURITY: Billing changes are owner-only
      await requireBillingOwner(context.auth, session.activeOrganizationId);

      try {
        const { url, hostedPageId } = await getEnterpriseCheckoutUrl(session.activeOrganizationId);
        return { url, hostedPageId };
      } catch (error: unknown) {
        // Keep the provider error server-side only — don't leak Chargebee
        // messages to clients.
        logger.error('[Subscription Resolver] Error resuming enterprise payment:', error);
        throw createGraphQLError(
          'Failed to resume enterprise payment',
          GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR
        );
      }
    },

    /**
     * Fallback sync for the /subscription/success redirect. Chargebee
     * appends ?id=<hostedPageId>&state=... on redirect — retrieving that
     * hosted page server-side and syncing immediately means the org's plan
     * doesn't have to wait on webhook delivery, which is slow in general and
     * entirely unreachable in local dev (Chargebee can't deliver test-site
     * webhooks to localhost).
     */
    syncCheckoutSession: async (
      _: any,
      { hostedPageId }: { hostedPageId: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);

      if (!hostedPageId || !/^[a-zA-Z0-9_-]{1,100}$/.test(hostedPageId)) {
        throw createGraphQLError('Invalid hosted page ID format', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }

      const session = context.auth.session;
      if (!session?.activeOrganizationId) {
        throw createGraphQLError('No active organization', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }

      // 🔒 SECURITY: Billing changes are owner-only
      const membership = await requireOrganizationMembership(
        context.auth,
        session.activeOrganizationId
      );
      if (membership?.role !== 'owner') {
        throw createGraphQLError(
          'Access denied: only the organization owner can sync checkout sessions',
          GRAPHQL_ERROR_CODES.NO_ACCESS
        );
      }

      let synced = false;
      try {
        ({ synced } = await syncFromHostedPage(hostedPageId, session.activeOrganizationId));
      } catch (error: unknown) {
        // Don't fail the redirect page over this — it's a best-effort fallback
        // and the caller (success.tsx) still has webhook-driven polling as a
        // safety net.
        logger.error('[Subscription Resolver] Error syncing checkout session:', error);
      }
      const subscription = await getSubscriptionByOrganization(session.activeOrganizationId);
      return { synced, subscription };
    },

    /**
     * Initialize free subscription for a new organization
     * Called from the frontend after organization creation
     */
    initializeOrganizationSubscription: async (
      _: any,
      { organizationId }: { organizationId: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);

      logger.info('[Subscription Resolver] Initializing subscription for organization:', organizationId);

      // 🔒 SECURITY: Authorize before any lookup so existing subscription data
      // (plan, usage, Chargebee IDs) is never disclosed to non-owners.
      const membership = await requireOrganizationMembership(context.auth, organizationId);
      if (membership.role !== 'owner') {
        throw createGraphQLError(
          'Access denied: only the organization owner can initialize a subscription',
          GRAPHQL_ERROR_CODES.NO_ACCESS
        );
      }

      try {
        // Check if subscription already exists (idempotency)
        const existingSubscription = await getSubscriptionByOrganization(organizationId);

        if (existingSubscription) {
          logger.info('[Subscription Resolver] Subscription already exists for organization:', organizationId);
          return {
            success: true,
            subscription: existingSubscription,
            message: 'Subscription already exists',
          };
        }

        // Get organization details
        const organization = await getOrganizationById(organizationId);

        if (!organization) {
          throw new GraphQLError('Organization not found');
        }

        // Get the organization owner to get email for Chargebee customer
        const member = await getOrganizationOwnerMember(organizationId);

        if (!member) {
          throw new GraphQLError('Organization owner not found');
        }

        // Chargebee customer + free plan (cloud) or an unlimited local row (self-hosted)
        await provisionOrganizationSubscription({
          organizationId,
          organizationName: organization.name,
          ownerEmail: member.user.email,
        });

        // Fetch the created subscription
        const subscription = await getSubscriptionByOrganization(organizationId);

        logger.info('[Subscription Resolver] ✅ Subscription initialized successfully for organization:', organizationId);

        return {
          success: true,
          subscription,
          message: 'Free subscription created successfully',
        };
      } catch (error: any) {
        logger.error('[Subscription Resolver] Error initializing subscription:', error);

        // Return a generic error without throwing to allow signup to continue;
        // provider/internal messages stay server-side.
        return {
          success: false,
          subscription: null,
          message: 'Failed to initialize subscription',
        };
      }
    },
  },
  Organization: {
    /**
     * Fetch subscription for an organization.
     * 🔒 SECURITY: Organization objects are reachable from public queries
     * (e.g. formByShortUrl), so only members of the organization and system
     * admins may read its billing data; everyone else gets null.
     */
    subscription: async (
      organization: { id: string },
      _: unknown,
      context?: { auth?: BetterAuthContext }
    ) => {
      const auth = context?.auth;
      if (!auth?.isAuthenticated || !auth.user) {
        return null;
      }

      const systemRole = auth.user.role;
      if (systemRole !== 'admin' && systemRole !== 'superAdmin') {
        try {
          await requireOrganizationMembership(auth, organization.id);
        } catch {
          return null;
        }
      }

      return await getSubscriptionByOrganization(organization.id);
    },
  },

  Subscription: {
    /**
     * Resolve organization relation
     */
    organization: async (subscription: PrismaSubscription) => {
      return await getOrganizationById(subscription.organizationId);
    },

    /**
     * Calculate usage information with percentages and exceeded status
     */
    usage: (subscription: PrismaSubscription) => {
      // Calculate views usage
      const viewsInfo = {
        used: subscription.viewsUsed,
        limit: subscription.viewsLimit,
        unlimited: subscription.viewsLimit === null,
        percentage:
          subscription.viewsLimit !== null
            ? (subscription.viewsUsed / subscription.viewsLimit) * 100
            : null,
        exceeded:
          subscription.viewsLimit !== null &&
          subscription.viewsUsed >= subscription.viewsLimit,
      };

      // Calculate submissions usage
      const submissionsInfo = {
        used: subscription.submissionsUsed,
        limit: subscription.submissionsLimit,
        unlimited: subscription.submissionsLimit === null,
        percentage:
          subscription.submissionsLimit !== null
            ? (subscription.submissionsUsed / subscription.submissionsLimit) * 100
            : null,
        exceeded:
          subscription.submissionsLimit !== null &&
          subscription.submissionsUsed >= subscription.submissionsLimit,
      };

      // Calculate emails usage
      const emailsInfo = {
        used: subscription.emailsUsed,
        limit: subscription.emailsLimit,
        unlimited: subscription.emailsLimit === null,
        percentage:
          subscription.emailsLimit !== null
            ? (subscription.emailsUsed / subscription.emailsLimit) * 100
            : null,
        exceeded:
          subscription.emailsLimit !== null && subscription.emailsUsed >= subscription.emailsLimit,
      };

      return {
        views: viewsInfo,
        submissions: submissionsInfo,
        emails: emailsInfo,
      };
    },
  },
};
