import * as Sentry from '@sentry/node';
import { fromNodeHeaders } from 'better-auth/node';
import {
  BetterAuthContext,
  requireAuth,
  requireOrganizationMembership,
} from '../../middleware/better-auth-middleware.js';
import { auth } from '../../lib/better-auth.js';
import { nanoid } from 'nanoid';
import { createGraphQLError } from '#graphql-errors';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { logger } from '../../lib/logger.js';
import { provisionOrganizationSubscription } from '../../services/subscriptionProvisioning.js';
import * as organizationService from '../../services/organizationService.js';
import {
  isSingleOrganizationViolation,
  mayCreateOrganization,
  withOrganizationCreationLock,
} from '../../lib/selfHostedOrganization.js';

export const betterAuthResolvers = {
  User: {
    // Only the user themself (or a system admin) may list a user's
    // organizations; this field is reachable through public types such as
    // `Form.createdBy`, so it must not resolve for anonymous/other callers.
    organizations: async (
      user: { id: string },
      _args: unknown,
      context?: { auth?: BetterAuthContext }
    ) => {
      if (context?.auth) requireAuth(context.auth);
      else throw createGraphQLError('Authentication required', GRAPHQL_ERROR_CODES.AUTHENTICATION_REQUIRED);
      const caller = context?.auth?.user as { id?: string; role?: string } | null | undefined;
      const isSelf = !!caller?.id && caller.id === user.id;
      const isAdmin = caller?.role === 'admin' || caller?.role === 'superAdmin';
      if (!isSelf && !isAdmin) return [];

      const memberships = await organizationService.listUserMemberships({
        where: { userId: user.id },
        include: { organization: true },
      });
      return memberships.map((m) => m.organization);
    },
  },

  Query: {
    me: async (_: any, __: any, context: { auth: BetterAuthContext }) => {
      requireAuth(context.auth);
      return context.auth.user;
    },

    activeOrganization: async (
      _: any,
      __: any,
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);

      if (!context.auth.session?.activeOrganizationId) {
        return null;
      }

      try {
        // 🔒 SECURITY FIX: Verify user is actually a member of the active organization
        // This prevents returning organization data if session was compromised
        await requireOrganizationMembership(
          context.auth,
          context.auth.session.activeOrganizationId
        );

        // User is verified member - return full organization with members
        const organization = await organizationService.getOrganizationWithMembers(
          context.auth.session.activeOrganizationId
        );

        // If organization not found, return null
        if (!organization) {
          return null;
        }

        return organization;
      } catch (error: any) {
        // If user is not a member of the organization, return null instead of throwing
        // This allows the frontend to handle the case gracefully
        if (error.message.includes('Access denied') || error.message.includes('not a member')) {
          return null;
        }
        // Re-throw other errors (like authentication errors)
        throw error;
      }
    },
  },

  Mutation: {
    createOrganization: async (
      _: any,
      { name }: { name: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);

      // Check if user already belongs to an organization (single organization rule)
      const existingMembership = await organizationService.findExistingMembership({
        where: { userId: context.auth.user!.id },
      });

      if (existingMembership) {
        throw createGraphQLError('User can only belong to one organization. You are already a member of an organization.', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }

      const organizationId = nanoid();
      const memberId = nanoid();

      // Organization and owner membership are written together (never an ownerless org).
      // Self-hosted: the check and the insert run under the creation lock.
      let organization: Awaited<ReturnType<typeof organizationService.createOrganizationWithOwner>>;
      try {
        organization = await withOrganizationCreationLock(async () => {
          if (!(await mayCreateOrganization())) {
            throw createGraphQLError(
              'This instance already has an organization. Ask an administrator to invite you.',
              GRAPHQL_ERROR_CODES.FORBIDDEN
            );
          }
          return organizationService.createOrganizationWithOwner({
          organization: {
            id: organizationId,
            name,
            slug: name
              .toLowerCase()
              .replace(/\s+/g, '-')
              .replace(/[^a-z0-9-]/g, ''),
            logo: null,
          },
          member: {
            id: memberId,
            userId: context.auth.user!.id,
            role: 'owner',
          },
          });
        });
      } catch (error) {
        // Self-hosted: a concurrent first sign-up won the single-organization index.
        if (isSingleOrganizationViolation(error)) {
          throw createGraphQLError(
            'This instance already has an organization. Ask an administrator to invite you.',
            GRAPHQL_ERROR_CODES.FORBIDDEN
          );
        }
        throw error;
      }

      // Auto-create free subscription for new organization
      try {
        logger.info('[Organization] Creating subscription...');

        await provisionOrganizationSubscription({
          organizationId: organization.id,
          organizationName: organization.name,
          ownerEmail: context.auth.user!.email,
        });

        logger.info(`[Organization] ✅ Created subscription for "${organization.name}"`);
      } catch (error: any) {
        logger.error('[Organization] ⚠️  Failed to create subscription:', error.message);
        // Capture in Sentry so the failure is visible in production monitoring.
        // The org owner silently gets free unlimited access until an admin fixes
        // the missing Subscription row — this alert ensures it does not go unnoticed.
        Sentry.captureException(error, {
          extra: { organizationId: organization.id, userId: context.auth.user!.id },
        });
        // Don't throw - organization is already created
        // User can still use the system, admin can manually fix subscription later
        // This prevents organization creation from failing due to Chargebee issues
      }

      return await organizationService.getOrganizationWithMembers(organization.id);
    },

    setActiveOrganization: async (
      _: any,
      { organizationId }: { organizationId: string },
      context: { auth: BetterAuthContext }
    ) => {
      // 🔒 SECURITY: Verify user is a member of the requested organization
      // (requireOrganizationMembership internally calls requireAuth, so no need to call it separately)
      await requireOrganizationMembership(context.auth, organizationId);

      // Update user's session to set the active organization
      // For now, we'll just return the organization as the session update
      // would typically be handled by better-auth's session management
      const organization = await organizationService.getOrganizationWithMembers(organizationId);

      if (!organization) {
        throw createGraphQLError('Organization not found', GRAPHQL_ERROR_CODES.ORGANIZATION_NOT_FOUND);
      }

      return organization;
    },

    // better-auth's `setPassword` endpoint is server-only (no HTTP route —
    // unreachable from authClient at all), so attaching a password to a
    // session established via OTP/social sign-in (rather than the classic
    // password-creates-the-session flow) has to go through here instead.
    setAccountPassword: async (
      _: any,
      { password }: { password: string },
      context: { auth: BetterAuthContext; req?: any }
    ) => {
      requireAuth(context.auth);

      if (!password || password.length < 8) {
        throw createGraphQLError('Password must be at least 8 characters', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }

      await auth.api.setPassword({
        body: { newPassword: password },
        headers: fromNodeHeaders(context.req.headers),
      });

      return true;
    },
  },
};
