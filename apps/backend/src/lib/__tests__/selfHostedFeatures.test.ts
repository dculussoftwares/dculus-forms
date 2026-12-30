import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getFastModel, isAiConfigured } from '../ai.js';
import { assertAiConfigured } from '../../services/aiUsageService.js';
import { generateOTPEmailHtml, generateOTPEmailText } from '../../templates/otpEmail.js';
import { generateResetPasswordEmailHtml } from '../../templates/resetPasswordEmail.js';

const AI_KEYS = ['API_KEY', 'BASE_URL', 'MODEL'].flatMap((k) => [`AI_PRIMARY_${k}`, `AI_FAST_${k}`]);

describe('self-hosted optional features', () => {
  beforeEach(() => AI_KEYS.forEach((key) => vi.stubEnv(key, '')));
  afterEach(() => vi.unstubAllEnvs());

  it('says AI is not configured only on a self-hosted instance', () => {
    expect(isAiConfigured()).toBe(false);
    vi.stubEnv('DCULUS_EDITION', '');
    expect(() => assertAiConfigured()).not.toThrow();
    vi.stubEnv('DCULUS_EDITION', 'selfhosted');
    expect(() => assertAiConfigured()).toThrow(/not configured/);
    vi.stubEnv('AI_PRIMARY_API_KEY', 'key');
    expect(() => assertAiConfigured()).not.toThrow();
  });

  it('uses the primary model for the fast tier when only one is configured', () => {
    vi.stubEnv('AI_PRIMARY_API_KEY', 'key');
    vi.stubEnv('AI_PRIMARY_BASE_URL', 'http://my-llm.internal/v1');
    vi.stubEnv('AI_PRIMARY_MODEL', 'my-model');
    const fastModelId = () => (getFastModel() as { modelId: string }).modelId;
    expect(fastModelId()).toBe('my-model');
    vi.stubEnv('AI_FAST_MODEL', 'cheap-model');
    expect(fastModelId()).toBe('cheap-model');
    vi.stubEnv('AI_FAST_API_KEY', 'key2');
    vi.stubEnv('AI_FAST_MODEL', 'small-model');
    expect(fastModelId()).toBe('small-model');
  });

  it('never sends the fast tier to a provider the operator did not choose', () => {
    vi.stubEnv('AI_PRIMARY_API_KEY', 'key');
    vi.stubEnv('AI_PRIMARY_BASE_URL', 'http://my-llm.internal/v1');
    vi.stubEnv('AI_FAST_API_KEY', 'key2');
    vi.stubEnv('AI_FAST_MODEL', 'small');
    vi.stubEnv('AI_REASONING_EFFORT', 'omit');
    const model = getFastModel() as unknown as { config: { url: (o: { path: string }) => string } };
    expect(model.config.url({ path: '/chat/completions' })).toBe('http://my-llm.internal/v1/chat/completions');
  });

  it('keeps dculus.com links in cloud emails and out of self-hosted ones', () => {
    const otp = { otp: '123456', type: 'sign-in' as const, to: 'a@example.com' };
    const all = () =>
      generateOTPEmailHtml(otp) +
      generateOTPEmailText(otp) +
      generateResetPasswordEmailHtml({ userEmail: 'a@example.com', resetUrl: 'https://forms.example.com/r' });
    vi.stubEnv('DCULUS_EDITION', '');
    expect(all()).toContain('support@dculus.com');
    vi.stubEnv('DCULUS_EDITION', 'selfhosted');
    expect(all()).not.toMatch(/dculus\.com/i);
  });
});
