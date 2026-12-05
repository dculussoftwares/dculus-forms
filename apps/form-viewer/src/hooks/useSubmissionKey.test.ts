import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useSubmissionKey } from './useSubmissionKey';
import { readSubmissionKey } from '../lib/submissionKey';
import { SubmissionTimeoutError, isUnansweredSubmit } from '../lib/submission';

const FORM = 'form-1';

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('useSubmissionKey', () => {
  it('keeps one key for every retry of an attempt', () => {
    const { result } = renderHook(() => useSubmissionKey());
    const first = result.current.take(FORM);
    expect(result.current.take(FORM)).toBe(first);
    expect(readSubmissionKey(FORM)).toBe(first);
  });

  it('reuses the stored key after a reload (remount)', () => {
    const before = renderHook(() => useSubmissionKey());
    const key = before.result.current.take(FORM);
    before.unmount();

    const after = renderHook(() => useSubmissionKey());
    expect(after.result.current.take(FORM)).toBe(key);
  });

  it('starts a new attempt after a success (clear)', () => {
    const { result } = renderHook(() => useSubmissionKey());
    const key = result.current.take(FORM);
    result.current.clear(FORM);
    expect(readSubmissionKey(FORM)).toBeNull();
    expect(result.current.take(FORM)).not.toBe(key);
  });

  it('forgets the key on start over, also for the next page load', () => {
    const before = renderHook(() => useSubmissionKey());
    const key = before.result.current.take(FORM);
    before.result.current.clear(FORM);
    before.unmount();

    const after = renderHook(() => useSubmissionKey());
    expect(after.result.current.take(FORM)).not.toBe(key);
  });

  it('keeps keys per form', () => {
    const { result } = renderHook(() => useSubmissionKey());
    const a = result.current.take('form-a');
    const b = result.current.take('form-b');
    expect(a).not.toBe(b);
    expect(readSubmissionKey('form-a')).toBe(a);
  });

  it('still keeps the key in memory when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    const { result } = renderHook(() => useSubmissionKey());
    const key = result.current.take(FORM);
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(result.current.take(FORM)).toBe(key);
    expect(() => result.current.clear(FORM)).not.toThrow();
    expect(result.current.take(FORM)).not.toBe(key);
  });
});

describe('isUnansweredSubmit (keep the key, or drop it)', () => {
  let online = true;
  beforeEach(() => {
    online = true;
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  });

  it('keeps the attempt on a lost connection or a timeout', () => {
    expect(isUnansweredSubmit(new TypeError('Failed to fetch'), undefined)).toBe(true);
    expect(isUnansweredSubmit(new SubmissionTimeoutError(), undefined)).toBe(true);
    online = false;
    expect(isUnansweredSubmit(new Error('bot check failed'), undefined)).toBe(true);
  });

  it('ends the attempt when the server rejected it', () => {
    expect(isUnansweredSubmit(new Error('Form is closed'), 'FORM_NOT_PUBLISHED')).toBe(false);
    expect(isUnansweredSubmit(new Error('Invalid answers'), undefined)).toBe(false);
    // Even offline now, a coded error is the server's answer.
    online = false;
    expect(isUnansweredSubmit(new Error('rejected'), 'BAD_USER_INPUT')).toBe(false);
  });
});
