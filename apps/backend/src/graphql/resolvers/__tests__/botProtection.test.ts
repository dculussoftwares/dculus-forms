import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../services/formService.js');
vi.mock('../../../lib/turnstileService.js', () => ({
  MAX_TURNSTILE_TOKEN_LENGTH: 2048,
  verifyTurnstileToken: vi.fn(),
}));

import { botProtectionResolvers } from '../botProtection.js';
import * as formService from '../../../services/formService.js';
import { verifyTurnstileToken } from '../../../lib/turnstileService.js';
import { verifyBotPass } from '../../../lib/botPass.js';
import { resetBotRateLimits } from '../../../lib/botRateLimit.js';

const verify = (token = 'tok', ip = '1.2.3.4') =>
  botProtectionResolvers.Mutation.verifyBotChallenge({}, { formId: 'form-1', token }, { req: { ip } });

describe('verifyBotChallenge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetBotRateLimits();
    vi.mocked(formService.getFormById).mockResolvedValue({
      id: 'form-1',
      settings: { botProtection: { enabled: true } },
    } as never);
    vi.mocked(verifyTurnstileToken).mockResolvedValue({ ok: true });
  });

  it('issues a pass scoped to the form once Cloudflare approves', async () => {
    const result = await verify();
    expect(verifyTurnstileToken).toHaveBeenCalledWith('tok', '1.2.3.4');
    expect(verifyBotPass(result.botPass, 'form-1').valid).toBe(true);
    expect(new Date(result.expiresAt!).getTime()).toBeGreaterThan(Date.now());
  });

  it('issues no pass, and does not call Cloudflare, when protection is off', async () => {
    vi.mocked(formService.getFormById).mockResolvedValue({ id: 'form-1', settings: null } as never);
    expect(await verify()).toEqual({ botPass: null, expiresAt: null });
    expect(verifyTurnstileToken).not.toHaveBeenCalled();
  });

  it('fails with BOT_CHECK_FAILED when Cloudflare rejects the token', async () => {
    vi.mocked(verifyTurnstileToken).mockResolvedValue({ ok: false, errorCodes: ['invalid-input-response'] });
    await expect(verify()).rejects.toMatchObject({ extensions: { code: 'BOT_CHECK_FAILED' } });
  });

  it('rejects an empty or oversized token without calling Cloudflare', async () => {
    await expect(verify('')).rejects.toMatchObject({ extensions: { code: 'BOT_CHECK_FAILED' } });
    await expect(verify('x'.repeat(3000))).rejects.toMatchObject({ extensions: { code: 'BOT_CHECK_FAILED' } });
    expect(verifyTurnstileToken).not.toHaveBeenCalled();
  });

  it('fails with FORM_NOT_FOUND for an unknown form', async () => {
    vi.mocked(formService.getFormById).mockResolvedValue(null as never);
    await expect(verify()).rejects.toMatchObject({ extensions: { code: 'FORM_NOT_FOUND' } });
  });

  it('rate limits verifications per address', async () => {
    for (let i = 0; i < 30; i++) await verify();
    await expect(verify()).rejects.toMatchObject({ extensions: { code: 'RATE_LIMITED' } });
    await expect(verify('tok', '9.9.9.9')).resolves.toBeDefined();
  });
});
