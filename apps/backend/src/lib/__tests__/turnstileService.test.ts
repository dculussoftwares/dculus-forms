import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }));
vi.mock('@sentry/node', () => ({ captureMessage: vi.fn() }));

import { verifyTurnstileToken, resetTurnstileWarning, MAX_TURNSTILE_TOKEN_LENGTH } from '../turnstileService.js';
import { logger } from '../logger.js';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('verifyTurnstileToken', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    resetTurnstileWarning();
    process.env.TURNSTILE_SECRET_KEY = 'secret';
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    delete process.env.TURNSTILE_SECRET_KEY;
    vi.unstubAllGlobals();
  });

  it('accepts a token Cloudflare approves and sends the secret, token and IP', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ success: true }));
    expect(await verifyTurnstileToken('tok', '1.2.3.4')).toEqual({ ok: true });
    const body = fetchMock.mock.calls[0][1].body as URLSearchParams;
    expect(body.get('secret')).toBe('secret');
    expect(body.get('response')).toBe('tok');
    expect(body.get('remoteip')).toBe('1.2.3.4');
  });

  it('rejects a token Cloudflare refuses', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ success: false, 'error-codes': ['timeout-or-duplicate'] }));
    expect(await verifyTurnstileToken('tok')).toEqual({ ok: false, errorCodes: ['timeout-or-duplicate'] });
  });

  it('rejects an oversized token without calling Cloudflare', async () => {
    const verdict = await verifyTurnstileToken('x'.repeat(MAX_TURNSTILE_TOKEN_LENGTH + 1));
    expect(verdict.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('skips verification when no secret is configured', async () => {
    delete process.env.TURNSTILE_SECRET_KEY;
    expect(await verifyTurnstileToken('tok')).toEqual({ ok: true, skipped: 'unconfigured' });
    await verifyTurnstileToken('tok');
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['a network error', () => fetchMock.mockRejectedValue(new Error('down'))],
    ['a 5xx response', () => fetchMock.mockResolvedValue(new Response('oops', { status: 502 }))],
    ['a non-JSON body', () => fetchMock.mockResolvedValue(new Response('<html>', { status: 200 }))],
    ['a JSON null body', () => fetchMock.mockResolvedValue(jsonResponse(null))],
    ['a body without a success flag', () => fetchMock.mockResolvedValue(jsonResponse({}))],
    ['an internal error', () => fetchMock.mockResolvedValue(jsonResponse({ success: false, 'error-codes': ['internal-error'] }))],
    ['a bad secret', () => fetchMock.mockResolvedValue(jsonResponse({ success: false, 'error-codes': ['invalid-input-secret'] }))],
  ])('fails open on %s', async (_label, arrange) => {
    arrange();
    expect(await verifyTurnstileToken('tok')).toEqual({ ok: true, skipped: 'unavailable' });
    expect(logger.error).toHaveBeenCalled();
  });
});
