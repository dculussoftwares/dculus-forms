import { describe, it, expect } from 'vitest';
import { BOT_PASS_TTL_MS, issueBotPass, verifyBotPass } from '../botPass.js';

describe('botPass', () => {
  const now = 1_700_000_000_000;

  it('verifies a freshly issued pass for the same form', () => {
    const { pass, expiresAt } = issueBotPass('form-1', now);
    expect(expiresAt).toBe(now + BOT_PASS_TTL_MS);
    expect(verifyBotPass(pass, 'form-1', now + 1000)).toMatchObject({ valid: true, expiresAt });
  });

  it('gives every pass a distinct id', () => {
    const a = verifyBotPass(issueBotPass('form-1', now).pass, 'form-1', now);
    const b = verifyBotPass(issueBotPass('form-1', now).pass, 'form-1', now);
    expect(a.valid && b.valid && a.jti !== b.jti).toBe(true);
  });

  it('rejects a pass for another form', () => {
    const { pass } = issueBotPass('form-1', now);
    expect(verifyBotPass(pass, 'form-2', now)).toEqual({ valid: false, reason: 'wrong-form' });
  });

  it('rejects an expired pass', () => {
    const { pass, expiresAt } = issueBotPass('form-1', now);
    expect(verifyBotPass(pass, 'form-1', expiresAt)).toEqual({ valid: false, reason: 'expired' });
  });

  it('rejects a tampered payload', () => {
    const { pass } = issueBotPass('form-1', now);
    const [, signature] = pass.split('.');
    const forged = Buffer.from(JSON.stringify({ f: 'form-1', e: now + 10 * BOT_PASS_TTL_MS, j: 'x' })).toString('base64url');
    expect(verifyBotPass(`${forged}.${signature}`, 'form-1', now)).toEqual({ valid: false, reason: 'signature' });
  });

  it.each([undefined, null, '', 'garbage', 'a.b.c', `${'a'.repeat(600)}.sig`])('rejects %s', (value) => {
    expect(verifyBotPass(value as string | undefined, 'form-1', now).valid).toBe(false);
  });
});
