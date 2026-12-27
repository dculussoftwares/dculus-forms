/**
 * dculus.com links and the support address belong to the hosted service: people using a
 * self-hosted instance must not be sent there for help.
 *
 * Reads the edition directly, guarding `process`: admin-app renders these templates in the browser.
 */
export const showsVendorLinks = (): boolean =>
  typeof process === 'undefined' || process.env?.DCULUS_EDITION?.trim().toLowerCase() !== 'selfhosted';

/** `lines` in the cloud edition, nothing on a self-hosted instance. */
export const vendorLines = (lines: string): string => (showsVendorLinks() ? lines : '');
