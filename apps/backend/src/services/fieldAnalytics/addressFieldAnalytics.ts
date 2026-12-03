/**
 * Address Field Analytics Processor
 *
 * An address answer is an object of text parts. Analytics counts the most useful place part like a
 * choice field (the selection shape, so the existing chart and card work unchanged): the country
 * when any respondent gave one, otherwise the city, otherwise the state or region. Counting is
 * case-insensitive and trimmed ("india" and "India " are one bucket, shown as first written).
 */

import { FieldType, isAddressObject } from '@dculus/types';
import { processSelectionFieldAnalytics } from './selectionFieldAnalytics.js';
import { FieldResponse, FieldAnalyticsBase, SelectionFieldAnalytics } from './types.js';

/** Most to least useful grouping; the first part anyone filled in is the one counted. */
const GROUPING_PARTS = ['country', 'city', 'state'] as const;

const partOf = (value: unknown, part: string): string => {
  if (!isAddressObject(value)) return '';
  const raw = value[part];
  return typeof raw === 'string' ? raw.trim() : '';
};

export const processAddressFieldAnalytics = (
  fieldResponses: FieldResponse[],
  fieldId: string,
  fieldLabel: string,
  totalFormResponses: number
): FieldAnalyticsBase & SelectionFieldAnalytics => {
  const part = GROUPING_PARTS.find((candidate) => fieldResponses.some((r) => partOf(r.value, candidate) !== ''));

  // One display spelling per case-insensitive bucket: the first one seen
  const spelling = new Map<string, string>();
  const grouped = fieldResponses.map((response) => {
    const text = part ? partOf(response.value, part) : '';
    if (!text) return { ...response, value: '' };
    const key = text.toLowerCase();
    if (!spelling.has(key)) spelling.set(key, text);
    return { ...response, value: spelling.get(key) as string };
  });

  return {
    ...processSelectionFieldAnalytics(grouped, fieldId, fieldLabel, totalFormResponses),
    fieldType: FieldType.ADDRESS_FIELD,
  };
};
