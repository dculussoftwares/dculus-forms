import { nanoid } from 'nanoid';
import { prisma } from './prisma.js';
import { isSelfHosted } from './edition.js';
import { logger } from './logger.js';

/**
 * Single-organization rules for a self-hosted instance.
 *
 * Accounts can still be created freely: respondents sign in to answer forms
 * that require it, and those accounts never join the organization. What is
 * restricted is the organization itself:
 *
 * - Only the first account creates it (that person becomes the owner). Once it
 *   exists, nobody can create another one.
 * - People join it by invitation (the existing invite flow), or automatically
 *   when their verified email domain is listed in SELF_HOSTED_AUTO_JOIN_DOMAINS.
 *
 * In the cloud edition every function here is a no-op that keeps today's behaviour.
 */

/** Lower-cased domains from SELF_HOSTED_AUTO_JOIN_DOMAINS (comma separated, optional leading @). */
export function getAutoJoinDomains(): string[] {
  return (process.env.SELF_HOSTED_AUTO_JOIN_DOMAINS ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}

export function emailDomain(email: string): string | null {
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return null;
  return email.slice(at + 1).trim().toLowerCase();
}

/** The organization of this instance: the oldest one (there should only ever be one). */
export async function findInstanceOrganization(): Promise<{ id: string; name: string } | null> {
  return prisma.organization.findFirst({
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true },
  });
}

/** Cloud: always. Self-hosted: only while the instance has no organization yet. */
export async function mayCreateOrganization(): Promise<boolean> {
  if (!isSelfHosted()) return true;
  return (await prisma.organization.count()) === 0;
}

/**
 * Adds a user to the instance organization as a `member` when their verified
 * email's domain is on the auto-join list. Returns the organization id when the
 * user is (now) a member of it, otherwise null.
 *
 * Never joins: in the cloud edition, unverified emails, users who already
 * belong to an organization, or users with a pending invitation (accepting the
 * invitation gives them the role the inviter chose).
 */
export async function autoJoinInstanceOrganization(userId: string): Promise<string | null> {
  if (!isSelfHosted()) return null;

  const domains = getAutoJoinDomains();
  if (domains.length === 0) return null;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, emailVerified: true },
  });
  if (!user?.emailVerified) return null;

  const domain = emailDomain(user.email);
  if (!domain || !domains.includes(domain)) return null;

  const existing = await prisma.member.findFirst({ where: { userId }, select: { organizationId: true } });
  if (existing) return existing.organizationId;

  const organization = await findInstanceOrganization();
  if (!organization) return null;

  const pendingInvitation = await prisma.invitation.findFirst({
    where: {
      organizationId: organization.id,
      email: { equals: user.email, mode: 'insensitive' },
      status: 'pending',
      expiresAt: { gt: new Date() },
    },
    select: { id: true },
  });
  if (pendingInvitation) return null;

  try {
    await prisma.member.create({
      data: {
        id: nanoid(),
        organizationId: organization.id,
        userId,
        role: 'member',
      },
    });
    logger.info('[SelfHosted] Auto-joined user to the instance organization', { userId, domain });
    return organization.id;
  } catch (error) {
    // A concurrent sign-in may have added the membership first.
    const raced = await prisma.member.findFirst({ where: { userId }, select: { organizationId: true } });
    if (raced) return raced.organizationId;
    logger.error('[SelfHosted] Auto-join failed', { userId, error });
    return null;
  }
}
