import { localizeMonthName } from '../../../../lib/analyticsLabels';
import type { FieldAnalyticsData } from '../../../../hooks/useFieldAnalytics';

type T = (key: string, options?: { values?: Record<string, string | number>; defaultValue?: string }) => string;

export interface FieldTableData {
  columns: string[];
  rows: Array<Array<string | number>>;
}

const pct = (n: number | undefined | null) => (Number.isFinite(n as number) ? `${(Math.round((n as number) * 10) / 10).toLocaleString()}%` : '-');

/** "1.0-2.0" / "-5.0--2.0" -> "1 – 2" / "-5 – -2" (locale grouped); anything unreadable is shown as received. */
const formatRange = (range: string): string => {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)\s*$/.exec(range ?? '');
  if (!m) return range;
  const f = (v: string) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
  return `${f(m[1])} \u2013 ${f(m[2])}`;
};

/** The underlying numbers of a question as a table (for the "View as table" toggle). Null when there is none. */
export const getFieldTableData = (field: FieldAnalyticsData, t: T): FieldTableData | null => {
  const c = (key: string) => t(`table.${key}`);
  const build = (cols: string[], rows: Array<Array<string | number>>): FieldTableData | null => (rows.length ? { columns: cols, rows } : null);

  switch (field.fieldType) {
    case 'number_field':
    case 'slider_field':
      return build([c('range'), c('count'), c('percentage')], (field.numberAnalytics?.distribution ?? []).map((d) => [formatRange(d.range), d.count, pct(d.percentage)]));
    case 'rating_field':
      return build([c('value'), c('count'), c('percentage')], (field.ratingAnalytics?.distribution ?? []).map((d) => [d.value, d.count, pct(d.percentage)]));
    case 'matrix_field':
      return build(
        [c('row'), c('column'), c('count'), c('percentage')],
        (field.matrixAnalytics?.rows ?? []).flatMap((r) => r.distribution.map((d) => [r.label, d.label, d.count, pct(d.percentage)]))
      );
    case 'email_field':
      return build([c('domain'), c('count'), c('percentage')], (field.emailAnalytics?.domains ?? []).map((d) => [d.domain, d.count, pct(d.percentage)]));
    case 'date_field':
      return build([c('month'), c('count'), c('percentage')], (field.dateAnalytics?.monthlyDistribution ?? []).map((d) => [localizeMonthName(d.month), d.count, pct(d.percentage)]));
    case 'select_field':
    case 'radio_field':
    case 'yes_no_field':
    case 'time_field':
    case 'address_field':
    case 'signature_field':
      return build([c('option'), c('count'), c('percentage')], (field.selectionAnalytics?.options ?? []).map((d) => [d.option, d.count, pct(d.percentage)]));
    case 'checkbox_field':
    case 'image_choice_field':
      return build([c('option'), c('count'), c('percentage')], (field.checkboxAnalytics?.individualOptions ?? []).map((d) => [d.option, d.count, pct(d.percentage)]));
    case 'ranking_field':
      return build(
        [c('option'), c('averageRank'), c('firstPlace'), c('percentage')],
        (field.rankingAnalytics?.options ?? []).map((d) => [d.option, Math.round(d.averageRank * 100) / 100, d.firstPlaceCount, pct(d.firstPlacePercentage)])
      );
    case 'file_upload_field':
      return build([c('extension'), c('count'), c('percentage')], (field.fileUploadAnalytics?.extensionDistribution ?? []).map((d) => [`.${d.extension}`, d.count, pct(d.percentage)]));
    case 'text_input_field':
    case 'text_area_field':
      return build([c('word'), c('count')], (field.textAnalytics?.wordCloud ?? []).map((d) => [d.word, d.count]));
    default:
      return null;
  }
};
