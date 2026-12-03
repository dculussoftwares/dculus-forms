import { describe, expect, it } from 'vitest';
import { toBrowserPresignedUrl } from '../presignedUrl.js';

const signed =
  'http://minio:9000/dculus-private/files/a%20b.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc123';

describe('toBrowserPresignedUrl', () => {
  it('returns the URL untouched when no origin is configured (cloud)', () => {
    expect(toBrowserPresignedUrl(signed, undefined)).toBe(signed);
  });

  it('swaps only the origin, keeping path and signature intact', () => {
    expect(toBrowserPresignedUrl(signed, 'https://files.example.com')).toBe(
      'https://files.example.com/dculus-private/files/a%20b.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc123'
    );
  });

  it('keeps an explicit port on the browser origin', () => {
    expect(toBrowserPresignedUrl(signed, 'http://localhost:9000')).toMatch(
      /^http:\/\/localhost:9000\/dculus-private\//
    );
  });
});
