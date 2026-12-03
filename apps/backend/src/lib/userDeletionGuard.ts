import { prisma } from './prisma.js';
import * as Sentry from '@sentry/node';
import { logger } from './logger.js';

const refuse = async (message: string): Promise<never> => {
  const { APIError } = await import('better-auth/api');
  throw new APIError('BAD_REQUEST', { message });
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * Throws if the user still owns forms. Form.createdBy is ON DELETE RESTRICT, so
 * the database would refuse anyway; this surfaces a clear error up front.
 * Soft-deleted forms are counted too because their rows (and responses) still exist.
 */
export async function assertUserOwnsNoForms(userId: string): Promise<void> {
  const ownedForms = await prisma.form.count({ where: { createdById: userId } });
  if (ownedForms > 0) {
    await refuse(`This user still owns ${plural(ownedForms, 'form')}. Transfer or delete the forms before deleting the user.`);
  }
}

/**
 * All refusals for deleting a user, without changing anything. Must run before
 * better-auth starts deleting: it removes sessions and sign-in accounts before its
 * user delete hooks run, so a refusal there would still lock the user out.
 * Returns the organizations to delete with the user (see planUserOrganizationCleanup).
 */
export async function assertUserCanBeDeleted(userId: string): Promise<string[]> {
  await assertUserOwnsNoForms(userId);
  return planUserOrganizationCleanup(userId);
}

/**
 * Checks what deleting the user does to their organizations, without changing anything.
 * Returns the organizations where the user is the only member: those go with the user.
 * Throws when deletion would leave members in an organization with no owner, or would
 * delete an organization that still holds forms (made by former members).
 */
export async function planUserOrganizationCleanup(userId: string): Promise<string[]> {
  const memberships = await prisma.member.findMany({
    where: { userId },
    select: { organizationId: true, role: true, organization: { select: { name: true } } },
  });

  const soloOrganizationIds: string[] = [];
  for (const membership of memberships) {
    const { organizationId } = membership;
    const name = membership.organization.name;
    const others = await prisma.member.findMany({
      where: { organizationId, userId: { not: userId } },
      select: { role: true },
    });

    if (others.length === 0) {
      const forms = await prisma.form.count({ where: { organizationId } });
      if (forms > 0) {
        await refuse(`Organization "${name}" still has ${plural(forms, 'form')}. Delete them before deleting its last member.`);
      }
      soloOrganizationIds.push(organizationId);
    } else if (membership.role.includes('owner') && !others.some((other) => other.role.includes('owner'))) {
      await refuse(`This user is the only owner of "${name}", which has other members. Make another member an owner first.`);
    }
  }
  return soloOrganizationIds;
}

const refusalMessage = (error: unknown): string =>
  (error as { body?: { message?: string } })?.body?.message ||
  (error instanceof Error ? error.message : String(error));

/**
 * Organizations a force delete removes with the user: those the user is the only
 * member of, and those the user is the only owner of (other members included).
 */
async function organizationsDeletedByForce(userId: string): Promise<{ id: string; name: string }[]> {
  const memberships = await prisma.member.findMany({
    where: { userId },
    select: { organizationId: true, role: true, organization: { select: { name: true } } },
  });
  const result: { id: string; name: string }[] = [];
  for (const membership of memberships) {
    const others = await prisma.member.findMany({
      where: { organizationId: membership.organizationId, userId: { not: userId } },
      select: { role: true },
    });
    const soloMember = others.length === 0;
    const onlyOwner = membership.role.includes('owner') && !others.some((other) => other.role.includes('owner'));
    if (soloMember || onlyOwner) {
      result.push({ id: membership.organizationId, name: membership.organization.name });
    }
  }
  return result;
}

/** Forms a force delete removes: the user's own, and every form in the organizations above. */
const formsDeletedByForceWhere = (userId: string, organizationIds: string[]) => ({
  OR: [
    { createdById: userId },
    ...(organizationIds.length ? [{ organizationId: { in: organizationIds } }] : []),
  ],
});

export interface UserDeletionCheck {
  /** Forms the user created (soft-deleted ones included). */
  ownedFormCount: number;
  /** Why a plain deletion is refused right now; null when it would go through. */
  refusal: string | null;
  /** Forms a force delete would permanently delete (with their responses). */
  forceDeletedFormCount: number;
  /** Organizations a force delete would delete (Chargebee subscription cancelled). */
  forceDeletedOrganizations: string[];
}

/** What deleting the user would run into, without changing anything (admin dialog). */
export async function checkUserDeletion(userId: string): Promise<UserDeletionCheck> {
  let refusal: string | null = null;
  try {
    await assertUserCanBeDeleted(userId);
  } catch (error) {
    // Only a refusal (APIError) may offer force delete; a database failure must fail the check.
    const { APIError } = await import('better-auth/api');
    if (!(error instanceof APIError)) throw error;
    refusal = refusalMessage(error);
  }
  const organizations = await organizationsDeletedByForce(userId);
  const [ownedFormCount, forceDeletedFormCount] = await Promise.all([
    prisma.form.count({ where: { createdById: userId } }),
    prisma.form.count({ where: formsDeletedByForceWhere(userId, organizations.map((org) => org.id)) }),
  ]);
  return {
    ownedFormCount,
    refusal,
    forceDeletedFormCount,
    forceDeletedOrganizations: organizations.map((org) => org.name),
  };
}

/**
 * Force delete, step one: removes everything that blocks deleting the user.
 * Permanently deletes the forms the user created and the organizations the user is
 * the only member or only owner of (with all their forms, responses and members'
 * memberships), cancelling each such organization's Chargebee subscription. The user
 * itself is deleted afterwards through /admin/remove-user, which re-runs every check
 * and now passes.
 */
export async function clearUserDeletionBlockers(
  userId: string
): Promise<{ formCount: number; organizationCount: number; failedSubscriptionIds: string[] }> {
  const organizations = await organizationsDeletedByForce(userId);
  const organizationIds = organizations.map((org) => org.id);
  const forms = await prisma.form.findMany({
    where: formsDeletedByForceWhere(userId, organizationIds),
    select: { id: true },
  });
  const formIds = forms.map((form) => form.id);
  const subscriptions = organizationIds.length
    ? await prisma.subscription.findMany({
        where: { organizationId: { in: organizationIds }, chargebeeSubscriptionId: { not: null } },
        select: { organizationId: true, chargebeeSubscriptionId: true },
      })
    : [];

  // Every relation to Form and Organization is ON DELETE CASCADE; the Y.js
  // document is keyed by name only, so it is removed explicitly.
  await prisma.$transaction([
    prisma.collaborativeDocument.deleteMany({
      where: { documentName: { in: formIds.map((id) => `form:${id}`) } },
    }),
    prisma.form.deleteMany({ where: { id: { in: formIds } } }),
    prisma.organization.deleteMany({ where: { id: { in: organizationIds } } }),
  ]);
  logger.info('Force delete: removed what blocked a user deletion', {
    userId,
    formCount: formIds.length,
    organizationIds,
  });

  const failedSubscriptionIds: string[] = [];
  // Loaded lazily so the auth module does not pull the billing service into every importer.
  if (subscriptions.length) {
    const { cancelSubscriptionImmediately } = await import('../services/chargebeeService.js');
    for (const { organizationId, chargebeeSubscriptionId } of subscriptions) {
      try {
        await cancelSubscriptionImmediately(chargebeeSubscriptionId!);
      } catch (error) {
        failedSubscriptionIds.push(chargebeeSubscriptionId!);
        // The organization is already gone: cancel by hand in Chargebee (customer org_<id>).
        logger.error('Force delete: cancelling the Chargebee subscription failed; cancel it by hand', {
          organizationId,
          chargebeeSubscriptionId,
          error,
        });
        Sentry.captureException(error, {
          extra: { organizationId, chargebeeSubscriptionId, step: 'force-delete-organization' },
        });
      }
    }
  }
  return { formCount: formIds.length, organizationCount: organizationIds.length, failedSubscriptionIds };
}

/**
 * Runs after the user row is deleted. Deletes the organizations the user was the
 * only member of, but only if they are still empty (no members, no forms): the
 * check and the delete are one statement, so an organization someone joined in the
 * meantime is kept. Then cancels the Chargebee subscription so nothing keeps
 * billing. Never throws: the user is already gone, so a failure is logged and
 * reported for manual follow-up instead.
 */
export async function deleteSoloOrganizations(organizationIds: string[]): Promise<void> {
  if (organizationIds.length === 0) return;
  // Loaded lazily so the auth module does not pull the billing service into every importer.
  const { cancelSubscriptionImmediately } = await import('../services/chargebeeService.js');
  for (const organizationId of organizationIds) {
    let chargebeeSubscriptionId: string | null | undefined;
    try {
      const subscription = await prisma.subscription.findUnique({
        where: { organizationId },
        select: { chargebeeSubscriptionId: true },
      });
      chargebeeSubscriptionId = subscription?.chargebeeSubscriptionId;
      const { count } = await prisma.organization.deleteMany({
        where: { id: organizationId, members: { none: {} }, forms: { none: {} } },
      });
      if (count === 0) {
        logger.warn('Kept organization of a deleted user: it has members or forms again', { organizationId });
        continue;
      }
      logger.info('Deleted organization with its last member', { organizationId });
      if (chargebeeSubscriptionId) {
        await cancelSubscriptionImmediately(chargebeeSubscriptionId);
      }
    } catch (error) {
      // The alert carries the subscription id: if the organization is already gone,
      // the subscription has to be cancelled by hand in Chargebee (customer org_<id>).
      logger.error('Cleanup of a deleted user\'s organization failed; fix it by hand', {
        organizationId,
        chargebeeSubscriptionId,
        error,
      });
      Sentry.captureException(error, {
        extra: { organizationId, chargebeeSubscriptionId, step: 'delete-solo-organization' },
      });
    }
  }
}
