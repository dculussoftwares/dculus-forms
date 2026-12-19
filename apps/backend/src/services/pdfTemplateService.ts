import { trackFormEvent } from '../lib/productAnalyticsContext.js';
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, dirname, join, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Prisma } from '#prisma-client';
import { checkTemplate, getDefaultFont, BLANK_PDF, type Font, type Template } from '@pdfme/common';
import { generate } from '@pdfme/generator';
import {
  text,
  multiVariableText,
  image,
  svg,
  line,
  rectangle,
  ellipse,
  table,
  date,
  time,
  dateTime,
  barcodes,
} from '@pdfme/schemas';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import sharp from 'sharp';
import {
  FieldType,
  formatAddressValue,
  formatRankingValue,
  formatYesNoValue,
  isCompleteRanking,
  normalizeAddressConfig,
  normalizeAddressValue,
  isLayoutField,
  isStoredTimeValue,
  isStoredUrlValue,
  isTimeInRange,
  isYesNoValue,
  isSliderValueValid,
  normalizeImageChoiceMultiple,
  normalizeSliderConfig,
  snapSliderValue,
  formatMatrixAnswer,
  normalizeMatrixConfig,
  normalizeRatingConfig,
  normalizeTimeConfig,
  normalizeTimeValue,
  normalizeUrlValue,
  resolveLabelForDisplay,
  SIGNATURE_MAX_FILE_BYTES,
  sanitizeDesignTokens,
} from '@dculus/types';
import { substitutePlaceholdersPlainText, createFieldLabelsMap } from '@dculus/utils';
import { downloadFileBuffer } from './fileUploadService.js';
import { detectFileType } from '../lib/fileSignature.js';
import { pdfTemplateRepository, createPdfTemplateRepository } from '../repositories/index.js';
import { withPrisma } from '../repositories/baseRepository.js';
import { logger } from '../lib/logger.js';

/**
 * PDF Template service — validation and per-response PDF generation for
 * pdfme-based templates (see PdfTemplate model).
 *
 * Templates built on an uploaded base PDF are stored with `basePdf: null`
 * (the PDF itself lives in the private R2 bucket under `fileKey`); blank
 * templates keep their `{ width, height, padding }` basePdf inline.
 */

// Element plugins available at generation time — superset of the designer palette
// (v6 requires non-text schema types to be passed explicitly via `plugins`)
export const PDF_GENERATOR_PLUGINS = {
  text,
  multiVariableText,
  image,
  svg,
  line,
  rectangle,
  ellipse,
  table,
  date,
  time,
  dateTime,
  qrcode: barcodes.qrcode,
};

/**
 * Font name bound-field elements reference (must match PDF_FIELD_FONT_NAME
 * in form-app's fieldBinding.ts). Noto Sans Tamil covers Tamil AND basic
 * Latin, so it renders any answer regardless of script — pdfme's default
 * Roboto has no Tamil glyphs.
 */
export const TAMIL_FONT_NAME = 'NotoSansTamil';

/**
 * PDF Template CRUD — thin pass-throughs onto pdfTemplateRepository. Business
 * rules (name validation, the per-form template cap, fileKey ownership
 * checks, template JSON validation) stay in the resolver; this layer is only
 * the data-access boundary.
 */

export const listTemplates = async (formId: string) =>
  pdfTemplateRepository.listByForm(formId);

export const getTemplateById = async (id: string) =>
  pdfTemplateRepository.findById(id);

export const countTemplates = async (formId: string) =>
  pdfTemplateRepository.countByForm(formId);

export const createTemplate = async (data: Prisma.PdfTemplateCreateArgs['data']) =>
  pdfTemplateRepository.createTemplate(data);

export const updateTemplate = async (
  id: string,
  data: Prisma.PdfTemplateUpdateArgs['data']
) => pdfTemplateRepository.updateTemplate(id, data);

export const deleteTemplate = async (id: string) =>
  pdfTemplateRepository.deleteTemplate(id);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

let cachedFonts: Font | null = null;

/**
 * Resolves any asset path relative to the backend's `assets/` directory.
 * Works across dev (tsx), vitest tests, and built production distributions
 * (dist/apps/backend/src/services/ or Docker container working directory).
 */
export function resolveAssetPath(subPath = ''): string {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const normalized = subPath.replace(/^\/+/, '');
  const candidates = [
    // Production built layout: dist/apps/backend/src/services -> apps/backend/assets/...
    resolve(currentDir, '../../../../assets', normalized),
    // Copied to dist/apps/backend/assets OR dev/test layout (src/services -> assets/...)
    resolve(currentDir, '../../assets', normalized),
    // Relative to process.cwd() (e.g. Docker container or local apps/backend)
    resolve(process.cwd(), 'assets', normalized),
    // Relative to process.cwd() when run from monorepo root
    resolve(process.cwd(), 'apps/backend/assets', normalized),
  ];

  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[1];
}

/**
 * Resolves a font file located in the backend's `assets/fonts/` directory.
 */
export function resolveFontPath(fontFileName: string): string {
  const fontPath = resolveAssetPath(join('fonts', fontFileName));
  if (!existsSync(fontPath)) {
    throw new Error(`Font file "${fontFileName}" not found at "${fontPath}"`);
  }
  return fontPath;
}

/**
 * Locate the bundled Noto Sans Tamil font across environments.
 * Maintained as an alias to resolveFontPath for backward compatibility.
 */
