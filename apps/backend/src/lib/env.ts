import { z } from 'zod';

function requireEnv(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optionalEnv(name: string, fallback?: string): string | undefined {
  return process.env[name] ?? fallback;
}

export interface S3Config {
  endpoint: string;
  /** `auto` suits Cloudflare R2 and most self-hosted servers; AWS S3 needs the bucket's real region. */
  region: string;
  accessKey: string;
  secretKey: string;
  publicBucketName: string;
  privateBucketName: string;
  publicCdnUrl: string;
  /** Path-style bucket URLs, needed by MinIO and most self-hosted S3 servers. R2 does not need it. */
  forcePathStyle: boolean;
  /** Mark public files `public-read`. S3_DISABLE_ACL=true for AWS buckets, which refuse ACLs by default. */
  usePublicAcl: boolean;
  /**
   * Origin browsers use for signed download URLs, when it differs from `endpoint`
   * (self-hosted: the backend signs for http://storage:9000, browsers reach the same
   * server through the reverse proxy, which forwards the signed Host unchanged).
   */
  presignedUrlOrigin: string | undefined;
}

/**
 * S3_PRESIGNED_URL_ORIGIN must be an http(s) origin such as https://files.example.com.
 * Checked at startup so a typo fails here, not on the first download link.
 * Unset or empty disables the rewrite. Exported for unit tests.
 */
export function parsePresignedUrlOrigin(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  const result = z.url({ protocol: /^https?$/ }).safeParse(value);
  if (!result.success) {
    throw new Error(`S3_PRESIGNED_URL_ORIGIN must be an http(s) origin, got "${value}"`);
  }
  return new URL(value).origin;
}

export interface AuthConfig {
  baseUrl: string;
  secret: string;
}

export interface AppConfig {
  port: number;
  nodeEnv: string;
  isDevelopment: boolean;
  isProduction: boolean;
}

export interface EmailConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
  /** EMAIL_ALLOW_INSECURE=true: do not require TLS (a relay on a trusted private network). */
  allowInsecure: boolean;
}

export interface ChargebeeConfig {
  webhookPassword: string | undefined;
}

// Determine environment early to use in config
const nodeEnv = optionalEnv('NODE_ENV', 'development')!;
const isTest = nodeEnv === 'test';

const TEST_FALLBACK_AUTH_SECRET = 'test-only-secret-for-unit-tests-not-used-in-production';
const MIN_AUTH_SECRET_LENGTH = 32;
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'host.docker.internal']);
const PLACEHOLDER_SECRET_PATTERN = /^(secret|changeme|change-me|password|your[-_ ]?secret|your[-_ ]?auth[-_ ]?secret|test|default)$/i;

