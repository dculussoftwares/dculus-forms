import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { createGraphQLError } from '../lib/graphqlErrors.js';
import { isBillingEnabled } from '../lib/edition.js';

type ResolverMap = Record<string, (...args: any[]) => unknown>;

/** Catalog queries answer with an empty list when billing is off, so screens render nothing. */
export const BILLING_LIST_QUERIES = [
  'availablePlans',
  'availableAddons',
  'adminPlans',
  'adminAddons',
] as const;

/** Operations that only make sense with Chargebee: refused when billing is off. */
export const BILLING_MUTATIONS = [
  'createCheckoutSession',
  'createAddonCheckoutSession',
  'createPortalSession',
  'completeEnterprisePayment',
  'syncCheckoutSession',
  'adminCreatePlan',
  'adminUpdatePlan',
  'adminArchivePlan',
  'adminUnarchivePlan',
  'adminCreateAddon',
  'adminUpdateAddon',
  'adminArchiveAddon',
  'adminUnarchiveAddon',
  'adminAssignPlan',
  'adminSetEnterprisePlan',
  'adminCancelSubscription',
  'adminReactivateSubscription',
] as const;

const billingDisabledError = () =>
  createGraphQLError('Billing is not available on this instance', GRAPHQL_ERROR_CODES.BILLING_DISABLED);

/**
 * Wraps the billing resolvers so a self-hosted instance never reaches Chargebee.
 * The edition is checked per call, so the cloud edition runs the original resolver unchanged.
 */
export function guardBillingResolvers<Q extends ResolverMap, M extends ResolverMap>(
  query: Q,
  mutation: M
): { Query: Q; Mutation: M } {
  const guardedQuery: ResolverMap = { ...query };
  for (const name of BILLING_LIST_QUERIES) {
    const original = query[name];
    if (!original) continue;
    guardedQuery[name] = (...args: unknown[]) => (isBillingEnabled() ? original(...args) : []);
  }

  const guardedMutation: ResolverMap = { ...mutation };
  for (const name of BILLING_MUTATIONS) {
    const original = mutation[name];
    if (!original) continue;
    guardedMutation[name] = (...args: unknown[]) => {
      if (!isBillingEnabled()) throw billingDisabledError();
      return original(...args);
    };
  }

  return { Query: guardedQuery as Q, Mutation: guardedMutation as M };
}
