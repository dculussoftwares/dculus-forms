import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../prisma.js', () => ({
  prisma: {
    organization: { count: vi.fn(), findFirst: vi.fn() },
    user: { findUnique: vi.fn() },
    member: { findFirst: vi.fn(), create: vi.fn() },
    invitation: { findFirst: vi.fn() },
    $executeRawUnsafe: vi.fn(),
  },
}));
vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), error: vi.fn() } }));

import { prisma } from '../prisma.js';
import {
  autoJoinInstanceOrganization,
  emailDomain,
  ensureSingleOrganizationIndex,
  getAutoJoinDomains,
  isSingleOrganizationViolation,
  mayCreateOrganization,
  organizationCreationLockMiddleware,
  withOrganizationCreationLock,
} from '../selfHostedOrganization.js';
import { EventEmitter } from 'node:events';

const db = prisma as unknown as {
  organization: { count: ReturnType<typeof vi.fn>; findFirst: ReturnType<typeof vi.fn> };
  user: { findUnique: ReturnType<typeof vi.fn> };
  member: { findFirst: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> };
  invitation: { findFirst: ReturnType<typeof vi.fn> };
  $executeRawUnsafe: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  vi.clearAllMocks();
  db.organization.findFirst.mockResolvedValue({ id: 'org_1', name: 'Acme' });
  db.user.findUnique.mockResolvedValue({ email: 'Alice@Acme.com', emailVerified: true });
  db.member.findFirst.mockResolvedValue(null);
  db.invitation.findFirst.mockResolvedValue(null);
  db.member.create.mockResolvedValue({});
  db.$executeRawUnsafe.mockResolvedValue(0);
  delete process.env.DCULUS_EDITION;
});

afterEach(() => {
  delete process.env.DCULUS_EDITION;
  delete process.env.SELF_HOSTED_AUTO_JOIN_DOMAINS;
});

describe('single-organization index', () => {
  it('is never created in the cloud edition', async () => {
    await ensureSingleOrganizationIndex();
    expect(db.$executeRawUnsafe).not.toHaveBeenCalled();
  });

  it('is created (idempotently) on a self-hosted instance', async () => {
    process.env.DCULUS_EDITION = 'selfhosted';
    await ensureSingleOrganizationIndex();
    expect(db.$executeRawUnsafe).toHaveBeenCalledWith(
      expect.stringMatching(/CREATE UNIQUE INDEX IF NOT EXISTS "organization_selfhosted_single_instance" ON "organization" \(\(true\)\)/)
    );
  });

  it('stops startup when the index cannot be built', async () => {
    process.env.DCULUS_EDITION = 'selfhosted';
    db.$executeRawUnsafe.mockRejectedValueOnce(new Error('could not create unique index'));
    await expect(ensureSingleOrganizationIndex()).rejects.toThrow('could not create unique index');
  });

  it('tolerates losing the boot race when another replica already created the index', async () => {
    process.env.DCULUS_EDITION = 'selfhosted';
    db.$executeRawUnsafe.mockRejectedValueOnce(new Error('duplicate key value violates unique constraint "pg_class_relname_nsp_index"'));
    (db as any).$queryRawUnsafe = vi.fn().mockResolvedValue([{ ok: 1 }]);
    await expect(ensureSingleOrganizationIndex()).resolves.toBeUndefined();
    delete (db as any).$queryRawUnsafe;
  });

  it('recognises a violation of the index', () => {
    const violation = Object.assign(
      new Error('Unique constraint failed on the constraint: `organization_selfhosted_single_instance`'),
      { code: 'P2002' }
    );
    expect(isSingleOrganizationViolation(violation)).toBe(true);
    expect(isSingleOrganizationViolation(new Error('connection lost'))).toBe(false);
  });
});

describe('helpers', () => {
  it('parses the auto-join domain list', () => {
    process.env.SELF_HOSTED_AUTO_JOIN_DOMAINS = ' Acme.com, @example.org ,,';
    expect(getAutoJoinDomains()).toEqual(['acme.com', 'example.org']);
  });

  it('extracts the email domain', () => {
    expect(emailDomain('a@B.com')).toBe('b.com');
    expect(emailDomain('no-at')).toBeNull();
    expect(emailDomain('trailing@')).toBeNull();
  });
});

describe('mayCreateOrganization', () => {
  it('cloud: always allowed, without touching the database', async () => {
    db.organization.count.mockResolvedValue(5);
    await expect(mayCreateOrganization()).resolves.toBe(true);
    expect(db.organization.count).not.toHaveBeenCalled();
  });

  it('selfhosted: allowed only while no organization exists', async () => {
    process.env.DCULUS_EDITION = 'selfhosted';
    db.organization.count.mockResolvedValue(0);
    await expect(mayCreateOrganization()).resolves.toBe(true);
    db.organization.count.mockResolvedValue(1);
    await expect(mayCreateOrganization()).resolves.toBe(false);
  });
});

