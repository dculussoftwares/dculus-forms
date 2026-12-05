import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  create: vi.fn(),
  delete: vi.fn(),
  formFileDeleteMany: vi.fn(),
  queryRaw: vi.fn(),
  transaction: vi.fn(),
  formFileCreate: vi.fn(),
  deleteFile: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => ({
  prisma: {
    pendingResponseUpload: { findMany: mocks.findMany, create: mocks.create, delete: mocks.delete },
    formFile: { deleteMany: mocks.formFileDeleteMany, create: mocks.formFileCreate },
    $queryRaw: mocks.queryRaw,
    $transaction: mocks.transaction,
  },
}));
vi.mock('../fileUploadService.js', () => ({ deleteFile: mocks.deleteFile }));
vi.mock('../responseDraftService.js', () => ({ DRAFT_TTL_DAYS: 30 }));
vi.mock('../../lib/logger.js', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import {
  PENDING_UPLOAD_MAX_AGE_DAYS,
  recordResponseUpload,
  sweepUnusedResponseUploads,
} from '../responseUploadSweep.js';

const NOW = new Date('2026-12-04T00:00:00.000Z');
const row = (n: number, formId = 'form-1') => ({ key: `files/form-response/${formId}/k${n}.pdf`, formId, createdAt: NOW });
const referenced = (found: boolean) => [{ found }];

describe('responseUploadSweep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.deleteFile.mockResolvedValue(true);
    mocks.delete.mockResolvedValue({});
    mocks.formFileDeleteMany.mockResolvedValue({ count: 1 });
  });

  const fileRecord = {
    id: 'ff-1',
    key: 'files/form-response/form-1/a.pdf',
    type: 'FormResponse',
    formId: 'form-1',
    originalName: 'a.pdf',
    url: '',
    size: 3,
    mimeType: 'application/pdf',
  };

  it('stores the sweep record before the file record, without a transaction', async () => {
    const order: string[] = [];
    mocks.create.mockImplementation(async () => order.push('pending'));
    mocks.formFileCreate.mockImplementation(async () => order.push('file'));

    await recordResponseUpload(fileRecord);

    expect(order).toEqual(['pending', 'file']);
    expect(mocks.create).toHaveBeenCalledWith({ data: { key: fileRecord.key, formId: 'form-1' } });
    expect(mocks.formFileCreate).toHaveBeenCalledWith({ data: fileRecord });
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.deleteFile).not.toHaveBeenCalled();
  });

  it('deletes the object and fails the upload when the sweep record cannot be stored', async () => {
    mocks.create.mockRejectedValueOnce(new Error('db down'));

    await expect(recordResponseUpload(fileRecord)).rejects.toThrow('db down');
    expect(mocks.deleteFile).toHaveBeenCalledWith(fileRecord.key);
    expect(mocks.formFileCreate).not.toHaveBeenCalled();
  });

  it('keeps the object for the sweep when only the file record fails', async () => {
    mocks.create.mockResolvedValueOnce({});
    mocks.formFileCreate.mockRejectedValueOnce(new Error('db down'));

    await expect(recordResponseUpload(fileRecord)).rejects.toThrow('db down');
    expect(mocks.deleteFile).not.toHaveBeenCalled();
  });

  it('only looks at records older than a draft can live', async () => {
    mocks.findMany.mockResolvedValueOnce([]);
    await sweepUnusedResponseUploads(NOW);
    const cutoff = mocks.findMany.mock.calls[0][0].where.createdAt.lt as Date;
    expect(PENDING_UPLOAD_MAX_AGE_DAYS).toBe(31);
    expect(NOW.getTime() - cutoff.getTime()).toBe(31 * 24 * 60 * 60 * 1000);
  });

  it('deletes a file nothing mentions, with its records', async () => {
    mocks.findMany.mockResolvedValueOnce([row(1)]);
    mocks.queryRaw.mockResolvedValueOnce(referenced(false));

    const result = await sweepUnusedResponseUploads(NOW);

    expect(mocks.deleteFile).toHaveBeenCalledWith(row(1).key);
    expect(mocks.formFileDeleteMany).toHaveBeenCalledWith({ where: { key: row(1).key } });
    expect(mocks.delete).toHaveBeenCalledWith({ where: { key: row(1).key } });
    expect(result).toEqual({ checked: 1, kept: 0, deleted: 1, failed: 0 });
  });

  it('keeps a file a response, draft or edit mentions, and drops only its record', async () => {
    mocks.findMany.mockResolvedValueOnce([row(1)]);
    mocks.queryRaw.mockResolvedValueOnce(referenced(true));

    const result = await sweepUnusedResponseUploads(NOW);

    expect(mocks.deleteFile).not.toHaveBeenCalled();
    expect(mocks.formFileDeleteMany).not.toHaveBeenCalled();
    expect(mocks.delete).toHaveBeenCalledWith({ where: { key: row(1).key } });
    expect(result.kept).toBe(1);
  });

  it('searches the key within its own form', async () => {
    mocks.findMany.mockResolvedValueOnce([row(1, 'form-9')]);
    mocks.queryRaw.mockResolvedValueOnce(referenced(true));
    await sweepUnusedResponseUploads(NOW);
    const values = mocks.queryRaw.mock.calls[0].slice(1);
    expect(values).toContain('form-9');
    expect(values).toContain(row(1, 'form-9').key);
  });

  it('keeps the record when the delete fails, so the next pass retries', async () => {
    mocks.findMany.mockResolvedValueOnce([row(1)]);
    mocks.queryRaw.mockResolvedValueOnce(referenced(false));
    mocks.deleteFile.mockResolvedValueOnce(false);

    const result = await sweepUnusedResponseUploads(NOW);

    expect(mocks.delete).not.toHaveBeenCalled();
    expect(result.failed).toBe(1);
  });

  it('carries on past a record that throws', async () => {
    mocks.findMany.mockResolvedValueOnce([row(1), row(2)]);
    mocks.queryRaw.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(referenced(false));

    const result = await sweepUnusedResponseUploads(NOW);

    expect(result).toEqual({ checked: 2, kept: 0, deleted: 1, failed: 1 });
    expect(mocks.deleteFile).toHaveBeenCalledTimes(1);
  });

  it('pages through full batches by key', async () => {
    const full = Array.from({ length: 200 }, (_, i) => row(i + 1000));
    mocks.findMany.mockResolvedValueOnce(full).mockResolvedValueOnce([row(5000)]);
    mocks.queryRaw.mockResolvedValue(referenced(true));

    const result = await sweepUnusedResponseUploads(NOW);

    expect(result.checked).toBe(201);
    expect(mocks.findMany.mock.calls[1][0].where.key).toEqual({ gt: full[199].key });
  });
});
