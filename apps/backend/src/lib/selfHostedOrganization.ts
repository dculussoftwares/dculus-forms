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

/**
 * Name of the self-hosted-only unique index that allows at most one organization
 * row. A unique index on a constant expression admits a single row, so two
 * concurrent first sign-ups cannot both commit an organization, whichever
 * creation path they use (better-auth's or the GraphQL mutation).
 */
export const SINGLE_ORGANIZATION_INDEX = 'organization_selfhosted_single_instance';

/**
 * Self-hosted: creates the single-organization index if it is missing. Created at
 * startup rather than in a migration because the cloud database must never have
 * it. If it cannot be created (for example the database already holds several
 * organizations) startup fails: the instance must not run without the guard.
 */
export async function ensureSingleOrganizationIndex(): Promise<void> {
  if (!isSelfHosted()) return;
  try {
    await prisma.$executeRawUnsafe(
      `CREATE UNIQUE INDEX IF NOT EXISTS "${SINGLE_ORGANIZATION_INDEX}" ON "organization" ((true))`
    );
  } catch (error) {
    // Replicas booting together race on CREATE INDEX IF NOT EXISTS (pg_class unique violation):
    // the loser only needs to see that the winner's index now exists.
    let present = false;
    try {
      const rows = await prisma.$queryRawUnsafe<Array<{ ok: number }>>(
        `SELECT 1 AS ok FROM pg_indexes WHERE indexname = '${SINGLE_ORGANIZATION_INDEX}' AND tablename = 'organization' AND schemaname = current_schema()`
      );
      present = rows.length > 0;
    } catch {
      present = false;
    }
    if (present) return;
    logger.error(
      '[SelfHosted] Could not create the single-organization index. A self-hosted instance allows one organization; check that the database holds at most one.',
      { error }
    );
    throw error;
  }
}

/** True when an insert failed because of the single-organization index. */
export function isSingleOrganizationViolation(error: unknown): boolean {
  const text = error instanceof Error ? `${error.message} ${JSON.stringify((error as { meta?: unknown }).meta ?? '')}` : String(error);
  return text.includes(SINGLE_ORGANIZATION_INDEX) || (isSelfHosted() && (error as { code?: string })?.code === 'P2002' && text.includes('organization'));
}

let organizationCreationQueue: Promise<unknown> = Promise.resolve();

/**
 * Self-hosted: runs organization creations one at a time in this process, so the
 * "no organization yet?" check and the insert cannot interleave. A concurrent
 * first sign-up then fails the check and gets the normal "not allowed" answer
 * instead of hitting the single-organization index (which stays as the backstop,
 * for example with several backend replicas). Cloud: runs `fn` directly.
 */
export function withOrganizationCreationLock<T>(fn: () => Promise<T>): Promise<T> {
  if (!isSelfHosted()) return fn();
  const run = organizationCreationQueue.then(fn, fn);
  organizationCreationQueue = run.catch(() => undefined);
  return run;
}

/**
 * Express middleware for better-auth's POST /api/auth/organization/create:
 * holds the creation lock until the response is sent. Self-hosted only.
 */
export function organizationCreationLockMiddleware(
  _req: unknown,
  res: { once(event: 'finish' | 'close', listener: () => void): unknown },
  next: () => void
): void {
  if (!isSelfHosted()) {
    next();
    return;
  }
  void withOrganizationCreationLock(
    () =>
      new Promise<void>((release) => {
        res.once('finish', release);
        res.once('close', release);
        next();
      })
  );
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
