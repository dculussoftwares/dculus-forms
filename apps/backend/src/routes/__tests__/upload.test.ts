import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import express, { Express } from 'express';
import { uploadRouter } from '../upload.js';
import { uploadFile } from '../../services/fileUploadService.js';
import { prisma } from '../../lib/prisma.js';
import { logger } from '../../lib/logger.js';
import { auth } from '../../lib/better-auth.js';
import { fromNodeHeaders } from 'better-auth/node';
import * as formSharing from '../../graphql/resolvers/formSharing.js';
import { countAllResponses } from '../../services/responseService.js';
import { issueBotPass } from '../../lib/botPass.js';

// Mock dependencies
vi.mock('../../services/fileUploadService.js');
// The transaction and its cleanup are covered in responseUploadSweep.test.ts; here a
// respondent upload's records come down to the form_file row the route asserts on.
vi.mock('../../services/responseUploadSweep.js', async () => {
  const { prisma } = await import('../../lib/prisma.js');
  return {
    recordResponseUpload: vi.fn(async (record: Record<string, unknown>) => {
      await prisma.formFile.create({ data: record } as any);
    }),
  };
});
vi.mock('../../lib/better-auth.js', () => ({
  auth: {
    api: {
      getSession: vi.fn(),
    },
  },
}));
vi.mock('better-auth/node', () => ({
  fromNodeHeaders: vi.fn((headers: any) => headers),
}));
vi.mock('../../lib/prisma.js', () => ({
  prisma: {
    formFile: {
      create: vi.fn(),
    },
    form: {
      findUnique: vi.fn(),
    },
    formPermission: {
      findUnique: vi.fn(),
    },
    member: {
      findFirst: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
  },
}));
vi.mock('../../lib/logger.js', () => ({
  logger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));
vi.mock('../../graphql/resolvers/formSharing.js', () => ({
  checkFormAccess: vi.fn(),
  PermissionLevel: {
    OWNER: 'OWNER',
    EDITOR: 'EDITOR',
    VIEWER: 'VIEWER',
    NO_ACCESS: 'NO_ACCESS',
  },
}));

vi.mock('../../services/responseService.js', () => ({
  countAllResponses: vi.fn(),
}));

const mockUser = { id: 'user-123', email: 'test@example.com', role: 'user' };
const mockForm = { id: 'form-123', createdById: 'user-123', organizationId: 'org-123' };

describe('Upload Routes', () => {
  let app: Express;

  beforeEach(() => {
    vi.clearAllMocks();
    // vi.restoreAllMocks() in afterEach clears the fromNodeHeaders vi.fn() implementation;
    // re-assert it here so session resolution works in every test.
    vi.mocked(fromNodeHeaders).mockImplementation((headers: any) => headers);
    app = express();
    app.use(express.json());
    app.use('/api/upload', uploadRouter);

    // Default: authenticated user who owns the form
    vi.mocked(auth.api.getSession).mockResolvedValue({ user: mockUser, session: { id: 'session-123' } } as any);
    vi.mocked(prisma.form.findUnique).mockResolvedValue(mockForm as any);
    vi.mocked(prisma.formPermission.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.member.findFirst).mockResolvedValue({ role: 'owner' } as any);
    // Default: checkFormAccess grants editor access for FormBackground uploads
    vi.mocked(formSharing.checkFormAccess).mockResolvedValue({ hasAccess: true, permission: 'EDITOR', form: mockForm } as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('POST /upload', () => {
    it('should upload file successfully without formId', async () => {
      const mockResult = {
        key: 'files/user-avatar/test-file.jpg',
        type: 'UserAvatar',
        url: 'https://cdn.example.com/test-file.jpg',
        originalName: 'test-file.jpg',
        size: 1024,
        mimeType: 'image/jpeg',
      };

      vi.mocked(uploadFile).mockResolvedValue(mockResult);

      const response = await request(app)
        .post('/api/upload/upload')
        .field('type', 'UserAvatar')
        .attach('file', Buffer.from('test file content'), 'test-file.jpg');

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockResult);
      expect(uploadFile).toHaveBeenCalledWith({
        file: expect.objectContaining({
          filename: 'test-file.jpg',
          mimetype: expect.stringContaining('image/'),
          encoding: 'binary',
        }),
        type: 'UserAvatar',
        ownerId: 'user-123',
      });
      expect(prisma.formFile.create).not.toHaveBeenCalled();
    });

    it('should upload file with formId and save to FormFile table', async () => {
      const mockResult = {
        key: 'files/form-background/test-bg.png',
        type: 'FormBackground',
        url: 'https://cdn.example.com/test-bg.png',
        originalName: 'test-bg.png',
        size: 2048,
        mimeType: 'image/png',
      };

      vi.mocked(uploadFile).mockResolvedValue(mockResult);
      vi.mocked(prisma.formFile.create).mockResolvedValue({
        id: 'file-123',
        key: mockResult.key,
        type: mockResult.type,
        formId: 'form-123',
        originalName: mockResult.originalName,
        url: mockResult.url,
        size: mockResult.size,
        mimeType: mockResult.mimeType,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const response = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormBackground')
        .field('formId', 'form-123')
        .attach('file', Buffer.from('test file content'), 'test-bg.png');

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockResult);
      expect(prisma.formFile.create).toHaveBeenCalledWith({
        data: {
          id: expect.any(String),
          key: mockResult.key,
          type: mockResult.type,
          formId: 'form-123',
          originalName: mockResult.originalName,
          url: mockResult.url,
          size: mockResult.size,
          mimeType: mockResult.mimeType,
        },
      });
    });

    it('should not save to FormFile if type is not FormBackground', async () => {
      const mockResult = {
        key: 'files/user-avatar/avatar.jpg',
        type: 'UserAvatar',
        url: 'https://cdn.example.com/avatar.jpg',
        originalName: 'avatar.jpg',
        size: 1024,
        mimeType: 'image/jpeg',
      };

      vi.mocked(uploadFile).mockResolvedValue(mockResult);

      const response = await request(app)
        .post('/api/upload/upload')
        .field('type', 'UserAvatar')
        .field('formId', 'form-123')
        .attach('file', Buffer.from('test file content'), 'avatar.jpg');

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockResult);
      expect(prisma.formFile.create).not.toHaveBeenCalled();
    });

    it('should return 400 if no file provided', async () => {
      const response = await request(app)
        .post('/api/upload/upload')
        .field('type', 'UserAvatar');

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: 'No file provided',
        code: 'BAD_USER_INPUT',
      });
      expect(uploadFile).not.toHaveBeenCalled();
    });

    it('returns 401 before 400 for an unauthenticated upload with no file', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null as any);
      const res = await request(app).post('/api/upload/upload').field('type', 'FormBackground').field('formId', 'form-123');
      expect(res.status).toBe(401);
      const noType = await request(app).post('/api/upload/upload');
      expect(noType.status).toBe(401);
      expect(uploadFile).not.toHaveBeenCalled();
    });

    it('returns 403 before 400 for a caller without access and no file', async () => {
      vi.mocked(formSharing.checkFormAccess).mockResolvedValue({ hasAccess: false } as any);
      const res = await request(app).post('/api/upload/upload').field('type', 'FormBackground').field('formId', 'form-123');
      expect(res.status).toBe(403);
    });

    it('should return 400 if type is missing', async () => {
      const response = await request(app)
        .post('/api/upload/upload')
        .attach('file', Buffer.from('test file content'), 'test.jpg');

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: 'File type is required',
        code: 'BAD_USER_INPUT',
      });
      expect(uploadFile).not.toHaveBeenCalled();
    });

    it('should handle file size limit exceeded (multer error)', async () => {
      // Just over the FormBackground cap (45MB) but within the Content-Length slack,
      // so the early check passes and multer's own LIMIT_FILE_SIZE rejects it.
      const largeBuffer = Buffer.alloc(45 * 1024 * 1024 + 1);

      const response = await request(app)
        .post('/api/upload/upload?type=FormBackground&formId=form-123')
        .attach('file', largeBuffer, 'large-file.jpg');

      expect(response.status).toBe(413);
      expect(response.body).toMatchObject({ code: 'FILE_TOO_LARGE', maxSize: '45MB' });
      expect(uploadFile).not.toHaveBeenCalled();
    });

    it('should handle upload service errors', async () => {
      vi.mocked(uploadFile).mockRejectedValue(new Error('S3 upload failed'));

      const response = await request(app)
        .post('/api/upload/upload')
        .field('type', 'UserAvatar')
        .attach('file', Buffer.from('test file content'), 'test.jpg');

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        error: 'Failed to upload file: S3 upload failed',
        code: 'UPLOAD_FAILED',
      });
      expect(logger.error).toHaveBeenCalledWith(
        'Error uploading file:',
        expect.any(Error)
      );
    });

    it('should map fileUploadService size-cap errors to 413 FILE_TOO_LARGE', async () => {
      vi.mocked(uploadFile).mockRejectedValue(
        new Error('File size 20971521 bytes exceeds maximum allowed size of 20971520 bytes')
      );

      const response = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormBackground')
        .field('formId', 'form-123')
        .attach('file', Buffer.from('test video content'), 'background.mp4');

      expect(response.status).toBe(413);
      expect(response.body).toEqual({
        error: 'File size 20971521 bytes exceeds maximum allowed size of 20971520 bytes',
        code: 'FILE_TOO_LARGE',
      });
    });

    it('should handle FormFile creation errors', async () => {
      const mockResult = {
        key: 'files/form-background/test.jpg',
        type: 'FormBackground',
        url: 'https://cdn.example.com/test.jpg',
        originalName: 'test.jpg',
        size: 1024,
        mimeType: 'image/jpeg',
      };

      vi.mocked(uploadFile).mockResolvedValue(mockResult);
      vi.mocked(prisma.formFile.create).mockRejectedValue(
        new Error('Database error')
      );

      const response = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormBackground')
        .field('formId', 'form-123')
        .attach('file', Buffer.from('test file content'), 'test.jpg');

      expect(response.status).toBe(500);
      // The database error is logged, never shown to the uploader.
      expect(response.body).toEqual({ error: 'Could not save the uploaded file. Please try again.', code: 'UPLOAD_FAILED' });
      expect(logger.error).toHaveBeenCalled();
    });

    it('should handle unknown errors gracefully', async () => {
      vi.mocked(uploadFile).mockRejectedValue('Unknown error string');

      const response = await request(app)
        .post('/api/upload/upload')
        .field('type', 'UserAvatar')
        .attach('file', Buffer.from('test file content'), 'test.jpg');

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        error: 'Failed to upload file: Unknown error',
        code: 'UPLOAD_FAILED',
      });
    });

    it('should create readable stream correctly from buffer', async () => {
      const mockResult = {
        key: 'files/user-avatar/test.jpg',
        type: 'UserAvatar',
        url: 'https://cdn.example.com/test.jpg',
        originalName: 'test.jpg',
        size: 1024,
        mimeType: 'image/jpeg',
      };

      vi.mocked(uploadFile).mockImplementation(async ({ file }) => {
        // Verify the stream can be read
        const stream = file.createReadStream();
        const chunks: Buffer[] = [];
        for await (const chunk of stream) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        expect(Buffer.concat(chunks).length).toBeGreaterThan(0);
        return mockResult;
      });

      const response = await request(app)
        .post('/api/upload/upload')
        .field('type', 'UserAvatar')
        .attach('file', Buffer.from('test file content'), 'test.jpg');

      expect(response.status).toBe(200);
    });

    it('should handle multiple file types correctly', async () => {
      const types = [
        'UserAvatar',
        'FormResponse',
      ];

      for (const type of types) {
        vi.clearAllMocks();
        vi.mocked(auth.api.getSession).mockResolvedValue({ user: mockUser, session: { id: 'session-123' } } as any);
        vi.mocked(prisma.form.findUnique).mockResolvedValue({ ...mockForm, isPublished: true } as any);
        vi.mocked(prisma.formPermission.findUnique).mockResolvedValue(null);
        vi.mocked(prisma.member.findFirst).mockResolvedValue({ role: 'owner' } as any);
        vi.mocked(prisma.formFile.create).mockResolvedValue({} as any);

        const mockResult = {
          key: `files/${type.toLowerCase()}/test.jpg`,
          type,
          url: `https://cdn.example.com/${type}/test.jpg`,
          originalName: 'test.jpg',
          size: 1024,
          mimeType: 'image/jpeg',
        };

        vi.mocked(uploadFile).mockResolvedValue(mockResult);

        const req = request(app)
          .post('/api/upload/upload')
          .field('type', type);

        // FormResponse requires formId
        if (type === 'FormResponse') {
          req.field('formId', 'form-123');
        }

        const response = await req.attach('file', Buffer.from('test'), 'test.jpg');

        expect(response.status).toBe(200);
        expect(response.body.type).toBe(type);
      }
    });

    it('records respondent uploads as FormFile rows so their name, size and type stay known', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: mockUser, session: { id: 'session-123' } } as any);
      vi.mocked(prisma.form.findUnique).mockResolvedValue({ ...mockForm, isPublished: true } as any);
      vi.mocked(prisma.formPermission.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.member.findFirst).mockResolvedValue({ role: 'owner' } as any);
      vi.mocked(prisma.formFile.create).mockResolvedValue({} as any);
      vi.mocked(uploadFile).mockResolvedValue({
        key: 'files/form-response/form-123/1700000000000-abc-cv.pdf',
        type: 'FormResponse',
        url: 'files/form-response/form-123/1700000000000-abc-cv.pdf',
        originalName: 'cv.pdf',
        size: 2048,
        mimeType: 'application/pdf',
      });

      const response = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormResponse')
        .field('formId', 'form-123')
        .attach('file', Buffer.from('test'), 'cv.pdf');

      expect(response.status).toBe(200);
      expect(prisma.formFile.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          formId: 'form-123',
          key: 'files/form-response/form-123/1700000000000-abc-cv.pdf',
          originalName: 'cv.pdf',
          size: 2048,
          mimeType: 'application/pdf',
        }),
      });
    });

    it('should preserve original filename in upload', async () => {
      const mockResult = {
        key: 'files/user-avatar/my-custom-image.png',
        type: 'UserAvatar',
        url: 'https://cdn.example.com/my-custom-image.png',
        originalName: 'my-custom-image.png',
        size: 1024,
        mimeType: 'image/png',
      };

      vi.mocked(uploadFile).mockResolvedValue(mockResult);

      const response = await request(app)
        .post('/api/upload/upload')
        .field('type', 'UserAvatar')
        .attach('file', Buffer.from('test'), 'my-custom-image.png');

      expect(response.status).toBe(200);
      expect(response.body.originalName).toBe('my-custom-image.png');
      expect(uploadFile).toHaveBeenCalledWith({
        file: expect.objectContaining({
          filename: 'my-custom-image.png',
        }),
        type: 'UserAvatar',
        ownerId: 'user-123',
      });
    });

    it('returns 401 for unauthenticated UserAvatar upload', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null as any);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'UserAvatar')
        .attach('file', Buffer.from('img'), 'avatar.png');
      expect(res.status).toBe(401);
    });
  });

  describe('FormTemplate auth', () => {
    it('returns 401 for unauthenticated FormTemplate upload', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null as any);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormTemplate')
        .attach('file', Buffer.from('tmpl'), 'tmpl.json');
      expect(res.status).toBe(401);
    });

    it('returns 403 for non-admin FormTemplate upload', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'u1', role: 'user' }, session: {} } as any);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormTemplate')
        .attach('file', Buffer.from('tmpl'), 'tmpl.json');
      expect(res.status).toBe(403);
    });
  });

  describe('FormTemplate fresh role check', () => {
    const adminSession = { user: { id: 'a1', role: 'admin' }, session: {} } as any;

    it('rejects a cached admin who was demoted in the database', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(adminSession);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({ role: 'user', banned: false } as any);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormTemplate')
        .attach('file', Buffer.from('tmpl'), 'tmpl.json');
      expect(res.status).toBe(403);
    });

    it('treats a banned or deleted admin as unauthenticated', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(adminSession);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null as any);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormTemplate')
        .attach('file', Buffer.from('tmpl'), 'tmpl.json');
      expect(res.status).toBe(401);
    });
  });

  describe('FormOptionImage auth', () => {
    it('returns 400 when formId missing', async () => {
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormOptionImage')
        .attach('file', Buffer.from('img'), 'a.png');
      expect(res.status).toBe(400);
    });

    it('returns 401 when unauthenticated', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null as any);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormOptionImage')
        .field('formId', 'form-1')
        .attach('file', Buffer.from('img'), 'a.png');
      expect(res.status).toBe(401);
    });

    it('returns 403 without editor access', async () => {
      vi.mocked(formSharing.checkFormAccess).mockResolvedValue({ hasAccess: false } as any);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormOptionImage')
        .field('formId', 'form-1')
        .attach('file', Buffer.from('img'), 'a.png');
      expect(res.status).toBe(403);
    });
  });

  describe('FormBackground auth', () => {
    it('returns 400 when formId missing for FormBackground', async () => {
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormBackground')
        .attach('file', Buffer.from('bg'), 'bg.png');
      expect(res.status).toBe(400);
    });

    it('returns 401 for unauthenticated FormBackground upload', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null as any);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormBackground')
        .field('formId', 'form-1')
        .attach('file', Buffer.from('bg'), 'bg.png');
      expect(res.status).toBe(401);
    });

    it('returns 403 when user has no editor access to FormBackground', async () => {
      vi.mocked(formSharing.checkFormAccess).mockResolvedValue({ hasAccess: false } as any);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormBackground')
        .field('formId', 'form-1')
        .attach('file', Buffer.from('bg'), 'bg.png');
      expect(res.status).toBe(403);
    });
  });

  describe('OrganizationLogo auth', () => {
    it('returns 400 when organizationId missing', async () => {
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'OrganizationLogo')
        .attach('file', Buffer.from('logo'), 'logo.png');
      expect(res.status).toBe(400);
    });

    it('returns 401 for unauthenticated OrganizationLogo upload', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null as any);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'OrganizationLogo')
        .field('organizationId', 'org-1')
        .attach('file', Buffer.from('logo'), 'logo.png');
      expect(res.status).toBe(401);
    });

    it('returns 403 when user is not org member', async () => {
      vi.mocked(prisma.member.findFirst).mockResolvedValue(null);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'OrganizationLogo')
        .field('organizationId', 'org-1')
        .attach('file', Buffer.from('logo'), 'logo.png');
      expect(res.status).toBe(403);
    });

    it('returns 403 when user is not org owner', async () => {
      vi.mocked(prisma.member.findFirst).mockResolvedValue({ role: 'member' } as any);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'OrganizationLogo')
        .field('organizationId', 'org-1')
        .attach('file', Buffer.from('logo'), 'logo.png');
      expect(res.status).toBe(403);
    });
  });

  describe('FormResponse auth', () => {
    it('returns 400 when formId missing for FormResponse', async () => {
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormResponse')
        .attach('file', Buffer.from('doc'), 'doc.pdf');
      expect(res.status).toBe(400);
    });

    it('returns 404 when form not found for FormResponse', async () => {
      vi.mocked(prisma.form.findUnique).mockResolvedValue(null);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormResponse')
        .field('formId', 'bad-form')
        .attach('file', Buffer.from('doc'), 'doc.pdf');
      expect(res.status).toBe(404);
    });

    describe('respondent gates (mirrors submitResponse)', () => {
      const publishedForm = (settings: unknown, extra: object = {}) =>
        ({
          id: 'f1',
          isPublished: true,
          createdById: 'other',
          organizationId: 'org-1',
          deletedAt: null,
          settings,
          ...extra,
        }) as any;
      const upload = () =>
        request(app)
          .post('/api/upload/upload')
          .field('type', 'FormResponse')
          .field('formId', 'f1')
          .attach('file', Buffer.from('doc'), 'doc.pdf');

      beforeEach(() => {
        vi.mocked(auth.api.getSession).mockResolvedValue(null as any);
        vi.mocked(prisma.formFile.create).mockResolvedValue({} as any);
        vi.mocked(uploadFile).mockResolvedValue({
          key: 'files/form-response/f1/x.pdf',
          type: 'FormResponse',
          url: '',
          originalName: 'doc.pdf',
          size: 3,
          mimeType: 'application/pdf',
        });
      });

      it('returns 404 for a soft-deleted form that is still published', async () => {
        vi.mocked(prisma.form.findUnique).mockResolvedValue(publishedForm(null, { deletedAt: new Date() }));
        expect((await upload()).status).toBe(404);
        expect(uploadFile).not.toHaveBeenCalled();
      });

      it('returns 401 when the form requires sign-in and the caller is anonymous', async () => {
        vi.mocked(prisma.form.findUnique).mockResolvedValue(
          publishedForm({ accessControl: { enabled: true, requireSignIn: true } })
        );
        const res = await upload();
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('SIGN_IN_REQUIRED');
      });

      it('returns 403 when the signed-in email domain is not allowed', async () => {
        vi.mocked(auth.api.getSession).mockResolvedValue({ user: mockUser, session: { id: 's' } } as any);
        vi.mocked(prisma.formPermission.findUnique).mockResolvedValue(null);
        vi.mocked(prisma.member.findFirst).mockResolvedValue(null);
        vi.mocked(prisma.form.findUnique).mockResolvedValue(
          publishedForm({ accessControl: { enabled: true, requireSignIn: true, allowedDomains: ['corp.com'] } })
        );
        const res = await upload();
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('EMAIL_DOMAIN_NOT_ALLOWED');
      });

      it('returns 403 outside the submission time window', async () => {
        vi.mocked(prisma.form.findUnique).mockResolvedValue(
          publishedForm({ submissionLimits: { timeWindow: { enabled: true, endDate: '2000-01-01T00:00:00.000Z' } } })
        );
        const res = await upload();
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('FORM_CLOSED');
      });

      it('returns 403 once the maximum number of responses is reached', async () => {
        vi.mocked(prisma.form.findUnique).mockResolvedValue(
          publishedForm({ submissionLimits: { maxResponses: { enabled: true, limit: 5 } } })
        );
        vi.mocked(countAllResponses).mockResolvedValue(5);
        const res = await upload();
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('MAX_RESPONSES_REACHED');
      });

      describe('bot protection', () => {
        const protectedForm = () => publishedForm({ botProtection: { enabled: true } });

        it('returns 403 BOT_CHECK_REQUIRED without a pass', async () => {
          vi.mocked(prisma.form.findUnique).mockResolvedValue(protectedForm());
          const res = await upload();
          expect(res.status).toBe(403);
          expect(res.body.code).toBe('BOT_CHECK_REQUIRED');
          expect(uploadFile).not.toHaveBeenCalled();
        });

        it('rejects a pass issued for another form', async () => {
          vi.mocked(prisma.form.findUnique).mockResolvedValue(protectedForm());
          const { pass } = issueBotPass('other-form');
          const res = await request(app)
            .post(`/api/upload/upload?type=FormResponse&formId=f1&botPass=${encodeURIComponent(pass)}`)
            .attach('file', Buffer.from('doc'), 'doc.pdf');
          expect(res.status).toBe(403);
          expect(res.body.code).toBe('BOT_CHECK_REQUIRED');
        });

        it('accepts a valid pass from the query string', async () => {
          vi.mocked(prisma.form.findUnique).mockResolvedValue(protectedForm());
          const { pass } = issueBotPass('f1');
          const res = await request(app)
            .post(`/api/upload/upload?type=FormResponse&formId=f1&botPass=${encodeURIComponent(pass)}`)
            .attach('file', Buffer.from('doc'), 'doc.pdf');
          expect(res.status).toBe(200);
        });

        it('does not ask for a pass when protection is off', async () => {
          vi.mocked(prisma.form.findUnique).mockResolvedValue(publishedForm({ botProtection: { enabled: false } }));
          expect((await upload()).status).toBe(200);
        });
      });

      it('accepts the upload when every gate passes', async () => {
        vi.mocked(prisma.form.findUnique).mockResolvedValue(
          publishedForm({ submissionLimits: { maxResponses: { enabled: true, limit: 5 } } })
        );
        vi.mocked(countAllResponses).mockResolvedValue(4);
        expect((await upload()).status).toBe(200);
      });
    });

    it('returns 403 for unauthenticated upload to unpublished form', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null as any);
      vi.mocked(prisma.form.findUnique).mockResolvedValue({ id: 'f1', isPublished: false, createdById: 'other', organizationId: 'org-1' } as any);
      const res = await request(app)
        .post('/api/upload/upload')
        .field('type', 'FormResponse')
        .field('formId', 'f1')
        .attach('file', Buffer.from('doc'), 'doc.pdf');
      expect(res.status).toBe(403);
    });
  });
  describe('preflight checks before buffering (S06-01)', () => {
    const MB = 1024 * 1024;
    const okResult = {
      key: 'k',
      type: 'UserAvatar',
      url: 'u',
      originalName: 'a.png',
      size: 1,
      mimeType: 'image/png',
    };

    it('accepts type from the query string', async () => {
      vi.mocked(uploadFile).mockResolvedValue(okResult);
      const res = await request(app)
        .post('/api/upload/upload?type=UserAvatar')
        .attach('file', Buffer.from('x'), 'a.png');
      expect(res.status).toBe(200);
      expect(uploadFile).toHaveBeenCalledWith(expect.objectContaining({ type: 'UserAvatar' }));
    });

    it('prefers query params over multipart fields and ignores body values when query has type', async () => {
      vi.mocked(uploadFile).mockResolvedValue({ ...okResult, type: 'FormBackground' });
      vi.mocked(prisma.formFile.create).mockResolvedValue({} as any);
      const res = await request(app)
        .post('/api/upload/upload?type=FormBackground&formId=form-123')
        .field('type', 'FormTemplate')
        .field('formId', 'other-form')
        .attach('file', Buffer.from('x'), 'a.png');
      expect(res.status).toBe(200);
      expect(formSharing.checkFormAccess).toHaveBeenCalledWith('user-123', 'form-123', 'EDITOR');
      expect(uploadFile).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'FormBackground', formId: 'form-123' })
      );
    });

    it('rejects unauthenticated callers before the body is parsed when type is in the query', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null as any);
      const res = await request(app)
        .post('/api/upload/upload?type=UserAvatar')
        .attach('file', Buffer.from('x'), 'a.png');
      expect(res.status).toBe(401);
      expect(uploadFile).not.toHaveBeenCalled();
    });

    it('rejects an unknown query type', async () => {
      const res = await request(app)
        .post('/api/upload/upload?type=Evil')
        .attach('file', Buffer.from('x'), 'a.png');
      expect(res.status).toBe(400);
    });

    it('rejects a Content-Length above the per-type cap without reading the body', async () => {
      const res = await request(app)
        .post('/api/upload/upload?type=UserAvatar')
        .set('Content-Type', 'multipart/form-data; boundary=x')
        .set('Content-Length', String(6 * MB))
        .send('')
        .ok(() => true);
      expect(res.status).toBe(413);
      expect(res.body).toMatchObject({ code: 'FILE_TOO_LARGE', maxSize: '5MB' });
      expect(uploadFile).not.toHaveBeenCalled();
    });

    it('applies a lower size ceiling to anonymous callers', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null as any);
      vi.mocked(prisma.form.findUnique).mockResolvedValue({
        id: 'f1',
        isPublished: true,
        createdById: 'other',
        organizationId: 'org-1',
      } as any);
      const res = await request(app)
        .post('/api/upload/upload?type=FormResponse&formId=f1')
        .set('Content-Type', 'multipart/form-data; boundary=x')
        .set('Content-Length', String(30 * MB))
        .send('')
        .ok(() => true);
      expect(res.status).toBe(413);
      expect(res.body.maxSize).toBe('25MB');
    });

    it('caps concurrent anonymous uploads', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null as any);
      vi.mocked(prisma.form.findUnique).mockResolvedValue({
        id: 'f1',
        isPublished: true,
        createdById: 'other',
        organizationId: 'org-1',
      } as any);
      let release!: () => void;
      const gate = new Promise<void>(resolve => {
        release = resolve;
      });
      vi.mocked(uploadFile).mockImplementation(async () => {
        await gate;
        return { ...okResult, type: 'FormResponse' };
      });
      vi.mocked(prisma.formFile.create).mockResolvedValue({} as any);

      const send = () =>
        request(app)
          .post('/api/upload/upload?type=FormResponse&formId=f1')
          .attach('file', Buffer.from('x'), 'doc.pdf')
          .then(r => r);

      const inFlight = Array.from({ length: 4 }, send);
      await vi.waitFor(() => expect(uploadFile).toHaveBeenCalledTimes(4));

      const overflow = await send();
      expect(overflow.status).toBe(503);
      expect(overflow.body.code).toBe('UPLOAD_BUSY');

      release();
      const done = await Promise.all(inFlight);
      expect(done.every(r => r.status === 200)).toBe(true);

      // Slots are released once requests finish
      const after = await send();
      expect(after.status).toBe(200);
    });
  });
});
