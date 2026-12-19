import type { FormDesignTokens } from '@dculus/types';
import { getImageUrl } from '@dculus/utils';
import { getCdnEndpoint } from '../../../lib/config';

export type BrandImageKey = 'logoKey' | 'logoDarkKey' | 'markKey';

/** Public URL of a brand image key, or null. */
export function brandImageUrl(key: string | undefined | null): string | null {
  if (!key) return null;
  const cdn = getCdnEndpoint();
  return cdn ? getImageUrl(key, cdn) || null : null;
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Plain text (one paragraph per line) as thank-you HTML. */
export function thankYouTextToHtml(text: string): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length ? lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('') : null;
}

/** Thank-you HTML as plain text for editing (parsed, never inserted into the page). */
export function thankYouHtmlToText(html: string | null | undefined): string {
  if (!html) return '';
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  body.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  body.querySelectorAll('p, h1, h2, h3, h4, h5, h6, div, li').forEach((el) => el.append('\n'));
  return (body.textContent ?? '')
    .split('\n')
    .map((line) => line.replace(/\u00a0/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/** Style tokens replaced, brand images kept (presets and resets must not drop the logo). */
export function withBrandImages(
  style: FormDesignTokens | undefined,
  images: Pick<FormDesignTokens, BrandImageKey> | undefined
): FormDesignTokens {
  const next: Record<string, unknown> = { ...(style ?? {}), version: 1 };
  delete next.kitId;
  for (const key of ['logoKey', 'logoDarkKey', 'markKey'] as const) {
    if (images?.[key]) next[key] = images[key];
    else delete next[key];
  }
  return next as unknown as FormDesignTokens;
}

const nameKey = (name: string) => name.trim().toLowerCase();

/** True when another kit of the organisation already uses `name` (case-insensitive). */
export function isKitNameTaken(name: string, kits: Array<{ id: string; name: string }>, exceptId?: string): boolean {
  const key = nameKey(name);
  return kits.some((kit) => kit.id !== exceptId && nameKey(kit.name) === key);
}

/** `base`, or `base 2`, `base 3`... when the name is taken already (kept within the 60 character limit). */
export function uniqueKitName(base: string, kits: Array<{ id: string; name: string }>): string {
  const trimmed = base.trim().slice(0, 60);
  if (!isKitNameTaken(trimmed, kits)) return trimmed;
  for (let n = 2; n < 1000; n++) {
    const suffix = ` ${n}`;
    const candidate = `${trimmed.slice(0, 60 - suffix.length)}${suffix}`;
    if (!isKitNameTaken(candidate, kits)) return candidate;
  }
  return trimmed;
}
