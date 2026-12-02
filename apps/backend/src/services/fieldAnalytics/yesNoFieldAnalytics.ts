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
  const labelled = fieldResponses.map((response) => ({
    ...response,
    value: isYesNoValue(response.value) ? labels[response.value] : '',
  }));

  return {
    ...processSelectionFieldAnalytics(labelled, fieldId, fieldLabel, totalFormResponses),
    fieldType: FieldType.YES_NO_FIELD,
  };
};
