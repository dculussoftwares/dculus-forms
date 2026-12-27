import {
  availableImageSearchProviders,
  isAiAvailable,
  isBotProtectionAvailable,
  isGoogleSignInAvailable,
  isIntegrationAvailable,
} from '../edition';

type ConfigWindow = { __APP_CONFIG__?: Record<string, string | undefined> };

describe('instance features', () => {
  afterEach(() => {
    delete (globalThis as ConfigWindow).__APP_CONFIG__;
  });

  it('are all available when /config.js does not mention them (cloud)', () => {
    expect(isAiAvailable()).toBe(true);
    expect(isGoogleSignInAvailable()).toBe(true);
    expect(isBotProtectionAvailable()).toBe(true);
    expect(availableImageSearchProviders()).toEqual(['pexels', 'pixabay']);
    expect(isIntegrationAvailable('google-sheets')).toBe(true);
  });

  it('are hidden when the instance has no keys for them', () => {
    (globalThis as ConfigWindow).__APP_CONFIG__ = {
      VITE_FEATURE_AI: 'false',
      VITE_FEATURE_GOOGLE_SIGN_IN: 'false',
      VITE_FEATURE_BOT_PROTECTION: 'false',
      VITE_FEATURE_PEXELS: 'false',
      VITE_FEATURE_PIXABAY: 'true',
      VITE_FEATURE_MICROSOFT: 'false',
    };
    expect(isAiAvailable()).toBe(false);
    expect(isGoogleSignInAvailable()).toBe(false);
    expect(isBotProtectionAvailable()).toBe(false);
    expect(availableImageSearchProviders()).toEqual(['pixabay']);
    expect(isIntegrationAvailable('ai-tagger')).toBe(false);
    expect(isIntegrationAvailable('microsoft-sheets')).toBe(false);
    expect(isIntegrationAvailable('webhook')).toBe(true);
  });
});
