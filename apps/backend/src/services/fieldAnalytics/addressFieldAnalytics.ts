/**
 * Address Field Analytics Processor
 *
 * An address answer is an object of text parts. Analytics counts the most useful place part like a
 * choice field (the selection shape, so the existing chart and card work unchanged): the country
 * (common spellings such as USA / US / United States are one bucket) when any respondent gave one, otherwise the city, otherwise the state or region. Counting is
 * case-insensitive and trimmed ("india" and "India " are one bucket, shown as first written).
 */

import { FieldType, isAddressObject, isEmptyAddressValue, normalizeAddressConfig } from '@dculus/types';
import { processSelectionFieldAnalytics } from './selectionFieldAnalytics.js';
import { FieldResponse, FieldAnalyticsBase, SelectionFieldAnalytics } from './types.js';

/** Most to least useful grouping; the first part anyone filled in is the one counted. */
const GROUPING_PARTS = ['country', 'city', 'state'] as const;

/** Bucket for answered addresses that lack the grouping part. */
const UNKNOWN_BUCKET = 'Unknown';

/** Common spellings of the same country, keyed lowercase without dots or extra spaces. */
const COUNTRY_ALIASES: Record<string, string> = {
  us: 'United States',
  usa: 'United States',
  'united states': 'United States',
  'united states of america': 'United States',
  america: 'United States',
  uk: 'United Kingdom',
  gb: 'United Kingdom',
  gbr: 'United Kingdom',
  'great britain': 'United Kingdom',
  'united kingdom': 'United Kingdom',
  uae: 'United Arab Emirates',
  'united arab emirates': 'United Arab Emirates',
  in: 'India',
  ind: 'India',
  india: 'India',
  bharat: 'India',
  ca: 'Canada',
  can: 'Canada',
  au: 'Australia',
  aus: 'Australia',
  de: 'Germany',
  deutschland: 'Germany',
  'south korea': 'South Korea',
  'republic of korea': 'South Korea',
  korea: 'South Korea',
};

const canonicalCountry = (text: string): string =>
  COUNTRY_ALIASES[text.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim()] ?? text;

const partOf = (value: unknown, part: string): string => {
  if (!isAddressObject(value)) return '';
  const raw = value[part];
  return typeof raw === 'string' ? raw.trim() : '';
};

export const processAddressFieldAnalytics = (
  fieldResponses: FieldResponse[],
  fieldId: string,
  fieldLabel: string,
  totalFormResponses: number,
  /** The field's own settings: only parts the form shows are used for grouping. */
  config?: { shownParts?: unknown }
): FieldAnalyticsBase & SelectionFieldAnalytics => {
  const shown = config ? new Set<string>(normalizeAddressConfig(config).shownParts) : null;
  const candidates = GROUPING_PARTS.filter((candidate) => !shown || shown.has(candidate));
  const part = candidates.find((candidate) => fieldResponses.some((r) => partOf(r.value, candidate) !== ''));

  // One display spelling per case-insensitive bucket: the first one seen
  const spelling = new Map<string, string>();
  const grouped = fieldResponses.map((response) => {
    // Blank addresses are not answers; an answered address missing the grouping part is "Unknown"
    if (!isAddressObject(response.value) || isEmptyAddressValue(response.value)) return { ...response, value: '' };
    const rawPart = part ? partOf(response.value, part) : '';
    const text = (part === 'country' && rawPart ? canonicalCountry(rawPart) : rawPart) || UNKNOWN_BUCKET;
    const key = text.toLowerCase();
    if (!spelling.has(key)) spelling.set(key, text);
    return { ...response, value: spelling.get(key) as string };
  });

  return {
    ...processSelectionFieldAnalytics(grouped, fieldId, fieldLabel, totalFormResponses),
    fieldType: FieldType.ADDRESS_FIELD,
  };
};
