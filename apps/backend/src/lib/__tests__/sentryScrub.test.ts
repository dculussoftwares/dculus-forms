import { describe, expect, it } from 'vitest';
import { withoutQueryStrings } from '../sentryScrub.js';

const callback = '/api/integrations/google/callback';
const query = 'code=SECRET&state=SECRET';

describe('withoutQueryStrings', () => {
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
    const result = withoutQueryStrings(event);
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
      withoutQueryStrings({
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

  it.each([
    'Is this ok? a=b',
    'const pattern = /^a?b=c$/;',
    'value ? left : right',
    'SELECT 1 WHERE a = $1',
    'https://api.test/plain',
  ])('leaves %j alone', (text) => {
    expect(withoutQueryStrings(text)).toBe(text);
  });

  it('leaves the SDK its own data, does not change the input and keeps other values', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const date = new Date(0);
    const event = { sdkProcessingMetadata: cyclic, timestamp: 1, ok: true, none: null, date, url: '/a?b=c' };
    const result = withoutQueryStrings(event);
    expect(result.sdkProcessingMetadata).toBe(cyclic);
    expect(result).toMatchObject({ timestamp: 1, ok: true, none: null, date, url: '/a' });
    expect(event.url).toBe('/a?b=c');
  });
});
