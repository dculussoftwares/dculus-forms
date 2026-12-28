import { describe, expect, it } from 'vitest';
import { scrubForSentry } from '../sentryScrub.js';

const callback = '/api/integrations/google/callback';
const query = 'code=SECRET&state=SECRET';

describe('scrubForSentry', () => {
  it('cleans an error event and keeps the paths', () => {
    const event = {
      message: `Cannot GET ${callback}?${query}`,
      request: {
        url: `https://api.test${callback}?${query}`,
        query_string: query,
        method: 'GET',
        headers: { referer: `https://app.test/start?ticket=SECRET`, host: 'api.test' },
      },
      exception: { values: [{ value: `fetch "https://provider.test/token?access_token=SECRET" failed` }] },
      breadcrumbs: [{ category: 'http', data: { url: 'https://provider.test/files', 'http.query': '?key=SECRET' } }],
    };
    const result = scrubForSentry(event);
    expect(JSON.stringify(result)).not.toContain('SECRET');
    expect(result).toEqual({
      message: `Cannot GET ${callback}`,
      request: {
        url: `https://api.test${callback}`,
        method: 'GET',
        headers: { referer: 'https://app.test/start', host: 'api.test' },
      },
      exception: { values: [{ value: 'fetch "https://provider.test/token" failed' }] },
      breadcrumbs: [{ category: 'http', data: { url: 'https://provider.test/files' } }],
    });
  });

  it('cleans a transaction and its spans', () => {
    const attributes = {
      'url.full': `https://api.test${callback}?${query}`,
      'url.query': query,
      'url.path': callback,
      'http.url': `http://localhost:4000${callback}?${query}`,
      'http.target': `${callback}?${query}`,
      'http.query': query,
      'http.status_code': 500,
    };
    const cleaned = {
      'url.full': `https://api.test${callback}`,
      'url.path': callback,
      'http.url': `http://localhost:4000${callback}`,
      'http.target': callback,
      'http.status_code': 500,
    };
    expect(
      scrubForSentry({
        type: 'transaction',
        transaction: `GET ${callback}?${query}`,
        contexts: { trace: { data: attributes } },
        spans: [{ description: `GET https://provider.test/files?access_token=SECRET`, data: attributes }],
      })
    ).toEqual({
      type: 'transaction',
      transaction: `GET ${callback}`,
      contexts: { trace: { data: cleaned } },
      spans: [{ description: 'GET https://provider.test/files', data: cleaned }],
    });
  });

  it('cleans a request target in a message, also without a name', () => {
    expect(scrubForSentry('Cannot GET /x?SECRET now')).toBe('Cannot GET /x now');
  });

  it.each([
    'Is this ok? a=b',
    'const pattern = /^a?b=c$/;',
    'value ? left : right',
    'SELECT 1 WHERE a = $1',
    'https://api.test/plain',
  ])('leaves %j alone', (text) => {
    expect(scrubForSentry(text)).toBe(text);
  });

  it('leaves the SDK its own data, does not change the input and keeps other values', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const date = new Date(0);
    const event = { sdkProcessingMetadata: cyclic, timestamp: 1, ok: true, none: null, date, url: '/a?b=c' };
    const result = scrubForSentry(event);
    expect(result.sdkProcessingMetadata).toBe(cyclic);
    expect(result).toMatchObject({ timestamp: 1, ok: true, none: null, date, url: '/a' });
    expect(event.url).toBe('/a?b=c');
  });

  const kept = { 'content-type': 'application/json', 'User-Agent': 'node', origin: 'https://app.test' };

  it.each([
    'cookie',
    'Set-Cookie',
    'Authorization',
    'proxy-authorization',
    'x-api-key',
    'x-dculus-signature',
    'cf-connecting-ip',
    'x-forwarded-for',
    'x-real-ip',
    'x-something-new',
  ])('drops the %s header everywhere and keeps the useful ones', (name) => {
    const attribute = name.toLowerCase().replaceAll('-', '_');
    const event = {
      request: { headers: { ...kept, [name]: 'SECRET' } },
      contexts: {
        response: { headers: { ...kept, [name]: 'SECRET' } },
        trace: {
          data: {
            [`http.request.header.${attribute}`]: 'SECRET',
            [`http.response.header.${attribute}`]: ['SECRET'],
            'http.request.header.content_type': 'application/json',
          },
        },
      },
    };
    expect(scrubForSentry(event)).toEqual({
      request: { headers: kept },
      contexts: { response: { headers: kept }, trace: { data: { 'http.request.header.content_type': 'application/json' } } },
    });
  });

  it('drops the body and cookies of a request but not the data of spans and breadcrumbs', () => {
    expect(
      scrubForSentry({
        request: { method: 'POST', data: '{"password":"SECRET"}', cookies: { session: 'SECRET' } },
        breadcrumbs: [{ data: { status_code: 200 } }],
        spans: [{ data: { 'http.request.body.data': 'SECRET', 'graphql.variables': 'SECRET', 'graphql.operation.name': 'Q' } }],
      })
    ).toEqual({
      request: { method: 'POST' },
      breadcrumbs: [{ data: { status_code: 200 } }],
      spans: [{ data: { 'graphql.operation.name': 'Q' } }],
    });
  });

  it.each(['http.client_ip', 'net.peer.ip', 'client.address', 'user.ip_address'])('drops the address in %s', (key) => {
    expect(scrubForSentry({ attributes: { [key]: '203.0.113.1', 'net.host.port': 4000 } })).toEqual({
      attributes: { 'net.host.port': 4000 },
    });
  });
});
