/**
 * Yes/No Field Analytics Processor
 *
 * A yes/no answer is stored as 'yes' or 'no'. It is counted like a choice field, under the
 * labels the respondent saw (the field's own button labels, "Yes" / "No" by default).
 * Keeping the stored key canonical means a label edit never splits the counts.
 */

import { FieldType, getYesNoLabels, isYesNoValue } from '@dculus/types';
import { processSelectionFieldAnalytics } from './selectionFieldAnalytics.js';
import { FieldResponse, FieldAnalyticsBase, SelectionFieldAnalytics, YesNoFieldConfig } from './types.js';

export const processYesNoFieldAnalytics = (
  fieldResponses: FieldResponse[],
  fieldId: string,
  fieldLabel: string,
  totalFormResponses: number,
  config?: YesNoFieldConfig
): FieldAnalyticsBase & SelectionFieldAnalytics => {
  const labels = getYesNoLabels(config);
  // Count by the stored key, then label: two equal labels must never merge the two outcomes
  const canonical = fieldResponses.map((response) => ({
    ...response,
    value: isYesNoValue(response.value) ? response.value : '',
  }));
  const label = (option: string): string => (isYesNoValue(option) ? labels[option] : option);
  const analytics = processSelectionFieldAnalytics(canonical, fieldId, fieldLabel, totalFormResponses);

  return {
    ...analytics,
    options: analytics.options.map((option) => ({
      ...option,
      option: label(option.option),
      ...(isYesNoValue(option.option) ? { value: option.option } : {}),
    })),
    trend: analytics.trend.map((day) => ({
      ...day,
      options: day.options.map((option) => ({ ...option, option: label(option.option) })),
    })),
    topOption: analytics.topOption ? label(analytics.topOption) : '',
    fieldType: FieldType.YES_NO_FIELD,
  };
};
