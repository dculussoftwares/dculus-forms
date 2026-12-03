import { afterEach, describe, expect, it } from 'vitest';
import { getEdition, isBillingEnabled, isSelfHosted, parseEdition } from '../edition.js';

describe('edition', () => {
  afterEach(() => {
    delete process.env.DCULUS_EDITION;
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
    process.env.DCULUS_EDITION = 'selfhosted';
    expect(isSelfHosted()).toBe(true);
    expect(isBillingEnabled()).toBe(false);
  });

  it('rejects an unknown value instead of guessing', () => {
    expect(() => parseEdition('self-hosted')).toThrow(/Invalid DCULUS_EDITION/);
  });
});
