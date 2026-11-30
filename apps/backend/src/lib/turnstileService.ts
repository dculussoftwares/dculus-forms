import * as Sentry from '@sentry/node';
import { botProtectionConfig } from './env.js';
import { logger } from './logger.js';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const VERIFY_TIMEOUT_MS = 5_000;
export const MAX_TURNSTILE_TOKEN_LENGTH = 2048;

/** Cloudflare-side or configuration problems; none of them say anything about the visitor. */
const FAIL_OPEN_CODES = new Set(['internal-error', 'invalid-input-secret', 'missing-input-secret']);

export type TurnstileVerdict =
  | { ok: true; skipped?: 'unconfigured' | 'unavailable' }
  | { ok: false; errorCodes: string[] };

let warnedUnconfigured = false;

function failOpen(reason: string, detail?: unknown): TurnstileVerdict {
  logger.error(`Turnstile verification unavailable (${reason}); accepting the visitor`, detail);
  Sentry.captureMessage(`Turnstile verification unavailable: ${reason}`, 'warning');
  return { ok: true, skipped: 'unavailable' };
}

/**
 * Checks a Turnstile token with Cloudflare. Rejects only when Cloudflare answers that the token
 * is bad; an outage, timeout or misconfigured secret fails open, so a Cloudflare problem never
 * blocks real respondents.
 */
export async function verifyTurnstileToken(token: string, remoteIp?: string): Promise<TurnstileVerdict> {
  const secret = botProtectionConfig.turnstileSecretKey;
  if (!secret) {
    if (!warnedUnconfigured) {
      warnedUnconfigured = true;
      logger.warn('TURNSTILE_SECRET_KEY is not set; bot protection is not verifying challenges');
    }
    return { ok: true, skipped: 'unconfigured' };
  }

  if (!token || token.length > MAX_TURNSTILE_TOKEN_LENGTH) {
    return { ok: false, errorCodes: ['invalid-input-response'] };
  }

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set('remoteip', remoteIp);

  let response: Response;
  try {
    response = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
  } catch (error) {
    return failOpen('network', error);
  }

  if (!response.ok) return failOpen(`http ${response.status}`);

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch (error) {
    return failOpen('invalid response', error);
  }

  if (typeof parsed !== 'object' || parsed === null || typeof (parsed as { success?: unknown }).success !== 'boolean') {
    return failOpen('invalid response shape');
  }
  const result = parsed as { success: boolean; 'error-codes'?: unknown };

  if (result.success) return { ok: true };

  const errorCodes = Array.isArray(result['error-codes'])
    ? result['error-codes'].filter((code): code is string => typeof code === 'string')
    : [];
  if (errorCodes.some((code) => FAIL_OPEN_CODES.has(code))) {
    return failOpen(errorCodes.join(','));
  }
  return { ok: false, errorCodes };
}

/** Test helper. */
export function resetTurnstileWarning(): void {
  warnedUnconfigured = false;
}
