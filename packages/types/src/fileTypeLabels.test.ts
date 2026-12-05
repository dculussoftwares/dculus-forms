import { describe, expect, it } from 'vitest';
import {
  describeFileUploadLimits,
  fileTypeLabel,
  fileTypeLabels,
} from './index.js';

describe('fileTypeLabel', () => {
  it.each([
    ['application/pdf', 'PDF'],
    ['image/png', 'PNG'],
    ['image/jpeg', 'JPG'],
    ['IMAGE/JPEG', 'JPG'],
    [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Word',
    ],
    ['application/vnd.ms-excel', 'Excel'],
    ['text/csv', 'CSV'],
    ['image/*', 'Images'],
    ['video/*', 'Videos'],
    ['audio/*', 'Audio'],
    ['font/*', 'Font files'],
    ['application/x-7z-compressed', '7Z'],
  ])('names %s as %s', (mime, label) => {
    expect(fileTypeLabel(mime)).toBe(label);
  });
});

describe('fileTypeLabels', () => {
  it('keeps the order and drops repeats and blanks', () => {
    expect(
      fileTypeLabels([
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'image/png',
        'image/jpeg',
        '',
      ])
    ).toEqual(['PDF', 'Word', 'PNG', 'JPG']);
  });

  it('is empty when every type is allowed', () => {
    expect(fileTypeLabels([])).toEqual([]);
  });
});

describe('describeFileUploadLimits', () => {
  it('lists the types, the size and the count', () => {
    expect(
      describeFileUploadLimits({
        maxFiles: 3,
        maxMb: 5,
        allowedMimeTypes: ['application/pdf', 'image/png', 'image/jpeg'],
      })
    ).toBe('PDF, PNG, JPG · up to 5 MB each · up to 3 files');
  });

  it('says any file type when unrestricted, and one file in the singular', () => {
    expect(
      describeFileUploadLimits({ maxFiles: 1, maxMb: 10, allowedMimeTypes: [] })
    ).toBe('Any file type · up to 10 MB · 1 file');
  });
});
