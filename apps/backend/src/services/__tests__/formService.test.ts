import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  getAllForms,
  getFormById,
  getAccessibleFormIds,
  getFormByShortUrl,
  createForm,
  updateForm,
  deleteForm,
  regenerateShortUrl,
  duplicateForm,
} from '../formService.js';
import { formRepository, createFormRepository } from '../../repositories/index.js';
import { logger } from '../../lib/logger.js';

import { initializeHocuspocusDocument, getFormSchemaFromHocuspocus } from '../hocuspocus.js';
import { sendFormPublishedNotification } from '../emailService.js';
import { checkFormAccess } from '../../graphql/resolvers/formSharing.js';
import { copyFileForForm } from '../fileUploadService.js';
import { copyAutomationsToForm } from '../automation/copyAutomation.js';
import { copyPluginsToForm } from '../copyFormPlugins.js';
import { copyPdfTemplatesToForm } from '../copyPdfTemplates.js';
import { generateShortUrl, generateId } from '@dculus/utils';
import { ThemeType, SpacingType, LayoutCode, PageModeType, DEFAULT_THANK_YOU_CONTENT } from '@dculus/types';

// Mock all dependencies
vi.mock('../../repositories/index.js');
vi.mock('../hocuspocus.js');
vi.mock('../emailService.js');
vi.mock('../../graphql/resolvers/formSharing.js');
vi.mock('../fileUploadService.js');
vi.mock('../automation/copyAutomation.js');
vi.mock('../copyFormPlugins.js');
vi.mock('../copyPdfTemplates.js');
vi.mock('@dculus/utils', async () => {
  const actual = await vi.importActual<typeof import('@dculus/utils')>('@dculus/utils');
  return {
    ...actual,
    generateShortUrl: vi.fn(),
    generateId: vi.fn(),
  };
});

// P2-03: prisma.$transaction mock — executes the callback with the same mocked
// formRepository so unit-test assertions on createForm/createOwnerPermission
// still work while the transaction boundary is respected in production.
vi.mock('../../lib/prisma.js', () => ({
  prisma: {
    $transaction: vi.fn((callback: (tx: any) => Promise<any>) => {
      // The tx object passed here is intentionally unused inside the callback;
      // createFormRepository(withPrisma(tx)) returns its own mock because
      // repositories/index.js is mocked below and the mock auto-delegates to
      // the module-level formRepository mock.
      return callback({});
    }),
  },
}));

