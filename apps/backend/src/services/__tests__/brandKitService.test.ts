import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../repositories/index.js', () => ({
  brandKitRepository: {
    listByOrganization: vi.fn(),
    countByOrganization: vi.fn(),
    findById: vi.fn(),
    findDefault: vi.fn(),
    create: vi.fn(),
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

// Each form "document" is a tokens value the updater receives
const documents = new Map<string, any>();
vi.mock('../formBrandDocument.js', () => ({
  updateFormTokens: vi.fn(async (formId: string, update: (current: any) => any) => {
    const next = update(documents.get(formId));
    if (next === false) return false;
    documents.set(formId, next);
    return true;
  }),
  mapWithConcurrency: async (items: any[], _limit: number, task: (item: any) => Promise<any>) =>
    Promise.all(items.map(task)),
}));

import { brandKitRepository } from '../../repositories/index.js';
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
  }) as any;

describe('brandKitService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    documents.clear();
  });

  describe('createBrandKit', () => {
    it('only lets owners create kits', async () => {
      await expect(createBrandKit('org-1', 'user-1', 'member', { name: 'A' })).rejects.toMatchObject({
        extensions: { code: 'NO_ACCESS' },
      });
    });

    it('sanitizes tokens, never stores a kitId, and makes the first kit the default', async () => {
      repo.countByOrganization.mockResolvedValue(0);
      repo.create.mockResolvedValue(kit());
      await createBrandKit('org-1', 'user-1', 'owner', {
        name: '  Acme  ',
        tokens: { primaryColor: '#112233', surfaceColor: 'nope', kitId: 'kit_99999999', evil: 1 },
      });
      expect(repo.create).toHaveBeenCalledWith(
        'org-1',
        expect.objectContaining({ name: 'Acme', tokens: { version: 1, primaryColor: '#112233' }, isDefault: true }),
        'user-1'
      );
    });

    it('rejects a logo key outside the brand image folder', async () => {
      repo.countByOrganization.mockResolvedValue(1);
      repo.create.mockResolvedValue(kit());
      await createBrandKit('org-1', 'user-1', 'owner', {
        tokens: { logoKey: 'https://evil.example/logo.png', primaryColor: '#112233' },
      });
      expect(repo.create.mock.calls[0][1].tokens).toEqual({ version: 1, primaryColor: '#112233' });
      expect(repo.create.mock.calls[0][1].isDefault).toBe(false);
    });

    it('stops at the per-organisation limit', async () => {
      repo.countByOrganization.mockResolvedValue(20);
      await expect(createBrandKit('org-1', 'user-1', 'owner', {})).rejects.toMatchObject({
        extensions: { code: 'BAD_USER_INPUT' },
      });
    });

    it('strips header-breaking characters from the email sender name', async () => {
      repo.countByOrganization.mockResolvedValue(1);
      repo.create.mockResolvedValue(kit());
      await createBrandKit('org-1', 'user-1', 'owner', { emailSenderName: 'Acme\r\nBcc: x@y.z <evil>' });
      expect(repo.create.mock.calls[0][1].emailSenderName).toBe('AcmeBcc: x@y.z evil');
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

    it('does not touch forms when only the name changes', async () => {
      repo.update.mockResolvedValue(kit({ name: 'New' }));
      await updateBrandKit(kit(), 'user-1', 'owner', { name: 'New' });
      expect(repo.listLinkedFormIds).not.toHaveBeenCalled();
    });
  });

  describe('deleteBrandKit', () => {
    it('leaves linked forms with a copy of the look and promotes another default', async () => {
      repo.listLinkedFormIds.mockResolvedValue(['form-a']);
      documents.set('form-a', { version: 1, primaryColor: '#112233', kitId: 'kit_00000001' });
      repo.findDefault.mockResolvedValue(kit({ id: 'kit_00000002', isDefault: false }));

      await deleteBrandKit(kit(), 'owner');

      expect(documents.get('form-a')).toEqual({ version: 1, primaryColor: '#112233' });
      expect(repo.deleteById).toHaveBeenCalledWith('kit_00000001');
      expect(repo.setDefault).toHaveBeenCalledWith('org-1', 'kit_00000002');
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
      await expect(
        setFormBrandKit({ formId: 'form-a', formOrganizationId: 'org-1', kitId: null, memberRole: 'member' })
      ).rejects.toMatchObject({ extensions: { code: 'NO_ACCESS' } });
    });

    it('links a form to the kit tokens', async () => {
      repo.findById.mockResolvedValue(kit());
      await setFormBrandKit({ formId: 'form-a', formOrganizationId: 'org-1', kitId: 'kit_00000001', memberRole: 'member' });
      expect(documents.get('form-a')).toEqual({ version: 1, primaryColor: '#112233', kitId: 'kit_00000001' });
      expect(repo.setFormKit).toHaveBeenCalledWith('form-a', 'kit_00000001');
    });
  });

  describe('setBrandLock', () => {
    it('needs a kit before locking', async () => {
      repo.findDefault.mockResolvedValue(null);
      await expect(setBrandLock('org-1', 'owner', true, false)).rejects.toMatchObject({
        extensions: { code: 'BAD_USER_INPUT' },
      });
    });

    it('can link every unlinked form when locking', async () => {
      repo.findDefault.mockResolvedValue(kit());
      repo.listOrganizationForms.mockResolvedValue([
        { id: 'form-a', brandKitId: null },
        { id: 'form-b', brandKitId: 'kit_00000001' },
      ] as any);
      await setBrandLock('org-1', 'owner', true, true);
      expect(repo.setFormKit).toHaveBeenCalledTimes(1);
      expect(repo.setFormKit).toHaveBeenCalledWith('form-a', 'kit_00000001');
      expect(repo.setOrganizationLocked).toHaveBeenCalledWith('org-1', true);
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
