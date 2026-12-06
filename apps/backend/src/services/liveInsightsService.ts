import { randomBytes } from 'crypto';
import { FieldType, resolveLabelForDisplay } from '@dculus/types';
import { formRepository } from '../repositories/index.js';
import { getFormSchemaFromHocuspocus } from './hocuspocus.js';
import { getFieldAnalytics } from './fieldAnalytics/index.js';
import { getFormResponses } from './fieldAnalytics/base.js';
import { analyticsConfigArgs, extractFieldAnalyticsConfig } from './fieldAnalytics/fieldConfig.js';
import { REMOVED_OPTIONS_LABEL } from './fieldAnalytics/types.js';
import { logger } from '../lib/logger.js';
export { liveInsightsPubSub, notifyFormInsightsChanged, type FieldAnalyticsUpdate } from './liveInsightsPubSub.js';

// ---------------------------------------------------------------------------
// Public live results (token link, no auth, choice, yes/no, rating and matrix aggregates only)
// ---------------------------------------------------------------------------

export interface PublicLiveOption {
  label: string;
  count: number;
  percent: number;
}
export interface PublicLiveRow {
  label: string;
  options: PublicLiveOption[];
}
export interface PublicLiveQuestion {
  fieldId: string;
  label: string;
  type: string;
  /** Flat questions: the answer options. Empty for matrix questions (see `rows`). */
  options: PublicLiveOption[];
  /** Matrix questions only: one entry per row, each with the counts per column. */
  rows?: PublicLiveRow[];
}
export interface PublicLiveResults {
  formTitle: string;
  totalResponses: number;
  questions: PublicLiveQuestion[];
}

/**
 * Field types that may appear on the public page: closed answer sets only. Free text, emails,
 * files, signatures, addresses, dates and the like are never exposed, whatever the field config.
 */
export const PUBLIC_LIVE_FIELD_TYPES: ReadonlySet<string> = new Set([
  FieldType.RADIO_FIELD,
  FieldType.SELECT_FIELD,
  FieldType.CHECKBOX_FIELD,
  FieldType.YES_NO_FIELD,
  FieldType.RATING_FIELD,
  FieldType.MATRIX_FIELD,
]);

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Pulls label/count/percent rows out of a choice analytics result; null when the shape is not a closed choice set. */
export const toPublicOptions = (analytics: any): PublicLiveOption[] | null => {
  let rows: Array<{ label: string; count: number; percent: number }> | null = null;
  if (Array.isArray(analytics?.individualOptions)) {
    rows = analytics.individualOptions.map((o: any) => ({ label: o.option, count: o.count, percent: o.percentage }));
  } else if (Array.isArray(analytics?.options)) {
    rows = analytics.options.map((o: any) => ({ label: o.option, count: o.count, percent: o.percentage }));
  } else if (Array.isArray(analytics?.distribution) && analytics.distribution.every((d: any) => typeof d?.value === 'number')) {
    rows = analytics.distribution.map((d: any) => ({ label: String(d.value), count: d.count, percent: d.percentage }));
  }
  if (!rows) return null;
  return rows
    .filter((r) => r.label !== REMOVED_OPTIONS_LABEL)
    .map((r) => ({ label: String(r.label), count: Number(r.count) || 0, percent: round1(Number(r.percent) || 0) }));
};

/** Matrix analytics -> per-row counts per column (aggregates only); null when it has no rows or columns. */
export const toPublicMatrixRows = (analytics: any): PublicLiveRow[] | null => {
  if (!Array.isArray(analytics?.rows) || analytics.rows.length === 0) return null;
  const rows: PublicLiveRow[] = analytics.rows.map((row: any) => ({
    label: String(row?.label ?? ''),
    options: (Array.isArray(row?.distribution) ? row.distribution : []).map((d: any) => ({
      label: String(d?.label ?? ''),
      count: Number(d?.count) || 0,
      percent: round1(Number(d?.percentage) || 0),
    })),
  }));
  return rows.every((row) => row.options.length > 0) ? rows : null;
};