export function resolveTamilFontPath(): string {
  return resolveFontPath('NotoSansTamil-Regular.ttf');
}

/**
 * Reset cached font map in memory (useful for testing).
 */
export function _resetCachedFontsForTesting(): void {
  cachedFonts = null;
}

/**
 * pdfme font map for generation: default Roboto (fallback) plus any fonts
 * discovered in the backend's committed `assets/fonts` directory (e.g. Noto Sans Tamil).
 */
export async function getPdfFonts(): Promise<Font> {
  if (cachedFonts) return cachedFonts;

  const fontMap: Font = { ...getDefaultFont() };
  const fontsDir = resolveAssetPath('fonts');

  if (existsSync(fontsDir)) {
    const files = readdirSync(fontsDir);
    for (const file of files) {
      const ext = extname(file).toLowerCase();
      if (ext === '.ttf' || ext === '.otf') {
        const fontPath = join(fontsDir, file);
        const data = await readFile(fontPath);
        const fullName = basename(file, ext);
        const cleanName = fullName.replace(/[-_]regular$/i, '');

        fontMap[fullName] = { data };
        if (cleanName && cleanName !== fullName) {
          fontMap[cleanName] = { data };
        }
      }
    }
  }

  cachedFonts = fontMap;
  return cachedFonts;
}

/**
 * Strip the (potentially multi-MB base64) uploaded base PDF out of a template
 * before persisting. Blank-page basePdf objects ({ width, height, padding })
 * are kept inline.
 */
export function stripBasePdf(template: any, hasUploadedPdf: boolean): any {
  if (!template || typeof template !== 'object') return template;
  if (!hasUploadedPdf) return template;
  return { ...template, basePdf: null };
}

/**
 * Validate a pdfme template JSON with checkTemplate(). Stored/incoming
 * templates for uploaded PDFs have basePdf stripped, so validate against
 * BLANK_PDF in that case. Blank-page templates must supply their own
 * basePdf ({ width, height, padding }) — a missing one is a genuine
 * validation failure, not something to silently paper over, since the
 * unrepaired template would otherwise pass validation here but fail
 * later at generation time.
 */
export const PDF_TEMPLATE_LIMITS = {
  maxPages: 100,
  maxElementsPerPage: 500,
  maxElementsTotal: 2000,
  maxContentChars: 100_000,
  minPageMm: 10,
  maxPageMm: 2000,
  maxNameChars: 200,
  maxFileNameChars: 255,
} as const;

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function assertBlankPdfShape(basePdf: unknown): void {
  const { minPageMm, maxPageMm } = PDF_TEMPLATE_LIMITS;
  if (!basePdf || typeof basePdf !== 'object' || Array.isArray(basePdf) || ArrayBuffer.isView(basePdf)) {
    throw new Error('basePdf must be a blank page definition { width, height, padding }');
  }
  const { width, height, padding } = basePdf as { width?: unknown; height?: unknown; padding?: unknown };
  if (!isFiniteNumber(width) || !isFiniteNumber(height) || width < minPageMm || width > maxPageMm || height < minPageMm || height > maxPageMm) {
    throw new Error(`Page width and height must be between ${minPageMm} and ${maxPageMm} mm`);
  }
  if (!Array.isArray(padding) || padding.length !== 4 || !padding.every((p) => isFiniteNumber(p) && p >= 0)) {
    throw new Error('Page padding must be four non-negative numbers');
  }
  if (padding[0] + padding[2] >= height || padding[1] + padding[3] >= width) {
    throw new Error('Page padding leaves no content area');
  }
}

function assertTemplateBounds(template: any): void {
  const { maxPages, maxElementsPerPage, maxElementsTotal, maxContentChars } = PDF_TEMPLATE_LIMITS;
  const pages: unknown[] = Array.isArray(template?.schemas) ? template.schemas : [];
  if (pages.length > maxPages) throw new Error(`A template can have at most ${maxPages} pages`);
  let total = 0;
  for (const page of pages) {
    const elements: unknown[] = Array.isArray(page) ? page : [];
    if (elements.length > maxElementsPerPage) throw new Error(`A page can have at most ${maxElementsPerPage} elements`);
    total += elements.length;
    for (const element of elements) {
      const content = (element as { content?: unknown } | null)?.content;
      if (typeof content === 'string' && content.length > maxContentChars) {
        throw new Error(`Element content is too large (max ${maxContentChars} characters)`);
      }
    }
  }
  if (total > maxElementsTotal) throw new Error(`A template can have at most ${maxElementsTotal} elements`);
}

export function validatePdfTemplate(template: any, hasUploadedPdf: boolean): void {
  if (!template || typeof template !== 'object') throw new Error('Template must be an object');
  // Without an uploaded PDF the base must be a plain blank-page definition: any string/buffer
  // would be parsed as an attacker-supplied PDF at render time.
  if (!hasUploadedPdf) assertBlankPdfShape(template.basePdf);
  assertTemplateBounds(template);
  const candidate = hasUploadedPdf ? { ...template, basePdf: BLANK_PDF } : template;
  checkTemplate(candidate); // throws on invalid template
}