function extractHostname(value: string): string | undefined {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return /@([^:/?#]+)/.exec(value)?.[1]?.toLowerCase();
  }
}

/**
 * Throws when the auth secret is a weak/placeholder value. The built-in test
 * fallback is only tolerated when NODE_ENV=test. Exported for unit tests.
 */
export function assertStrongAuthSecret(secret: string, testMode: boolean): void {
  if (testMode && secret === TEST_FALLBACK_AUTH_SECRET) return;
  if (secret === TEST_FALLBACK_AUTH_SECRET || PLACEHOLDER_SECRET_PATTERN.test(secret)) {
    throw new Error('BETTER_AUTH_SECRET is a known placeholder value; set a unique random secret');
  }
  if (secret.length < MIN_AUTH_SECRET_LENGTH) {
    throw new Error(`BETTER_AUTH_SECRET must be at least ${MIN_AUTH_SECRET_LENGTH} characters long`);
  }
}

/**
 * NODE_ENV=test relaxes email verification, org limits, rate limiting and uses a
 * public fallback secret, so refuse to run that mode against anything non-local.
 * Exported for unit tests.
 */
export function assertTestModeIsLocal(baseUrl: string, databaseUrl: string | undefined): void {
  const baseHost = extractHostname(baseUrl);
  if (!baseHost || !LOCAL_HOSTNAMES.has(baseHost)) {
    throw new Error('NODE_ENV=test is only allowed with a local BETTER_AUTH_URL (localhost)');
  }
  if (databaseUrl) {
    const dbHost = extractHostname(databaseUrl);
    if (!dbHost || !LOCAL_HOSTNAMES.has(dbHost)) {
      throw new Error('NODE_ENV=test is only allowed with a local DATABASE_URL (localhost)');
    }
  }
}

export const s3Config: S3Config = {
  region: optionalEnv('S3_REGION')?.trim() || 'auto',
  endpoint: isTest ? optionalEnv('PUBLIC_S3_ENDPOINT', 'http://localhost:9000')! : requireEnv('PUBLIC_S3_ENDPOINT'),
  accessKey: isTest ? optionalEnv('PUBLIC_S3_ACCESS_KEY', 'test-access-key')! : requireEnv('PUBLIC_S3_ACCESS_KEY'),
  secretKey: isTest ? optionalEnv('PUBLIC_S3_SECRET_KEY', 'test-secret-key')! : requireEnv('PUBLIC_S3_SECRET_KEY'),
  publicBucketName: isTest ? optionalEnv('PUBLIC_S3_BUCKET_NAME', 'test-public-bucket')! : requireEnv('PUBLIC_S3_BUCKET_NAME'),
  privateBucketName: isTest ? optionalEnv('PRIVATE_S3_BUCKET_NAME', 'test-private-bucket')! : requireEnv('PRIVATE_S3_BUCKET_NAME'),
  publicCdnUrl: isTest ? optionalEnv('PUBLIC_S3_CDN_URL', 'http://localhost:9000')! : requireEnv('PUBLIC_S3_CDN_URL'),
  forcePathStyle: optionalEnv('S3_FORCE_PATH_STYLE') === 'true',
  usePublicAcl: optionalEnv('S3_DISABLE_ACL') !== 'true',
  presignedUrlOrigin: parsePresignedUrlOrigin(optionalEnv('S3_PRESIGNED_URL_ORIGIN')),
};

export const authConfig: AuthConfig = {
  baseUrl: optionalEnv('BETTER_AUTH_URL', 'http://localhost:4000')!,
  secret: isTest
    ? optionalEnv('BETTER_AUTH_SECRET', TEST_FALLBACK_AUTH_SECRET)!
    : requireEnv('BETTER_AUTH_SECRET'),
};

assertStrongAuthSecret(authConfig.secret, isTest);
if (isTest) {
  assertTestModeIsLocal(authConfig.baseUrl, optionalEnv('DATABASE_URL'));
}

export interface ProxyConfig {
  /** Number of trusted reverse-proxy hops in front of the backend (Express `trust proxy`). */
  trustProxyHops: number | undefined;
  /** Headers better-auth should read the client IP from (e.g. `cf-connecting-ip`). */
  authIpAddressHeaders: string[] | undefined;
}

const parsedTrustProxyHops = parseInt(optionalEnv('TRUST_PROXY_HOPS', '')!, 10);
const parsedIpHeaders = optionalEnv('AUTH_IP_ADDRESS_HEADERS')
  ?.split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

export const proxyConfig: ProxyConfig = {
  trustProxyHops:
    Number.isInteger(parsedTrustProxyHops) && parsedTrustProxyHops > 0 ? parsedTrustProxyHops : undefined,
  authIpAddressHeaders: parsedIpHeaders && parsedIpHeaders.length > 0 ? parsedIpHeaders : undefined,
};

export const appConfig: AppConfig = {
  port: parseInt(optionalEnv('PORT', '4000')!, 10),
  nodeEnv,
  isDevelopment: nodeEnv === 'development',
  isProduction: nodeEnv === 'production',
};

export const emailConfig: EmailConfig = {
  host: optionalEnv('EMAIL_HOST', 'some-host')!,
  port: parseInt(optionalEnv('EMAIL_PORT', '587')!, 10),
  user: optionalEnv('EMAIL_USER', 'some-user')!,
  password: optionalEnv('EMAIL_PASSWORD', 'some-password')!,
  from: optionalEnv('EMAIL_FROM', 'no-reply@dculus.com')!,
  allowInsecure: optionalEnv('EMAIL_ALLOW_INSECURE') === 'true',
};

export const chargebeeConfig: ChargebeeConfig = {
  webhookPassword: optionalEnv('CHARGEBEE_WEBHOOK_PASSWORD'),
};

export interface GoogleConfig {
  clientId: string | undefined;
  clientSecret: string | undefined;
}

export const googleConfig: GoogleConfig = {
  clientId: optionalEnv('GOOGLE_CLIENT_ID'),
  clientSecret: optionalEnv('GOOGLE_CLIENT_SECRET'),
};

/**
 * Cloudflare Turnstile bot protection. Read lazily so the secret can be rotated
 * without a code change and tests can set it per case. When the Turnstile secret
 * is unset, verification is skipped (and the viewer has no site key either).
 */
export const botProtectionConfig = {
  get turnstileSecretKey(): string | undefined {
    return optionalEnv('TURNSTILE_SECRET_KEY') || undefined;
  },
  /** HMAC key for bot-check passes; falls back to a key derived from the auth secret. */
  get passSecret(): string {
    return optionalEnv('BOT_PASS_SECRET') || authConfig.secret;
  },
};
