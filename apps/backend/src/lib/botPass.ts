import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { botProtectionConfig } from './env.js';

/**
 * A short-lived, stateless proof that a visitor passed a Turnstile challenge for one form.
 *
 * Turnstile tokens are single-use and live five minutes, but a submission can take longer
 * (long forms, large uploads, several upload requests). The visitor solves the challenge once,
 * the server verifies it with Cloudflare, and this pass then authorises the uploads and the
 * submit. It is deliberately not bound to an IP address: mobile networks and relays change
 * addresses mid-session.
 */

export const BOT_PASS_TTL_MS = 30 * 60 * 1000;
const MAX_PASS_LENGTH = 512;
const KEY_LABEL = 'dculus-bot-pass-v1';

interface PassPayload {
  /** form id */
  f: string;
  /** expiry, epoch ms */
  e: number;
  /** unique id, used to cap how often one pass can submit */
  j: string;
}

export type BotPassCheck =
  | { valid: true; jti: string; expiresAt: number }
  | { valid: false; reason: 'missing' | 'malformed' | 'signature' | 'wrong-form' | 'expired' };

const encode = (value: Buffer | string): string => Buffer.from(value).toString('base64url');

function sign(body: string): Buffer {
  const key = createHmac('sha256', botProtectionConfig.passSecret).update(KEY_LABEL).digest();
  return createHmac('sha256', key).update(body).digest();
}

export function issueBotPass(formId: string, now: number = Date.now()): { pass: string; expiresAt: number } {
  const expiresAt = now + BOT_PASS_TTL_MS;
  const payload: PassPayload = { f: formId, e: expiresAt, j: randomBytes(12).toString('base64url') };
  const body = encode(JSON.stringify(payload));
  return { pass: `${body}.${encode(sign(body))}`, expiresAt };
}

export function verifyBotPass(
  pass: string | null | undefined,
  formId: string,
  now: number = Date.now()
): BotPassCheck {
  if (!pass) return { valid: false, reason: 'missing' };
  if (pass.length > MAX_PASS_LENGTH) return { valid: false, reason: 'malformed' };

  const parts = pass.split('.');
  if (parts.length !== 2) return { valid: false, reason: 'malformed' };
  const [body, signature] = parts;

  const expected = sign(body);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { valid: false, reason: 'signature' };
  }

  let payload: PassPayload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, reason: 'malformed' };
  }
  if (
    typeof payload?.f !== 'string' ||
    typeof payload.e !== 'number' ||
    typeof payload.j !== 'string'
  ) {
    return { valid: false, reason: 'malformed' };
  }

  if (payload.f !== formId) return { valid: false, reason: 'wrong-form' };
  if (payload.e <= now) return { valid: false, reason: 'expired' };
  return { valid: true, jti: payload.j, expiresAt: payload.e };
}
