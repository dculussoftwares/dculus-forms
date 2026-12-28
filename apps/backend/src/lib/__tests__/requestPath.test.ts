import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { requestPath } from '../requestPath.js';

describe('requestPath', () => {
  it('drops the query string and keeps the mounted path', () => {
    expect(requestPath({ originalUrl: '/api/integrations/google/callback?code=c&state=s', url: '/callback?code=c' })).toBe(
      '/api/integrations/google/callback'
    );
    expect(requestPath({ url: '/health' })).toBe('/health');
  });

  it('is what the request log prints', () => {
    const source = readFileSync(new URL('../../index.ts', import.meta.url), 'utf8');
    expect(source).toContain("morgan.token('path', requestPath)");
    expect(source.match(/app\.use\(morgan\('([^']*)'/)?.[1]).not.toMatch(/:url|:referrer/);
  });
});
