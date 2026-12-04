import { describe, it, expect } from 'vitest';
import {
  FILE_UPLOAD_DEFAULT_MAX_FILES,
  FILE_UPLOAD_DEFAULT_MAX_FILE_SIZE_MB,
  FILE_UPLOAD_MAX_FILE_SIZE_MB,
  fileUploadLimits,
} from './index.js';

describe('fileUploadLimits', () => {
  it('fills in the defaults for a field that sets nothing', () => {
    expect(fileUploadLimits({})).toEqual({
      maxFiles: FILE_UPLOAD_DEFAULT_MAX_FILES,
      maxMb: FILE_UPLOAD_DEFAULT_MAX_FILE_SIZE_MB,
      allowedMimeTypes: [],
    });
  });

  it("keeps the field's own limits", () => {
    expect(fileUploadLimits({ maxFiles: 3, maxFileSizeMb: 10, allowedMimeTypes: ['image/*'] })).toEqual({
      maxFiles: 3,
      maxMb: 10,
      allowedMimeTypes: ['image/*'],
    });
  });

  it('never allows more than the upload cap', () => {
    expect(fileUploadLimits({ maxFileSizeMb: 50 }).maxMb).toBe(FILE_UPLOAD_MAX_FILE_SIZE_MB);
  });

  it('treats a zero size or count as unset', () => {
    const limits = fileUploadLimits({ maxFiles: 0, maxFileSizeMb: 0 });
    expect(limits.maxFiles).toBe(FILE_UPLOAD_DEFAULT_MAX_FILES);
    expect(limits.maxMb).toBe(FILE_UPLOAD_DEFAULT_MAX_FILE_SIZE_MB);
  });
});
