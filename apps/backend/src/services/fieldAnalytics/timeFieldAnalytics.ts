/**
 * Time Field Analytics Processor
 *
 * A time answer is "HH:mm". The useful question is "when do people answer?", so answers are
 * grouped into one bucket per hour ("09:00–09:59") and reported in the same shape as a
 * choice field (option counts, trend, top option). That reuses the selection analytics
 * card and GraphQL type; the buckets are listed in clock order rather than by count.
 */

import { FieldType, getTimeBucketLabel } from '@dculus/types';
import { processSelectionFieldAnalytics } from './selectionFieldAnalytics.js';
import { FieldResponse, FieldAnalyticsBase, SelectionFieldAnalytics } from './types.js';

export const processTimeFieldAnalytics = (
  fieldResponses: FieldResponse[],
  fieldId: string,
  fieldLabel: string,
  totalFormResponses: number
): FieldAnalyticsBase & SelectionFieldAnalytics => {
  // An answer that isn't a valid time has no bucket and is left out, like a blank one
  const bucketed = fieldResponses.map((response) => ({
    ...response,
    value: getTimeBucketLabel(response.value) ?? '',
  }));

  const result = processSelectionFieldAnalytics(bucketed, fieldId, fieldLabel, totalFormResponses);

  return {
    ...result,
    fieldType: FieldType.TIME_FIELD,
    options: [...result.options].sort((a, b) => a.option.localeCompare(b.option)),
  };
};
