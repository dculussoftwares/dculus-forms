import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { FormDesignTokens } from '@dculus/types';

vi.mock('../../repositories/index.js', () => ({
  brandKitRepository: {
    listByOrganization: vi.fn(),
    countByOrganization: vi.fn(),
    findById: vi.fn(),
    findByName: vi.fn(),
    findDefault: vi.fn(),
    create: vi.fn(),
    createWithinLimit: vi.fn(),
    deleteAndKeepDefault: vi.fn(),
    getFormKitId: vi.fn(),
    countLinkedFormsForKit: vi.fn(),
    update: vi.fn(),
    setDefault: vi.fn(),
    deleteById: vi.fn(),
    countLinkedForms: vi.fn(),
    listLinkedFormIds: vi.fn(),
    setFormKit: vi.fn(),
    isOrganizationLocked: vi.fn(),
    setOrganizationLocked: vi.fn(),
    listOrganizationForms: vi.fn(),
  },
}));

// Each form "document" is a tokens value the updater receives; forms in
// `failing` throw, forms in `missing` have no document
type Tokens = FormDesignTokens | undefined;
const documents = new Map<string, Tokens>();
const missing = new Set<string>();
const failing = new Set<string>();
const queues = new Map<string, Promise<unknown>>();
vi.mock('../formBrandDocument.js', () => ({
  updateFormTokens: vi.fn(async (formId: string, update: (current: Tokens) => Tokens | false) => {
    if (failing.has(formId)) return 'failed';
    if (missing.has(formId)) return 'missing';
    const next = update(documents.get(formId));
    if (next === false) return 'skipped';
    if (JSON.stringify(next) === JSON.stringify(documents.get(formId))) return 'unchanged';
    documents.set(formId, next);
    return 'changed';
  }),
  isApplied: (result: string) => result === 'changed' || result === 'unchanged',
  // A real per-form queue, like the service's lock
  withFormBrandLock: <T,>(formId: string, task: () => Promise<T>) => {
    const run = (queues.get(formId) ?? Promise.resolve()).then(task, task);
    queues.set(formId, run.catch(() => undefined));
    return run;
  },
  unlinkSchemaColumn: vi.fn(async () => undefined),
  mapWithConcurrency: async <T, R>(items: T[], _limit: number, task: (item: T) => Promise<R>) =>
    Promise.all(items.map(task)),
}));

import { brandKitRepository } from '../../repositories/index.js';
import { unlinkSchemaColumn } from '../formBrandDocument.js';
import {
  applyBrandToNewFormSchema,
  createBrandKit,
  deleteBrandKit,
  setBrandLock,
  setFormBrandKit,
  updateBrandKit,
} from '../brandKitService.js';

const repo = vi.mocked(brandKitRepository);

const kit = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'kit_00000001',
    organizationId: 'org-1',
    name: 'Acme',
    isDefault: true,
    tokens: { version: 1, primaryColor: '#112233' },
    thankYouContent: null,
    emailSenderName: null,
    sourceUrl: null,
    updatedById: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }) as Awaited<ReturnType<typeof repo.findById>> & {};

