import { s3Config } from './env.js';

/**
 * Rewrites a signed URL's origin to the one browsers use (S3_PRESIGNED_URL_ORIGIN),
 * keeping path and query (the signature) intact. Unchanged when the variable is
 * unset, which is the cloud setup: R2 is signed and fetched on the same host.
 */
export function toBrowserPresignedUrl(url: string, origin = s3Config.presignedUrlOrigin): string {
  if (!origin) return url;
  const signed = new URL(url);
  const target = new URL(origin);
  signed.protocol = target.protocol;
  signed.hostname = target.hostname;
  // Assign the port separately: setting `host` without one keeps the old port.
  signed.port = target.port;
  return signed.toString();
}
