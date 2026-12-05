import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  clearSubmissionKey,
  readSubmissionKey,
  storeSubmissionKey,
  takeSubmissionKey,
} from './submissionKey';

const KEY_NAME = 'dculus_submission_key:form-1';
const STORED = '00000000-0000-4000-8000-000000000001';

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('submission key storage', () => {
  it('keeps the key per form in sessionStorage', () => {
    storeSubmissionKey('form-1', STORED);
    expect(sessionStorage.getItem(KEY_NAME)).toBe(STORED);
    expect(readSubmissionKey('form-1')).toBe(STORED);
    expect(readSubmissionKey('form-2')).toBeNull();
    clearSubmissionKey('form-1');
    expect(readSubmissionKey('form-1')).toBeNull();
  });

  it('prefers the in-memory key, then the stored one, then a new one', () => {
    expect(takeSubmissionKey('form-1', 'in-memory-key-0000000')).toBe('in-memory-key-0000000');
    sessionStorage.setItem(KEY_NAME, STORED);
    expect(takeSubmissionKey('form-1', null)).toBe(STORED);
    sessionStorage.clear();
    const fresh = takeSubmissionKey('form-1', null);
    expect(fresh).not.toBe(STORED);
    expect(sessionStorage.getItem(KEY_NAME)).toBe(fresh);
  });

  it('ignores a stored value the server would reject', () => {
    sessionStorage.setItem(KEY_NAME, 'not a key');
    expect(readSubmissionKey('form-1')).toBeNull();
  });

  it('never throws when storage is unavailable', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('SecurityError');
      });
    }
    expect(readSubmissionKey('form-1')).toBeNull();
    expect(() => storeSubmissionKey('form-1', STORED)).not.toThrow();
    expect(() => clearSubmissionKey('form-1')).not.toThrow();
    expect(takeSubmissionKey('form-1', null)).toMatch(/^[0-9a-f-]{36}$/);
  });
});
