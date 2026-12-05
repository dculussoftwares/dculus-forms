import { describe, it, expect, vi, afterEach } from 'vitest';
import { SUBMISSION_TIMEOUT_MS, isNetworkFailure, withSubmissionTimeout } from './submission';

afterEach(() => vi.useRealTimers());

describe('isNetworkFailure', () => {
  it('recognises a request that never got a response, also as a cause', () => {
    expect(isNetworkFailure(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkFailure(new TypeError('Load failed'))).toBe(true);
    expect(isNetworkFailure(new Error('wrapped', { cause: new TypeError('NetworkError when attempting') }))).toBe(true);
  });

  it('leaves a rejection by the server alone', () => {
    expect(isNetworkFailure(new Error('Form not found'))).toBe(false);
    expect(isNetworkFailure(new TypeError('x is undefined'))).toBe(false);
  });
});

describe('withSubmissionTimeout', () => {
  it('passes a timely result through', async () => {
    await expect(withSubmissionTimeout(Promise.resolve(1))).resolves.toBe(1);
  });

  it('gives up after the time limit', async () => {
    vi.useFakeTimers();
    const pending = withSubmissionTimeout(new Promise(() => undefined));
    const assertion = expect(pending).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(SUBMISSION_TIMEOUT_MS);
    await assertion;
  });
});
