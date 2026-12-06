import { describe, it, expect } from 'vitest';
import { resolveClientIp, createConnectionLimiter } from '../clientIp.js';

const req = (headers: Record<string, string>, remoteAddress = '10.0.0.1') => ({ headers, socket: { remoteAddress } });

describe('resolveClientIp', () => {
  it('ignores forwarding headers when not behind a proxy', () => {
    expect(
      resolveClientIp(req({ 'x-forwarded-for': '6.6.6.6', 'cf-connecting-ip': '7.7.7.7' }), { trustProxyHops: undefined, trustedIpHeaders: ['cf-connecting-ip'] })
    ).toBe('10.0.0.1');
  });
  it('uses a declared trusted header (Cloudflare) when behind a proxy', () => {
    expect(resolveClientIp(req({ 'cf-connecting-ip': '7.7.7.7' }), { trustProxyHops: 1, trustedIpHeaders: ['cf-connecting-ip'] })).toBe('7.7.7.7');
  });
  it('does not trust cf-connecting-ip unless declared', () => {
    expect(resolveClientIp(req({ 'cf-connecting-ip': '7.7.7.7' }), { trustProxyHops: 1 })).toBe('10.0.0.1');
  });
  it('skips trusted hops from the right of X-Forwarded-For like Express', () => {
    const headers = { 'x-forwarded-for': '6.6.6.6, 1.2.3.4' };
    expect(resolveClientIp(req(headers), { trustProxyHops: 1 })).toBe('1.2.3.4');
    expect(resolveClientIp(req(headers), { trustProxyHops: 2 })).toBe('6.6.6.6');
    expect(resolveClientIp(req(headers), { trustProxyHops: 9 })).toBe('6.6.6.6');
  });
  it('falls back to the socket address with no headers', () => {
    expect(resolveClientIp(req({}), { trustProxyHops: 1 })).toBe('10.0.0.1');
  });
});

describe('createConnectionLimiter', () => {
  it('caps per key and frees slots on release', () => {
    const l = createConnectionLimiter(2);
    expect(l.acquire('a')).toBe(true);
    expect(l.acquire('a')).toBe(true);
    expect(l.acquire('a')).toBe(false);
    expect(l.acquire('b')).toBe(true);
    l.release('a');
    expect(l.acquire('a')).toBe(true);
    l.release('a'); l.release('a'); l.release('b');
    expect(l.size()).toBe(0);
  });
});
