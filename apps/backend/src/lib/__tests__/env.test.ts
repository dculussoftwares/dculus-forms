import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const ORIGINAL_ENV = { ...process.env };

const resetEnv = () => {
  process.env = { ...ORIGINAL_ENV };
};

describe('env config', () => {
  beforeEach(() => {
    vi.resetModules();
    resetEnv();
  });

  afterEach(() => {
    resetEnv();
  });

  it('falls back to safe defaults when NODE_ENV=test', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.PUBLIC_S3_ENDPOINT;
    delete process.env.PUBLIC_S3_ACCESS_KEY;
    delete process.env.PUBLIC_S3_SECRET_KEY;
    delete process.env.PUBLIC_S3_BUCKET_NAME;
    delete process.env.PRIVATE_S3_BUCKET_NAME;
    delete process.env.PUBLIC_S3_CDN_URL;
    delete process.env.PORT;
    delete process.env.EMAIL_HOST;
    delete process.env.EMAIL_PORT;
    delete process.env.EMAIL_USER;
    delete process.env.EMAIL_PASSWORD;
    delete process.env.EMAIL_FROM;
    delete process.env.BETTER_AUTH_SECRET;

    const envModule = await import('../env.js');

    expect(envModule.s3Config).toMatchObject({
      endpoint: 'http://localhost:9000',
      accessKey: 'test-access-key',
      secretKey: 'test-secret-key',
      publicBucketName: 'test-public-bucket',
      privateBucketName: 'test-private-bucket',
      publicCdnUrl: 'http://localhost:9000',
    });
    expect(envModule.authConfig).toMatchObject({
      secret: 'test-only-secret-for-unit-tests-not-used-in-production',
    });
    expect(envModule.appConfig).toMatchObject({
      port: 4000,
      nodeEnv: 'test',
      isDevelopment: false,
      isProduction: false,
    });
    expect(envModule.emailConfig).toMatchObject({
      host: 'some-host',
      port: 587,
      user: 'some-user',
      password: 'some-password',
      from: 'no-reply@dculus.com',
    });
  });

  it('throws when required S3 variables are missing in production', async () => {
    process.env.NODE_ENV = 'production';
    process.env.PUBLIC_S3_ENDPOINT = 'https://s3.example.com';
    process.env.PUBLIC_S3_ACCESS_KEY = 'prod-access';
    process.env.PUBLIC_S3_SECRET_KEY = 'prod-secret';
    process.env.PUBLIC_S3_BUCKET_NAME = 'public';
    process.env.PRIVATE_S3_BUCKET_NAME = 'private';
    delete process.env.PUBLIC_S3_CDN_URL;
    process.env.BETTER_AUTH_SECRET = 'prod-auth-secret-0123456789-abcdefghij';

    await expect(import('../env.js')).rejects.toThrow(
      'Missing required environment variable: PUBLIC_S3_CDN_URL'
    );
  });

  it('builds configs from provided production environment variables', async () => {
    process.env.NODE_ENV = 'production';
    process.env.PUBLIC_S3_ENDPOINT = 'https://s3.example.com';
    process.env.PUBLIC_S3_ACCESS_KEY = 'prod-access';
    process.env.PUBLIC_S3_SECRET_KEY = 'prod-secret';
    process.env.PUBLIC_S3_BUCKET_NAME = 'public';
    process.env.PRIVATE_S3_BUCKET_NAME = 'private';
    process.env.PUBLIC_S3_CDN_URL = 'https://cdn.example.com';
    process.env.BETTER_AUTH_SECRET = 'prod-auth-secret-0123456789-abcdefghij';
    process.env.BETTER_AUTH_URL = 'https://auth.example.com';
    process.env.PORT = '8080';
    process.env.EMAIL_HOST = 'smtp.example.com';
    process.env.EMAIL_PORT = '2525';
    process.env.EMAIL_USER = 'mailer';
    process.env.EMAIL_PASSWORD = 'super-secret';
    process.env.EMAIL_FROM = 'no-reply@example.com';

    const envModule = await import('../env.js');

    expect(envModule.s3Config).toMatchObject({
      endpoint: 'https://s3.example.com',
      accessKey: 'prod-access',
      secretKey: 'prod-secret',
      publicBucketName: 'public',
      privateBucketName: 'private',
      publicCdnUrl: 'https://cdn.example.com',
    });
    expect(envModule.authConfig).toEqual({
      baseUrl: 'https://auth.example.com',
      secret: 'prod-auth-secret-0123456789-abcdefghij',
    });
    expect(envModule.appConfig).toMatchObject({
      port: 8080,
      nodeEnv: 'production',
      isDevelopment: false,
      isProduction: true,
    });
    expect(envModule.emailConfig).toEqual({
      host: 'smtp.example.com',
      port: 2525,
      user: 'mailer',
      password: 'super-secret',
      from: 'no-reply@example.com',
      allowInsecure: false,
    });
  });

  it('rejects a short or placeholder BETTER_AUTH_SECRET in production', async () => {
    process.env.NODE_ENV = 'production';
    process.env.PUBLIC_S3_ENDPOINT = 'https://s3.example.com';
    process.env.PUBLIC_S3_ACCESS_KEY = 'prod-access';
    process.env.PUBLIC_S3_SECRET_KEY = 'prod-secret';
    process.env.PUBLIC_S3_BUCKET_NAME = 'public';
    process.env.PRIVATE_S3_BUCKET_NAME = 'private';
    process.env.PUBLIC_S3_CDN_URL = 'https://cdn.example.com';

    process.env.BETTER_AUTH_SECRET = 'too-short';
    await expect(import('../env.js')).rejects.toThrow('at least 32 characters');

    vi.resetModules();
    process.env.BETTER_AUTH_SECRET = 'test-only-secret-for-unit-tests-not-used-in-production';
    await expect(import('../env.js')).rejects.toThrow('known placeholder');
  });

  it('refuses NODE_ENV=test against a non-local auth URL or database', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.BETTER_AUTH_SECRET;
    process.env.BETTER_AUTH_URL = 'https://forms.example.com';
    await expect(import('../env.js')).rejects.toThrow('local BETTER_AUTH_URL');

    vi.resetModules();
    process.env.BETTER_AUTH_URL = 'http://localhost:4000';
    process.env.DATABASE_URL = 'postgresql://user:pw@db.prod.example.com:5432/app';
    await expect(import('../env.js')).rejects.toThrow('local DATABASE_URL');
  });

  it('allows NODE_ENV=test against local services', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.BETTER_AUTH_SECRET;
    delete process.env.BETTER_AUTH_URL;
    process.env.DATABASE_URL = 'postgresql://user:pw@127.0.0.1:5543/dculus_forms';
    await expect(import('../env.js')).resolves.toBeDefined();
  });

  it('parses reverse-proxy settings', async () => {
    process.env.NODE_ENV = 'test';
    process.env.TRUST_PROXY_HOPS = '2';
    process.env.AUTH_IP_ADDRESS_HEADERS = 'CF-Connecting-IP, x-real-ip';
    const envModule = await import('../env.js');
    expect(envModule.proxyConfig).toEqual({
      trustProxyHops: 2,
      authIpAddressHeaders: ['cf-connecting-ip', 'x-real-ip'],
    });
  });
});

describe('parsePresignedUrlOrigin', () => {
  beforeEach(() => {
    vi.resetModules();
    process.env = { ...ORIGINAL_ENV, NODE_ENV: 'test' };
  });
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it('is disabled when unset or empty', async () => {
    const { parsePresignedUrlOrigin } = await import('../env.js');
    expect(parsePresignedUrlOrigin(undefined)).toBeUndefined();
    expect(parsePresignedUrlOrigin('  ')).toBeUndefined();
  });

  it('accepts an http(s) origin and drops any path', async () => {
    const { parsePresignedUrlOrigin } = await import('../env.js');
    expect(parsePresignedUrlOrigin('https://files.example.com/')).toBe('https://files.example.com');
    expect(parsePresignedUrlOrigin('http://localhost:9000')).toBe('http://localhost:9000');
  });

  it('rejects a value that is not an http(s) origin at startup', async () => {
    const { parsePresignedUrlOrigin } = await import('../env.js');
    expect(() => parsePresignedUrlOrigin('files.example.com')).toThrow(/S3_PRESIGNED_URL_ORIGIN/);
    expect(() => parsePresignedUrlOrigin('ftp://files.example.com')).toThrow(/S3_PRESIGNED_URL_ORIGIN/);
  });
});
