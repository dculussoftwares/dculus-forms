import type { FormDesignTokens } from './index.js';

/**
 * Organisation brand kits.
 *
 * A form either follows a kit (its `layout.tokens.kitId` names it) or holds its
 * own copy of the tokens. While it follows one, the server rewrites the form's
 * tokens every time the kit is saved, so every renderer (viewer, builder, share
 * images, PDFs) keeps reading plain `layout.tokens` and never resolves the link.
 *
 * Leaf module: type-only imports, so it is safe in CommonJS test runners.
 */

/** Hard cap on kits per organisation (all kits are free; this only bounds the list). */
export const MAX_BRAND_KITS_PER_ORG = 20;

export const BRAND_KIT_NAME_MAX = 60;
export const BRAND_KIT_SENDER_NAME_MAX = 60;
export const BRAND_KIT_THANK_YOU_MAX = 10000;

/** Kit tokens as a form that follows the kit stores them. */
export function linkTokensToKit(kitTokens: FormDesignTokens | undefined, kitId: string): FormDesignTokens {
  const rest: FormDesignTokens = { ...(kitTokens ?? { version: 1 }) };
  delete rest.kitId;
  return { ...rest, version: 1, kitId };
}

/** The same tokens as a standalone copy that no longer follows a kit. */
export function unlinkTokens(tokens: FormDesignTokens | undefined): FormDesignTokens | undefined {
  if (!tokens) return undefined;
  const rest: FormDesignTokens = { ...tokens };
  delete rest.kitId;
  return Object.keys(rest).some((key) => key !== 'version') ? { ...rest, version: 1 } : undefined;
}

/** True when two token sets render the same (the `kitId` link is ignored). */
export function sameBrandTokens(a: FormDesignTokens | undefined, b: FormDesignTokens | undefined): boolean {
  const strip = (t: FormDesignTokens | undefined) => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(t ?? {})) {
      if (key !== 'kitId' && key !== 'version' && value !== undefined) out[key] = value;
    }
    return out;
  };
  const left = strip(a);
  const right = strip(b);
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) if (left[key] !== right[key]) return false;
  return true;
}

/** The brand images of a token set (kept when a preset or theme replaces the style). */
export function brandImagesOf(
  tokens: FormDesignTokens | undefined
): Pick<FormDesignTokens, 'logoKey' | 'logoDarkKey' | 'markKey'> {
  const images: Pick<FormDesignTokens, 'logoKey' | 'logoDarkKey' | 'markKey'> = {};
  if (tokens?.logoKey) images.logoKey = tokens.logoKey;
  if (tokens?.logoDarkKey) images.logoDarkKey = tokens.logoDarkKey;
  if (tokens?.markKey) images.markKey = tokens.markKey;
  return images;
}
