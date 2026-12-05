/**
 * Hosts the app may send the browser to for Chargebee hosted checkout and the
 * self-serve portal: Chargebee's own domain, and our Chargebee custom domain
 * (billing.dculus.com, a CNAME to Chargebee managed in dculus-infra).
 */
const CHARGEBEE_CUSTOM_DOMAINS = ['billing.dculus.com'];

/** True for an https URL on chargebee.com, a subdomain of it, or our Chargebee custom domain. */
export function isChargebeeUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname;
    return (
      host === 'chargebee.com' ||
      host.endsWith('.chargebee.com') ||
      CHARGEBEE_CUSTOM_DOMAINS.includes(host)
    );
  } catch {
    return false;
  }
}
