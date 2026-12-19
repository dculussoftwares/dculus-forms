import type { FieldAnalyticsData } from '../../../../hooks/useFieldAnalytics';
import { REMOVED_OPTIONS_LABEL, isFilterableFieldType } from './insightsScope';
import { localizeMonthName } from '../../../../lib/analyticsLabels';

export interface ChartRow {
  name: string;
  value: number;
  percentage?: number;
  /** Stored answer to filter on when this row is clicked; absent when the row is not a real answer. */
  filterValue?: string;
}

const choiceValue = (label: string, stored?: string | null): string | undefined =>
  label === REMOVED_OPTIONS_LABEL ? undefined : stored || label;

/** Rows of a closed-choice question that can be clicked to cross-filter; null for every other type. */
export const getFilterableRows = (field: FieldAnalyticsData): ChartRow[] | null =>
  isFilterableFieldType(field.fieldType) ? getFieldChartRows(field) : null;

/** Category/count rows for a question, for the bar/donut chart-type overrides. Null when the type has none. */
export const getFieldChartRows = (field: FieldAnalyticsData): ChartRow[] | null => {
  const rows = ((): ChartRow[] => {
    switch (field.fieldType) {
      case 'select_field':
      case 'radio_field':
      case 'yes_no_field':
        return (field.selectionAnalytics?.options ?? []).map((o) => ({ name: o.option, value: o.count, percentage: o.percentage, filterValue: choiceValue(o.option, o.value) }));
      case 'time_field':
      case 'address_field':
        return (field.selectionAnalytics?.options ?? []).map((o) => ({ name: o.option, value: o.count, percentage: o.percentage }));
      case 'checkbox_field':
        return (field.checkboxAnalytics?.individualOptions ?? []).map((o) => ({ name: o.option, value: o.count, percentage: o.percentage, filterValue: choiceValue(o.option) }));
      case 'image_choice_field':
        return (field.checkboxAnalytics?.individualOptions ?? []).map((o) => ({ name: o.option, value: o.count, percentage: o.percentage }));
      case 'number_field':
      case 'slider_field':
        return (field.numberAnalytics?.distribution ?? []).map((d) => ({ name: d.range, value: d.count, percentage: d.percentage }));
      case 'rating_field':
        return (field.ratingAnalytics?.distribution ?? []).map((d) => ({ name: String(d.value), value: d.count, percentage: d.percentage, filterValue: String(d.value) }));
      case 'date_field':
        return (field.dateAnalytics?.monthlyDistribution ?? []).map((d) => ({ name: localizeMonthName(d.month), value: d.count }));
      case 'email_field':
        return (field.emailAnalytics?.domains ?? []).map((d) => ({ name: d.domain, value: d.count, percentage: d.percentage }));
      case 'ranking_field':
        return (field.rankingAnalytics?.options ?? []).map((o) => ({ name: o.option, value: o.firstPlaceCount, percentage: o.firstPlacePercentage }));
      case 'file_upload_field':
        return (field.fileUploadAnalytics?.extensionDistribution ?? []).map((e) => ({ name: `.${e.extension}`, value: e.count, percentage: e.percentage }));
      default:
        return [];
    }
  })();
  return rows.length ? rows : null;
};
