import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { formsResolvers } from '../forms.js';
import type { FormSchema } from '@dculus/types';
import { GraphQLError } from '#graphql-errors';
import * as formService from '../../../services/formService.js';
import * as templateService from '../../../services/templateService.js';
import * as formMetadataService from '../../../services/formMetadataService.js';
import * as betterAuthMiddleware from '../../../middleware/better-auth-middleware.js';
import * as formSharingResolvers from '../formSharing.js';
import * as fileUploadService from '../../../services/fileUploadService.js';
import * as hocuspocusService from '../../../services/hocuspocus.js';
import * as usageService from '../../../subscriptions/usageService.js';
import * as myResponseService from '../../../services/myResponseService.js';
import * as formSharingService from '../../../services/formSharingService.js';
import { prisma } from '../../../lib/prisma.js';
import { trackOrgEvent } from '../../../lib/productAnalyticsContext.js';
import { DEFAULT_QUIZ_SETTINGS } from '@dculus/types';

// Mock all dependencies
vi.mock('../../../services/formService.js');
vi.mock('../../../services/templateService.js');
vi.mock('../../../services/formMetadataService.js');
vi.mock('../../../middleware/better-auth-middleware.js');
vi.mock('../formSharing.js');
vi.mock('../../../services/formSharingService.js');
vi.mock('../../../services/fileUploadService.js');
vi.mock('../../../services/hocuspocus.js');
vi.mock('../../../subscriptions/usageService.js');
vi.mock('../../../services/myResponseService.js');
vi.mock('../../../lib/productAnalyticsContext.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/productAnalyticsContext.js')>()),
  trackOrgEvent: vi.fn(),
}));
vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    response: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
    formViewAnalytics: {
      count: vi.fn(),
    },
    formSubmissionAnalytics: {
      findMany: vi.fn(),
    },
    formFile: {
      create: vi.fn(),
    },
    // Backs formSubmissionAnalyticsRepository.getAverageCompletionTime (SQL-computed avg)
    $queryRaw: vi.fn(),
  },
  isLocalDatabase: vi.fn(() => true),
}));
vi.mock('../../../lib/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));
vi.mock('@dculus/utils', async () => {
  const actual = await vi.importActual<typeof import('@dculus/utils')>('@dculus/utils');
  return {
    ...actual,
    generateId: vi.fn(() => 'generated-form-id'),
  };
});

describe('Forms Resolvers', () => {
  const mockContext = {
    auth: {
      user: {
        id: 'user-123',
        email: 'test@example.com',
        name: 'Test User',
      },
      session: { id: 'session-123' },
      isAuthenticated: true,
    },
  };

  const respondentContext = mockContext as any;

  // The builder-only Form field guards memoise per request context, so each
  // call gets its own context object.
  const builderContext = () => ({ auth: mockContext.auth }) as any;
  const anonymousContext = () => ({ auth: { user: null, session: null, isAuthenticated: false } }) as any;

  const mockForm = {
    id: 'form-123',
    title: 'Test Form',
    description: 'Test Description',
    shortUrl: 'abc12345',
    isPublished: true,
    organizationId: 'org-123',
    createdById: 'user-123',
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-01'),
    settings: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(formSharingService.checkFormAccess).mockResolvedValue({
      hasAccess: true,
      permission: 'VIEWER' as any,
      form: mockForm as any,
    });
    // Default: no completion-time data (individual tests override as needed)
    vi.mocked(prisma.$queryRaw).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Query: form', () => {
    it('should return form when user has access', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: true,
        permission: 'VIEWER' as any,
        form: mockForm as any,
      });

      const result = await formsResolvers.Query.form(
        {},
        { id: 'form-123' },
        mockContext
      );

      expect(betterAuthMiddleware.requireAuth).toHaveBeenCalledWith(mockContext.auth);
      expect(formSharingResolvers.checkFormAccess).toHaveBeenCalledWith(
        'user-123',
        'form-123',
        formSharingResolvers.PermissionLevel.VIEWER
      );
      expect(result).toEqual(mockForm);
    });

    it('should throw error when user lacks access', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: false,
        permission: null as any,
        form: null as any,
      });

      await expect(
        formsResolvers.Query.form({}, { id: 'form-123' }, mockContext)
      ).rejects.toThrow(GraphQLError);
      await expect(
        formsResolvers.Query.form({}, { id: 'form-123' }, mockContext)
      ).rejects.toThrow('Access denied: You do not have permission to view this form');
    });
  });

  describe('Query: formByShortUrl', () => {
    it('should return published form when valid', async () => {
      vi.mocked(formService.getFormByShortUrl).mockResolvedValue(mockForm as any);
      vi.mocked(usageService.checkUsageExceeded).mockResolvedValue({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });

      const result = await formsResolvers.Query.formByShortUrl({}, { shortUrl: 'abc12345' }, respondentContext);

      expect(formService.getFormByShortUrl).toHaveBeenCalledWith('abc12345');
      expect(result).toEqual(mockForm);
    });

    it('should throw error when form not found', async () => {
      vi.mocked(formService.getFormByShortUrl).mockResolvedValue(null);

      await expect(
        formsResolvers.Query.formByShortUrl({}, { shortUrl: 'invalid' }, respondentContext)
      ).rejects.toThrow('Form not found');
    });

    it('should throw error when form not published', async () => {
      vi.mocked(formService.getFormByShortUrl).mockResolvedValue({
        ...mockForm,
        isPublished: false,
      } as any);

      await expect(
        formsResolvers.Query.formByShortUrl({}, { shortUrl: 'abc12345' }, respondentContext)
      ).rejects.toThrow('Form is not published');
    });

    it('should throw error when view limit exceeded', async () => {
      vi.mocked(formService.getFormByShortUrl).mockResolvedValue(mockForm as any);
      vi.mocked(usageService.checkUsageExceeded).mockResolvedValue({
        viewsExceeded: true,
        submissionsExceeded: false,
        emailsExceeded: false,
      });

      await expect(
        formsResolvers.Query.formByShortUrl({}, { shortUrl: 'abc12345' }, respondentContext)
      ).rejects.toThrow("Form view limit exceeded for this organization's subscription plan");
    });

    it('should throw error when max responses reached', async () => {
      const formWithLimits = {
        ...mockForm,
        settings: {
          submissionLimits: {
            maxResponses: { enabled: true, limit: 100 },
          },
        },
      };
      vi.mocked(formService.getFormByShortUrl).mockResolvedValue(formWithLimits as any);
      vi.mocked(usageService.checkUsageExceeded).mockResolvedValue({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });
      vi.mocked(prisma.response.count).mockResolvedValue(100);

      await expect(
        formsResolvers.Query.formByShortUrl({}, { shortUrl: 'abc12345' }, respondentContext)
      ).rejects.toThrow('Form has reached its maximum response limit');
    });

    it('should throw error when submission time window not yet started', async () => {
      const futureDate = new Date();
      futureDate.setUTCDate(futureDate.getUTCDate() + 2);
      const formWithTimeWindow = {
        ...mockForm,
        settings: {
          submissionLimits: {
            timeWindow: {
              enabled: true,
              startDate: futureDate.toISOString().split('T')[0],
            },
          },
        },
      };
      vi.mocked(formService.getFormByShortUrl).mockResolvedValue(formWithTimeWindow as any);
      vi.mocked(usageService.checkUsageExceeded).mockResolvedValue({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });

      await expect(
        formsResolvers.Query.formByShortUrl({}, { shortUrl: 'abc12345' }, respondentContext)
      ).rejects.toThrow('Form is not yet open for submissions');
    });

    it('should throw error when submission time window has ended', async () => {
      const pastDate = new Date();
      pastDate.setDate(pastDate.getDate() - 1);
      const formWithTimeWindow = {
        ...mockForm,
        settings: {
          submissionLimits: {
            timeWindow: {
              enabled: true,
              endDate: pastDate.toISOString().split('T')[0],
            },
          },
        },
      };
      vi.mocked(formService.getFormByShortUrl).mockResolvedValue(formWithTimeWindow as any);
      vi.mocked(usageService.checkUsageExceeded).mockResolvedValue({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });

      await expect(
        formsResolvers.Query.formByShortUrl({}, { shortUrl: 'abc12345' }, respondentContext)
      ).rejects.toThrow('Form submission period has ended');
    });

    it('should enforce time window start date-time with hour precision', async () => {
      const twoHoursFromNow = new Date();
      twoHoursFromNow.setHours(twoHoursFromNow.getHours() + 2);
      const formWithTimeWindow = {
        ...mockForm,
        settings: {
          submissionLimits: {
            timeWindow: {
              enabled: true,
              startDate: twoHoursFromNow.toISOString(),
            },
          },
        },
      };
      vi.mocked(formService.getFormByShortUrl).mockResolvedValue(formWithTimeWindow as any);
      vi.mocked(usageService.checkUsageExceeded).mockResolvedValue({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });

      await expect(
        formsResolvers.Query.formByShortUrl({}, { shortUrl: 'abc12345' }, respondentContext)
      ).rejects.toThrow('Form is not yet open for submissions');
    });

    it('should enforce time window end date-time with hour precision', async () => {
      const twoHoursAgo = new Date();
      twoHoursAgo.setHours(twoHoursAgo.getHours() - 2);
      const formWithTimeWindow = {
        ...mockForm,
        settings: {
          submissionLimits: {
            timeWindow: {
              enabled: true,
              endDate: twoHoursAgo.toISOString(),
            },
          },
        },
      };
      vi.mocked(formService.getFormByShortUrl).mockResolvedValue(formWithTimeWindow as any);
      vi.mocked(usageService.checkUsageExceeded).mockResolvedValue({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });

      await expect(
        formsResolvers.Query.formByShortUrl({}, { shortUrl: 'abc12345' }, respondentContext)
      ).rejects.toThrow('Form submission period has ended');
    });

    it('still opens a closed form for a respondent who already answered, flagged as closed', async () => {
      const closedForm = {
        ...mockForm,
        settings: {
          submissionLimits: {
            timeWindow: { enabled: true, endDate: new Date(Date.now() - 60_000).toISOString() },
          },
        },
      };
      vi.mocked(formService.getFormByShortUrl).mockResolvedValue(closedForm as any);
      vi.mocked(usageService.checkUsageExceeded).mockResolvedValue({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });
      vi.mocked(myResponseService.getMyResponse).mockResolvedValueOnce({
        id: 'response-1',
        data: {},
        submittedAt: '2026-10-01T10:00:00.000Z',
        canEdit: false,
      });

      const result = await formsResolvers.Query.formByShortUrl({}, { shortUrl: 'abc12345' }, respondentContext);

      expect(result).toEqual({ ...closedForm, closedReason: 'FORM_CLOSED' });
    });

    it('should allow viewing within a precise start/end date-time window', async () => {
      const oneHourAgo = new Date();
      oneHourAgo.setHours(oneHourAgo.getHours() - 1);
      const oneHourFromNow = new Date();
      oneHourFromNow.setHours(oneHourFromNow.getHours() + 1);
      const formWithTimeWindow = {
        ...mockForm,
        settings: {
          submissionLimits: {
            timeWindow: {
              enabled: true,
              startDate: oneHourAgo.toISOString(),
              endDate: oneHourFromNow.toISOString(),
            },
          },
        },
      };
      vi.mocked(formService.getFormByShortUrl).mockResolvedValue(formWithTimeWindow as any);
      vi.mocked(usageService.checkUsageExceeded).mockResolvedValue({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });

      const result = await formsResolvers.Query.formByShortUrl({}, { shortUrl: 'abc12345' }, respondentContext);

      expect(result).toEqual(formWithTimeWindow);
    });

    it('should throw BAD_USER_INPUT for a malformed time window start value', async () => {
      const formWithTimeWindow = {
        ...mockForm,
        settings: {
          submissionLimits: {
            timeWindow: {
              enabled: true,
              startDate: 'not-a-date',
            },
          },
        },
      };
      vi.mocked(formService.getFormByShortUrl).mockResolvedValue(formWithTimeWindow as any);
      vi.mocked(usageService.checkUsageExceeded).mockResolvedValue({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });

      await expect(
        formsResolvers.Query.formByShortUrl({}, { shortUrl: 'abc12345' }, respondentContext)
      ).rejects.toThrow('Form has an invalid start date configured');
    });

    it('should throw BAD_USER_INPUT for a malformed time window end value', async () => {
      const formWithTimeWindow = {
        ...mockForm,
        settings: {
          submissionLimits: {
            timeWindow: {
              enabled: true,
              endDate: 'not-a-date',
            },
          },
        },
      };
      vi.mocked(formService.getFormByShortUrl).mockResolvedValue(formWithTimeWindow as any);
      vi.mocked(usageService.checkUsageExceeded).mockResolvedValue({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });

      await expect(
        formsResolvers.Query.formByShortUrl({}, { shortUrl: 'abc12345' }, respondentContext)
      ).rejects.toThrow('Form has an invalid end date configured');
    });
  });

  describe('Form: metadata', () => {
    it('should return form metadata with background image URL', async () => {
      const mockMetadata = {
        pageCount: 3,
        fieldCount: 10,
        backgroundImageKey: 'test-key',
        backgroundVideoKey: null,
        backgroundDominantColor: null,
        lastUpdated: new Date('2024-01-01'),
      };
      vi.mocked(formMetadataService.getFormMetadata).mockResolvedValue(mockMetadata);
      vi.mocked(formMetadataService.constructBackgroundImageUrl).mockReturnValue('https://cdn.example.com/test-key');
      vi.mocked(formMetadataService.constructBackgroundVideoUrl).mockReturnValue(null);

      const result = await formsResolvers.Form.metadata({ id: 'form-123' }, {}, builderContext());

      expect(result).toEqual({
        pageCount: 3,
        fieldCount: 10,
        backgroundImageKey: 'test-key',
        backgroundImageUrl: 'https://cdn.example.com/test-key',
        backgroundVideoKey: null,
        backgroundVideoUrl: null,
        backgroundDominantColor: null,
        lastUpdated: mockMetadata.lastUpdated.toISOString(),
      });
    });

    it('should return form metadata with background video URL and dominant color', async () => {
      const mockMetadata = {
        pageCount: 1,
        fieldCount: 4,
        backgroundImageKey: null,
        backgroundVideoKey: 'test-video-key.mp4',
        backgroundDominantColor: '#d5bbc1',
        lastUpdated: new Date('2024-01-01'),
      };
      vi.mocked(formMetadataService.getFormMetadata).mockResolvedValue(mockMetadata);
      vi.mocked(formMetadataService.constructBackgroundImageUrl).mockReturnValue(null);
      vi.mocked(formMetadataService.constructBackgroundVideoUrl).mockReturnValue('https://cdn.example.com/test-video-key.mp4');

      const result = await formsResolvers.Form.metadata({ id: 'form-123' }, {}, builderContext());

      expect(formMetadataService.constructBackgroundVideoUrl).toHaveBeenCalledWith('test-video-key.mp4');
      expect(result).toEqual({
        pageCount: 1,
        fieldCount: 4,
        backgroundImageKey: null,
        backgroundImageUrl: null,
        backgroundVideoKey: 'test-video-key.mp4',
        backgroundVideoUrl: 'https://cdn.example.com/test-video-key.mp4',
        backgroundDominantColor: '#d5bbc1',
        lastUpdated: mockMetadata.lastUpdated.toISOString(),
      });
    });

    it('should return null when no metadata found', async () => {
      vi.mocked(formMetadataService.getFormMetadata).mockResolvedValue(null);

      const result = await formsResolvers.Form.metadata({ id: 'form-123' }, {}, builderContext());

      expect(result).toBeNull();
    });
  });

  describe('Form: formSchema', () => {
    it('should return form schema from hocuspocus', async () => {
      const mockSchema = { pages: [], layout: {} };
      vi.mocked(hocuspocusService.getFormSchemaFromHocuspocus).mockResolvedValue(mockSchema);

      const result = await formsResolvers.Form.formSchema({ id: 'form-123' }, {}, builderContext());

      expect(hocuspocusService.getFormSchemaFromHocuspocus).toHaveBeenCalledWith('form-123');
      expect(result).toEqual(mockSchema);
    });
  });

  describe('Form: formSchemaPublic', () => {
    const buildSchema = () => ({
      pages: [
        {
          id: 'page-1',
          title: 'Page 1',
          fields: [
            {
              id: 'field-1',
              type: 'radio_field',
              label: 'Q1',
              grading: {
                mode: 'exact',
                pointValue: 10,
                acceptedAnswers: ['Paris'],
              },
            },
            {
              id: 'field-2',
              type: 'text_input_field',
              label: 'Q2',
              // no grading on this field
            },
            {
              id: 'field-3',
              type: 'checkbox_field',
              label: 'Q3 (deleted)',
              deleted: true,
              grading: {
                mode: 'set',
                pointValue: 5,
                acceptedAnswers: ['a', 'b'],
              },
            },
          ],
        },
        {
          id: 'page-2',
          title: 'Page 2',
          fields: [
            {
              id: 'field-4',
              type: 'number_field',
              label: 'Q4',
              grading: {
                mode: 'numeric',
                pointValue: 7,
                acceptedAnswers: ['42'],
                numeric: { tolerance: 0.5 },
              },
            },
          ],
        },
      ],
      layout: { theme: 'light' },
    });

    it('filters out deleted fields', async () => {
      vi.mocked(hocuspocusService.getFormSchemaFromHocuspocus).mockResolvedValue(buildSchema());

      const result = await formsResolvers.Form.formSchemaPublic(mockForm, {}, mockContext);

      const fieldIds = result.pages.flatMap((p: any) => p.fields.map((f: any) => f.id));
      expect(fieldIds).toEqual(['field-1', 'field-2', 'field-4']);
    });

    it('strips grading from every field so the answer key never reaches the serialized payload', async () => {
      vi.mocked(hocuspocusService.getFormSchemaFromHocuspocus).mockResolvedValue(buildSchema());

      const result = await formsResolvers.Form.formSchemaPublic(mockForm, {}, mockContext);
      const serialized = JSON.stringify(result);

      expect(serialized).not.toContain('grading');
      expect(serialized).not.toContain('acceptedAnswers');
      expect(serialized).not.toContain('pointValue');

      // Sanity: the fields themselves (and non-grading data) survived the strip.
      expect(serialized).toContain('field-1');
      expect(serialized).toContain('field-4');
    });

    it('does not mutate the schema returned by getFormSchemaFromHocuspocus', async () => {
      const schema = buildSchema();
      vi.mocked(hocuspocusService.getFormSchemaFromHocuspocus).mockResolvedValue(schema);

      await formsResolvers.Form.formSchemaPublic(mockForm, {}, mockContext);
      // Call again on the SAME underlying object — if the first call mutated
      // it in place, grading would already be gone here.
      await formsResolvers.Form.formSchemaPublic(mockForm, {}, mockContext);

      expect(schema.pages[0].fields[0]).toHaveProperty('grading');
      expect((schema.pages[0].fields[0] as any).grading.acceptedAnswers).toEqual(['Paris']);
      expect(schema.pages[1].fields[0]).toHaveProperty('grading');
    });

    it('leaves the authenticated formSchema resolver untouched — grading still returned', async () => {
      const schema = buildSchema();
      vi.mocked(hocuspocusService.getFormSchemaFromHocuspocus).mockResolvedValue(schema);

      const result = await formsResolvers.Form.formSchema(mockForm, {}, builderContext());

      expect(JSON.stringify(result)).toContain('grading');
      expect(result.pages[0].fields[0].grading.acceptedAnswers).toEqual(['Paris']);
    });

    it('produces a byte-identical payload to before when a form has no grading anywhere', async () => {
      const noGradingSchema = {
        pages: [
          {
            id: 'page-1',
            title: 'Page 1',
            fields: [
              { id: 'field-1', type: 'text_input_field', label: 'Q1' },
              { id: 'field-2', type: 'text_input_field', label: 'Q2', deleted: true },
            ],
          },
        ],
        layout: { theme: 'light' },
      };
      vi.mocked(hocuspocusService.getFormSchemaFromHocuspocus).mockResolvedValue(noGradingSchema);

      const result = await formsResolvers.Form.formSchemaPublic(mockForm, {}, mockContext);

      // Same shape the pre-Story-04 resolver would have produced: only the
      // deleted-field filter applied, nothing else changed.
      expect(result).toEqual({
        pages: [
          {
            id: 'page-1',
            title: 'Page 1',
            fields: [{ id: 'field-1', type: 'text_input_field', label: 'Q1' }],
          },
        ],
        layout: { theme: 'light' },
      });
    });

    it('returns null when access control gates the form', async () => {
      const gatedForm = {
        ...mockForm,
        settings: JSON.stringify({ accessControl: { enabled: true, requireSignIn: true } }),
      };
      const unauthenticatedContext = { auth: { user: null, session: null, isAuthenticated: false } };

      const result = await formsResolvers.Form.formSchemaPublic(gatedForm, {}, unauthenticatedContext as any);

      expect(result).toBeNull();
      expect(hocuspocusService.getFormSchemaFromHocuspocus).not.toHaveBeenCalled();
    });
  });

  describe('Form: respondentEmail', () => {
    const unauth = { auth: { user: null, session: null, isAuthenticated: false } } as any;

    it('returns the caller\'s own session email for an accessControl form', () => {
      const form = { ...mockForm, settings: JSON.stringify({ accessControl: { enabled: true, requireSignIn: true } }) };
      expect(formsResolvers.Form.respondentEmail(form, {}, mockContext as any)).toBe('test@example.com');
    });

    it('returns the caller\'s own session email for a collectRespondentEmail form', () => {
      const form = { ...mockForm, settings: JSON.stringify({ collectRespondentEmail: true }) };
      expect(formsResolvers.Form.respondentEmail(form, {}, mockContext as any)).toBe('test@example.com');
    });

    it('still returns the email when the domain allowlist would reject this caller', () => {
      // So AccessDeniedScreen can name the account that needs switching.
      const form = {
        ...mockForm,
        settings: JSON.stringify({ accessControl: { enabled: true, requireSignIn: true, allowedDomains: ['other.com'] } }),
      };
      expect(formsResolvers.Form.respondentEmail(form, {}, mockContext as any)).toBe('test@example.com');
    });

    it('returns null for a form that does not capture respondent identity, even when signed in', () => {
      const form = { ...mockForm, settings: JSON.stringify({ collectRespondentEmail: false }) };
      expect(formsResolvers.Form.respondentEmail(form, {}, mockContext as any)).toBeNull();
    });

    it('returns null when the caller is not authenticated', () => {
      const form = { ...mockForm, settings: JSON.stringify({ accessControl: { enabled: true, requireSignIn: true } }) };
      expect(formsResolvers.Form.respondentEmail(form, {}, unauth)).toBeNull();
    });

    it('never reads anything the client supplied — only context.auth.user.email', () => {
      // Guards against a future refactor turning this into a lookup.
      const form = { ...mockForm, settings: JSON.stringify({ accessControl: { enabled: true, requireSignIn: true } }) };
      const ctx = { auth: { user: { id: 'u1', email: 'real@session.com' }, session: {}, isAuthenticated: true } } as any;
      expect(formsResolvers.Form.respondentEmail(form, { email: 'spoofed@evil.com' } as any, ctx)).toBe('real@session.com');
    });
  });

  describe('Form: signedInEmail and signedInImage', () => {
    const unauth = { auth: { user: null, session: null, isAuthenticated: false } } as any;
    const ctx = {
      auth: { user: { id: 'u1', email: 'a@b.com', image: 'https://img/a.png' }, session: {}, isAuthenticated: true },
    } as any;
    const open = { ...mockForm, isPublished: true, settings: JSON.stringify({}) };

    it('returns the caller\'s own account on a form that does not require sign-in', () => {
      expect(formsResolvers.Form.signedInEmail(open, {}, ctx)).toBe('a@b.com');
      expect(formsResolvers.Form.signedInImage(open, {}, ctx)).toBe('https://img/a.png');
    });

    it('is null for signed-out callers', () => {
      expect(formsResolvers.Form.signedInEmail(open, {}, unauth)).toBeNull();
      expect(formsResolvers.Form.signedInImage(open, {}, unauth)).toBeNull();
    });

    it('is null when the owner turned save progress off', () => {
      const form = { ...open, settings: JSON.stringify({ saveProgress: { enabled: false } }) };
      expect(formsResolvers.Form.signedInEmail(form, {}, ctx)).toBeNull();
    });

    it('is null for a caller the form\'s access rules would reject', () => {
      const form = {
        ...open,
        settings: JSON.stringify({ accessControl: { enabled: true, requireSignIn: true, allowedDomains: ['other.com'] } }),
      };
      expect(formsResolvers.Form.signedInEmail(form, {}, ctx)).toBeNull();
    });
  });

  describe('Form: respondentImage', () => {
    const form = { ...mockForm, settings: JSON.stringify({ collectRespondentEmail: true }) };

    it('returns the caller\'s own session image for an identity form', () => {
      const ctx = { auth: { user: { id: 'u1', email: 'a@b.com', image: 'https://img/a.png' }, session: {}, isAuthenticated: true } } as any;
      expect(formsResolvers.Form.respondentImage(form, {}, ctx)).toBe('https://img/a.png');
    });

    it('returns null when the session has no image', () => {
      expect(formsResolvers.Form.respondentImage(form, {}, mockContext as any)).toBeNull();
    });

    it('returns null for a form that does not capture respondent identity', () => {
      const openForm = { ...mockForm, settings: JSON.stringify({ collectRespondentEmail: false }) };
      const ctx = { auth: { user: { id: 'u1', email: 'a@b.com', image: 'https://img/a.png' }, session: {}, isAuthenticated: true } } as any;
      expect(formsResolvers.Form.respondentImage(openForm, {}, ctx)).toBeNull();
    });
  });

  describe('Form: settings', () => {
    it('should parse and return JSON settings', () => {
      const settings = { theme: 'dark', spacing: 'compact' };
      const result = formsResolvers.Form.settings({ settings: JSON.stringify(settings) });

      expect(result).toEqual(settings);
    });

    it('should return null when no settings', () => {
      const result = formsResolvers.Form.settings({ settings: null });

      expect(result).toBeNull();
    });
  });

  describe('Form: responseCount', () => {
    it('should return _count.responses directly when pre-fetched (no DB call)', async () => {
      const result = await formsResolvers.Form.responseCount({
        id: 'form-123',
        _count: { responses: 7 },
      }, {}, builderContext());

      expect(prisma.response.count).not.toHaveBeenCalled();
      expect(result).toBe(7);
    });

    it('should fall back to COUNT query with deletedAt filter when _count absent', async () => {
      vi.mocked(prisma.response.count).mockResolvedValue(42);

      const result = await formsResolvers.Form.responseCount({ id: 'form-123' }, {}, builderContext());

      expect(prisma.response.count).toHaveBeenCalledWith({
        where: { formId: 'form-123', deletedAt: null },
      });
      expect(result).toBe(42);
    });
  });

  describe('Form: dashboardStats', () => {
    it('should return dashboard statistics', async () => {
      vi.mocked(prisma.response.count)
        .mockResolvedValueOnce(5)   // today
        .mockResolvedValueOnce(20)  // this week
        .mockResolvedValueOnce(50)  // this month
        .mockResolvedValueOnce(100) // total
        .mockResolvedValueOnce(4)   // yesterday  → trendResponsesToday = (5-4)/4*100 = 25
        .mockResolvedValueOnce(16); // last week  → trendThisWeek = (20-16)/16*100 = 25

      // mockResolvedValue (no Once) returns 200 for all three formViewAnalytics.count calls:
      // totalViews=200, viewsThisWeek=200, viewsLastWeek=200
      // rateThisWeek=(20/200)*100=10, rateLastWeek=(16/200)*100=8 → trendResponseRate=2
      vi.mocked(prisma.formViewAnalytics.count).mockResolvedValue(200);

      // Average of [120, 180, 150] = 150, now computed in SQL
      vi.mocked(prisma.$queryRaw).mockResolvedValue([{ avg: 150 }] as any);

      const result = await formsResolvers.Form.dashboardStats({ id: 'form-123' }, {}, builderContext());

      expect(result).toEqual({
        averageCompletionTime: 150,
        responseRate: 50,
        responsesToday: 5,
        responsesThisWeek: 20,
        responsesThisMonth: 50,
        trendResponsesToday: 25,
        trendThisWeek: 25,
        trendResponseRate: 2,
      });
    });

    it('should handle null completion times', async () => {
      vi.mocked(prisma.response.count)
        .mockResolvedValueOnce(5)   // today
        .mockResolvedValueOnce(20)  // this week
        .mockResolvedValueOnce(50)  // this month
        .mockResolvedValueOnce(100) // total
        .mockResolvedValueOnce(4)   // yesterday
        .mockResolvedValueOnce(16); // last week

      vi.mocked(prisma.formViewAnalytics.count).mockResolvedValue(200);
      vi.mocked(prisma.formSubmissionAnalytics.findMany).mockResolvedValue([]);

      const result = await formsResolvers.Form.dashboardStats({ id: 'form-123' }, {}, builderContext());

      expect(result!.averageCompletionTime).toBeNull();
    });

    it('should return null trendResponsesToday when no responses yesterday', async () => {
      vi.mocked(prisma.response.count)
        .mockResolvedValueOnce(5)   // today
        .mockResolvedValueOnce(20)  // this week
        .mockResolvedValueOnce(50)  // this month
        .mockResolvedValueOnce(100) // total
        .mockResolvedValueOnce(0)   // yesterday → trendResponsesToday = null
        .mockResolvedValueOnce(16); // last week

      vi.mocked(prisma.formViewAnalytics.count).mockResolvedValue(200);
      vi.mocked(prisma.formSubmissionAnalytics.findMany).mockResolvedValue([]);

      const result = await formsResolvers.Form.dashboardStats({ id: 'form-123' }, {}, builderContext());

      expect(result!.trendResponsesToday).toBeNull();
      expect(result!.trendThisWeek).toBe(25);
    });

    it('should return null trendThisWeek when no responses last week', async () => {
      vi.mocked(prisma.response.count)
        .mockResolvedValueOnce(5)   // today
        .mockResolvedValueOnce(20)  // this week
        .mockResolvedValueOnce(50)  // this month
        .mockResolvedValueOnce(100) // total
        .mockResolvedValueOnce(4)   // yesterday
        .mockResolvedValueOnce(0);  // last week → trendThisWeek = null

      vi.mocked(prisma.formViewAnalytics.count).mockResolvedValue(200);
      vi.mocked(prisma.formSubmissionAnalytics.findMany).mockResolvedValue([]);

      const result = await formsResolvers.Form.dashboardStats({ id: 'form-123' }, {}, builderContext());

      expect(result!.trendThisWeek).toBeNull();
      expect(result!.trendResponsesToday).toBe(25);
    });

    it('should return null trendResponseRate when either week has fewer than 10 views', async () => {
      vi.mocked(prisma.response.count)
        .mockResolvedValueOnce(5)
        .mockResolvedValueOnce(20)
        .mockResolvedValueOnce(50)
        .mockResolvedValueOnce(100)
        .mockResolvedValueOnce(4)
        .mockResolvedValueOnce(16);

      vi.mocked(prisma.formViewAnalytics.count)
        .mockResolvedValueOnce(200) // totalViews
        .mockResolvedValueOnce(5)   // viewsThisWeek — below threshold
        .mockResolvedValueOnce(200); // viewsLastWeek

      vi.mocked(prisma.formSubmissionAnalytics.findMany).mockResolvedValue([]);

      const result = await formsResolvers.Form.dashboardStats({ id: 'form-123' }, {}, builderContext());

      expect(result!.trendResponseRate).toBeNull();
    });
  });

  describe('Form: builder-only field guards (anonymous / non-viewer callers)', () => {
    const noAccess = () =>
      vi.mocked(formSharingService.checkFormAccess).mockResolvedValue({
        hasAccess: false,
        permission: 'NO_ACCESS' as any,
        form: mockForm as any,
      });

    it('does not read the Y.js/DB schema nor the access table for anonymous callers (formSchema -> null)', async () => {
      const result = await formsResolvers.Form.formSchema(
        { id: 'form-123', formSchema: { pages: [{ fields: [{ grading: { acceptedAnswers: ['x'] } }] }] } },
        {},
        anonymousContext()
      );

      expect(result).toBeNull();
      expect(hocuspocusService.getFormSchemaFromHocuspocus).not.toHaveBeenCalled();
      expect(formSharingService.checkFormAccess).not.toHaveBeenCalled();
    });

    it('formSchema is null for a signed-in caller without VIEWER access', async () => {
      noAccess();
      const result = await formsResolvers.Form.formSchema({ id: 'form-123' }, {}, builderContext());
      expect(result).toBeNull();
      expect(hocuspocusService.getFormSchemaFromHocuspocus).not.toHaveBeenCalled();
    });

    it('requires VIEWER-level access when checking the caller', async () => {
      vi.mocked(hocuspocusService.getFormSchemaFromHocuspocus).mockResolvedValue({ pages: [] } as any);
      await formsResolvers.Form.formSchema({ id: 'form-123' }, {}, builderContext());
      expect(formSharingService.checkFormAccess).toHaveBeenCalledWith('user-123', 'form-123', 'VIEWER');
    });

    it('metadata and dashboardStats are null for anonymous callers without touching data services', async () => {
      expect(await formsResolvers.Form.metadata({ id: 'form-123' }, {}, anonymousContext())).toBeNull();
      expect(await formsResolvers.Form.dashboardStats({ id: 'form-123' }, {}, anonymousContext())).toBeNull();
      expect(formMetadataService.getFormMetadata).not.toHaveBeenCalled();
      expect(prisma.response.count).not.toHaveBeenCalled();
    });

    it('metadata and dashboardStats are null for a signed-in caller without access', async () => {
      noAccess();
      const ctx = builderContext();
      expect(await formsResolvers.Form.metadata({ id: 'form-123' }, {}, ctx)).toBeNull();
      expect(await formsResolvers.Form.dashboardStats({ id: 'form-123' }, {}, ctx)).toBeNull();
      expect(prisma.response.count).not.toHaveBeenCalled();
    });

    it('responseCount and createdBy are denied for anonymous callers', async () => {
      await expect(
        formsResolvers.Form.responseCount({ id: 'form-123', _count: { responses: 3 } }, {}, anonymousContext())
      ).rejects.toThrow('Access denied');
      await expect(
        formsResolvers.Form.createdBy(
          { id: 'form-123', createdBy: { id: 'u', email: 'owner@example.com' } },
          {},
          anonymousContext()
        )
      ).rejects.toThrow('Access denied');
    });

    it('responseCount and createdBy are denied for a signed-in caller without access', async () => {
      noAccess();
      const ctx = builderContext();
      await expect(
        formsResolvers.Form.responseCount({ id: 'form-123', _count: { responses: 3 } }, {}, ctx)
      ).rejects.toThrow('Access denied');
      await expect(
        formsResolvers.Form.createdBy({ id: 'form-123', createdBy: { id: 'u', email: 'o@example.com' } }, {}, ctx)
      ).rejects.toThrow('Access denied');
    });

    it('organization, sharingScope and defaultPermission are denied to anonymous and no-access callers', async () => {
      const parent = { id: 'form-123', organization: { id: 'o', name: 'Org' }, sharingScope: 'PRIVATE', defaultPermission: 'VIEWER' };
      for (const field of ['organization', 'sharingScope', 'defaultPermission'] as const) {
        await expect(formsResolvers.Form[field](parent, {}, anonymousContext())).rejects.toThrow('Access denied');
      }
      noAccess();
      for (const field of ['organization', 'sharingScope', 'defaultPermission'] as const) {
        await expect(formsResolvers.Form[field](parent, {}, builderContext())).rejects.toThrow('Access denied');
      }
    });

    it('organization, sharingScope and defaultPermission resolve for a caller with form access', async () => {
      const parent = { id: 'form-123', organization: { id: 'o', name: 'Org' }, sharingScope: 'PRIVATE', defaultPermission: 'VIEWER' };
      const ctx = builderContext();
      expect(await formsResolvers.Form.organization(parent, {}, ctx)).toBe(parent.organization);
      expect(await formsResolvers.Form.sharingScope(parent, {}, ctx)).toBe('PRIVATE');
      expect(await formsResolvers.Form.defaultPermission(parent, {}, ctx)).toBe('VIEWER');
    });

    it('createdBy resolves for a caller with form access', async () => {
      const creator = { id: 'u', name: 'Owner', email: 'owner@example.com' };
      const result = await formsResolvers.Form.createdBy({ id: 'form-123', createdBy: creator }, {}, builderContext());
      expect(result).toBe(creator);
    });

    it('memoises the access lookup per request context', async () => {
      vi.mocked(hocuspocusService.getFormSchemaFromHocuspocus).mockResolvedValue({ pages: [] } as any);
      const ctx = builderContext();
      await formsResolvers.Form.formSchema({ id: 'form-123' }, {}, ctx);
      await formsResolvers.Form.metadata({ id: 'form-123' }, {}, ctx);
      await formsResolvers.Form.createdBy({ id: 'form-123', createdBy: {} }, {}, ctx);
      expect(formSharingService.checkFormAccess).toHaveBeenCalledTimes(1);
    });

    it('public fields the viewer needs stay resolvable anonymously (formSchemaPublic, settings)', async () => {
      vi.mocked(hocuspocusService.getFormSchemaFromHocuspocus).mockResolvedValue({
        pages: [{ id: 'p', fields: [{ id: 'f', grading: { acceptedAnswers: ['a'] } }] }],
      } as any);
      const result = await formsResolvers.Form.formSchemaPublic(mockForm, {}, anonymousContext());
      expect(result.pages[0].fields[0]).not.toHaveProperty('grading');
      expect(formsResolvers.Form.settings({ ...mockForm, settings: { saveProgress: { enabled: true } } })).toEqual({
        saveProgress: { enabled: true },
      });
    });
  });

  describe('Mutation: createForm', () => {
    const mockTemplate = {
      id: 'template-123',
      title: 'Template',
      formSchema: {
        pages: [],
        layout: {
          theme: 'light',
          backgroundImageKey: '',
        },
      },
    };

    it('should create form from template', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);
      vi.mocked(templateService.getTemplateById).mockResolvedValue(mockTemplate as any);
      vi.mocked(formService.createForm).mockResolvedValue(mockForm as any);

      const input = {
        templateId: 'template-123',
        title: 'New Form',
        description: 'New Description',
        organizationId: 'org-123',
      };

      const result = await formsResolvers.Mutation.createForm({}, { input }, mockContext);

      expect(betterAuthMiddleware.requireOrganizationMembership).toHaveBeenCalledWith(
        mockContext.auth,
        'org-123'
      );
      expect(templateService.getTemplateById).toHaveBeenCalledWith('template-123');
      expect(formService.createForm).toHaveBeenCalled();
      expect(result).toEqual(mockForm);
    });

    it('should carry a card-mode template layout (pageMode cards) into the created form', async () => {
      const cardsTemplate = {
        ...mockTemplate,
        formSchema: {
          pages: [{ id: 'page-1', title: 'Page 1', fields: [], order: 1 }],
          layout: { theme: 'light', backgroundImageKey: '', pageMode: 'cards' },
        },
      };
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);
      vi.mocked(templateService.getTemplateById).mockResolvedValue(cardsTemplate as any);
      vi.mocked(formService.createForm).mockResolvedValue(mockForm as any);

      await formsResolvers.Mutation.createForm(
        {},
        { input: { templateId: 'template-123', title: 'Cards', organizationId: 'org-123' } },
        mockContext
      );

      const createdSchema = vi.mocked(formService.createForm).mock.calls[0][1] as FormSchema;
      expect(createdSchema.layout.pageMode).toBe('cards');
    });

    it('applies the wizard pageMode over the template layout, keeping the rest', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);
      vi.mocked(templateService.getTemplateById).mockResolvedValue({
        ...mockTemplate,
        formSchema: { pages: [], layout: { theme: 'light', code: 'L3', pageMode: 'multipage' } },
      } as any);
      vi.mocked(formService.createForm).mockResolvedValue(mockForm as any);

      await formsResolvers.Mutation.createForm(
        {},
        { input: { templateId: 'template-123', pageMode: 'cards', title: 'Cards', organizationId: 'org-123' } },
        mockContext
      );

      const createdSchema = vi.mocked(formService.createForm).mock.calls[0][1] as FormSchema;
      expect(createdSchema.layout).toMatchObject({ theme: 'light', code: 'L3', pageMode: 'cards' });
    });

    it('rejects an unknown pageMode, or pageMode without a template', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);
      await expect(
        formsResolvers.Mutation.createForm(
          {},
          { input: { templateId: 'template-123', pageMode: 'slides', title: 'X', organizationId: 'org-123' } },
          mockContext
        )
      ).rejects.toThrow('pageMode must be "multipage" or "cards"');
      await expect(
        formsResolvers.Mutation.createForm(
          {},
          { input: { formSchema: { pages: [], layout: {} }, pageMode: 'cards', title: 'X', organizationId: 'org-123' } },
          mockContext
        )
      ).rejects.toThrow('pageMode is only accepted with templateId');
    });

    it('should copy template background image', async () => {
      const templateWithBg = {
        ...mockTemplate,
        formSchema: {
          pages: [],
          layout: {
            theme: 'light',
            backgroundImageKey: 'template-bg-key',
          },
        },
      };
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);
      vi.mocked(templateService.getTemplateById).mockResolvedValue(templateWithBg as any);
      vi.mocked(fileUploadService.copyFileForForm).mockResolvedValue({
        key: 'new-bg-key',
        url: 'https://cdn.example.com/new-bg-key',
        originalName: 'background.jpg',
        size: 1024,
        mimeType: 'image/jpeg',
      } as any);
      vi.mocked(prisma.formFile.create).mockResolvedValue({} as any);
      vi.mocked(formService.createForm).mockResolvedValue(mockForm as any);

      const input = {
        templateId: 'template-123',
        title: 'New Form',
        organizationId: 'org-123',
      };

      await formsResolvers.Mutation.createForm({}, { input }, mockContext);

      expect(fileUploadService.copyFileForForm).toHaveBeenCalledWith(
        'template-bg-key',
        'generated-form-id'
      );
      expect(prisma.formFile.create).toHaveBeenCalled();
    });

    it('should handle FormFile creation error gracefully', async () => {
      const templateWithBg = {
        ...mockTemplate,
        formSchema: {
          pages: [],
          layout: {
            theme: 'light',
            backgroundImageKey: 'template-bg-key',
          },
        },
      };
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);
      vi.mocked(templateService.getTemplateById).mockResolvedValue(templateWithBg as any);
      vi.mocked(fileUploadService.copyFileForForm).mockResolvedValue({
        key: 'new-bg-key',
        url: 'https://cdn.example.com/new-bg-key',
        originalName: 'background.jpg',
        size: 1024,
        mimeType: 'image/jpeg',
      } as any);
      vi.mocked(prisma.formFile.create).mockRejectedValue(new Error('Database error'));
      vi.mocked(formService.createForm).mockResolvedValue(mockForm as any);

      const input = {
        templateId: 'template-123',
        title: 'New Form',
        organizationId: 'org-123',
      };

      // Should still create form even if FormFile creation fails
      const result = await formsResolvers.Mutation.createForm({}, { input }, mockContext);

      expect(result).toEqual(mockForm);
      expect(formService.createForm).toHaveBeenCalled();
    });

    it('should throw error when template not found', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);
      vi.mocked(templateService.getTemplateById).mockResolvedValue(null);

      const input = {
        templateId: 'invalid-template',
        title: 'New Form',
        organizationId: 'org-123',
      };

      await expect(
        formsResolvers.Mutation.createForm({}, { input }, mockContext)
      ).rejects.toThrow('Template not found');
    });

    it('should create form with formSchema directly', async () => {
      const mockFormSchema = {
        pages: [{
          id: 'page-1',
          title: 'Page 1',
          fields: []
        }],
        layout: {
          theme: 'light',
          backgroundImageKey: '',
        },
      };

      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);
      vi.mocked(formService.createForm).mockResolvedValue(mockForm as any);

      const input = {
        formSchema: mockFormSchema,
        title: 'New Form from Schema',
        description: 'Created directly from schema',
       organizationId: 'org-123',
      };

      const result = await formsResolvers.Mutation.createForm({}, { input }, mockContext);

      expect(betterAuthMiddleware.requireOrganizationMembership).toHaveBeenCalledWith(
        mockContext.auth,
        'org-123'
      );
      // Should NOT call getTemplateById when using formSchema
      expect(templateService.getTemplateById).not.toHaveBeenCalled();
      expect(formService.createForm).toHaveBeenCalled();
      expect(result).toEqual(mockForm);
    });

    it('should throw error when both templateId and formSchema provided', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);

      const input = {
        templateId: 'template-123',
        formSchema: { pages: [], layout: {} },
        title: 'New Form',
        organizationId: 'org-123',
      };

      await expect(
        formsResolvers.Mutation.createForm({}, { input }, mockContext)
      ).rejects.toThrow(GraphQLError);
      await expect(
        formsResolvers.Mutation.createForm({}, { input }, mockContext)
      ).rejects.toThrow('Cannot provide both templateId and formSchema');
    });

    it('should throw error when neither templateId nor formSchema provided', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);

      const input = {
        title: 'New Form',
        organizationId: 'org-123',
      };

      await expect(
        formsResolvers.Mutation.createForm({}, { input }, mockContext)
      ).rejects.toThrow(GraphQLError);
      await expect(
        formsResolvers.Mutation.createForm({}, { input }, mockContext)
      ).rejects.toThrow('Either templateId or formSchema must be provided');
    });

    it('should throw error when formSchema missing pages array', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);

      const input = {
        formSchema: {
          layout: { theme: 'light' },
          // Missing pages array
        },
        title: 'Invalid Form',
        organizationId: 'org-123',
      };

      await expect(
        formsResolvers.Mutation.createForm({}, { input }, mockContext)
      ).rejects.toThrow(GraphQLError);
      await expect(
        formsResolvers.Mutation.createForm({}, { input }, mockContext)
      ).rejects.toThrow('Invalid formSchema: pages array is required');
    });

    it('should throw error when formSchema missing layout object', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);

      const input = {
        formSchema: {
          pages: [],
          // Missing layout object
        },
        title: 'Invalid Form',
        organizationId: 'org-123',
      };

      await expect(
        formsResolvers.Mutation.createForm({}, { input }, mockContext)
      ).rejects.toThrow(GraphQLError);
      await expect(
        formsResolvers.Mutation.createForm({}, { input }, mockContext)
      ).rejects.toThrow('Invalid formSchema: layout object is required');
    });

    it('should create form with formSchema containing background image', async () => {
      const mockFormSchema = {
        pages: [],
        layout: {
          theme: 'light',
          backgroundImageKey: 'custom-bg-key',
        },
      };

      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);
      vi.mocked(fileUploadService.copyFileForForm).mockResolvedValue({
        key: 'new-bg-key',
        url: 'https://cdn.example.com/new-bg-key',
        originalName: 'background.jpg',
        size: 1024,
        mimeType: 'image/jpeg',
      } as any);
      vi.mocked(prisma.formFile.create).mockResolvedValue({} as any);
      vi.mocked(formService.createForm).mockResolvedValue(mockForm as any);

      const input = {
        formSchema: mockFormSchema,
        title: 'Form with Background',
        organizationId: 'org-123',
      };

      await formsResolvers.Mutation.createForm({}, { input }, mockContext);

      // Should handle background image copying like template flow
      expect(fileUploadService.copyFileForForm).toHaveBeenCalledWith(
        'custom-bg-key',
        'generated-form-id'
      );
      expect(prisma.formFile.create).toHaveBeenCalled();
    });

    // Story 17 / epic #289 D9 (#321): a deferred grade release is only ever
    // reachable through respondent identity, so the create path must reject
    // it up front rather than letting the builder save an unfulfillable quiz.
    describe('D9 guardrail: deferred grade release requires respondent identity', () => {
      const quizFormSchema = {
        pages: [],
        layout: { theme: 'light', backgroundImageKey: '' },
      };

      it('should reject gradeRelease "afterReview" with no accessControl and no collectRespondentEmail', async () => {
        vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);

        const input = {
          formSchema: quizFormSchema,
          title: 'Quiz Form',
          organizationId: 'org-123',
          settings: {
            quiz: { ...DEFAULT_QUIZ_SETTINGS, gradeRelease: 'afterReview' as const },
          },
        };

        await expect(
          formsResolvers.Mutation.createForm({}, { input }, mockContext)
        ).rejects.toThrow('Deferred grade release');
        expect(formService.createForm).not.toHaveBeenCalled();
      });

      it('should reject gradeRelease "scheduled" with no identity capture', async () => {
        vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);

        const input = {
          formSchema: quizFormSchema,
          title: 'Quiz Form',
          organizationId: 'org-123',
          settings: {
            quiz: {
              ...DEFAULT_QUIZ_SETTINGS,
              gradeRelease: 'scheduled' as const,
              releaseAt: '2026-01-01T00:00:00Z',
            },
          },
        };

        await expect(
          formsResolvers.Mutation.createForm({}, { input }, mockContext)
        ).rejects.toThrow('Deferred grade release');
      });

      it('should allow gradeRelease "afterReview" when accessControl.enabled is true', async () => {
        vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);
        vi.mocked(formService.createForm).mockResolvedValue(mockForm as any);

        const input = {
          formSchema: quizFormSchema,
          title: 'Quiz Form',
          organizationId: 'org-123',
          settings: {
            accessControl: { enabled: true, requireSignIn: true, allowedDomains: [] },
            quiz: { ...DEFAULT_QUIZ_SETTINGS, gradeRelease: 'afterReview' as const },
          },
        };

        await expect(
          formsResolvers.Mutation.createForm({}, { input }, mockContext)
        ).resolves.toBeDefined();
        expect(formService.createForm).toHaveBeenCalled();
      });

      it('should allow gradeRelease "afterReview" when collectRespondentEmail is true', async () => {
        vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);
        vi.mocked(formService.createForm).mockResolvedValue(mockForm as any);

        const input = {
          formSchema: quizFormSchema,
          title: 'Quiz Form',
          organizationId: 'org-123',
          settings: {
            collectRespondentEmail: true,
            quiz: { ...DEFAULT_QUIZ_SETTINGS, gradeRelease: 'afterReview' as const },
          },
        };

        await expect(
          formsResolvers.Mutation.createForm({}, { input }, mockContext)
        ).resolves.toBeDefined();
      });

      it('should not run this check on a non-quiz form (additive guarantee)', async () => {
        vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(undefined);
        vi.mocked(formService.createForm).mockResolvedValue(mockForm as any);

        const input = {
          formSchema: quizFormSchema,
          title: 'Plain Form',
          organizationId: 'org-123',
        };

        await expect(
          formsResolvers.Mutation.createForm({}, { input }, mockContext)
        ).resolves.toBeDefined();
      });
    });
  });

  describe('Mutation: updateForm', () => {
    it('should update form with editor permissions', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: true,
        permission: 'VIEWER' as any,
        form: mockForm as any,
      });
      vi.mocked(formService.updateForm).mockResolvedValue({ ...mockForm, title: 'Updated' } as any);

      const input = { title: 'Updated' };
      const result = await formsResolvers.Mutation.updateForm(
        {},
        { id: 'form-123', input },
        mockContext
      );

      expect(formSharingResolvers.checkFormAccess).toHaveBeenCalledWith(
        'user-123',
        'form-123',
        formSharingResolvers.PermissionLevel.EDITOR
      );
      expect(result?.title).toBe('Updated');
    });

    it('should require owner permissions for critical changes', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: true,
        permission: 'VIEWER' as any,
        form: mockForm as any,
      });
      vi.mocked(formService.updateForm).mockResolvedValue({ ...mockForm, isPublished: true } as any);

      const input = { isPublished: true };
      await formsResolvers.Mutation.updateForm({}, { id: 'form-123', input }, mockContext);

      expect(formSharingResolvers.checkFormAccess).toHaveBeenCalledWith(
        'user-123',
        'form-123',
        formSharingResolvers.PermissionLevel.OWNER
      );
    });

    it('should throw error when access denied', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: false,
        permission: null as any,
        form: null as any,
      });

      await expect(
        formsResolvers.Mutation.updateForm({}, { id: 'form-123', input: { title: 'New' } }, mockContext)
      ).rejects.toThrow(GraphQLError);
    });

    describe('OWNER-only settings cannot be erased by omitting keys (S02-02)', () => {
      const persistedSettings = {
        accessControl: { enabled: true, requireSignIn: true, allowedDomains: ['corp.com'] },
        collectRespondentEmail: true,
        saveProgress: { enabled: false },
      };
      const editorAccess = (permission: string) =>
        vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
          hasAccess: true,
          permission: permission as any,
          form: { ...mockForm, settings: persistedSettings } as any,
        });

      beforeEach(() => {
        vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
        vi.mocked(formService.updateForm).mockResolvedValue(mockForm as any);
      });

      it('keeps OWNER-only keys when an EDITOR omits them from settings', async () => {
        editorAccess('EDITOR');
        await expect(
          formsResolvers.Mutation.updateForm(
            {},
            { id: 'form-123', input: { settings: { saveProgress: { enabled: true } } } },
            mockContext
          )
        ).resolves.toBeDefined();
        // Omitted keys are unchanged: the merged payload keeps both OWNER-only keys.
        const written = vi.mocked(formService.updateForm).mock.calls[0][1] as any;
        expect(written.settings.accessControl).toEqual(persistedSettings.accessControl);
        expect(written.settings.collectRespondentEmail).toBe(true);
        expect(written.settings.saveProgress).toEqual({ enabled: true });
      });

      it('rejects an EDITOR who explicitly nulls accessControl', async () => {
        editorAccess('EDITOR');
        await expect(
          formsResolvers.Mutation.updateForm(
            {},
            { id: 'form-123', input: { settings: { accessControl: null } } },
            mockContext
          )
        ).rejects.toThrow('owner permissions required to change who can respond');
        expect(formService.updateForm).not.toHaveBeenCalled();
      });

      it('rejects an EDITOR who sends a partial accessControl dropping allowedDomains', async () => {
        editorAccess('EDITOR');
        await expect(
          formsResolvers.Mutation.updateForm(
            {},
            { id: 'form-123', input: { settings: { accessControl: { enabled: true, requireSignIn: true } } } },
            mockContext
          )
        ).rejects.toThrow('owner permissions required to change who can respond');
      });

      it('rejects an EDITOR who explicitly nulls collectRespondentEmail', async () => {
        editorAccess('EDITOR');
        await expect(
          formsResolvers.Mutation.updateForm(
            {},
            { id: 'form-123', input: { settings: { collectRespondentEmail: null } } },
            mockContext
          )
        ).rejects.toThrow('owner permissions required to change respondent email collection');
      });

      it('treats settings: null as unchanged instead of wiping persisted settings', async () => {
        editorAccess('EDITOR');
        await formsResolvers.Mutation.updateForm({}, { id: 'form-123', input: { title: 'T', settings: null } }, mockContext);
        const written = vi.mocked(formService.updateForm).mock.calls[0][1] as any;
        expect('settings' in written).toBe(false);
      });

      it('lets an OWNER change accessControl', async () => {
        editorAccess('OWNER');
        await formsResolvers.Mutation.updateForm(
          {},
          { id: 'form-123', input: { settings: { accessControl: { enabled: false, requireSignIn: false } } } },
          mockContext
        );
        const written = vi.mocked(formService.updateForm).mock.calls[0][1] as any;
        expect(written.settings.accessControl).toEqual({ enabled: false, requireSignIn: false });
        expect(written.settings.collectRespondentEmail).toBe(true);
      });

      it('lets an EDITOR resend the unchanged full settings object', async () => {
        editorAccess('EDITOR');
        await expect(
          formsResolvers.Mutation.updateForm(
            {},
            { id: 'form-123', input: { settings: { ...persistedSettings, saveProgress: { enabled: true } } } },
            mockContext
          )
        ).resolves.toBeDefined();
      });
    });

    it('should throw error when trying to change organizationId', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: true,
        permission: 'OWNER' as any,
        form: { ...mockForm, organizationId: 'org-123' } as any,
      });

      await expect(
        formsResolvers.Mutation.updateForm(
          {},
          { id: 'form-123', input: { organizationId: 'org-456' } },
          mockContext
        )
      ).rejects.toThrow('Cannot transfer form to different organization');
    });

    it('should throw error when trying to change createdById', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: true,
        permission: 'OWNER' as any,
        form: mockForm as any,
      });

      await expect(
        formsResolvers.Mutation.updateForm(
          {},
          { id: 'form-123', input: { createdById: 'different-user-id' } },
          mockContext
        )
      ).rejects.toThrow('Cannot change form ownership through update');
    });

    it('should reject an invalid responseCopy.mode value', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: true,
        permission: 'VIEWER' as any,
        form: mockForm as any,
      });

      await expect(
        formsResolvers.Mutation.updateForm(
          {},
          {
            id: 'form-123',
            input: { settings: { responseCopy: { enabled: true, mode: 'not-a-real-mode' } } },
          },
          mockContext
        )
      ).rejects.toThrow("responseCopy.mode must be 'always' or 'respondentChoice'");
    });

    it('should accept a valid responseCopy.mode value', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: true,
        permission: 'VIEWER' as any,
        form: mockForm as any,
      });
      vi.mocked(formService.updateForm).mockResolvedValue(mockForm as any);

      await expect(
        formsResolvers.Mutation.updateForm(
          {},
          {
            id: 'form-123',
            input: { settings: { responseCopy: { enabled: true, mode: 'respondentChoice' } } },
          },
          mockContext
        )
      ).resolves.toBeDefined();
    });

    // Story 17 / epic #289 D9 (#321): same guardrail on the update path,
    // which must also consider the FORM'S ALREADY-PERSISTED identity
    // settings when a save only touches `settings.quiz` (partial update).
    describe('D9 guardrail: deferred grade release requires respondent identity', () => {
      it('should reject gradeRelease "afterReview" when the form has no identity capture', async () => {
        vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
        vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
          hasAccess: true,
          permission: 'OWNER' as any,
          form: mockForm as any, // settings: null → no accessControl, no collectRespondentEmail
        });

        await expect(
          formsResolvers.Mutation.updateForm(
            {},
            {
              id: 'form-123',
              input: {
                settings: { quiz: { ...DEFAULT_QUIZ_SETTINGS, gradeRelease: 'afterReview' } },
              },
            },
            mockContext
          )
        ).rejects.toThrow('Deferred grade release');
        expect(formService.updateForm).not.toHaveBeenCalled();
      });

      it('should allow gradeRelease "afterReview" when this save also enables accessControl', async () => {
        vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
        vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
          hasAccess: true,
          permission: 'OWNER' as any,
          form: mockForm as any,
        });
        vi.mocked(formService.updateForm).mockResolvedValue(mockForm as any);

        await expect(
          formsResolvers.Mutation.updateForm(
            {},
            {
              id: 'form-123',
              input: {
                settings: {
                  accessControl: { enabled: true, allowedDomains: [] },
                  quiz: { ...DEFAULT_QUIZ_SETTINGS, gradeRelease: 'afterReview' },
                },
              },
            },
            mockContext
          )
        ).resolves.toBeDefined();
      });

      it('should allow gradeRelease "afterReview" when identity capture is already persisted and this save only touches quiz', async () => {
        vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
        const formWithIdentity = {
          ...mockForm,
          settings: { collectRespondentEmail: true },
        };
        vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
          hasAccess: true,
          permission: 'OWNER' as any,
          form: formWithIdentity as any,
        });
        vi.mocked(formService.updateForm).mockResolvedValue(formWithIdentity as any);

        await expect(
          formsResolvers.Mutation.updateForm(
            {},
            {
              id: 'form-123',
              input: {
                settings: { quiz: { ...DEFAULT_QUIZ_SETTINGS, gradeRelease: 'afterReview' } },
              },
            },
            mockContext
          )
        ).resolves.toBeDefined();
      });

      it('should reject when this save turns collectRespondentEmail off while gradeRelease afterReview is already persisted', async () => {
        vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
        const formWithQuiz = {
          ...mockForm,
          settings: {
            collectRespondentEmail: true,
            quiz: { ...DEFAULT_QUIZ_SETTINGS, gradeRelease: 'afterReview' },
          },
        };
        vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
          hasAccess: true,
          permission: 'OWNER' as any,
          form: formWithQuiz as any,
        });

        await expect(
          formsResolvers.Mutation.updateForm(
            {},
            {
              id: 'form-123',
              input: { settings: { collectRespondentEmail: false } },
            },
            mockContext
          )
        ).rejects.toThrow('Deferred grade release');
        expect(formService.updateForm).not.toHaveBeenCalled();
      });

      it('should not run this check on a non-quiz update (additive guarantee)', async () => {
        vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
        vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
          hasAccess: true,
          permission: 'OWNER' as any,
          form: mockForm as any,
        });
        vi.mocked(formService.updateForm).mockResolvedValue(mockForm as any);

        await expect(
          formsResolvers.Mutation.updateForm(
            {},
            { id: 'form-123', input: { title: 'Updated title' } },
            mockContext
          )
        ).resolves.toBeDefined();
      });
    });
  });

  describe('Mutation: deleteForm', () => {
    it('should delete form with owner permissions', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: true,
        permission: 'VIEWER' as any,
        form: mockForm as any,
      });
      vi.mocked(formService.deleteForm).mockResolvedValue(true);

      const result = await formsResolvers.Mutation.deleteForm(
        {},
        { id: 'form-123' },
        mockContext
      );

      expect(formSharingResolvers.checkFormAccess).toHaveBeenCalledWith(
        'user-123',
        'form-123',
        formSharingResolvers.PermissionLevel.OWNER
      );
      expect(result).toBe(true);
      expect(trackOrgEvent).toHaveBeenCalledWith(
        'form_deleted',
        mockForm.organizationId,
        expect.objectContaining({ properties: expect.objectContaining({ form_id: 'form-123' }) })
      );
    });

    it('does not track form_deleted when the deletion fails', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: true,
        permission: 'OWNER' as any,
        form: mockForm as any,
      });
      vi.mocked(formService.deleteForm).mockResolvedValue(false);

      const result = await formsResolvers.Mutation.deleteForm({}, { id: 'form-123' }, mockContext);

      expect(result).toBe(false);
      expect(trackOrgEvent).not.toHaveBeenCalledWith('form_deleted', expect.anything(), expect.anything());
    });

    it('should throw error when user is not owner', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: false,
        permission: null as any,
        form: null as any,
      });

      await expect(
        formsResolvers.Mutation.deleteForm({}, { id: 'form-123' }, mockContext)
      ).rejects.toThrow('Access denied: Only the form owner can delete this form');
    });
  });

  describe('Mutation: regenerateShortUrl', () => {
    it('should regenerate short URL with owner permissions', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: true,
        permission: 'VIEWER' as any,
        form: mockForm as any,
      });
      vi.mocked(formService.regenerateShortUrl).mockResolvedValue({
        ...mockForm,
        shortUrl: 'newUrl123',
      } as any);

      const result = await formsResolvers.Mutation.regenerateShortUrl(
        {},
        { id: 'form-123' },
        mockContext
      );

      expect(result?.shortUrl).toBe('newUrl123');
    });

    it('should throw error when user is not owner', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: false,
        permission: null as any,
        form: null as any,
      });

      await expect(
        formsResolvers.Mutation.regenerateShortUrl({}, { id: 'form-123' }, mockContext)
      ).rejects.toThrow(GraphQLError);
    });
  });

  describe('Mutation: duplicateForm', () => {
    it('should duplicate form with EDITOR permission (duplicate is a fresh PRIVATE draft)', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: true,
        permission: 'EDITOR' as any,
        form: mockForm as any,
      });
      vi.mocked(formService.duplicateForm).mockResolvedValue({
        ...mockForm,
        id: 'form-456',
        title: 'Test Form (Copy)',
      } as any);

      const result = await formsResolvers.Mutation.duplicateForm(
        {},
        { id: 'form-123' },
        mockContext
      );

      expect(result.id).toBe('form-456');
      expect(result.title).toBe('Test Form (Copy)');
      expect(formSharingResolvers.checkFormAccess).toHaveBeenCalledWith(
        mockContext.auth.user.id,
        'form-123',
        formSharingResolvers.PermissionLevel.EDITOR
      );
    });

    it('should throw error when access denied (a VIEWER cannot duplicate)', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(formSharingResolvers.checkFormAccess).mockResolvedValue({
        hasAccess: false,
        permission: null as any,
        form: null as any,
      });

      await expect(
        formsResolvers.Mutation.duplicateForm({}, { id: 'form-123' }, mockContext)
      ).rejects.toThrow('Access denied: You need EDITOR access to duplicate this form');
    });
  });
});
