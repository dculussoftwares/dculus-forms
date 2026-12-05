import { useEffect, useRef } from 'react';
import { gql } from '@apollo/client';
import type { TypedDocumentNode } from '@apollo/client';
import { useQuery } from '@apollo/client/react';
import {
  clearAnalyticsUser,
  identifyUser,
  isAnalyticsEnabled,
  setAnalyticsContext,
  splitDisplayName,
} from '@dculus/utils';

/** Just the plan, for the analytics profile. Shares the Organization/Subscription cache entries. */
const ANALYTICS_ORGANIZATION_PLAN: TypedDocumentNode<any, any> = gql`
  query AnalyticsOrganizationPlan {
    activeOrganization {
      id
      subscription {
        id
        planId
        status
      }
    }
  }
`;

interface IdentityUser {
  id: string;
  name?: string | null;
  email?: string | null;
}

interface IdentityOrganization {
  id: string;
  name?: string | null;
  members?: Array<{ role: string; user: { id: string } }>;
}

/** Profile + global properties for the signed-in user. Pure, so it is unit-tested. */
export function buildAnalyticsIdentity(
  user: IdentityUser,
  organization: IdentityOrganization | null | undefined,
  plan: string | null | undefined
) {
  const role = organization?.members?.find((member) => member.user.id === user.id)?.role;
  return {
    traits: {
      email: user.email,
      ...splitDisplayName(user.name),
      properties: {
        organization_id: organization?.id,
        organization_name: organization?.name ?? undefined,
        role,
        plan: plan ?? undefined,
      },
    },
    // Added to every browser event. No name or email here: events never carry them.
    context: { organization_id: organization?.id, plan: plan ?? undefined },
  };
}

/**
 * Identifies the signed-in user in OpenPanel (profile id = internal user id; email and name on
 * the profile only), keeps organization_id/plan on every frontend event, and clears both on
 * sign-out. A no-op, without the extra plan query, when analytics is disabled.
 */
export function useProductAnalyticsIdentity(
  user: IdentityUser | null | undefined,
  organization: IdentityOrganization | null | undefined,
  isSessionPending: boolean
): void {
  const enabled = isAnalyticsEnabled();
  const { data } = useQuery(ANALYTICS_ORGANIZATION_PLAN, {
    skip: !enabled || !user || !organization?.id,
    fetchPolicy: 'cache-first',
  });
  const plan: string | undefined = data?.activeOrganization?.subscription?.planId;

  const identifiedKey = useRef<string | null>(null);
  const identifiedUserId = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || isSessionPending) return;

    if (!user) {
      if (identifiedUserId.current) {
        clearAnalyticsUser();
        setAnalyticsContext({ organization_id: undefined, plan: undefined });
        identifiedUserId.current = null;
        identifiedKey.current = null;
      }
      return;
    }

    const identity = buildAnalyticsIdentity(user, organization, plan);
    // Re-identify only when something on the profile changed (org loaded, plan changed, renamed).
    const key = JSON.stringify(identity.traits);
    if (key === identifiedKey.current) return;
    identifyUser(user.id, identity.traits);
    setAnalyticsContext(identity.context);
    identifiedKey.current = key;
    identifiedUserId.current = user.id;
  }, [enabled, isSessionPending, user, organization, plan]);
}