describe('brandKitService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    documents.clear();
    missing.clear();
    failing.clear();
    queues.clear();
    repo.isOrganizationLocked.mockResolvedValue(false);
    repo.findByName.mockReset().mockResolvedValue(null);
  });

  describe('createBrandKit', () => {
    it('only lets owners create kits', async () => {
      await expect(createBrandKit('org-1', 'user-1', 'member', { name: 'A' })).rejects.toMatchObject({
        extensions: { code: 'NO_ACCESS' },
      });
    });

    it('sanitizes tokens, never stores a kitId, and passes the default choice and limit', async () => {
      repo.createWithinLimit.mockResolvedValue(kit());
      await createBrandKit('org-1', 'user-1', 'owner', {
        name: '  Acme  ',
        tokens: { primaryColor: '#112233', surfaceColor: 'nope', kitId: 'kit_99999999', evil: 1 } as never,
        makeDefault: true,
      });
      expect(repo.createWithinLimit).toHaveBeenCalledWith(
        'org-1',
        expect.objectContaining({ name: 'Acme', tokens: { version: 1, primaryColor: '#112233' } }),
        'user-1',
        { makeDefault: true, max: 20 }
      );
    });

    it('rejects a logo key outside the brand image folder', async () => {
      repo.createWithinLimit.mockResolvedValue(kit());
      await createBrandKit('org-1', 'user-1', 'owner', {
        tokens: { version: 1, logoKey: 'https://evil.example/logo.png', primaryColor: '#112233' },
      });
      expect(repo.createWithinLimit.mock.calls[0][1].tokens).toEqual({ version: 1, primaryColor: '#112233' });
      expect(repo.createWithinLimit.mock.calls[0][3]).toEqual({ makeDefault: false, max: 20 });
    });

    it('rejects a name another kit of the organisation already uses', async () => {
      repo.findByName.mockResolvedValueOnce({ id: 'kit_other' } as never);
      await expect(createBrandKit('org-1', 'user-1', 'owner', { name: 'Acme' })).rejects.toMatchObject({
        extensions: { code: 'BAD_USER_INPUT' },
      });
      expect(repo.createWithinLimit).not.toHaveBeenCalled();
    });

    it('rejects an empty name', async () => {
      await expect(createBrandKit('org-1', 'user-1', 'owner', { name: '   ' })).rejects.toMatchObject({
        extensions: { code: 'BAD_USER_INPUT' },
      });
    });

    it('stops at the per-organisation limit', async () => {
      repo.createWithinLimit.mockResolvedValue(null);
      await expect(createBrandKit('org-1', 'user-1', 'owner', {})).rejects.toMatchObject({
        extensions: { code: 'BAD_USER_INPUT' },
      });
    });

    it('strips header-breaking characters from the email sender name', async () => {
      repo.createWithinLimit.mockResolvedValue(kit());
      await createBrandKit('org-1', 'user-1', 'owner', { emailSenderName: 'Acme\r\nBcc: x@y.z <evil>' });
      expect(repo.createWithinLimit.mock.calls[0][1].emailSenderName).toBe('AcmeBcc: x@y.z evil');
    });
  });

  describe('updateBrandKit', () => {
    it('pushes new tokens to linked forms and unlinks forms customised since', async () => {
      const updated = kit({ tokens: { version: 1, primaryColor: '#abcdef' } });
      repo.update.mockResolvedValue(updated);
      repo.listLinkedFormIds.mockResolvedValue(['form-a', 'form-b']);
      documents.set('form-a', { version: 1, primaryColor: '#112233', kitId: 'kit_00000001' });
      documents.set('form-b', { version: 1, primaryColor: '#000000' }); // detached in the builder

      await updateBrandKit(kit(), 'user-1', 'owner', { tokens: { primaryColor: '#abcdef' } });

      expect(documents.get('form-a')).toEqual({ version: 1, primaryColor: '#abcdef', kitId: 'kit_00000001' });
      expect(documents.get('form-b')).toEqual({ version: 1, primaryColor: '#000000' });
      expect(repo.setFormKit).toHaveBeenCalledWith('form-b', null);
    });

    it('reports linked forms the update could not reach', async () => {
      repo.update.mockResolvedValue(kit({ tokens: { version: 1, primaryColor: '#abcdef' } }));
      repo.listLinkedFormIds.mockResolvedValue(['form-a', 'form-b']);
      documents.set('form-a', { version: 1, primaryColor: '#112233', kitId: 'kit_00000001' });
      failing.add('form-b');
      await expect(
        updateBrandKit(kit(), 'user-1', 'owner', { tokens: { version: 1, primaryColor: '#abcdef' } })
      ).rejects.toThrow(/1 linked form\(s\) could not be updated/);
      expect(documents.get('form-a')).toMatchObject({ primaryColor: '#abcdef' });
    });

    it('rejects renaming a kit to a name already taken, but not keeping its own name', async () => {
      repo.findByName.mockResolvedValueOnce({ id: 'kit_other' } as never);
      await expect(updateBrandKit(kit(), 'user-1', 'owner', { name: 'Taken' })).rejects.toMatchObject({
        extensions: { code: 'BAD_USER_INPUT' },
      });
      expect(repo.update).not.toHaveBeenCalled();
      repo.findByName.mockResolvedValue(null);
      repo.update.mockResolvedValue(kit());
      await updateBrandKit(kit(), 'user-1', 'owner', { name: 'Acme' });
      expect(repo.findByName).toHaveBeenLastCalledWith('org-1', 'Acme', 'kit_00000001');
    });

    it('does not touch forms when only the name changes', async () => {
      repo.update.mockResolvedValue(kit({ name: 'New' }));
      await updateBrandKit(kit(), 'user-1', 'owner', { name: 'New' });
      expect(repo.listLinkedFormIds).not.toHaveBeenCalled();
    });
  });

  describe('deleteBrandKit', () => {
    it('leaves linked forms with a copy of the look, then deletes the kit keeping a default', async () => {
      repo.listLinkedFormIds.mockResolvedValue(['form-a']);
      documents.set('form-a', { version: 1, primaryColor: '#112233', kitId: 'kit_00000001' });
      repo.deleteAndKeepDefault.mockResolvedValue(1);

      await deleteBrandKit(kit(), 'owner');

      expect(documents.get('form-a')).toEqual({ version: 1, primaryColor: '#112233' });
      expect(repo.setFormKit).toHaveBeenCalledWith('form-a', null);
      expect(repo.deleteAndKeepDefault).toHaveBeenCalledWith('org-1', 'kit_00000001');
    });

    it('keeps the kit when a linked form could not be detached', async () => {
      repo.listLinkedFormIds.mockResolvedValue(['form-a', 'form-b']);
      documents.set('form-a', { version: 1, kitId: 'kit_00000001', primaryColor: '#112233' });
      failing.add('form-b');

      await expect(deleteBrandKit(kit(), 'owner')).rejects.toMatchObject({
        extensions: { code: 'INTERNAL_SERVER_ERROR' },
      });
      expect(repo.deleteAndKeepDefault).not.toHaveBeenCalled();
      expect(repo.setFormKit).not.toHaveBeenCalledWith('form-b', null);
    });

    it('repairs the fallback copy of a form an earlier attempt already detached', async () => {
      repo.listLinkedFormIds.mockResolvedValue(['form-a']);
      documents.set('form-a', { version: 1, primaryColor: '#112233' }); // document already detached
      repo.deleteAndKeepDefault.mockResolvedValue(1);
      await deleteBrandKit(kit(), 'owner');
      expect(unlinkSchemaColumn).toHaveBeenCalledWith('form-a', 'kit_00000001');
      expect(repo.setFormKit).toHaveBeenCalledWith('form-a', null);
    });

    it('keeps the kit when the fallback copy could not be repaired', async () => {
      repo.listLinkedFormIds.mockResolvedValue(['form-a']);
      documents.set('form-a', { version: 1, primaryColor: '#112233' });
      vi.mocked(unlinkSchemaColumn).mockRejectedValueOnce(new Error('db down'));
      await expect(deleteBrandKit(kit(), 'owner')).rejects.toMatchObject({
        extensions: { code: 'INTERNAL_SERVER_ERROR' },
      });
      expect(repo.deleteAndKeepDefault).not.toHaveBeenCalled();
    });

    it('unlocks the brand when the last kit is deleted', async () => {
      repo.listLinkedFormIds.mockResolvedValue([]);
      repo.deleteAndKeepDefault.mockResolvedValue(0);
      repo.isOrganizationLocked.mockResolvedValue(true);
      await deleteBrandKit(kit(), 'owner');
      expect(repo.setOrganizationLocked).toHaveBeenCalledWith('org-1', false);
    });
  });

  describe('setFormBrandKit', () => {
    it('refuses a kit from another organisation', async () => {
      repo.findById.mockResolvedValue(kit({ organizationId: 'org-2' }));
      await expect(
        setFormBrandKit({ formId: 'form-a', formOrganizationId: 'org-1', kitId: 'kit_00000001', memberRole: 'owner' })
      ).rejects.toMatchObject({ extensions: { code: 'NOT_FOUND' } });
    });

    it('does not let a member unlink a form while the brand is locked', async () => {
      repo.isOrganizationLocked.mockResolvedValue(true);
      repo.getFormKitId.mockResolvedValue('kit_00000001');
      await expect(
        setFormBrandKit({ formId: 'form-a', formOrganizationId: 'org-1', kitId: null, memberRole: 'member' })
      ).rejects.toMatchObject({ extensions: { code: 'NO_ACCESS' } });
    });

    it('does not let a member switch kits while the brand is locked', async () => {
      repo.isOrganizationLocked.mockResolvedValue(true);
      repo.getFormKitId.mockResolvedValue('kit_00000001');
      repo.findDefault.mockResolvedValue(kit());
      repo.findById.mockResolvedValue(kit({ id: 'kit_00000002', isDefault: false }));
      await expect(
        setFormBrandKit({ formId: 'form-a', formOrganizationId: 'org-1', kitId: 'kit_00000002', memberRole: 'member' })
      ).rejects.toMatchObject({ extensions: { code: 'NO_ACCESS' } });
      expect(repo.setFormKit).not.toHaveBeenCalled();
    });

    it('lets a member bring an unlinked form back to the default kit while locked', async () => {
      repo.isOrganizationLocked.mockResolvedValue(true);
      repo.getFormKitId.mockResolvedValue(null);
      repo.findDefault.mockResolvedValue(kit());
      repo.findById.mockResolvedValue(kit());
      await setFormBrandKit({ formId: 'form-a', formOrganizationId: 'org-1', kitId: 'kit_00000001', memberRole: 'member' });
      expect(repo.setFormKit).toHaveBeenCalledWith('form-a', 'kit_00000001');
    });

    it("checks a member's request against the link as of the write, after an owner's switch", async () => {
      const links = new Map<string, string | null>([['form-a', 'kit_00000001']]);
      repo.isOrganizationLocked.mockResolvedValue(true);
      repo.getFormKitId.mockImplementation(async (formId: string) => links.get(formId) ?? null);
      repo.setFormKit.mockImplementation(((formId: string, kitId: string | null) => {
        links.set(formId, kitId);
        return Promise.resolve({});
      }) as never);
      repo.findDefault.mockResolvedValue(kit());
      repo.findById.mockImplementation(((id: string) =>
        Promise.resolve(kit({ id, isDefault: id === 'kit_00000001' }))) as never);

      // The owner's switch to kit 2 is queued first; the member asks for the (then current) kit 1
      const ownerSwitch = setFormBrandKit({ formId: 'form-a', formOrganizationId: 'org-1', kitId: 'kit_00000002', memberRole: 'owner' });
      const memberRequest = setFormBrandKit({ formId: 'form-a', formOrganizationId: 'org-1', kitId: 'kit_00000001', memberRole: 'member' });

      await ownerSwitch;
      await expect(memberRequest).rejects.toMatchObject({ extensions: { code: 'NO_ACCESS' } });
      expect(links.get('form-a')).toBe('kit_00000002');
      expect(documents.get('form-a')).toMatchObject({ kitId: 'kit_00000002' });
    });

    it('links a form to the kit tokens', async () => {
      repo.findById.mockResolvedValue(kit());
      await setFormBrandKit({ formId: 'form-a', formOrganizationId: 'org-1', kitId: 'kit_00000001', memberRole: 'member' });
      expect(documents.get('form-a')).toEqual({ version: 1, primaryColor: '#112233', kitId: 'kit_00000001' });
      expect(repo.setFormKit).toHaveBeenCalledWith('form-a', 'kit_00000001');
    });

    it('does not record a link when the form has no document to update', async () => {
      repo.findById.mockResolvedValue(kit());
      missing.add('form-a');
      await expect(
        setFormBrandKit({ formId: 'form-a', formOrganizationId: 'org-1', kitId: 'kit_00000001', memberRole: 'owner' })
      ).rejects.toMatchObject({ extensions: { code: 'INTERNAL_SERVER_ERROR' } });
      expect(repo.setFormKit).not.toHaveBeenCalled();
    });
  });

  describe('setBrandLock', () => {
    it('needs a kit before locking', async () => {
      repo.findDefault.mockResolvedValue(null);
      await expect(setBrandLock('org-1', 'owner', true)).rejects.toMatchObject({
        extensions: { code: 'BAD_USER_INPUT' },
      });
    });

    it('locks without changing existing forms', async () => {
      repo.findDefault.mockResolvedValue(kit());
      await setBrandLock('org-1', 'owner', true);
      expect(repo.setOrganizationLocked).toHaveBeenCalledWith('org-1', true);
      expect(repo.listOrganizationForms).not.toHaveBeenCalled();
      expect(repo.setFormKit).not.toHaveBeenCalled();
    });
  });

  describe('applyBrandToNewFormSchema', () => {
    const schema = (tokens?: unknown) => ({ pages: [], layout: { code: 'L1', thankYouContent: '', tokens } });

    it('keeps a valid link and refreshes its tokens from the kit', async () => {
      repo.findById.mockResolvedValue(kit({ thankYouContent: '<p>Thanks from Acme</p>' }));
      repo.isOrganizationLocked.mockResolvedValue(false);
      const result = await applyBrandToNewFormSchema('org-1', schema({ version: 1, kitId: 'kit_00000001', primaryColor: '#000000' }));
      expect(result.brandKitId).toBe('kit_00000001');
      expect(result.schema.layout.tokens).toEqual({ version: 1, primaryColor: '#112233', kitId: 'kit_00000001' });
      expect(result.schema.layout.thankYouContent).toBe('<p>Thanks from Acme</p>');
    });

    it('drops a kit id that belongs to another organisation', async () => {
      repo.findById.mockResolvedValue(kit({ organizationId: 'org-2' }));
      repo.isOrganizationLocked.mockResolvedValue(false);
      const result = await applyBrandToNewFormSchema('org-1', schema({ version: 1, kitId: 'kit_00000001', primaryColor: '#000000' }));
      expect(result.brandKitId).toBeNull();
      expect(result.schema.layout.tokens).toEqual({ version: 1, primaryColor: '#000000' });
    });

    it('links the default kit when the brand is locked', async () => {
      repo.isOrganizationLocked.mockResolvedValue(true);
      repo.findDefault.mockResolvedValue(kit());
      const result = await applyBrandToNewFormSchema('org-1', schema());
      expect(result.brandKitId).toBe('kit_00000001');
    });

    it('leaves an unbranded form unbranded', async () => {
      repo.isOrganizationLocked.mockResolvedValue(false);
      const result = await applyBrandToNewFormSchema('org-1', schema());
      expect(result.brandKitId).toBeNull();
      expect('tokens' in result.schema.layout).toBe(false);
    });
  });
});
