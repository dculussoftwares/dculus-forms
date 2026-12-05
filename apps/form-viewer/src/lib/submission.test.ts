import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  SUBMISSION_TIMEOUT_MS,
  SubmissionTimeoutError,
  createSubmissionKey,
  isConnectionFailure,
  isNetworkFailure,
  withSubmissionTimeout,
} from './submission';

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
    const assertion = expect(pending).rejects.toBeInstanceOf(SubmissionTimeoutError);
    await vi.advanceTimersByTimeAsync(SUBMISSION_TIMEOUT_MS);
    await assertion;
  });
});

describe('isConnectionFailure', () => {
  it('counts a lost connection and a timeout, when the server may have stored the response', () => {
    expect(isConnectionFailure(new TypeError('Failed to fetch'))).toBe(true);
    expect(isConnectionFailure(new SubmissionTimeoutError())).toBe(true);
    expect(isConnectionFailure(new Error('wrapped', { cause: new SubmissionTimeoutError() }))).toBe(true);
  });

  it('leaves an answer from the server alone', () => {
    expect(isConnectionFailure(new Error('Form not found'))).toBe(false);
  });
});

describe('createSubmissionKey', () => {
  it('makes a fresh UUID each time', () => {
    const a = createSubmissionKey();
    const b = createSubmissionKey();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
  });

  it('falls back to getRandomValues without randomUUID', () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => real.getRandomValues(bytes) });
    try {
      expect(createSubmissionKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
