import { isChargebeeUrl } from '../chargebeeUrl';

describe('isChargebeeUrl', () => {
  it('allows Chargebee hosted pages', () => {
    expect(isChargebeeUrl('https://dculusglobal.chargebee.com/pages/v4/abc/cart')).toBe(true);
    expect(isChargebeeUrl('https://chargebee.com/x')).toBe(true);
  });

  it('allows our Chargebee custom domain', () => {
    expect(isChargebeeUrl('https://billing.dculus.com/pages/v4/abc/cart')).toBe(true);
  });

  it('rejects other hosts and look-alikes', () => {
    expect(isChargebeeUrl('https://evil.com/?x=chargebee.com')).toBe(false);
    expect(isChargebeeUrl('https://chargebee.com.evil.com')).toBe(false);
    expect(isChargebeeUrl('https://notchargebee.com')).toBe(false);
    expect(isChargebeeUrl('https://billing.dculus.com.evil.com')).toBe(false);
    expect(isChargebeeUrl('https://forms.dculus.com')).toBe(false);
  });

  it('rejects non-https and malformed URLs', () => {
    expect(isChargebeeUrl('http://billing.dculus.com/x')).toBe(false);
    expect(isChargebeeUrl('javascript:alert(1)')).toBe(false);
    expect(isChargebeeUrl('not a url')).toBe(false);
  });
});
