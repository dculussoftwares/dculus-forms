import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  getAllResponses,
  getResponseById,
  getResponsesByFormId,
  getResponsesByOrganizationId,
  iterateResponsesByFormId,
  getAllResponsesByFormId,
  submitResponse,
  submitResponseWithLimitChecks,
  updateResponse,
  deleteResponse,
  findResponseBySubmissionKey,
} from '../responseService.js';
import { responseRepository, createResponseRepository } from '../../repositories/index.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';

import { applyResponseFilters } from '../responseFilterService.js';
import { purgeResponseSideDataSafely } from '../dataRetentionService.js';
import { ResponseEditTrackingService } from '../responseEditTrackingService.js';
import { emitResponseEdited } from '../../plugins/core/events.js';
import { regradeAfterEdit } from '../quiz/regradeService.js';

// Mock dependencies
vi.mock('../../repositories/index.js');
vi.mock('../responseFilterService.js');
vi.mock('../quiz/regradeService.js', () => ({ regradeAfterEdit: vi.fn().mockResolvedValue(null) }));
vi.mock('../dataRetentionService.js', () => ({ purgeResponseSideDataSafely: vi.fn().mockResolvedValue(undefined) }));
// Minimal mock Prisma transaction client used by updateResponse (P2-02) and
// submitResponseWithLimitChecks's Serializable limit-check transaction
const mockTxClient = {
  response: {
    update: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
  },
};

vi.mock('../../lib/prisma.js', () => ({
  prisma: {
    response: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
    $queryRawUnsafe: vi.fn(),
    // P2-02: updateResponse uses prisma.$transaction when edit context is provided
    $transaction: vi.fn((callback: (tx: any) => Promise<any>) => callback(mockTxClient)),
  },
}));
vi.mock('../responseEditTrackingService.js', () => ({
  ResponseEditTrackingService: {
    getResponseWithFormSchema: vi.fn(),
    recordEdit: vi.fn(),
  },
}));
vi.mock('../tagService.js', () => ({
  PREVIEW_TAG_NAME: '__preview__',
  batchLoadTagsForResponses: vi.fn().mockResolvedValue({}),
}));
vi.mock('../../plugins/core/events.js', () => ({
  emitResponseEdited: vi.fn(),
}));
vi.mock('../pdfGenerationJobService.js', () => ({
  regeneratePdfsForResponse: vi.fn().mockResolvedValue(undefined),
}));

