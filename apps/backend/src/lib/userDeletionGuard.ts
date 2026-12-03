import { prisma } from './prisma.js';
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
 * Deletes organizations the user was the only member of: cancels the Chargebee
 * subscription now so it stops billing, then deletes the organization (its
 * subscription row and other data cascade).
 */
export async function deleteSoloOrganizations(organizationIds: string[]): Promise<void> {
  if (organizationIds.length === 0) return;
  // Loaded lazily so the auth module does not pull the billing service into every importer.
  const { cancelSubscriptionImmediately } = await import('../services/chargebeeService.js');
  for (const organizationId of organizationIds) {
    const subscription = await prisma.subscription.findUnique({
      where: { organizationId },
      select: { chargebeeSubscriptionId: true },
    });
    if (subscription?.chargebeeSubscriptionId) {
      await cancelSubscriptionImmediately(subscription.chargebeeSubscriptionId);
    }
    await prisma.organization.delete({ where: { id: organizationId } });
    logger.info('Deleted organization with its last member', { organizationId });
  }
}