/** Stand-in signature for sample and AI previews (a real one lives in the private bucket). */
export const SAMPLE_SIGNATURE_KEY = 'sample/signature.png';
const SAMPLE_SIGNATURE_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAABQCAAAAAACIqegAAABsUlEQVR42u3aWZLDIAwE0D6E7n9VpvIzlXFYWiCWIc2nyxF6FraBGOnLGgQWWGCBBRZYYIEFFlhggQUWWGCBBRY4oNmrfQvY3tv9YHu2u8GWaTeDH8Y1Ymz3Vo9cBM7iFohxkvf3+H3gcinvBNfqOFmM07yzxTjOGyMuvtZxnnf4wVWdy2AP1+YtJhrTNwQB2Dcod96A+D2XXGKI5JK1MzJuyK37PIJgLvE4Mjp05PQtAPwBbJk9E8cucLGDEHDWViP7JsodYio+cldhfDJcXBeYr4Nw71+wxUS38mD35h/ufYAtKLq5H2fDYraDLjCRfsTujfuWZ05GR3wy//G9KudDnToV/vjLdlS9JUhzwLZw23xCCeCNv9JLil0pwRl/rZfqzpcSfFd0sXdCCdDxfl2/fg4sATy/3+Btid0pwRF/i7cu9qcEPv4mb2ouONMYOO36T8Av7kkJbJx93tgSgOvAdnpDSwBmeWCbvVlcZ0po79/s52aGWHdOoNezKZ0gttEhh4nL2TniwZxAdZGOaCFD7n99iRcw5PTpocACCyywwAILLLDAAgsssMACC3xf+wEvwdjIfyL4QQAAAABJRU5ErkJggg==';

const isStoredSignatureKey = (key: unknown): key is string =>
  typeof key === 'string' && key.startsWith('files/form-response/') && !key.includes('..') && /\.png$/i.test(key);

/**
 * Signature images for image elements bound to a signature field (dculusFieldId on an `image`
 * element): fieldId -> PNG data URL, downloaded from the private bucket. A missing, malformed or
 * unreadable image is skipped so the PDF still renders, with that element left blank.
 */
export async function resolveBoundSignatureImages(
  template: Template,
  deserializedSchema: any,
  responseData: Record<string, any>
): Promise<Record<string, string>> {
  const wanted = new Set<string>();
  for (const page of (template.schemas ?? []) as any[][]) {
    for (const schema of page ?? []) {
      if (schema?.type === 'image' && typeof schema.dculusFieldId === 'string') wanted.add(schema.dculusFieldId);
    }
  }
  const images: Record<string, string> = {};
  if (wanted.size === 0) return images;
  for (const page of deserializedSchema?.pages ?? []) {
    for (const field of page?.fields ?? []) {
      if (!field?.id || field.type !== FieldType.SIGNATURE_FIELD || !wanted.has(field.id)) continue;
      const key = Array.isArray(responseData?.[field.id]) ? responseData[field.id][0] : undefined;
      if (key === SAMPLE_SIGNATURE_KEY) {
        images[field.id] = SAMPLE_SIGNATURE_DATA_URL;
      } else if (isStoredSignatureKey(key)) {
        try {
          const buffer = await downloadFileBuffer(key);
          // The key suffix is client-chosen: only embed real, small PNGs
          if (buffer.length > SIGNATURE_MAX_FILE_BYTES || detectFileType(buffer)?.mimeType !== 'image/png') {
            logger.warn(`PDF: skipped signature image ${key}: not a PNG within the size limit`);
            continue;
          }
          images[field.id] = `data:image/png;base64,${buffer.toString('base64')}`;
        } catch (error) {
          logger.warn(`PDF: could not load signature image ${key}:`, error);
        }
      }
    }
  }
  return images;
}

/**
 * Brand bindings — an `image` element carrying `dculusBrand: 'logo'` shows the
 * form's current brand logo (`layout.tokens.logoKey`), resolved at generation
 * time so a brand kit change reaches future PDFs without editing the template.
 * The element's `content` is display-only (the designer keeps the logo URL or a
 * placeholder there) and never reaches the generator.
 */
export const DCULUS_BRAND_KEY = 'dculusBrand';
export const BRAND_LOGO = 'logo';

export const isBrandLogoSchema = (schema: any): boolean =>
  schema?.type === 'image' && schema?.[DCULUS_BRAND_KEY] === BRAND_LOGO;

/** The form's brand logo key, only when it is a valid public org-logo key. */
export function getFormBrandLogoKey(deserializedSchema: any): string | undefined {
  return sanitizeDesignTokens(deserializedSchema?.layout?.tokens)?.logoKey;
}

const BRAND_LOGO_MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const BRAND_LOGO_MAX_EDGE_PX = 1200;
const BRAND_LOGO_CACHE_TTL_MS = 10 * 60 * 1000;
const BRAND_LOGO_CACHE_MAX_ENTRIES = 100;
// key -> in-flight or settled PNG data URL (null = unusable image). Logo keys are
// per-upload, so a key's bytes never change; the TTL only bounds memory and retries.
const brandLogoCache = new Map<string, { expiresAt: number; value: Promise<string | null> }>();

export function _resetBrandLogoCacheForTesting(): void {
  brandLogoCache.clear();
}

