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