describe('Form Service', () => {
  const mockForm = {
    id: 'form-123',
    title: 'Test Form',
    description: 'Test Description',
    shortUrl: 'abc12345',
    formSchema: {},
    isPublished: false,
    organizationId: 'org-123',
    createdById: 'user-123',
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-01'),
    settings: null,
    createdBy: {
      id: 'user-123',
      email: 'test@example.com',
      name: 'Test User',
    },
    organization: {
      members: [],
    },
    permissions: [],
  };

  const mockFormWithAccess = {
    ...mockForm,
    organization: {
      members: [{
        userId: 'user-123',
        user: {
          id: 'user-123',
          email: 'test@example.com',
          name: 'Test User',
          emailVerified: true,
          image: null,
          role: 'user',
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      }],
    },
    permissions: [],
  } as any;

  beforeEach(() => {
    vi.clearAllMocks();
    // P2-03: createFormRepository is called inside prisma.$transaction to create
    // a transaction-scoped repo. Return the same mocked formRepository so all
    // existing test assertions on createForm / createOwnerPermission still apply.
    vi.mocked(createFormRepository).mockReturnValue(formRepository as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getAllForms', () => {
    it('should return all forms for an organization', async () => {
      const mockForms = [mockForm, { ...mockForm, id: 'form-456' }];
      vi.mocked(formRepository.listByOrganization).mockResolvedValue(mockForms as any);

      const result = await getAllForms('org-123');

      expect(formRepository.listByOrganization).toHaveBeenCalledWith('org-123');
      expect(result).toHaveLength(2);
      expect(result[0].id).toBe('form-123');
    });

    it('should handle forms without description', async () => {
      const formWithoutDesc = { ...mockForm, description: null };
      vi.mocked(formRepository.listByOrganization).mockResolvedValue([formWithoutDesc] as any);

      const result = await getAllForms('org-123');

      expect(result[0].description).toBeUndefined();
    });

    it('should handle undefined organizationId', async () => {
      vi.mocked(formRepository.listByOrganization).mockResolvedValue([]);

      const result = await getAllForms();

      expect(formRepository.listByOrganization).toHaveBeenCalledWith(undefined);
      expect(result).toEqual([]);
    });
  });

  describe('getFormById', () => {
    it('should return form by id', async () => {
      vi.mocked(formRepository.findById).mockResolvedValue(mockForm as any);

      const result = await getFormById('form-123');

      expect(formRepository.findById).toHaveBeenCalledWith('form-123');
      expect(result).toEqual({
        ...mockForm,
        description: mockForm.description,
      });
    });

    it('should return null when form not found', async () => {
      vi.mocked(formRepository.findById).mockResolvedValue(null);

      const result = await getFormById('nonexistent');

      expect(result).toBeNull();
    });

    it('should handle errors and return null', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(formRepository.findById).mockRejectedValue(new Error('Database error'));

      const result = await getFormById('form-123');

      expect(result).toBeNull();
      expect(loggerError).toHaveBeenCalledWith('Error fetching form by ID:', expect.any(Error));
      loggerError.mockRestore();
    });

    it('should convert null description to undefined', async () => {
      const formWithNullDesc = { ...mockForm, description: null };
      vi.mocked(formRepository.findById).mockResolvedValue(formWithNullDesc as any);

      const result = await getFormById('form-123');

      expect(result?.description).toBeUndefined();
    });
  });

  describe('getAccessibleFormIds', () => {
    it('should return ids of accessible forms for a user in an organization', async () => {
      vi.mocked(formRepository.listAccessibleByOrganization).mockResolvedValue([
        { id: 'form-1' },
        { id: 'form-2' },
      ] as any);

      const result = await getAccessibleFormIds('org-123', 'user-123');

      expect(formRepository.listAccessibleByOrganization).toHaveBeenCalledWith('org-123', 'user-123');
      expect(result).toEqual(['form-1', 'form-2']);
    });

    it('should return an empty array when no forms are accessible', async () => {
      vi.mocked(formRepository.listAccessibleByOrganization).mockResolvedValue([]);

      const result = await getAccessibleFormIds('org-123', 'user-123');

      expect(result).toEqual([]);
    });
  });

  describe('getFormByShortUrl', () => {
    it('should return form by short URL', async () => {
      vi.mocked(formRepository.findByShortUrl).mockResolvedValue(mockForm as any);

      const result = await getFormByShortUrl('abc12345');

      expect(formRepository.findByShortUrl).toHaveBeenCalledWith('abc12345');
      expect(result?.shortUrl).toBe('abc12345');
    });

    it('should return null when short URL not found', async () => {
      vi.mocked(formRepository.findByShortUrl).mockResolvedValue(null);

      const result = await getFormByShortUrl('nonexistent');

      expect(result).toBeNull();
    });

    it('should handle errors and return null', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(formRepository.findByShortUrl).mockRejectedValue(new Error('Database error'));

      const result = await getFormByShortUrl('abc12345');

      expect(result).toBeNull();
      expect(loggerError).toHaveBeenCalledWith('Error fetching form by short URL:', expect.any(Error));
      loggerError.mockRestore();
    });
  });

  describe('createForm', () => {
    beforeEach(() => {
      vi.mocked(generateShortUrl).mockResolvedValue('abc12345');
      vi.mocked(formRepository.findByShortUrl).mockResolvedValue(null);
      vi.mocked(formRepository.createForm).mockResolvedValue(mockForm as any);
      vi.mocked(formRepository.createOwnerPermission).mockResolvedValue({} as any);
      vi.mocked(initializeHocuspocusDocument).mockResolvedValue(undefined);
    });

    it('should create form with default schema', async () => {
      const formData = {
        id: 'form-123',
        title: 'New Form',
        description: 'Test',
        shortUrl: '',
        isPublished: false,
        organizationId: 'org-123',
        createdById: 'user-123',
      };

      const result = await createForm(formData);

      expect(generateShortUrl).toHaveBeenCalledWith(8);
      expect(formRepository.createForm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'New Form',
          shortUrl: 'abc12345',
          formSchema: expect.objectContaining({ pages: expect.any(Array) }),
        })
      );
      expect(result.id).toBe('form-123');
    });

    it('should generate unique short URL with retries', async () => {
      vi.mocked(generateShortUrl)
        .mockResolvedValueOnce('existing')
        .mockResolvedValueOnce('abc12345');
      vi.mocked(formRepository.findByShortUrl)
        .mockResolvedValueOnce(mockForm as any)
        .mockResolvedValueOnce(null);

      await createForm({
        id: 'form-123',
        title: 'New Form',
        shortUrl: '',
        isPublished: false,
        organizationId: 'org-123',
        createdById: 'user-123',
      });

      expect(generateShortUrl).toHaveBeenCalledTimes(2);
    });

    it('should use longer short URL after max attempts', async () => {
      // Mock first 8 attempts (length 8) to collide
      for (let i = 0; i < 8; i++) {
        vi.mocked(generateShortUrl).mockResolvedValueOnce('existing' + i);
        vi.mocked(formRepository.findByShortUrl).mockResolvedValueOnce(mockForm as any);
      }

      // 9th attempt uses length 12 and succeeds
      vi.mocked(generateShortUrl).mockResolvedValueOnce('longer12char');
      vi.mocked(formRepository.findByShortUrl).mockResolvedValueOnce(null);

      await createForm({
        id: 'form-123',
        title: 'New Form',
        shortUrl: '',
        isPublished: false,
        organizationId: 'org-123',
        createdById: 'user-123',
      });

      expect(generateShortUrl).toHaveBeenLastCalledWith(12);
      expect(generateShortUrl).toHaveBeenCalledTimes(9);
    });

    it('should create OWNER permission for form creator', async () => {
      await createForm({
        id: 'form-123',
        title: 'New Form',
        shortUrl: '',
        isPublished: false,
        organizationId: 'org-123',
        createdById: 'user-123',
      });

      expect(formRepository.createOwnerPermission).toHaveBeenCalledWith(
        expect.objectContaining({
          formId: 'form-123',
          userId: 'user-123',
          permission: 'OWNER',
          grantedById: 'user-123',
        })
      );
    });

    it('should initialize Hocuspocus document with default schema', async () => {
      await createForm({
        id: 'form-123',
        title: 'New Form',
        shortUrl: '',
        isPublished: false,
        organizationId: 'org-123',
        createdById: 'user-123',
      });

      expect(initializeHocuspocusDocument).toHaveBeenCalledWith(
        'form-123',
        expect.objectContaining({
          pages: [],
          isShuffleEnabled: false,
          layout: expect.objectContaining({
            theme: ThemeType.LIGHT,
            spacing: SpacingType.NORMAL,
            code: 'L1',
          }),
        })
      );
    });

    it('should initialize Hocuspocus with template schema if provided', async () => {
      const templateSchema = {
        pages: [{ id: 'page-1', title: 'Page 1', fields: [], order: 0 }],
        layout: {
          theme: ThemeType.DARK,
          textColor: '#ffffff',
          spacing: SpacingType.COMPACT,
          code: 'L2' as LayoutCode,
          content: '',
          thankYouContent: DEFAULT_THANK_YOU_CONTENT,
          customBackGroundColor: '#000000',
          customCTAButtonName: 'Send',
          backgroundImageKey: '',
          pageMode: PageModeType.MULTIPAGE,
        },
        isShuffleEnabled: true,
      };

      await createForm(
        {
          id: 'form-123',
          title: 'New Form',
          shortUrl: '',
          isPublished: false,
          organizationId: 'org-123',
          createdById: 'user-123',
        },
        templateSchema
      );

      expect(initializeHocuspocusDocument).toHaveBeenCalledWith('form-123', templateSchema);
    });

    it('keeps pageMode cards from a template schema in the stored form and the collaborative document', async () => {
      const cardsSchema = {
        pages: [{ id: 'page-1', title: 'Page 1', fields: [], order: 0 }],
        layout: {
          theme: ThemeType.LIGHT,
          textColor: '#000000',
          spacing: SpacingType.NORMAL,
          code: 'L1' as LayoutCode,
          content: '',
          thankYouContent: DEFAULT_THANK_YOU_CONTENT,
          customBackGroundColor: '#ffffff',
          customCTAButtonName: 'Start',
          backgroundImageKey: '',
          pageMode: PageModeType.CARDS,
        },
        isShuffleEnabled: false,
      };

      await createForm(
        {
          id: 'form-123',
          title: 'Cards Form',
          shortUrl: '',
          isPublished: false,
          organizationId: 'org-123',
          createdById: 'user-123',
        },
        cardsSchema
      );

      expect(formRepository.createForm).toHaveBeenCalledWith(
        expect.objectContaining({
          formSchema: expect.objectContaining({
            layout: expect.objectContaining({ pageMode: 'cards' }),
          }),
        })
      );
      expect(initializeHocuspocusDocument).toHaveBeenCalledWith(
        'form-123',
        expect.objectContaining({ layout: expect.objectContaining({ pageMode: 'cards' }) })
      );
    });

    it('should handle settings as string and parse JSON', async () => {
      const settingsString = '{"collectRespondentEmail":true}';

      await createForm({
        id: 'form-123',
        title: 'New Form',
        shortUrl: '',
        isPublished: false,
        organizationId: 'org-123',
        createdById: 'user-123',
        settings: settingsString as any,
      });

      expect(formRepository.createForm).toHaveBeenCalledWith(
        expect.objectContaining({
          settings: { collectRespondentEmail: true },
        })
      );
    });

    it('should handle invalid JSON in settings gracefully', async () => {
      const loggerWarn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
      const invalidJSON = '{invalid json}';

      await createForm({
        id: 'form-123',
        title: 'New Form',
        shortUrl: '',
        isPublished: false,
        organizationId: 'org-123',
        createdById: 'user-123',
        settings: invalidJSON as any,
      });

      expect(loggerWarn).toHaveBeenCalledWith(
        expect.stringContaining('Failed to parse form settings'),
        expect.any(Error)
      );
      loggerWarn.mockRestore();
    });

    it('should continue if Hocuspocus initialization fails', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      const loggerWarn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
      vi.mocked(initializeHocuspocusDocument).mockRejectedValue(new Error('Hocuspocus error'));

      const result = await createForm({
        id: 'form-123',
        title: 'New Form',
        shortUrl: '',
        isPublished: false,
        organizationId: 'org-123',
        createdById: 'user-123',
      });

      expect(result.id).toBe('form-123');
      expect(loggerError).toHaveBeenCalled();
      expect(loggerWarn).toHaveBeenCalledWith(
        expect.stringContaining('collaboration initialization failed')
      );
      loggerError.mockRestore();
      loggerWarn.mockRestore();
    });

    it('should throw if OWNER permission creation fails (P2-03 atomicity)', async () => {
      // P2-03: form creation and owner-permission grant are now atomic inside a
      // prisma.$transaction. If createOwnerPermission throws, the entire
      // transaction is rolled back and createForm propagates the error to the
      // caller rather than silently swallowing it. This prevents orphan forms
      // that have no owner permission row.
      vi.mocked(formRepository.createOwnerPermission).mockRejectedValue(
        new Error('Permission error')
      );

      await expect(createForm({
        id: 'form-123',
        title: 'New Form',
        shortUrl: '',
        isPublished: false,
        organizationId: 'org-123',
        createdById: 'user-123',
      })).rejects.toThrow('Permission error');
    });
  });

  describe('updateForm', () => {
    beforeEach(() => {
      vi.mocked(formRepository.findById).mockResolvedValue(mockForm as any);
      vi.mocked(formRepository.updateForm).mockResolvedValue(mockForm as any);
      vi.mocked(checkFormAccess).mockResolvedValue({
        hasAccess: true,
        permission: 'EDITOR' as any,
        form: mockFormWithAccess,
      });
    });

    it('should update form basic fields', async () => {
      const updates = {
        title: 'Updated Title',
        description: 'Updated Description',
      };

      await updateForm('form-123', updates);

      expect(formRepository.updateForm).toHaveBeenCalledWith('form-123', updates);
    });

    describe('OWNER-only settings (S02-02)', () => {
      const persisted = {
        accessControl: { enabled: true, requireSignIn: true },
        collectRespondentEmail: true,
      };

      beforeEach(() => {
        vi.mocked(formRepository.findById).mockResolvedValue({ ...mockForm, settings: persisted } as any);
      });

      it('keeps persisted OWNER-only keys when an EDITOR omits them', async () => {
        await updateForm('form-123', { settings: { saveProgress: { enabled: true } } } as any, 'user-123');

        const written = vi.mocked(formRepository.updateForm).mock.calls[0][1] as any;
        expect(written.settings.accessControl).toEqual(persisted.accessControl);
        expect(written.settings.collectRespondentEmail).toBe(true);
        expect(written.settings.saveProgress).toEqual({ enabled: true });
      });

      it('rejects an EDITOR who changes accessControl', async () => {
        await expect(
          updateForm('form-123', { settings: { accessControl: { enabled: false } } } as any, 'user-123')
        ).rejects.toThrow('owner permissions required');
        expect(formRepository.updateForm).not.toHaveBeenCalled();
      });

      it('rejects an EDITOR who changes collectRespondentEmail', async () => {
        await expect(
          updateForm('form-123', { settings: { collectRespondentEmail: false } } as any, 'user-123')
        ).rejects.toThrow('owner permissions required');
      });

      it('allows an OWNER to change accessControl', async () => {
        vi.mocked(checkFormAccess).mockResolvedValue({ hasAccess: true, permission: 'OWNER' as any, form: mockFormWithAccess });

        await updateForm('form-123', { settings: { accessControl: { enabled: false } } } as any, 'user-123');

        const written = vi.mocked(formRepository.updateForm).mock.calls[0][1] as any;
        expect(written.settings.accessControl).toEqual({ enabled: false });
      });
    });

    it('should throw error when form not found', async () => {
      vi.mocked(formRepository.findById).mockResolvedValue(null);

      await expect(updateForm('nonexistent', { title: 'New' })).rejects.toThrow('Form not found');
    });

    it('should validate EDITOR permissions for layout changes', async () => {
      const updates = { title: 'New Title', description: 'New Desc' };

      await updateForm('form-123', updates, 'user-123');

      expect(checkFormAccess).toHaveBeenCalledWith('user-123', 'form-123', 'EDITOR');
    });

    it('should validate OWNER permissions for publishing', async () => {
      vi.mocked(checkFormAccess).mockResolvedValue({ hasAccess: true, permission: 'OWNER' as any, form: mockFormWithAccess });

      await updateForm('form-123', { isPublished: true }, 'user-123');

      expect(checkFormAccess).toHaveBeenCalledWith('user-123', 'form-123', 'OWNER');
    });

    it('should throw error when user lacks permissions', async () => {
      vi.mocked(checkFormAccess).mockResolvedValue({ hasAccess: false, permission: 'NO_ACCESS' as any, form: mockFormWithAccess });

      await expect(updateForm('form-123', { title: 'New' }, 'user-123')).rejects.toThrow(
        'Access denied'
      );
    });

    it('should send notification when form is published', async () => {
      const unpublishedForm = { ...mockForm, isPublished: false };
      const publishedForm = { ...mockForm, isPublished: true };

      vi.mocked(formRepository.findById).mockResolvedValue(unpublishedForm as any);
      vi.mocked(formRepository.updateForm).mockResolvedValue(publishedForm as any);
      vi.mocked(checkFormAccess).mockResolvedValue({ hasAccess: true, permission: 'OWNER' as any, form: mockFormWithAccess });
      vi.mocked(sendFormPublishedNotification).mockResolvedValue(undefined);

      await updateForm('form-123', { isPublished: true }, 'user-123');

      expect(sendFormPublishedNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          formTitle: mockForm.title,
          formDescription: mockForm.description,
          ownerName: mockForm.createdBy.name,
        }),
        mockForm.createdBy.email
      );
    });

    it('should not send notification when form was already published', async () => {
      const publishedForm = { ...mockForm, isPublished: true };

      vi.mocked(formRepository.findById).mockResolvedValue(publishedForm as any);
      vi.mocked(formRepository.updateForm).mockResolvedValue(publishedForm as any);

      await updateForm('form-123', { title: 'New Title' });

      expect(sendFormPublishedNotification).not.toHaveBeenCalled();
    });

    it('should handle email notification failure gracefully', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      const unpublishedForm = { ...mockForm, isPublished: false };
      const publishedForm = { ...mockForm, isPublished: true };

      vi.mocked(formRepository.findById).mockResolvedValue(unpublishedForm as any);
      vi.mocked(formRepository.updateForm).mockResolvedValue(publishedForm as any);
      vi.mocked(checkFormAccess).mockResolvedValue({ hasAccess: true, permission: 'OWNER' as any, form: mockFormWithAccess });
      vi.mocked(sendFormPublishedNotification).mockRejectedValue(new Error('Email error'));

      const result = await updateForm('form-123', { isPublished: true }, 'user-123');

      expect(result).toBeDefined();
      expect(loggerError).toHaveBeenCalledWith(
        'Failed to send form published notification:',
        expect.any(Error)
      );
      loggerError.mockRestore();
    });

    it('should update settings field', async () => {
      const settings = { thankYou: { message: 'Thanks!' } };

      await updateForm('form-123', { settings });

      expect(formRepository.updateForm).toHaveBeenCalledWith(
        'form-123',
        expect.objectContaining({ settings })
      );
    });
  });

  describe('regenerateShortUrl', () => {
    beforeEach(() => {
      vi.mocked(generateShortUrl).mockResolvedValue('newurl123');
      vi.mocked(formRepository.findByShortUrl).mockResolvedValue(null);
      vi.mocked(formRepository.updateForm).mockResolvedValue(mockForm as any);
    });

    it('should regenerate short URL', async () => {
      const result = await regenerateShortUrl('form-123');

      expect(generateShortUrl).toHaveBeenCalledWith(8);
      expect(formRepository.updateForm).toHaveBeenCalledWith('form-123', {
        shortUrl: 'newurl123',
      });
      expect(result).toBeDefined();
    });

    it('should handle errors and rethrow', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(formRepository.updateForm).mockRejectedValue(new Error('Database error'));

      await expect(regenerateShortUrl('form-123')).rejects.toThrow('Database error');
      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });
  });

  describe('deleteForm', () => {
    beforeEach(() => {
      vi.mocked(formRepository.deleteForm).mockResolvedValue(mockForm as any);
      vi.mocked(checkFormAccess).mockResolvedValue({ hasAccess: true, permission: 'OWNER' as any, form: mockFormWithAccess });
    });

    it('should delete form', async () => {
      const result = await deleteForm('form-123');

      expect(formRepository.deleteForm).toHaveBeenCalledWith('form-123');
      expect(result).toBe(true);
    });

    it('should validate OWNER permissions when userId provided', async () => {
      await deleteForm('form-123', 'user-123');

      expect(checkFormAccess).toHaveBeenCalledWith('user-123', 'form-123', 'OWNER');
    });

    it('should return false when user lacks OWNER permissions', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(checkFormAccess).mockResolvedValue({ hasAccess: false, permission: 'NO_ACCESS' as any, form: mockFormWithAccess });

      const result = await deleteForm('form-123', 'user-123');

      expect(result).toBe(false);
      expect(loggerError).toHaveBeenCalledWith('Error deleting form:', expect.any(Error));
      loggerError.mockRestore();
    });

    it('should return false on error', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(formRepository.deleteForm).mockRejectedValue(new Error('Database error'));

      const result = await deleteForm('form-123');

      expect(result).toBe(false);
      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });
  });

  describe('duplicateForm', () => {
    const mockSchemaFromHocuspocus = {
      pages: [{ id: 'page-1', title: 'Page 1', fields: [], order: 0 }],
      layout: {
        theme: ThemeType.LIGHT,
        textColor: '#000000',
        spacing: SpacingType.NORMAL,
        code: 'L1' as LayoutCode,
        content: '',
        customBackGroundColor: '#ffffff',
        customCTAButtonName: 'Submit',
        backgroundImageKey: '',
        pageMode: PageModeType.MULTIPAGE,
      },
      isShuffleEnabled: false,
    };

    beforeEach(() => {
      vi.mocked(formRepository.findById).mockResolvedValue(mockForm as any);
      vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(mockSchemaFromHocuspocus as any);
      vi.mocked(generateId).mockReturnValue('new-form-id');
      vi.mocked(generateShortUrl).mockResolvedValue('newshort');
      vi.mocked(formRepository.findByShortUrl).mockResolvedValue(null);
      vi.mocked(formRepository.createForm).mockResolvedValue({
        ...mockForm,
        id: 'new-form-id',
        title: 'Test Form (Copy)',
      } as any);
      vi.mocked(formRepository.createOwnerPermission).mockResolvedValue({} as any);
      vi.mocked(initializeHocuspocusDocument).mockResolvedValue(undefined);
      vi.mocked(copyAutomationsToForm).mockResolvedValue(0);
      vi.mocked(copyPluginsToForm).mockResolvedValue(0);
      vi.mocked(copyPdfTemplatesToForm).mockResolvedValue(0);
    });

    it('should duplicate form with (Copy) suffix', async () => {
      const result = await duplicateForm('form-123', 'user-456');

      expect(formRepository.findById).toHaveBeenCalledWith('form-123');
      expect(generateId).toHaveBeenCalled();
      expect(formRepository.createForm).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'new-form-id',
          title: 'Test Form (Copy)',
          isPublished: false,
          createdById: 'user-456',
        })
      );
      expect(result.id).toBe('new-form-id');
    });

    it('should throw error when original form not found', async () => {
      vi.mocked(formRepository.findById).mockResolvedValue(null);

      await expect(duplicateForm('nonexistent', 'user-123')).rejects.toThrow('Form not found');
    });

    it('should copy form schema from Hocuspocus', async () => {
      await duplicateForm('form-123', 'user-456');

      expect(getFormSchemaFromHocuspocus).toHaveBeenCalledWith('form-123');
      expect(initializeHocuspocusDocument).toHaveBeenCalledWith(
        'new-form-id',
        expect.objectContaining({
          pages: mockSchemaFromHocuspocus.pages,
          isShuffleEnabled: false,
        })
      );
    });

    it('should copy background image if present', async () => {
      const schemaWithBg = {
        ...mockSchemaFromHocuspocus,
        layout: {
          ...mockSchemaFromHocuspocus.layout,
          backgroundImageKey: 'old-bg-key',
        },
      };

      vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(schemaWithBg as any);
      vi.mocked(copyFileForForm).mockResolvedValue({
        key: 'new-bg-key',
        originalName: 'background.jpg',
        url: 'https://cdn.example.com/new-bg-key',
        size: 12345,
        mimeType: 'image/jpeg',
      } as any);
      vi.mocked(formRepository.createFormAsset).mockResolvedValue({} as any);

      await duplicateForm('form-123', 'user-456');

      expect(copyFileForForm).toHaveBeenCalledWith('old-bg-key', 'new-form-id');
      expect(formRepository.createFormAsset).toHaveBeenCalledWith(
        expect.objectContaining({
          key: 'new-bg-key',
          type: 'FormBackground',
          formId: 'new-form-id',
        })
      );
    });

    it('should handle background image copy failure', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      const schemaWithBg = {
        ...mockSchemaFromHocuspocus,
        layout: {
          ...mockSchemaFromHocuspocus.layout,
          backgroundImageKey: 'old-bg-key',
        },
      };

      vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(schemaWithBg as any);
      vi.mocked(copyFileForForm).mockRejectedValue(new Error('Copy failed'));

      await duplicateForm('form-123', 'user-456');

      expect(loggerError).toHaveBeenCalledWith(
        expect.stringContaining('Failed to copy background image'),
        expect.any(Error)
      );
      expect(initializeHocuspocusDocument).toHaveBeenCalledWith(
        'new-form-id',
        expect.objectContaining({
          layout: expect.objectContaining({
            backgroundImageKey: '',
          }),
        })
      );
      loggerError.mockRestore();
    });

    it('should copy background video if present', async () => {
      const schemaWithVideo = {
        ...mockSchemaFromHocuspocus,
        layout: {
          ...mockSchemaFromHocuspocus.layout,
          backgroundVideoKey: 'old-video-key',
        },
      };

      vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(schemaWithVideo as any);
      vi.mocked(copyFileForForm).mockResolvedValue({
        key: 'new-video-key',
        originalName: 'background.mp4',
        url: 'https://cdn.example.com/new-video-key',
        size: 54321,
        mimeType: 'video/mp4',
      } as any);
      vi.mocked(formRepository.createFormAsset).mockResolvedValue({} as any);

      await duplicateForm('form-123', 'user-456');

      expect(copyFileForForm).toHaveBeenCalledWith('old-video-key', 'new-form-id');
      expect(formRepository.createFormAsset).toHaveBeenCalledWith(
        expect.objectContaining({
          key: 'new-video-key',
          type: 'FormBackground',
          formId: 'new-form-id',
          mimeType: 'video/mp4',
        })
      );
    });

    it('should handle background video copy failure', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      const schemaWithVideo = {
        ...mockSchemaFromHocuspocus,
        layout: {
          ...mockSchemaFromHocuspocus.layout,
          backgroundVideoKey: 'old-video-key',
        },
      };

      vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(schemaWithVideo as any);
      vi.mocked(copyFileForForm).mockRejectedValue(new Error('Copy failed'));

      await duplicateForm('form-123', 'user-456');

      expect(loggerError).toHaveBeenCalledWith(
        expect.stringContaining('Failed to copy background video'),
        expect.any(Error)
      );
      expect(initializeHocuspocusDocument).toHaveBeenCalledWith(
        'new-form-id',
        expect.objectContaining({
          layout: expect.objectContaining({
            backgroundVideoKey: '',
          }),
        })
      );
      loggerError.mockRestore();
    });

    it('falls back to the stored formSchema column when Hocuspocus has no live doc', async () => {
      const storedSchema = {
        pages: [{ id: 'stored-page', title: 'Stored', fields: [], order: 0 }],
        isShuffleEnabled: false,
      };
      vi.mocked(formRepository.findById).mockResolvedValue({
        ...mockForm,
        formSchema: storedSchema,
      } as any);
      vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(null);

      const result = await duplicateForm('form-123', 'user-456');

      expect(result).toBeDefined();
      expect(initializeHocuspocusDocument).toHaveBeenCalledWith(
        'new-form-id',
        expect.objectContaining({ pages: storedSchema.pages })
      );
    });

    it('falls back to the stored formSchema column when the Hocuspocus read throws', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      const storedSchema = {
        pages: [{ id: 'stored-page', title: 'Stored', fields: [], order: 0 }],
        isShuffleEnabled: false,
      };
      vi.mocked(formRepository.findById).mockResolvedValue({
        ...mockForm,
        formSchema: storedSchema,
      } as any);
      vi.mocked(getFormSchemaFromHocuspocus).mockRejectedValue(new Error('DB query timeout'));

      const result = await duplicateForm('form-123', 'user-456');

      expect(result).toBeDefined();
      expect(initializeHocuspocusDocument).toHaveBeenCalledWith(
        'new-form-id',
        expect.objectContaining({ pages: storedSchema.pages })
      );
      loggerError.mockRestore();
    });

    it('copies automations, plugins, and PDF templates onto the duplicate', async () => {
      await duplicateForm('form-123', 'user-456');

      expect(copyAutomationsToForm).toHaveBeenCalledWith('form-123', 'new-form-id', 'user-456');
      expect(copyPluginsToForm).toHaveBeenCalledWith('form-123', 'new-form-id');
      expect(copyPdfTemplatesToForm).toHaveBeenCalledWith('form-123', 'new-form-id', 'user-456');
    });

    it('still resolves and runs the other copiers when one rejects', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(copyPluginsToForm).mockRejectedValue(new Error('plugin copy blew up'));

      await expect(duplicateForm('form-123', 'user-456')).resolves.toBeDefined();
      // A plugin-copy failure must not stop the automation or PDF-template copiers.
      expect(copyAutomationsToForm).toHaveBeenCalledWith('form-123', 'new-form-id', 'user-456');
      expect(copyPdfTemplatesToForm).toHaveBeenCalledWith('form-123', 'new-form-id', 'user-456');
      loggerError.mockRestore();
    });

    it('should copy form settings', async () => {
      const formWithSettings = {
        ...mockForm,
        settings: { thankYou: { message: 'Thanks!' } },
      };

      vi.mocked(formRepository.findById).mockResolvedValue(formWithSettings as any);

      const result = await duplicateForm('form-123', 'user-456');

      expect(result.settings).toEqual(formWithSettings.settings);
    });

    it('should handle form without title', async () => {
      const formWithoutTitle = { ...mockForm, title: '' };
      vi.mocked(formRepository.findById).mockResolvedValue(formWithoutTitle as any);

      await duplicateForm('form-123', 'user-456');

      expect(formRepository.createForm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Untitled Form (Copy)',
        })
      );
    });
  });
});