async function fetchBrandLogoDataUrl(key: string): Promise<string | null> {
  try {
    const source = await downloadFileBuffer(key);
    if (source.length > BRAND_LOGO_MAX_SOURCE_BYTES) {
      logger.warn(`PDF: skipped brand logo ${key}: larger than ${BRAND_LOGO_MAX_SOURCE_BYTES} bytes`);
      return null;
    }
    // pdfme embeds PNG/JPEG only: normalise any webp/gif/jpeg upload to a bounded PNG (keeps transparency)
    const png = await sharp(source, { animated: false })
      .rotate()
      .resize(BRAND_LOGO_MAX_EDGE_PX, BRAND_LOGO_MAX_EDGE_PX, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
  } catch (error) {
    logger.warn(`PDF: could not load brand logo ${key}:`, error);
    return null;
  }
}

/** Brand logo as a PNG data URL, cached per key (concurrent callers share one download). */
export function loadBrandLogoDataUrl(key: string): Promise<string | null> {
  const now = Date.now();
  const cached = brandLogoCache.get(key);
  if (cached && cached.expiresAt > now) return cached.value;
  if (cached) brandLogoCache.delete(key);
  if (brandLogoCache.size >= BRAND_LOGO_CACHE_MAX_ENTRIES) {
    // Oldest insertion first
    const oldest = brandLogoCache.keys().next().value;
    if (oldest !== undefined) brandLogoCache.delete(oldest);
  }
  const value = fetchBrandLogoDataUrl(key);
  const entry = { expiresAt: now + BRAND_LOGO_CACHE_TTL_MS, value };
  brandLogoCache.set(key, entry);
  // A failed download is shared by concurrent callers but not cached: the next PDF retries
  void value.then((dataUrl) => {
    if (dataUrl === null && brandLogoCache.get(key) === entry) brandLogoCache.delete(key);
  });
  return value;
}

/**
 * Brand images the template needs (`{ logo: dataUrl }`). Nothing is fetched when
 * the template has no brand element; a form without a usable logo yields `{}` so
 * those elements render blank.
 */
export async function resolveBrandImages(
  template: Template,
  deserializedSchema: any
): Promise<Record<string, string>> {
  const wantsLogo = ((template.schemas ?? []) as any[][]).some((page) => (page ?? []).some(isBrandLogoSchema));
  if (!wantsLogo) return {};
  const key = getFormBrandLogoKey(deserializedSchema);
  if (!key) return {};
  const logo = await loadBrandLogoDataUrl(key);
  return logo ? { [BRAND_LOGO]: logo } : {};
}

/**
 * Brand elements always render from inputs: drop their display-only content and
 * any readOnly/required flag set in the designer, so a stale URL can never reach
 * the generator and a form without a logo never fails a required check.
 */
export function prepareBrandElements(template: Template): Template {
  let changed = false;
  const schemas = ((template.schemas ?? []) as any[][]).map((page) =>
    (page ?? []).map((schema) => {
      if (!isBrandLogoSchema(schema)) return schema;
      changed = true;
      return { ...schema, content: '', readOnly: false, required: false };
    })
  );
  return changed ? ({ ...template, schemas } as Template) : template;
}

/**
 * Format a single response value for PDF text substitution.
 * Mirrors the formatting rules of unifiedExportService (dates, file
 * uploads, phone numbers, arrays).
 */
export function formatResponseValueForPdf(
  value: any,
  fieldType?: FieldType,
  field?: { yesLabel?: string; noLabel?: string; rows?: unknown; columns?: unknown }
): string {
  if (value === null || value === undefined || value === '') return '';

  if (fieldType === FieldType.SIGNATURE_FIELD) {
    // Text bindings can't hold an image; bind an image element to show the signature itself
    return Array.isArray(value) && value.length > 0 ? 'Signed' : '';
  }
  if (fieldType === FieldType.MATRIX_FIELD) {
    return formatMatrixAnswer(normalizeMatrixConfig(field), value);
  }

  if (fieldType === FieldType.FILE_UPLOAD_FIELD && Array.isArray(value)) {
    // Values are arrays of R2 keys — show filenames only
    return value
      .map((key: string) => String(key).split('/').pop() || key)
      .join(', ');
  }

  // A ranking keeps its order in one line: "A > B > C"
  if (fieldType === FieldType.RANKING_FIELD && Array.isArray(value)) {
    return formatRankingValue(value);
  }

  if (Array.isArray(value)) {
    return value.join(', ');
  }

  // An address is an object of parts: one line, in display order
  if (fieldType === FieldType.ADDRESS_FIELD) {
    return formatAddressValue(value);
  }

  const stringValue = String(value);

  switch (fieldType) {
    case FieldType.DATE_FIELD: {
      // YYYY-MM-DD string — parse as local date to avoid UTC day shift
      if (/^\d{4}-\d{2}-\d{2}/.test(stringValue)) {
        const [y, m, d] = stringValue.substring(0, 10).split('-').map(Number);
        return new Date(y, m - 1, d).toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        });
      }
      // Legacy: epoch-ms numeric string
      const timestamp = parseInt(stringValue, 10);
      const dateVal = new Date(timestamp);
      return isNaN(dateVal.getTime())
        ? stringValue
        : dateVal.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    }
    case FieldType.PHONE_NUMBER_FIELD: {
      const parsed = parsePhoneNumberFromString(stringValue);
      return parsed ? parsed.formatInternational() : stringValue;
    }
    case FieldType.YES_NO_FIELD:
      // The label the respondent saw; an unknown stored value is shown as is
      return formatYesNoValue(value, field) || stringValue;
    default:
      return stringValue;
  }
}

