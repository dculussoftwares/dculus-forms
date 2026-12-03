import { isBillingUiEnabled, isSelfHostedEdition } from '../edition';

type ConfigWindow = { __APP_CONFIG__?: Record<string, string | undefined> };

describe('edition', () => {
  afterEach(() => {
    delete (globalThis as ConfigWindow).__APP_CONFIG__;
  });

  it('is cloud (billing shown) when nothing is configured', () => {
    expect(isSelfHostedEdition()).toBe(false);
    expect(isBillingUiEnabled()).toBe(true);
  });

  it('is self-hosted when /config.js says so', () => {
    (globalThis as ConfigWindow).__APP_CONFIG__ = { VITE_DCULUS_EDITION: ' SelfHosted ' };
    expect(isSelfHostedEdition()).toBe(true);
    expect(isBillingUiEnabled()).toBe(false);
  });

  it('treats any other value as cloud', () => {
    (globalThis as ConfigWindow).__APP_CONFIG__ = { VITE_DCULUS_EDITION: 'cloud' };
    expect(isSelfHostedEdition()).toBe(false);
  });
});
