import { useEffect, useRef, useState } from 'react';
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

/** Dedupe key for an identify call: the user id plus everything sent on the profile. */
export function analyticsIdentityKey(userId: string, traits: ReturnType<typeof buildAnalyticsIdentity>['traits']): string {
  return JSON.stringify({ userId, traits });
}

/**
 * Identifies the signed-in user in OpenPanel (profile id = internal user id; email and name on
 * the profile only), keeps organization_id/plan on every frontend event, and clears both on
 * sign-out. A no-op, without the extra plan query, when analytics is disabled.
 *
 * Returns whether the analytics context is ready: the session is known and, for a signed-in user,
 * the organization and plan have loaded (or failed) and been applied. Page-view style events that
 * fire on mount wait for it, so they carry organization_id/plan.
 */
export function useProductAnalyticsIdentity(
  user: IdentityUser | null | undefined,
  organization: IdentityOrganization | null | undefined,
  isSessionPending: boolean,
  isOrganizationLoading = false
): boolean {
  const enabled = isAnalyticsEnabled();
  const { data, loading: planLoading } = useQuery(ANALYTICS_ORGANIZATION_PLAN, {
    skip: !enabled || !user || !organization?.id,
    fetchPolicy: 'cache-first',
  });
  const plan: string | undefined = data?.activeOrganization?.subscription?.planId;
  const contextResolved = !isOrganizationLoading && (!organization?.id || !planLoading);

  const identifiedKey = useRef<string | null>(null);
  const identifiedUserId = useRef<string | null>(null);
  // Set from the effect, after the context is applied: a child's mount effect runs before this
  // provider's effect, so it must wait for the re-render this state change causes.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setReady(true);
      return;
    }
    if (isSessionPending) {
      setReady(false);
      return;
    }

    if (!user) {
      if (identifiedUserId.current) {
        clearAnalyticsUser();
        setAnalyticsContext({ organization_id: undefined, plan: undefined });
        identifiedUserId.current = null;
        identifiedKey.current = null;
      }
      setReady(true);
      return;
    }

    const identity = buildAnalyticsIdentity(user, organization, plan);
    // Re-identify only when something on the profile changed (user, org loaded, plan changed, renamed).
    const key = analyticsIdentityKey(user.id, identity.traits);
    if (key !== identifiedKey.current) {
      identifyUser(user.id, identity.traits);
      setAnalyticsContext(identity.context);
      identifiedKey.current = key;
      identifiedUserId.current = user.id;
    }
    setReady(contextResolved);
  }, [enabled, isSessionPending, user, organization, plan, contextResolved]);

  return ready;
}