/**
 * Build fieldId → formatted-value map for substitution from a deserialized
 * form schema and raw response data.
 */
export function buildSubstitutionValues(
  deserializedSchema: any,
  responseData: Record<string, any>
): Record<string, string> {
  const fieldTypes: Record<string, FieldType> = {};
  const fieldsById: Record<string, { yesLabel?: string; noLabel?: string }> = {};
  for (const page of deserializedSchema?.pages ?? []) {
    for (const field of page?.fields ?? []) {
      if (field?.id) {
        fieldTypes[field.id] = field.type;
        fieldsById[field.id] = field;
      }
    }
  }

  const values: Record<string, string> = {};
  for (const [fieldId, raw] of Object.entries(responseData ?? {})) {
    values[fieldId] = formatResponseValueForPdf(raw, fieldTypes[fieldId], fieldsById[fieldId]);
  }
  return values;
}

/**
 * Deterministic per-field-type sample answers for previewing a template
 * before any real responses exist. Choice fields use the field's own
 * options so the preview reflects the actual form.
 */
export function buildSampleResponseData(deserializedSchema: any): Record<string, any> {
  const data: Record<string, any> = {};
  for (const page of deserializedSchema?.pages ?? []) {
    for (const field of page?.fields ?? []) {
      if (!field?.id || isLayoutField(field)) continue;
      const options: string[] = Array.isArray(field.options) ? field.options : [];
      switch (field.type) {
        case FieldType.RICH_TEXT_FIELD:
          break;
        case FieldType.EMAIL_FIELD:
          data[field.id] = 'sample@example.com';
          break;
        case FieldType.NUMBER_FIELD:
          data[field.id] = 42;
          break;
        case FieldType.DATE_FIELD: {
          const now = new Date();
          const pad = (n: number) => String(n).padStart(2, '0');
          data[field.id] = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
          break;
        }
        case FieldType.PHONE_NUMBER_FIELD:
          data[field.id] = '+14155552671';
          break;
        case FieldType.HIDDEN_FIELD:
          // The field's own fallback reads more like real data than a generic sample
          data[field.id] =
            typeof field.defaultValue === 'string' && field.defaultValue ? field.defaultValue : 'Sample answer';
          break;
        case FieldType.URL_FIELD:
          data[field.id] = 'https://example.com';
          break;
        case FieldType.TIME_FIELD: {
          // Inside the field's own window, so the sample is a valid answer for it
          const { minTime, maxTime } = normalizeTimeConfig(field);
          data[field.id] = minTime ?? maxTime ?? '09:30';
          break;
        }
        case FieldType.YES_NO_FIELD:
          data[field.id] = 'yes';
          break;
        case FieldType.SLIDER_FIELD: {
          // A real position on this slider's own grid: its default, else the middle
          const config = normalizeSliderConfig(field);
          const preset = Number(field.defaultValue);
          data[field.id] =
            field.defaultValue !== '' && isSliderValueValid(preset, config)
              ? preset
              : snapSliderValue((config.minValue + config.maxValue) / 2, config);
          break;
        }
        case FieldType.IMAGE_CHOICE_FIELD:
          data[field.id] = options.length > 0 ? [options[0]] : [];
          break;
        case FieldType.ADDRESS_FIELD: {
          // Only the parts the field shows, so the sample is a valid answer for it
          const sample = normalizeAddressValue(
            {
              line1: '221B Baker Street',
              line2: 'Flat 2',
              city: 'London',
              state: 'Greater London',
              postalCode: 'NW1 6XE',
              country: 'United Kingdom',
            },
            normalizeAddressConfig(field).shownParts
          );
          data[field.id] = sample;
          break;
        }
        case FieldType.RANKING_FIELD:
          // The options as listed: a complete ranking
          data[field.id] = options.length > 0 ? [...options] : ['Option 1', 'Option 2'];
          break;
        case FieldType.RATING_FIELD:
          // Within the field's own range; a 3-star field can't sample 4
          data[field.id] = Math.min(4, normalizeRatingConfig(field).maxValue);
          break;
        case FieldType.SELECT_FIELD:
        case FieldType.RADIO_FIELD:
          data[field.id] = options[0] ?? 'Option 1';
          break;
        case FieldType.CHECKBOX_FIELD:
          data[field.id] = options.length > 0 ? options.slice(0, 2) : ['Option 1'];
          break;
        case FieldType.FILE_UPLOAD_FIELD:
          data[field.id] = ['sample/sample-document.pdf'];
          break;
        case FieldType.SIGNATURE_FIELD:
          data[field.id] = [SAMPLE_SIGNATURE_KEY];
          break;
        case FieldType.MATRIX_FIELD: {
          // The first scale point for every row: a valid answer for the field's own ids
          const { rows, columns } = normalizeMatrixConfig(field);
          data[field.id] = columns.length > 0 ? Object.fromEntries(rows.map((row) => [row.id, columns[0].id])) : {};
          break;
        }
        case FieldType.TEXT_AREA_FIELD:
          data[field.id] =
            'This is a sample long answer that shows how a multi-line response will appear in the generated PDF.';
          break;
        default:
          data[field.id] = 'Sample answer';
      }
    }
  }
  return data;
}

/**
 * Field descriptors for the AI sample-data prompt (id, friendly type name,
 * label, options). Rich text is excluded; labels are capped defensively.
 */
