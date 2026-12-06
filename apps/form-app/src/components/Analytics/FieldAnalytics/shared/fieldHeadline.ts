import type { FieldAnalyticsData } from '../../../../hooks/useFieldAnalytics';

type T = (key: string, options?: { values?: Record<string, string | number>; defaultValue?: string }) => string;

const num = (n: number | null | undefined): string =>
  Number.isFinite(n as number) ? (Math.round((n as number) * 100) / 100).toLocaleString() : '-';

const formatDay = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
};

/** One-line headline stat for a question card (null when there is nothing meaningful to say). */
export const getFieldHeadline = (field: FieldAnalyticsData, t: T, tSelection?: T): string | null => {
  if (!field.totalResponses) return t('list.headline.noAnswers');
  const h = (key: string, values: Record<string, string | number>) => t(`list.headline.${key}`, { values });
  switch (field.fieldType) {
    case 'text_input_field':
    case 'text_area_field':
      return field.textAnalytics ? h('avgLength', { value: num(field.textAnalytics.averageLength) }) : null;
    case 'number_field':
    case 'slider_field':
      return field.numberAnalytics ? h('average', { value: num(field.numberAnalytics.average) }) : null;
    case 'rating_field': {
      const r = field.ratingAnalytics;
      if (!r) return null;
      return r.isNps && r.nps ? h('nps', { value: num(r.nps.score) }) : h('average', { value: num(r.average) });
    }
    case 'select_field':
    case 'radio_field':
    case 'yes_no_field':
    case 'time_field':
    case 'address_field': {
      const top = field.selectionAnalytics?.topOption;
      return top ? h('top', { value: top }) : null;
    }
    case 'signature_field': {
      const signed = field.selectionAnalytics?.options?.find((o) => o.option === 'Signed');
      return signed ? h('signedRate', { value: num(signed.percentage) }) : null;
    }
    case 'checkbox_field':
    case 'image_choice_field': {
      const opts = field.checkboxAnalytics?.individualOptions ?? [];
      const top = opts.length ? opts.reduce((a, b) => (b.count > a.count ? b : a)).option : undefined;
      return top ? h('top', { value: top }) : null;
    }
    case 'ranking_field':
      return field.rankingAnalytics?.topOption ? h('top', { value: field.rankingAnalytics.topOption }) : null;
    case 'date_field':
      return field.dateAnalytics?.mostCommonDate ? h('common', { value: formatDay(field.dateAnalytics.mostCommonDate) }) : null;
    case 'email_field':
      return field.emailAnalytics ? h('valid', { value: num(field.emailAnalytics.validationRate) }) : null;
    case 'file_upload_field':
      return field.fileUploadAnalytics ? h('files', { count: field.fileUploadAnalytics.totalFilesUploaded }) : null;
    default:
      void tSelection;
      return null;
  }
};
