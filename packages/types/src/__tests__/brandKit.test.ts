import { describe, it, expect } from 'vitest';
import {
  brandImagesOf,
  linkTokensToKit,
  sameBrandTokens,
  sanitizeDesignTokens,
  unlinkTokens,
} from '../index';

const LOGO = 'files/organization-logo/org_123/logo-1700000000000-abc.png';

describe('brand kit tokens', () => {
  it('keeps kit ids and org-logo keys, drops other images', () => {
    expect(
      sanitizeDesignTokens({
        kitId: 'clx1234567890abcdef',
        logoKey: LOGO,
        logoDarkKey: 'https://evil.example/x.png',
        markKey: 'files/form-background/abc/x.png',
      })
    ).toEqual({ version: 1, kitId: 'clx1234567890abcdef', logoKey: LOGO });
    expect(sanitizeDesignTokens({ logoKey: 'files/organization-logo/org/../../x.png' })).toBeUndefined();
    expect(sanitizeDesignTokens({ logoKey: 'files/organization-logo/org/x.svg' })).toBeUndefined();
  });

  it('links and unlinks', () => {
    const linked = linkTokensToKit({ version: 1, primaryColor: '#112233', kitId: 'old_kit_123' }, 'new_kit_456');
    expect(linked).toEqual({ version: 1, primaryColor: '#112233', kitId: 'new_kit_456' });
    expect(unlinkTokens(linked)).toEqual({ version: 1, primaryColor: '#112233' });
    expect(unlinkTokens({ version: 1, kitId: 'kit_12345678' })).toBeUndefined();
    expect(linkTokensToKit(undefined, 'kit_12345678')).toEqual({ version: 1, kitId: 'kit_12345678' });
  });

  it('compares looks ignoring the link', () => {
    expect(sameBrandTokens({ version: 1, primaryColor: '#112233', kitId: 'a_12345678' }, { version: 1, primaryColor: '#112233' })).toBe(true);
    expect(sameBrandTokens({ version: 1, primaryColor: '#112233' }, { version: 1, primaryColor: '#112234' })).toBe(false);
    expect(sameBrandTokens(undefined, { version: 1 })).toBe(true);
  });

  it('extracts brand images', () => {
    expect(brandImagesOf({ version: 1, primaryColor: '#112233', logoKey: LOGO })).toEqual({ logoKey: LOGO });
    expect(brandImagesOf(undefined)).toEqual({});
  });
});