export function buildAiFieldEntries(
  deserializedSchema: any
): { id: string; type: string; label: string; options?: string[]; range?: string }[] {
  const entries: { id: string; type: string; label: string; options?: string[]; range?: string }[] = [];
  for (const page of deserializedSchema?.pages ?? []) {
    for (const field of page?.fields ?? []) {
      if (
        !field?.id ||
        field.type === FieldType.RICH_TEXT_FIELD ||
        field.type === FieldType.SIGNATURE_FIELD ||
        field.type === FieldType.MATRIX_FIELD ||
        isLayoutField(field)
      ) {
        continue;
      }
      const options = Array.isArray(field.options) ? field.options : undefined;
      entries.push({
        id: field.id,
        type: String(field.type).replace(/_field$/, '').replace(/_/g, ' '),
        label: resolveLabelForDisplay(String(field.label ?? ''), deserializedSchema).slice(0, 200),
        ...(options?.length ? { options } : {}),
        ...(field.type === FieldType.SLIDER_FIELD ? { range: describeSliderRange(field) } : {}),
      });
    }
  }
  return entries;
}

/** "0 to 100, step 5": the allowed positions of a slider, for AI prompts. */
export function describeSliderRange(field: any): string {
  const { minValue, maxValue, step } = normalizeSliderConfig(field);
  return `${minValue} to ${maxValue}, step ${step}`;
}

/**
 * Merge AI-generated answers over the deterministic sample data, accepting
 * each value only when it is valid for the field's type (options verbatim,
 * parseable numbers/dates); anything invalid keeps the deterministic value.
 * File uploads always stay deterministic — the model cannot invent R2 keys.
 */
export function coerceAiSampleData(
  deserializedSchema: any,
  aiAnswers: Record<string, string>
): Record<string, any> {
  const data = buildSampleResponseData(deserializedSchema);
  for (const page of deserializedSchema?.pages ?? []) {
    for (const field of page?.fields ?? []) {
      if (!field?.id || isLayoutField(field)) continue;
      const raw = aiAnswers[field.id];
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const value = raw.trim();
      const options: string[] = Array.isArray(field.options) ? field.options : [];

      switch (field.type) {
        case FieldType.RICH_TEXT_FIELD:
        case FieldType.FILE_UPLOAD_FIELD:
        case FieldType.SIGNATURE_FIELD:
        case FieldType.MATRIX_FIELD:
          break;
        case FieldType.NUMBER_FIELD: {
          // Number('') === 0, so an entirely non-numeric answer must be
          // rejected before parsing, not coerced to zero
          const cleaned = value.replace(/[^\d.-]/g, '');
          const num = Number(cleaned);
          if (cleaned !== '' && Number.isFinite(num)) data[field.id] = num;
          break;
        }
        case FieldType.RATING_FIELD: {
          const { minValue, maxValue } = normalizeRatingConfig(field);
          const num = Number(value);
          if (Number.isInteger(num) && num >= minValue && num <= maxValue) data[field.id] = num;
          break;
        }
        case FieldType.SLIDER_FIELD: {
          // Fake rows bypass answer validation: only a real position on the slider's own grid is kept
          const num = value === '' ? NaN : Number(value);
          if (Number.isFinite(num) && isSliderValueValid(num, normalizeSliderConfig(field))) data[field.id] = num;
          break;
        }
        case FieldType.IMAGE_CHOICE_FIELD: {
          // An option label may itself hold a comma, so try the whole text before splitting it
          const chosen = options.includes(value)
            ? [value]
            : [...new Set(value.split(',').map((part) => part.trim()).filter((part) => options.includes(part)))];
          const picked = normalizeImageChoiceMultiple(field.multiple) ? chosen : chosen.slice(0, 1);
          if (picked.length > 0) data[field.id] = picked;
          break;
        }
        case FieldType.DATE_FIELD:
          if (/^\d{4}-\d{2}-\d{2}$/.test(value)) data[field.id] = value;
          break;
        case FieldType.URL_FIELD: {
          // Fake rows bypass answer validation, so only a stored-form address is accepted
          const url = normalizeUrlValue(value);
          if (url && isStoredUrlValue(url)) data[field.id] = url;
          break;
        }
        case FieldType.TIME_FIELD: {
          const time = normalizeTimeValue(value);
          if (time && isStoredTimeValue(time) && isTimeInRange(time, normalizeTimeConfig(field))) data[field.id] = time;
          break;
        }
        case FieldType.YES_NO_FIELD: {
          const answer = value.toLowerCase();
          if (isYesNoValue(answer)) data[field.id] = answer;
          break;
        }
        case FieldType.ADDRESS_FIELD: {
          // The AI answers in plain text: a line with one piece per shown part is split across them in
          // order; anything else goes whole into the first shown part
          const { shownParts } = normalizeAddressConfig(field);
          const pieces = value.split(',').map((piece) => piece.trim()).filter(Boolean);
          const address: Record<string, string> =
            pieces.length === shownParts.length
              ? Object.fromEntries(shownParts.map((part, i) => [part, pieces[i]]))
              : { [shownParts[0]]: value.trim() };
          const normalized = normalizeAddressValue(address, shownParts);
          if (normalized !== '') data[field.id] = normalized;
          break;
        }
        case FieldType.RANKING_FIELD: {
          // Fake rows bypass answer validation: only a complete ranking written "A > B > C" is accepted
          const ranking = value.split('>').map((part) => part.trim());
          if (isCompleteRanking(ranking, options)) data[field.id] = ranking;
          break;
        }
        case FieldType.SELECT_FIELD:
        case FieldType.RADIO_FIELD:
          if (options.includes(value)) data[field.id] = value;
          break;
        case FieldType.CHECKBOX_FIELD: {
          const chosen = value
            .split(',')
            .map((part) => part.trim())
            .filter((part) => options.includes(part));
          if (chosen.length > 0) data[field.id] = chosen;
          break;
        }
        default:
          data[field.id] = value;
      }
    }
  }
  return data;
}

