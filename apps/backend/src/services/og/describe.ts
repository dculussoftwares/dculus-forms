/**
 * Turns a stored form schema (plain JSON) into the few facts a share image or
 * gallery card shows: the respondent-facing headline, the first questions, counts.
 * Pure — no I/O — so it is unit-tested directly.
 */
import { sanitizeDesignTokens, stripRecallTokens } from '@dculus/types';
import { mentionSpansToRecallTokens } from '@dculus/utils';

export type MockFieldKind = 'text' | 'long' | 'choice' | 'multi' | 'select' | 'file' | 'date' | 'phone' | 'rating' | 'signature';

export interface MockField {
  kind: MockFieldKind;
  label: string;
  options: string[];
  required: boolean;
  /** Fields sharing a gridId render side by side. */
  gridId?: string;
}

export interface SchemaSummary {
  layoutCode: string;
  headline?: string;
  intro?: string;
  ctaLabel?: string;
  fields: MockField[];
  questionCount: number;
  pageCount: number;
  minutes: number;
  backgroundImageKey?: string;
  /** Hex sampled from the background photo, if the builder stored one. */
  tint?: string;
  /** `layout.tokens.primaryColor`, when the form is branded. */
  brand?: string;
  /** Brand kit logo key (the dark variant for dark forms), when set. */
  logoKey?: string;
  dark: boolean;
}

const KIND: Record<string, MockFieldKind> = {
  text_input_field: 'text',
  email_field: 'text',
  number_field: 'text',
  text_area_field: 'long',
  radio_field: 'choice',
  checkbox_field: 'multi',
  select_field: 'select',
  file_upload_field: 'file',
  date_field: 'date',
  phone_number_field: 'phone',
  rating_field: 'rating',
  url_field: 'text',
  time_field: 'text',
  yes_no_field: 'choice',
  slider_field: 'text',
  image_choice_field: 'choice',
  signature_field: 'signature',
  matrix_field: 'choice',
  // A stack of address boxes reads as text; a ranking is drawn as its list of options
  address_field: 'text',
  ranking_field: 'choice',
};

/** Rough seconds per answer, for "about N min". */
const SECONDS: Record<MockFieldKind, number> = {
  text: 12,
  phone: 12,
  rating: 6,
  date: 10,
  select: 8,
  choice: 8,
  multi: 12,
  long: 45,
  file: 30,
  signature: 15,
};

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };

/** One pass over the text, so "&amp;lt;" stays "&lt;" (no double unescaping). */
const decode = (s: string): string => s.replace(/&(nbsp|amp|lt|gt|quot|apos|#39);/g, (_m, name: string) => ENTITIES[name]);

const stripTags = (html: string): string =>
  stripRecallTokens(
    decode(mentionSpansToRecallTokens(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
  );

/** First heading and first paragraph of the intro rich text. */
export const introFromHtml = (html: unknown): { headline?: string; intro?: string } => {
  if (typeof html !== 'string' || !html.trim()) return {};
  const heading = html.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
  const paragraph = html.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  const headline = heading ? stripTags(heading[1]) : undefined;
  const intro = paragraph ? stripTags(paragraph[1]) : undefined;
  return { headline: headline || undefined, intro: intro || undefined };
};

const HEX = /^#[0-9a-f]{6}$/i;

export const describeSchema = (schema: any): SchemaSummary => {
  const pages: any[] = Array.isArray(schema?.pages) ? schema.pages : [];
  const layout = schema?.layout ?? {};
  const fields: MockField[] = [];
  let seconds = 0;
  let questionCount = 0;

  for (const page of pages) {
    for (const f of Array.isArray(page?.fields) ? page.fields : []) {
      if (!f || f.deleted) continue;
      const kind = KIND[f.type];
      const rawLabel = typeof f.label === 'string' ? f.label.trim() : '';
      if (!kind || !rawLabel) continue;
      questionCount += 1;
      seconds += SECONDS[kind];
      // Nobody has answered anything on a share image, so a quoted answer ({{fieldId}}) is left out
      const label = stripRecallTokens(rawLabel).trim();
      if (!label) continue;
      fields.push({
        kind,
        label,
        // Yes/No has no options array: draw its two buttons (custom labels, else Yes / No)
        options:
          f.type === 'matrix_field'
            ? // A matrix is drawn as its scale points
              (Array.isArray(f.columns) ? f.columns : [])
                .map((c: unknown) => (typeof c === 'string' ? c : (c as { label?: unknown } | null)?.label))
                .filter((label: unknown): label is string => typeof label === 'string' && label.trim() !== '')
            : f.type === 'yes_no_field'
            ? [
                typeof f.yesLabel === 'string' && f.yesLabel.trim() ? f.yesLabel.trim() : 'Yes',
                typeof f.noLabel === 'string' && f.noLabel.trim() ? f.noLabel.trim() : 'No',
              ]
            : Array.isArray(f.options)
              ? f.options.filter((o: unknown) => typeof o === 'string' && o.trim())
              : [],
        required: Boolean(f.validation?.required),
        gridId: typeof f.gridId === 'string' ? f.gridId : undefined,
      });
    }
  }

  const { headline, intro } = introFromHtml(layout.content);
  const theme = String(layout.theme ?? '').toLowerCase();
  const tint = [layout.backgroundDominantColor, layout.customBackGroundColor].find(
    (c) => typeof c === 'string' && HEX.test(c) && c.toLowerCase() !== '#ffffff'
  );

  const primary = layout.tokens?.primaryColor;
  const brand = typeof primary === 'string' && HEX.test(primary) ? primary.toLowerCase() : undefined;
  // Shared token validation (org-logo path, raster extension, length); dark forms
  // use the dark logo like the viewer does, falling back to the regular one
  const brandTokens = sanitizeDesignTokens(layout.tokens);
  const logoKey = (theme === 'dark' ? brandTokens?.logoDarkKey : undefined) ?? brandTokens?.logoKey;

  return {
    layoutCode: typeof layout.code === 'string' ? layout.code : 'L1',
    headline,
    intro,
    ctaLabel: typeof layout.customCTAButtonName === 'string' ? layout.customCTAButtonName.trim() || undefined : undefined,
    fields,
    questionCount,
    pageCount: pages.length,
    minutes: Math.max(1, Math.round(seconds / 60)),
    backgroundImageKey:
      typeof layout.backgroundImageKey === 'string' && layout.backgroundImageKey.trim()
        ? layout.backgroundImageKey.trim()
        : undefined,
    tint,
    brand,
    ...(logoKey ? { logoKey } : {}),
    dark: theme === 'dark',
  };
};