describe('autoJoinInstanceOrganization', () => {
  beforeEach(() => {
    process.env.DCULUS_EDITION = 'selfhosted';
    process.env.SELF_HOSTED_AUTO_JOIN_DOMAINS = 'acme.com';
  });

  it('joins a verified user on an allowed domain as a member', async () => {
    await expect(autoJoinInstanceOrganization('u1')).resolves.toBe('org_1');
    expect(db.member.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ organizationId: 'org_1', userId: 'u1', role: 'member' }),
    });
  });

  it('never joins in the cloud edition', async () => {
    delete process.env.DCULUS_EDITION;
    await expect(autoJoinInstanceOrganization('u1')).resolves.toBeNull();
    expect(db.user.findUnique).not.toHaveBeenCalled();
  });

  it('never joins when no domain is configured', async () => {
    delete process.env.SELF_HOSTED_AUTO_JOIN_DOMAINS;
    await expect(autoJoinInstanceOrganization('u1')).resolves.toBeNull();
    expect(db.member.create).not.toHaveBeenCalled();
  });

  it('never joins an unverified email', async () => {
    db.user.findUnique.mockResolvedValue({ email: 'alice@acme.com', emailVerified: false });
    await expect(autoJoinInstanceOrganization('u1')).resolves.toBeNull();
    expect(db.member.create).not.toHaveBeenCalled();
  });

  it('never joins another domain, including look-alike subdomains', async () => {
    db.user.findUnique.mockResolvedValue({ email: 'eve@evil-acme.com', emailVerified: true });
    await expect(autoJoinInstanceOrganization('u1')).resolves.toBeNull();
    db.user.findUnique.mockResolvedValue({ email: 'eve@acme.com.evil.io', emailVerified: true });
    await expect(autoJoinInstanceOrganization('u1')).resolves.toBeNull();
    expect(db.member.create).not.toHaveBeenCalled();
  });

  it('leaves a user with a pending invitation to accept it', async () => {
    db.invitation.findFirst.mockResolvedValue({ id: 'inv_1' });
    await expect(autoJoinInstanceOrganization('u1')).resolves.toBeNull();
    expect(db.member.create).not.toHaveBeenCalled();
  });

  it('returns the existing organization of a user who is already a member', async () => {
    db.member.findFirst.mockResolvedValue({ organizationId: 'org_1' });
    await expect(autoJoinInstanceOrganization('u1')).resolves.toBe('org_1');
    expect(db.member.create).not.toHaveBeenCalled();
  });

  it('does nothing before the organization exists', async () => {
    db.organization.findFirst.mockResolvedValue(null);
    await expect(autoJoinInstanceOrganization('u1')).resolves.toBeNull();
  });
});

describe('organization creation lock', () => {
  const deferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    return { promise, resolve };
  };

  it('runs self-hosted creations one at a time, even after a failure', async () => {
    process.env.DCULUS_EDITION = 'selfhosted';
    const order: string[] = [];
    const gate = deferred();
    const first = withOrganizationCreationLock(async () => {
      order.push('first:start');
      await gate.promise;
      order.push('first:end');
      throw new Error('first failed');
    });
    const second = withOrganizationCreationLock(async () => {
      order.push('second');
      return 'ok';
    });
    await Promise.resolve();
    expect(order).toEqual(['first:start']);
    gate.resolve();
    await expect(first).rejects.toThrow('first failed');
    await expect(second).resolves.toBe('ok');
    expect(order).toEqual(['first:start', 'first:end', 'second']);
  });

  it('does not serialise anything in the cloud edition', async () => {
    const gate = deferred();
    const order: string[] = [];
    const first = withOrganizationCreationLock(async () => {
      await gate.promise;
      order.push('first');
    });
    await withOrganizationCreationLock(async () => {
      order.push('second');
    });
    gate.resolve();
    await first;
    expect(order).toEqual(['second', 'first']);
  });

  it('holds the lock for an auth request until its response finishes', async () => {
    process.env.DCULUS_EDITION = 'selfhosted';
    const res = new EventEmitter();
    const next = vi.fn();
    organizationCreationLockMiddleware({}, res, next);
    await Promise.resolve();
    expect(next).toHaveBeenCalledTimes(1);

    let ran = false;
    const after = withOrganizationCreationLock(async () => {
      ran = true;
    });
    await Promise.resolve();
    expect(ran).toBe(false);
    res.emit('finish');
    await after;
    expect(ran).toBe(true);
  });
});
