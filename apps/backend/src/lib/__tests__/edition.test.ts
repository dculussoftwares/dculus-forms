import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getEdition, isBillingEnabled, isSelfHosted, parseEdition } from '../edition.js';

describe('edition', () => {
  // Independent of whatever DCULUS_EDITION the test process inherited.
  beforeEach(() => {
    vi.stubEnv('DCULUS_EDITION', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defaults to cloud when unset or empty, so existing deployments are unchanged', () => {
    expect(parseEdition(undefined)).toBe('cloud');
    expect(parseEdition('')).toBe('cloud');
    expect(parseEdition('  ')).toBe('cloud');
    expect(getEdition()).toBe('cloud');
    expect(isBillingEnabled()).toBe(true);
    expect(isSelfHosted()).toBe(false);
  });

  it('accepts both editions, case-insensitively', () => {
    expect(parseEdition('cloud')).toBe('cloud');
    expect(parseEdition('SelfHosted')).toBe('selfhosted');
  });

  it('switches billing off for selfhosted', () => {
    vi.stubEnv('DCULUS_EDITION', 'selfhosted');
    expect(isSelfHosted()).toBe(true);
    expect(isBillingEnabled()).toBe(false);
  });

  it('rejects an unknown value instead of guessing', () => {
    expect(() => parseEdition('self-hosted')).toThrow(/Invalid DCULUS_EDITION/);
  });
});
