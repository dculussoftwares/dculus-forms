import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as Y from 'yjs';

vi.mock('../../lib/prisma.js', () => ({
  prisma: {
    form: { findUnique: vi.fn(), update: vi.fn() },
    member: { findFirst: vi.fn() },
    organizationBrandKit: { findUnique: vi.fn(), findFirst: vi.fn() },
    // The per-form advisory lock runs the task inside a transaction
    $transaction: vi.fn(async (task: (tx: unknown) => Promise<unknown>) => task({ $executeRaw: vi.fn() })),
  },
}));

import { prisma } from '../../lib/prisma.js';
import { brandSnapshotOf, reconcileFormBrand } from '../brandLockGuard.js';

const db = vi.mocked(prisma, true);
const KIT = { id: 'kit_00000001', organizationId: 'org-1', tokens: { version: 1, primaryColor: '#112233' } };

const docWith = (tokens: unknown) => {
  const doc = new Y.Doc();
  const layout = new Y.Map();
  doc.getMap('formSchema').set('layout', layout);
  if (tokens) layout.set('tokens', tokens);
  return doc;
};
const tokensOf = (doc: Y.Doc) => (doc.getMap('formSchema').get('layout') as Y.Map<unknown>).get('tokens');

describe('reconcileFormBrand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.$transaction.mockImplementation((async (task: (tx: unknown) => Promise<unknown>) =>
      task({ $executeRaw: vi.fn() })) as never);
    db.organizationBrandKit.findUnique.mockResolvedValue(KIT as never);
    db.organizationBrandKit.findFirst.mockResolvedValue(KIT as never);
  });

  const formRow = (locked: boolean, brandKitId: string | null) =>
    db.form.findUnique.mockResolvedValue({
      organizationId: 'org-1',
      brandKitId,
      organization: { brandLocked: locked },
    } as never);

  it('restores the kit when a non-owner changed a locked brand', async () => {
    formRow(true, KIT.id);
    db.member.findFirst.mockResolvedValue({ role: 'member' } as never);
    const doc = docWith({ version: 1, primaryColor: '#ff0000' });
    expect(await reconcileFormBrand('form-1', doc, 'user-2')).toBe(true);
    expect(tokensOf(doc)).toEqual({ version: 1, primaryColor: '#112233', kitId: KIT.id });
  });

  it('leaves a form without a kit alone when a non-owner edits it under a lock', async () => {
    formRow(true, null);
    db.member.findFirst.mockResolvedValue({ role: 'member' } as never);
    const doc = docWith({ version: 1, primaryColor: '#ff0000' });
    expect(await reconcileFormBrand('form-1', doc, 'user-2')).toBe(false);
    expect(tokensOf(doc)).toEqual({ version: 1, primaryColor: '#ff0000' });
    expect(db.form.update).not.toHaveBeenCalled();
  });

  it("keeps an owner's change and mirrors the unlink", async () => {
    formRow(true, KIT.id);
    db.member.findFirst.mockResolvedValue({ role: 'owner' } as never);
    const doc = docWith({ version: 1, primaryColor: '#ff0000' });
    expect(await reconcileFormBrand('form-1', doc, 'owner-1')).toBe(false);
    expect(tokensOf(doc)).toEqual({ version: 1, primaryColor: '#ff0000' });
    expect(db.form.update).toHaveBeenCalledWith({ where: { id: 'form-1' }, data: { brandKitId: null } });
  });

  it('removes a link to a deleted kit from the document too', async () => {
    formRow(false, null);
    db.organizationBrandKit.findUnique.mockResolvedValue(null);
    const doc = docWith({ version: 1, primaryColor: '#ff0000', kitId: 'kit_gone_0001' });
    expect(await reconcileFormBrand('form-1', doc, 'user-2')).toBe(true);
    expect(tokensOf(doc)).toEqual({ version: 1, primaryColor: '#ff0000' });
  });

  it('snapshots only the brand tokens', () => {
    const doc = docWith({ version: 1, primaryColor: '#ff0000' });
    const before = brandSnapshotOf(doc);
    doc.getMap('formSchema').set('title', 'Changed');
    expect(brandSnapshotOf(doc)).toBe(before);
  });
});