/** True when the schema field has what the public page needs (a configured choice list / matrix grid). */
const isShareableField = (field: any): boolean => {
  if (!field || field.deleted || typeof field.id !== 'string') return false;
  if (!PUBLIC_LIVE_FIELD_TYPES.has(field.type)) return false;
  // Without a configured option list a choice field would bucket raw respondent text.
  if (
    field.type === FieldType.RADIO_FIELD ||
    field.type === FieldType.SELECT_FIELD ||
    field.type === FieldType.CHECKBOX_FIELD
  ) {
    return !!extractFieldAnalyticsConfig(field).extras?.options?.length;
  }
  if (field.type === FieldType.MATRIX_FIELD) {
    return Array.isArray(field.rows) && field.rows.length > 0 && Array.isArray(field.columns) && field.columns.length > 0;
  }
  return true;
};

/** Labels of the questions a public live link would show, from the schema alone (no responses read). */
export const listShareableQuestionLabels = (schema: any): string[] => {
  const labels: string[] = [];
  for (const page of Array.isArray(schema?.pages) ? schema.pages : []) {
    for (const field of Array.isArray(page?.fields) ? page.fields : []) {
      if (!isShareableField(field)) continue;
      labels.push(resolveLabelForDisplay(field.label, schema) || `Field ${field.id}`);
    }
  }
  return labels;
};

export const generateLiveResultsToken = (): string => randomBytes(32).toString('base64url');

/** Enable (new unguessable token; kept if already enabled) or disable (token revoked) the public link. */
export const setLiveResults = async (formId: string, enabled: boolean): Promise<string | null> => {
  if (!enabled) {
    await formRepository.update({
      where: { id: formId },
      data: { liveResultsEnabled: false, liveResultsToken: null },
    });
    return null;
  }
  const existing = await formRepository.findUnique({
    where: { id: formId },
    select: { liveResultsEnabled: true, liveResultsToken: true },
  });
  if (existing?.liveResultsEnabled && existing.liveResultsToken) return existing.liveResultsToken;
  const token = generateLiveResultsToken();
  await formRepository.update({
    where: { id: formId },
    data: { liveResultsEnabled: true, liveResultsToken: token },
  });
  return token;
};

/** Form behind an active public token, or null (unknown token, disabled, deleted). */
export const findFormByLiveResultsToken = async (token: string) => {
  if (typeof token !== 'string' || token.length < 16 || token.length > 128) return null;
  const form = await formRepository.findUnique({
    where: { liveResultsToken: token },
    select: { id: true, title: true, formSchema: true, liveResultsEnabled: true, deletedAt: true },
  });
  if (!form || !form.liveResultsEnabled || form.deletedAt) return null;
  return form;
};

export const getPublicLiveResults = async (token: string): Promise<PublicLiveResults | null> => {
  const form = await findFormByLiveResultsToken(token);
  if (!form) return null;

  const schema: any = (await getFormSchemaFromHocuspocus(form.id)) ?? form.formSchema;
  const responses = await getFormResponses(form.id);
  const questions: PublicLiveQuestion[] = [];

  const pages: any[] = Array.isArray(schema?.pages) ? schema.pages : [];
  for (const page of pages) {
    for (const field of Array.isArray(page?.fields) ? page.fields : []) {
      if (!isShareableField(field)) continue;
      try {
        const config = extractFieldAnalyticsConfig(field);
        const label = resolveLabelForDisplay(field.label, schema) || `Field ${field.id}`;
        const analytics = await getFieldAnalytics(
          form.id,
          field.id,
          field.type,
          label,
          ...analyticsConfigArgs(config, { responses })
        );
        if (field.type === FieldType.MATRIX_FIELD) {
          const matrixRows = toPublicMatrixRows(analytics);
          if (!matrixRows) continue;
          questions.push({ fieldId: field.id, label, type: String(field.type), options: [], rows: matrixRows });
          continue;
        }
        const options = toPublicOptions(analytics);
        if (!options) continue;
        questions.push({ fieldId: field.id, label, type: String(field.type), options });
      } catch (error) {
        logger.warn(`[LiveInsights] skipping public question ${field?.id}`, error);
      }
    }
  }

  return { formTitle: form.title, totalResponses: responses.length, questions };
};