/**
 * Hydrate a stored template's basePdf: download the uploaded base PDF from
 * the private bucket when fileKey is set; blank templates pass through.
 */
export async function hydrateTemplate(
  storedTemplate: any,
  fileKey: string | null
): Promise<Template> {
  if (!fileKey) return storedTemplate as Template;
  const pdfBuffer = await downloadFileBuffer(fileKey);
  return { ...storedTemplate, basePdf: new Uint8Array(pdfBuffer) } as Template;
}

/**
 * Build the single-record inputs map for @pdfme/generator from a template's
 * schemas. Three binding conventions, checked in order:
 *
 * 1. Bound fields — text elements carrying a `dculusFieldId` custom prop
 *    (inserted by the designer's form-fields panel; content is the display
 *    label and is ignored). Resolves to the formatted response value, or ''
 *    when the field was deleted / left unanswered.
 * 2. Inline field tokens — text elements carrying `dculusTextTemplate`
 *    (the `{token}` source string) plus a `dculusFieldVars` map
 *    (token → fieldId), written by the designer's text editor. The
 *    element's `content` is display-only (labels inline, shown on the
 *    canvas) and is ignored; each `{token}` in the template is replaced
 *    with the field's formatted value; unmapped `{…}` braces are left
 *    untouched.
 * 3. Legacy/manual — {{fieldId}} placeholders inside text content (same
 *    {{…}} convention as the email plugin / thank-you page, but plain
 *    text — no HTML escaping).
 *
 * Brand logo elements (`image` + `dculusBrand: 'logo'`) take the form's logo
 * from `brandImages`, or '' (blank) when the form has none.
 *
 * readOnly elements render from their own content and must not appear in
 * inputs.
 */
export function buildTemplateInputs(
  template: Template,
  substitutionValues: Record<string, string>,
  fieldLabels: Record<string, string>,
  imageValues: Record<string, string> = {},
  brandImages: Record<string, string> = {}
): Record<string, string> {
  const inputs: Record<string, string> = {};
  for (const page of (template.schemas ?? []) as any[][]) {
    for (const schema of page ?? []) {
      if (schema?.name && isBrandLogoSchema(schema)) {
        inputs[schema.name] = brandImages[BRAND_LOGO] ?? '';
        continue;
      }
      if (!schema?.name || schema.readOnly) continue;
      let content = typeof schema.content === 'string' ? schema.content : '';
      const boundFieldId =
        typeof schema.dculusFieldId === 'string' ? schema.dculusFieldId : undefined;

      if (boundFieldId && schema.type === 'text') {
        inputs[schema.name] = substitutionValues[boundFieldId] ?? '';
        continue;
      }

      // An image element bound to a signature field shows the signature (blank when unsigned)
      if (boundFieldId && schema.type === 'image') {
        inputs[schema.name] = imageValues[boundFieldId] ?? '';
        continue;
      }

      if (schema.type === 'text') {
        const fieldVars = schema.dculusFieldVars;
        if (
          fieldVars &&
          typeof fieldVars === 'object' &&
          typeof schema.dculusTextTemplate === 'string'
        ) {
          content = schema.dculusTextTemplate;
          for (const [token, fieldId] of Object.entries(fieldVars)) {
            if (typeof fieldId !== 'string') continue;
            const value = substitutionValues[fieldId] ?? '';
            // Standalone {token} only — never the inner braces of a legacy
            // {{fieldId}} placeholder when a token name collides with an id
            content = content.replace(
              new RegExp(`(?<!\\{)\\{${escapeRegExp(token)}\\}(?!\\})`, 'g'),
              () => value
            );
          }
        }
        inputs[schema.name] = substitutePlaceholdersPlainText(
          content,
          substitutionValues,
          fieldLabels
        );
      } else {
        inputs[schema.name] = content;
      }
    }
  }
  return inputs;
}

const BACKDROP_SCHEMA_TYPES = new Set(['image', 'rectangle', 'ellipse']);

/**
 * pdfme draws elements in array order, so an image placed after a text element
 * hides the text it overlaps (a field set over a logo/photo vanished in the
 * PDF). Pictures and filled shapes are backdrops: draw them first and keep
 * text, tables, QR codes and lines above, each group in its original order.
 */
export function layerSchemasForRender<T extends Template>(template: T): T {
  const schemas = ((template.schemas ?? []) as any[][]).map((page) => {
    const list = page ?? [];
    return [
      ...list.filter((schema) => BACKDROP_SCHEMA_TYPES.has(schema?.type)),
      ...list.filter((schema) => !BACKDROP_SCHEMA_TYPES.has(schema?.type)),
    ];
  });
  return { ...template, schemas } as T;
}