describe('Response Service', () => {
  const mockResponse = {
    id: 'response-123',
    formId: 'form-123',
    data: { field1: 'value1', field2: 'value2' },
    metadata: { quizScore: 8 },
    submittedAt: new Date('2024-01-01'),
    form: {
      id: 'form-123',
      organizationId: 'org-123',
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // Transaction-scoped repository used inside updateResponse's prisma.$transaction (P2-02)
    // and submitResponseWithLimitChecks's Serializable transaction
    vi.mocked(createResponseRepository).mockReturnValue({
      update: mockTxClient.response.update,
      count: mockTxClient.response.count,
      create: mockTxClient.response.create,
    } as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getAllResponses', () => {
    it('should return all responses for an organization (capped at 10k)', async () => {
      const mockResponses = [mockResponse, { ...mockResponse, id: 'response-456' }];
      vi.mocked(responseRepository.findMany).mockResolvedValue(mockResponses as any);

      const result = await getAllResponses('org-123');

      expect(responseRepository.findMany).toHaveBeenCalledWith({
        where: { form: { organizationId: 'org-123' } },
        orderBy: { submittedAt: 'desc' },
        take: 10_000,
        include: { form: true },
      });
      expect(result).toHaveLength(2);
      expect(result[0].id).toBe('response-123');
    });

    it('should return all responses when no organizationId provided (capped at 10k)', async () => {
      vi.mocked(responseRepository.findMany).mockResolvedValue([mockResponse] as any);

      const result = await getAllResponses();

      expect(responseRepository.findMany).toHaveBeenCalledWith({
        where: {},
        orderBy: { submittedAt: 'desc' },
        take: 10_000,
        include: { form: true },
      });
      expect(result).toHaveLength(1);
    });

    it('should handle responses with null data', async () => {
      const responseWithNullData = { ...mockResponse, data: null };
      vi.mocked(responseRepository.findMany).mockResolvedValue([responseWithNullData] as any);

      const result = await getAllResponses();

      expect(result[0].data).toEqual({});
    });

    it('should handle responses with undefined metadata', async () => {
      const responseWithoutMetadata = { ...mockResponse, metadata: null };
      vi.mocked(responseRepository.findMany).mockResolvedValue([responseWithoutMetadata] as any);

      const result = await getAllResponses();

      expect(result[0].metadata).toBeUndefined();
    });
  });

  describe('getResponsesByOrganizationId', () => {
    it('should return paginated responses for an organization', async () => {
      vi.mocked(responseRepository.count).mockResolvedValueOnce(25);
      vi.mocked(responseRepository.findMany).mockResolvedValueOnce([mockResponse] as any);

      const result = await getResponsesByOrganizationId({
        organizationId: 'org-123',
        page: 1,
        limit: 10,
        sortBy: 'submittedAt',
        sortOrder: 'desc',
      });

      expect(responseRepository.count).toHaveBeenCalledWith({
        where: { form: { organizationId: 'org-123' }, deletedAt: null },
      });
      expect(responseRepository.findMany).toHaveBeenCalledWith({
        where: { form: { organizationId: 'org-123' }, deletedAt: null },
        orderBy: { submittedAt: 'desc' },
        skip: 0,
        take: 10,
      });
      expect(result.data).toHaveLength(1);
      expect(result.total).toBe(25);
      expect(result.page).toBe(1);
      expect(result.limit).toBe(10);
      expect(result.totalPages).toBe(3);
    });

    it('should scope to accessibleFormIds when provided', async () => {
      vi.mocked(responseRepository.count).mockResolvedValueOnce(1);
      vi.mocked(responseRepository.findMany).mockResolvedValueOnce([mockResponse] as any);

      const result = await getResponsesByOrganizationId({
        organizationId: 'org-123',
        accessibleFormIds: ['form-123'],
        page: 1,
        limit: 10,
      });

      expect(responseRepository.count).toHaveBeenCalledWith({
        where: {
          form: { organizationId: 'org-123' },
          deletedAt: null,
          formId: { in: ['form-123'] },
        },
      });
      expect(result.total).toBe(1);
    });

    it('should return empty result immediately if accessibleFormIds is empty', async () => {
      const result = await getResponsesByOrganizationId({
        organizationId: 'org-123',
        accessibleFormIds: [],
        page: 1,
        limit: 10,
      });

      expect(responseRepository.count).not.toHaveBeenCalled();
      expect(responseRepository.findMany).not.toHaveBeenCalled();
      expect(result.data).toEqual([]);
      expect(result.total).toBe(0);
      expect(result.totalPages).toBe(0);
    });

    it('should clamp limit and calculate skip properly', async () => {
      vi.mocked(responseRepository.count).mockResolvedValueOnce(150);
      vi.mocked(responseRepository.findMany).mockResolvedValueOnce([]);

      const result = await getResponsesByOrganizationId({
        organizationId: 'org-123',
        page: 2,
        limit: 500, // Should be capped at 100
      });

      expect(responseRepository.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 100, // (2 - 1) * 100
          take: 100,
        })
      );
      expect(result.limit).toBe(100);
      expect(result.totalPages).toBe(2);
    });
  });

  describe('iterateResponsesByFormId', () => {
    it('should yield responses in chunks until all pages are read', async () => {
      vi.mocked(responseRepository.count).mockResolvedValue(3);
      // Page 1 returns 2 responses, totalPages = 2
      vi.mocked(responseRepository.findMany)
        .mockResolvedValueOnce([mockResponse, { ...mockResponse, id: 'response-2' }] as any)
        .mockResolvedValueOnce([{ ...mockResponse, id: 'response-3' }] as any);

      const batches: any[][] = [];
      for await (const batch of iterateResponsesByFormId('form-123', { batchSize: 2 })) {
        batches.push(batch);
      }

      expect(batches).toHaveLength(2);
      expect(batches[0]).toHaveLength(2);
      expect(batches[1]).toHaveLength(1);
    });

    it('should stop iteration when page returns no data', async () => {
      vi.mocked(responseRepository.count).mockResolvedValueOnce(0);
      vi.mocked(responseRepository.findMany).mockResolvedValueOnce([]);

      const batches: any[][] = [];
      for await (const batch of iterateResponsesByFormId('form-empty')) {
        batches.push(batch);
      }

      expect(batches).toHaveLength(0);
    });
  });

  describe('getResponseById', () => {
    it('should return response by id', async () => {
      vi.mocked(responseRepository.findFirst).mockResolvedValue(mockResponse as any);

      const result = await getResponseById('response-123');

      expect(responseRepository.findFirst).toHaveBeenCalledWith({
        where: { id: 'response-123', deletedAt: null },
        include: { form: true },
      });
      expect(result?.id).toBe('response-123');
      expect(result?.data).toEqual(mockResponse.data);
    });

    it('should return null when response not found', async () => {
      vi.mocked(responseRepository.findFirst).mockResolvedValue(null);

      const result = await getResponseById('nonexistent');

      expect(result).toBeNull();
    });

    it('should handle errors and return null', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(responseRepository.findFirst).mockRejectedValue(new Error('Database error'));

      const result = await getResponseById('response-123');

      expect(result).toBeNull();
      expect(loggerError).toHaveBeenCalledWith('Error fetching response by ID:', expect.any(Error));
      loggerError.mockRestore();
    });
  });

  describe('getResponsesByFormId', () => {
    it('should return paginated responses with default parameters', async () => {
      const mockResponses = [mockResponse];
      vi.mocked(responseRepository.listByForm).mockResolvedValue(mockResponses as any);
      vi.mocked(responseRepository.count).mockResolvedValue(1);

      const result = await getResponsesByFormId('form-123');

      expect(result.data).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.page).toBe(1);
      expect(result.limit).toBe(10);
      expect(result.totalPages).toBe(1);
    });

    it('should handle pagination correctly', async () => {
      const mockResponses = Array.from({ length: 25 }, (_, i) => ({
        ...mockResponse,
        id: `response-${i}`,
      }));
      vi.mocked(responseRepository.listByForm).mockResolvedValue(mockResponses as any);
      vi.mocked(responseRepository.count).mockResolvedValue(25);

      const result = await getResponsesByFormId('form-123', 2, 10);

      expect(result.page).toBe(2);
      expect(result.limit).toBe(10);
      expect(result.total).toBe(25);
      expect(result.totalPages).toBe(3);
    });

    it('should enforce maximum limit of 100', async () => {
      vi.mocked(responseRepository.listByForm).mockResolvedValue([mockResponse] as any);
      vi.mocked(responseRepository.count).mockResolvedValue(1);

      const result = await getResponsesByFormId('form-123', 1, 200);

      expect(result.limit).toBe(100);
    });

    it('should enforce minimum page of 1', async () => {
      vi.mocked(responseRepository.listByForm).mockResolvedValue([mockResponse] as any);
      vi.mocked(responseRepository.count).mockResolvedValue(1);

      const result = await getResponsesByFormId('form-123', 0, 10);

      expect(result.page).toBe(1);
    });

    it('should apply filters when provided', async () => {
      const mockResponses = [mockResponse];

      // Mock repository calls for database-level filtering
      vi.mocked(responseRepository.countFilteredRaw).mockResolvedValueOnce(1);
      vi.mocked(responseRepository.findFilteredRaw).mockResolvedValueOnce(mockResponses as any);
      // Mock memory filtering fallback in case database filtering fails
      vi.mocked(applyResponseFilters).mockReturnValue(mockResponses as any);

      const filters = [{ fieldId: 'field1', operator: 'EQUALS' as const, value: 'value1' }];
      const result = await getResponsesByFormId('form-123', 1, 10, 'submittedAt', 'desc', filters);

      // Should use database-level filtering (or fallback to memory if it fails)
      expect(result.data).toHaveLength(1);
      expect(responseRepository.countFilteredRaw).toHaveBeenCalledWith(
        expect.stringContaining('"response"."deletedAt" IS NULL'),
        expect.any(Array),
        expect.anything()
      );
    });

    it('should sort by form field when sortBy starts with data.', async () => {
      const mockResponses = [
        { ...mockResponse, id: 'r1', data: { score: 10 } },
        { ...mockResponse, id: 'r2', data: { score: 5 } },
        { ...mockResponse, id: 'r3', data: { score: 15 } },
      ];
      vi.mocked(responseRepository.listByForm).mockResolvedValue(mockResponses as any);
      vi.mocked(applyResponseFilters).mockReturnValue(mockResponses as any);

      const result = await getResponsesByFormId('form-123', 1, 10, 'data.score', 'asc');

      // Sorting is done on string values, so "10" < "15" < "5" alphabetically
      expect(result.data[0].data.score).toBe(10);
      expect(result.data[2].data.score).toBe(5);
    });

    it('should use default sortBy when invalid field provided', async () => {
      vi.mocked(responseRepository.listByForm).mockResolvedValue([mockResponse] as any);
      vi.mocked(responseRepository.count).mockResolvedValue(1);

      const result = await getResponsesByFormId('form-123', 1, 10, 'invalid' as any, 'desc');

      // Should default to submittedAt when invalid field is provided
      expect(result.data).toBeDefined();
    });

    it('should use default sortOrder when invalid order provided', async () => {
      vi.mocked(responseRepository.listByForm).mockResolvedValue([mockResponse] as any);
      vi.mocked(responseRepository.count).mockResolvedValue(1);

      const result = await getResponsesByFormId('form-123', 1, 10, 'submittedAt', 'invalid' as any);

      // Should default to desc when invalid order is provided
      expect(result.data).toBeDefined();
    });
  });

  describe('getAllResponsesByFormId', () => {
    it('should return all responses for a form', async () => {
      const mockResponses = [mockResponse, { ...mockResponse, id: 'response-456' }];
      vi.mocked(responseRepository.listByForm).mockResolvedValue(mockResponses as any);

      const result = await getAllResponsesByFormId('form-123');

      expect(responseRepository.listByForm).toHaveBeenCalledWith('form-123');
      expect(result).toHaveLength(2);
    });

    it('should return empty array when no responses', async () => {
      vi.mocked(responseRepository.listByForm).mockResolvedValue([]);

      const result = await getAllResponsesByFormId('form-123');

      expect(result).toEqual([]);
    });
  });

  describe('submitResponse', () => {
    it('should create a new response', async () => {
      const newResponse = {
        formId: 'form-123',
        data: { field1: 'value1' },
      };
      vi.mocked(responseRepository.create).mockResolvedValue(mockResponse as any);

      const result = await submitResponse(newResponse);

      expect(responseRepository.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          formId: 'form-123',
          data: { field1: 'value1' },
        }),
      });
      expect(result.id).toBe('response-123');
    });

    it('should handle response with metadata', async () => {
      const newResponse = {
        formId: 'form-123',
        data: { field1: 'value1' },
        metadata: { quizScore: 10 },
      };
      vi.mocked(responseRepository.create).mockResolvedValue({
        ...mockResponse,
        metadata: { quizScore: 10 },
      } as any);

      const result = await submitResponse(newResponse);

      expect(result.metadata).toEqual({ quizScore: 10 });
    });

    it('should handle response without formId', async () => {
      const invalidResponse = {
        data: { field1: 'value1' },
      };
      vi.mocked(responseRepository.create).mockResolvedValue(mockResponse as any);

      // The service doesn't validate formId, it just passes it through
      const result = await submitResponse(invalidResponse);

      expect(result).toBeDefined();
    });
  });

  describe('submission keys', () => {
    const ATTEMPT = '00000000-0000-4000-8000-000000000001';

    it('persists the key with the new response', async () => {
      vi.mocked(responseRepository.create).mockResolvedValue(mockResponse as any);

      await submitResponse({ formId: 'form-123', data: {}, submissionKey: ATTEMPT } as any);

      expect(responseRepository.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ formId: 'form-123', submissionKey: ATTEMPT }),
      });
    });

    it('finds a stored response by key within its form only', async () => {
      vi.mocked(responseRepository.findFirst).mockResolvedValue({
        ...mockResponse,
        respondentUserId: 'user-1',
        respondentEmail: null,
      } as any);

      const found = await findResponseBySubmissionKey('form-123', ATTEMPT);

      expect(responseRepository.findFirst).toHaveBeenCalledWith({
        where: { formId: 'form-123', submissionKey: ATTEMPT },
      });
      expect(found).toMatchObject({ id: mockResponse.id, respondentUserId: 'user-1' });
    });

    it('returns null when no response holds the key', async () => {
      vi.mocked(responseRepository.findFirst).mockResolvedValue(null);

      expect(await findResponseBySubmissionKey('form-123', ATTEMPT)).toBeNull();
    });
  });

  describe('submitResponseWithLimitChecks', () => {
    const responseData = {
      id: 'response-123',
      formId: 'form-123',
      data: { field1: 'value1' },
      respondentUserId: null,
      respondentEmail: null,
    };

    it('rejects when the current count has already reached the limit', async () => {
      mockTxClient.response.count.mockResolvedValue(10);

      await expect(
        submitResponseWithLimitChecks(responseData, { maxResponses: 10 })
      ).rejects.toThrow('Form has reached its maximum response limit');

      expect(mockTxClient.response.create).not.toHaveBeenCalled();
    });

    it('inserts and returns the mapped FormResponse when under the limit', async () => {
      mockTxClient.response.count.mockResolvedValue(5);
      mockTxClient.response.create.mockResolvedValue({
        ...mockResponse,
        id: 'response-123',
        formId: 'form-123',
        data: { field1: 'value1' },
        metadata: null,
        respondentEmail: undefined,
        submittedAt: new Date('2024-01-01'),
      });

      const result = await submitResponseWithLimitChecks(responseData, { maxResponses: 10 });

      expect(mockTxClient.response.count).toHaveBeenCalledWith({
        where: { formId: 'form-123', deletedAt: null },
      });
      expect(mockTxClient.response.create).toHaveBeenCalledWith({
        data: {
          id: 'response-123',
          formId: 'form-123',
          data: { field1: 'value1' },
          respondentUserId: null,
          respondentEmail: null,
          submissionKey: null,
        },
      });
      expect(result).toMatchObject({
        id: 'response-123',
        formId: 'form-123',
        data: { field1: 'value1' },
      });
    });

    describe('one response per respondent', () => {
      const signedInData = { ...responseData, respondentUserId: 'user-1', respondentEmail: 'a@example.com' };

      it('rejects a respondent who already has a response', async () => {
        mockTxClient.response.count.mockResolvedValue(1);

        await expect(
          submitResponseWithLimitChecks(signedInData, { onePerRespondent: true })
        ).rejects.toMatchObject({ extensions: { code: 'ALREADY_RESPONDED' } });

        expect(mockTxClient.response.count).toHaveBeenCalledWith({
          where: expect.objectContaining({ formId: 'form-123', respondentUserId: 'user-1', deletedAt: null }),
        });
        expect(mockTxClient.response.create).not.toHaveBeenCalled();
      });

      it('ignores builder previews when counting earlier responses', async () => {
        mockTxClient.response.count.mockResolvedValue(0);
        mockTxClient.response.create.mockResolvedValue({ ...mockResponse, submittedAt: new Date() });

        await submitResponseWithLimitChecks(signedInData, { onePerRespondent: true });

        expect(mockTxClient.response.count).toHaveBeenCalledWith({
          where: expect.objectContaining({
            tagAssignments: { none: { tag: { name: '__preview__' } } },
          }),
        });
        expect(mockTxClient.response.create).toHaveBeenCalled();
      });

      it('re-runs the transaction when a concurrent submit aborts it', async () => {
        const writeConflict = new Error('TransactionWriteConflict', { cause: { kind: 'TransactionWriteConflict' } });
        vi.mocked(prisma.$transaction).mockRejectedValueOnce(writeConflict);
        mockTxClient.response.count.mockResolvedValue(1);

        await expect(
          submitResponseWithLimitChecks(signedInData, { onePerRespondent: true })
        ).rejects.toMatchObject({ extensions: { code: 'ALREADY_RESPONDED' } });
        expect(prisma.$transaction).toHaveBeenCalledTimes(2);
      });

      it('gives up after repeated conflicts', async () => {
        const writeConflict = new Error('TransactionWriteConflict', { cause: { kind: 'TransactionWriteConflict' } });
        vi.mocked(prisma.$transaction)
          .mockRejectedValueOnce(writeConflict)
          .mockRejectedValueOnce(writeConflict)
          .mockRejectedValueOnce(writeConflict);

        await expect(
          submitResponseWithLimitChecks(signedInData, { onePerRespondent: true })
        ).rejects.toBe(writeConflict);
        expect(prisma.$transaction).toHaveBeenCalledTimes(3);
      });

      it('runs both checks in the same transaction', async () => {
        mockTxClient.response.count.mockResolvedValueOnce(0).mockResolvedValueOnce(10);

        await expect(
          submitResponseWithLimitChecks(signedInData, { onePerRespondent: true, maxResponses: 10 })
        ).rejects.toThrow('Form has reached its maximum response limit');
        expect(mockTxClient.response.count).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe('updateResponse', () => {
    it('should update response data', async () => {
      const updatedData = { field1: 'updated' };
      const updatedResponse = { ...mockResponse, data: updatedData };
      vi.mocked(responseRepository.update).mockResolvedValue(updatedResponse as any);

      const result = await updateResponse('response-123', updatedData);

      expect(responseRepository.update).toHaveBeenCalledWith({
        where: { id: 'response-123' },
        data: { data: updatedData },
      });
      expect(result.data.field1).toBe('updated');
    });

    it('recomputes the quiz grade after an edit', async () => {
      const updatedData = { field1: 'updated' };
      vi.mocked(responseRepository.update).mockResolvedValue({ ...mockResponse, data: updatedData } as any);

      await updateResponse('response-123', updatedData);

      expect(regradeAfterEdit).toHaveBeenCalledWith('response-123');
    });

    it('should update response with metadata', async () => {
      const updatedData = { field1: 'updated' };
      const metadata = { quizScore: 9 };
      const updatedResponse = { ...mockResponse, data: updatedData, metadata };
      vi.mocked(responseRepository.update).mockResolvedValue(updatedResponse as any);

      const result = await updateResponse('response-123', updatedData);

      expect(result.data.field1).toBe('updated');
      expect(result.metadata).toEqual(metadata);
    });

    it('should handle errors during update', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(responseRepository.update).mockRejectedValue(new Error('Database error'));

      await expect(updateResponse('response-123', {})).rejects.toThrow();
      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });

    it('should record edit history when edit context is provided', async () => {
      const updatedData = { field1: 'new-value' };
      const updatedResponse = { ...mockResponse, data: updatedData };
      const formSchema = { pages: [] } as any;

      vi.mocked(ResponseEditTrackingService.getResponseWithFormSchema).mockResolvedValue({
        response: {
          id: 'response-123',
          formId: 'form-123',
          data: { field1: 'old-value' },
          metadata: {},
          respondentUserId: null,
          respondentEmail: null,
          submissionKey: null,
          submittedAt: new Date('2024-01-01'),
          updatedAt: new Date('2024-01-01'),
          deletedAt: null,
          form: {
            id: 'form-123',
            formSchema: {},
          },
        },
        formSchema,
      });

      // P2-02: updateResponse uses prisma.$transaction; the tx.response.update call
      // returns the updated response to the outer function
      mockTxClient.response.update.mockResolvedValue(updatedResponse as any);

      const editContext = {
        userId: 'user-1',
        ipAddress: '127.0.0.1',
        userAgent: 'vitest',
        editReason: 'Fix typo',
      };

      const result = await updateResponse('response-123', updatedData, editContext);

      expect(ResponseEditTrackingService.getResponseWithFormSchema).toHaveBeenCalledWith('response-123');
      // P2-02: recordEdit receives the transaction client as the 6th argument so
      // both the response update and the audit record are committed atomically.
      expect(ResponseEditTrackingService.recordEdit).toHaveBeenCalledWith(
        'response-123',
        { field1: 'old-value' },
        updatedData,
        formSchema,
        expect.objectContaining({
          userId: 'user-1',
          ipAddress: '127.0.0.1',
          userAgent: 'vitest',
          editType: 'MANUAL',
          editReason: 'Fix typo',
        }),
        expect.anything() // tx client passed for atomic commit
      );
      expect(result.data.field1).toBe('new-value');
    });

    it('emits response.edited (#201) when recordEdit detects real field changes', async () => {
      const updatedData = { field1: 'new-value' };
      const updatedResponse = { ...mockResponse, formId: 'form-123', data: updatedData };
      const formSchema = { pages: [] } as any;

      vi.mocked(ResponseEditTrackingService.getResponseWithFormSchema).mockResolvedValue({
        response: {
          id: 'response-123',
          formId: 'form-123',
          data: { field1: 'old-value' },
          metadata: {},
          respondentUserId: null,
          respondentEmail: null,
          submissionKey: null,
          submittedAt: new Date('2024-01-01'),
          updatedAt: new Date('2024-01-01'),
          deletedAt: null,
          form: { id: 'form-123', formSchema: {} },
        },
        formSchema,
      });
      vi.mocked(ResponseEditTrackingService.recordEdit).mockResolvedValue({
        id: 'edit-1',
        totalChanges: 1,
      });
      mockTxClient.response.update.mockResolvedValue(updatedResponse as any);

      const editContext = {
        userId: 'user-1',
        organizationId: 'org-123',
        editReason: 'Fix typo',
      };

      await updateResponse('response-123', updatedData, editContext);

      expect(emitResponseEdited).toHaveBeenCalledWith('form-123', 'org-123', {
        field1: 'new-value',
        responseId: 'response-123',
        editType: 'MANUAL',
        sourceRunId: undefined,
      });
    });

    it('skips emission and logs an error when organizationId is missing (never emits with an empty string)', async () => {
      const updatedData = { field1: 'new-value' };
      const updatedResponse = { ...mockResponse, formId: 'form-123', data: updatedData };
      const formSchema = { pages: [] } as any;
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});

      vi.mocked(ResponseEditTrackingService.getResponseWithFormSchema).mockResolvedValue({
        response: {
          id: 'response-123',
          formId: 'form-123',
          data: { field1: 'old-value' },
          metadata: {},
          respondentUserId: null,
          respondentEmail: null,
          submissionKey: null,
          submittedAt: new Date('2024-01-01'),
          updatedAt: new Date('2024-01-01'),
          deletedAt: null,
          form: { id: 'form-123', formSchema: {} },
        },
        formSchema,
      });
      vi.mocked(ResponseEditTrackingService.recordEdit).mockResolvedValue({
        id: 'edit-1',
        totalChanges: 1,
      });
      mockTxClient.response.update.mockResolvedValue(updatedResponse as any);

      await updateResponse('response-123', updatedData, { userId: 'user-1' });

      expect(emitResponseEdited).not.toHaveBeenCalled();
      expect(loggerError).toHaveBeenCalledWith(
        'Skipping response.edited emission: editContext.organizationId was not provided',
        expect.objectContaining({ responseId: 'response-123' })
      );
      loggerError.mockRestore();
    });

    it('does not emit response.edited when recordEdit detects no changes', async () => {
      const updatedData = { field1: 'same-value' };
      const updatedResponse = { ...mockResponse, formId: 'form-123', data: updatedData };
      const formSchema = { pages: [] } as any;

      vi.mocked(ResponseEditTrackingService.getResponseWithFormSchema).mockResolvedValue({
        response: {
          id: 'response-123',
          formId: 'form-123',
          data: { field1: 'same-value' },
          metadata: {},
          respondentUserId: null,
          respondentEmail: null,
          submissionKey: null,
          submittedAt: new Date('2024-01-01'),
          updatedAt: new Date('2024-01-01'),
          deletedAt: null,
          form: { id: 'form-123', formSchema: {} },
        },
        formSchema,
      });
      vi.mocked(ResponseEditTrackingService.recordEdit).mockResolvedValue(null);
      mockTxClient.response.update.mockResolvedValue(updatedResponse as any);

      await updateResponse('response-123', updatedData, { userId: 'user-1', organizationId: 'org-123' });

      expect(emitResponseEdited).not.toHaveBeenCalled();
    });

    it('propagates sourceRunId and a custom editType onto the emitted event (loop-guard plumbing, #201)', async () => {
      const updatedData = { field1: 'new-value' };
      const updatedResponse = { ...mockResponse, formId: 'form-123', data: updatedData };
      const formSchema = { pages: [] } as any;

      vi.mocked(ResponseEditTrackingService.getResponseWithFormSchema).mockResolvedValue({
        response: {
          id: 'response-123',
          formId: 'form-123',
          data: { field1: 'old-value' },
          metadata: {},
          respondentUserId: null,
          respondentEmail: null,
          submissionKey: null,
          submittedAt: new Date('2024-01-01'),
          updatedAt: new Date('2024-01-01'),
          deletedAt: null,
          form: { id: 'form-123', formSchema: {} },
        },
        formSchema,
      });
      vi.mocked(ResponseEditTrackingService.recordEdit).mockResolvedValue({
        id: 'edit-1',
        totalChanges: 1,
      });
      mockTxClient.response.update.mockResolvedValue(updatedResponse as any);

      await updateResponse('response-123', updatedData, {
        userId: 'system',
        organizationId: 'org-123',
        editType: 'SYSTEM',
        sourceRunId: 'run-1',
      });

      expect(ResponseEditTrackingService.recordEdit).toHaveBeenCalledWith(
        'response-123',
        { field1: 'old-value' },
        updatedData,
        formSchema,
        expect.objectContaining({ editType: 'SYSTEM' }),
        expect.anything()
      );
      expect(emitResponseEdited).toHaveBeenCalledWith(
        'form-123',
        'org-123',
        expect.objectContaining({ editType: 'SYSTEM', sourceRunId: 'run-1' })
      );
    });

    it('does not fail the update when emitting response.edited throws', async () => {
      const updatedData = { field1: 'new-value' };
      const updatedResponse = { ...mockResponse, formId: 'form-123', data: updatedData };
      const formSchema = { pages: [] } as any;
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});

      vi.mocked(ResponseEditTrackingService.getResponseWithFormSchema).mockResolvedValue({
        response: {
          id: 'response-123',
          formId: 'form-123',
          data: { field1: 'old-value' },
          metadata: {},
          respondentUserId: null,
          respondentEmail: null,
          submissionKey: null,
          submittedAt: new Date('2024-01-01'),
          updatedAt: new Date('2024-01-01'),
          deletedAt: null,
          form: { id: 'form-123', formSchema: {} },
        },
        formSchema,
      });
      vi.mocked(ResponseEditTrackingService.recordEdit).mockResolvedValue({
        id: 'edit-1',
        totalChanges: 1,
      });
      mockTxClient.response.update.mockResolvedValue(updatedResponse as any);
      vi.mocked(emitResponseEdited).mockImplementation(() => {
        throw new Error('emitter exploded');
      });

      const result = await updateResponse('response-123', updatedData, {
        userId: 'user-1',
        organizationId: 'org-123',
      });

      expect(result.data.field1).toBe('new-value');
      expect(loggerError).toHaveBeenCalledWith('Error emitting response.edited event:', expect.any(Error));
      loggerError.mockRestore();
    });

    it('should handle update without editContext (legacy mode)', async () => {
      const updatedData = { field1: 'updated-legacy' };
      const updatedResponse = { ...mockResponse, data: updatedData };

      vi.mocked(responseRepository.update).mockResolvedValue(updatedResponse as any);

      // Call without editContext - should use legacy mode
      const result = await updateResponse('response-123', updatedData);

      expect(responseRepository.update).toHaveBeenCalledWith({
        where: { id: 'response-123' },
        data: { data: updatedData },
      });
      expect(result.data.field1).toBe('updated-legacy');
    });
  });

  describe('deleteResponse', () => {
    it('should delete response', async () => {
      vi.mocked(responseRepository.update).mockResolvedValue(undefined as any);

      const result = await deleteResponse('response-123');

      expect(responseRepository.update).toHaveBeenCalledWith({
        where: { id: 'response-123' },
        data: expect.objectContaining({ deletedAt: expect.any(Date) }),
      });
      expect(purgeResponseSideDataSafely).toHaveBeenCalledWith(['response-123']);
      expect(result).toBe(true);
    });

    it('should return false on error', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(responseRepository.update).mockRejectedValue(new Error('Database error'));

      const result = await deleteResponse('response-123');

      expect(result).toBe(false);
      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });
  });
});