/**
 * Render a filled PDF for one response against an already-hydrated template —
 * builds inputs via buildTemplateInputs() and runs @pdfme/generator
 * server-side. Split out from generatePdfForResponse so callers that render
 * many responses against the same template (e.g. the PDF Generators bulk job)
 * can hydrate the base PDF from R2 once and reuse it, instead of
 * re-downloading it on every response.
 */
export async function renderPdfForResponse(
  storedTemplate: Template,
  deserializedSchema: any,
  responseData: Record<string, any>,
  fonts: Font
): Promise<Buffer> {
  const template = layerSchemasForRender(prepareBrandElements(storedTemplate));
  const substitutionValues = buildSubstitutionValues(deserializedSchema, responseData);
  const fieldLabels = createFieldLabelsMap(deserializedSchema);
  const imageValues = await resolveBoundSignatureImages(template, deserializedSchema, responseData);
  const brandImages = await resolveBrandImages(template, deserializedSchema);
  const inputs = buildTemplateInputs(template, substitutionValues, fieldLabels, imageValues, brandImages);

  try {
    const pdf = await generate({
      template,
      inputs: [inputs],
      plugins: PDF_GENERATOR_PLUGINS,
      options: { font: fonts },
    });
    return Buffer.from(pdf);
  } catch (error) {
    logger.error('PDF generation failed:', error);
    throw error;
  }
}

/**
 * Generate a filled PDF for one response — hydrates the template's base PDF
 * from R2 and delegates to renderPdfForResponse(). For bulk generation across
 * many responses, hydrate the template once and call renderPdfForResponse()
 * directly per response instead.
 */
export async function generatePdfForResponse(params: {
  storedTemplate: any;
  fileKey: string | null;
  deserializedSchema: any;
  responseData: Record<string, any>;
}): Promise<Buffer> {
  const { storedTemplate, fileKey, deserializedSchema, responseData } = params;

  const template = await hydrateTemplate(storedTemplate, fileKey);
  const fonts = await getPdfFonts();
  return renderPdfForResponse(template, deserializedSchema, responseData, fonts);
}

/**
 * Sanitize a template name into a safe download filename.
 */
export function buildPdfFilename(templateName: string, responseId: string): string {
  const safeName =
    templateName.replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-').toLowerCase() ||
    'document';
  return `${safeName}-${responseId}.pdf`;
}

export interface ResponsePdfAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

/**
 * Looks up a stored PdfTemplate by id and renders it for one response,
 * returning an email-ready attachment. Shared by the email plugin's
 * attachPdfTemplateId handling and the respondent "send me a copy" feature,
 * so the lookup/guard/render/filename steps aren't duplicated per caller.
 *
 * A pdfTemplateId travels through loosely-typed JSON (plugin config, form
 * settings), so it could reference a deleted template or — in principle —
 * one belonging to a different form; both are treated like "not found"
 * rather than generating/emailing another form's PDF. Errors are returned,
 * not thrown, so callers can fall back to a non-PDF notification instead of
 * failing the whole send.
 */
export async function resolveResponsePdfAttachment(
  prisma: any,
  params: {
    pdfTemplateId: string;
    formId: string;
    responseId: string;
    deserializedSchema: any;
    responseData: Record<string, any>;
    /** `pdf_generated` trigger label for product analytics. */
    analyticsTrigger?: 'email_attachment' | 'respondent_copy';
  }
): Promise<{ attachment?: ResponsePdfAttachment; error?: string }> {
  const { pdfTemplateId, formId, responseId, deserializedSchema, responseData } = params;

  try {
    const pdfTemplate = await createPdfTemplateRepository(withPrisma(prisma)).findUnique({
      where: { id: pdfTemplateId },
    });

    if (!pdfTemplate || pdfTemplate.formId !== formId) {
      return { error: `PDF template "${pdfTemplateId}" no longer exists` };
    }

    const content = await generatePdfForResponse({
      storedTemplate: pdfTemplate.template,
      fileKey: pdfTemplate.fileKey,
      deserializedSchema,
      responseData,
    });

    trackFormEvent('pdf_generated', formId, {
      properties: { trigger: params.analyticsTrigger ?? 'email_attachment', count: 1 },
    });

    return {
      attachment: {
        filename: buildPdfFilename(pdfTemplate.name, responseId),
        content,
        contentType: 'application/pdf',
      },
    };
  } catch (error: any) {
    return { error: error.message };
  }
}

/**
 * Build a downloaded filename for a PDF Generator result. When the generator
 * has a filenameFieldId configured, uses that field's formatted value (from
 * substitutionValues, the same map buildTemplateInputs consumes) plus a short
 * random suffix for uniqueness — e.g. "jane-doe-4f8a2b.pdf" — so two
 * responses with the same field value (or the same response regenerated)
 * never collide. Falls back to buildPdfFilename (template name + responseId)
 * when no field is configured or the field has no value for this response.
 */
export function buildGeneratorFilename(
  filenameFieldId: string | null | undefined,
  substitutionValues: Record<string, string>,
  templateName: string,
  responseId: string
): string {
  const fieldValue = filenameFieldId ? substitutionValues[filenameFieldId] : undefined;
  if (!fieldValue) {
    return buildPdfFilename(templateName, responseId);
  }
  const slug =
    fieldValue.replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-').toLowerCase() ||
    'document';
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  return `${slug}-${randomSuffix}.pdf`;
}
