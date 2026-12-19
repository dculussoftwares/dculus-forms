import { getStoredLocale } from '../locales/storedLocale';

type Translate = (key: string, options?: { values?: Record<string, string | number> }) => string;

/**
 * The backend sends completion-time bucket labels as English text
 * ("0-30 seconds", "1-2 minutes", "10+ minutes"). Rebuild them from the numbers so
 * they follow the UI language; unknown shapes are returned unchanged.
 */
export function localizeCompletionBucket(label: string, t: Translate): string {
  const range = /^(\d+)-(\d+) (seconds|minutes)$/.exec(label);
  if (range) {
    return t(`buckets.${range[3]}`, { values: { min: range[1], max: range[2] } });
  }
  const open = /^(\d+)\+ minutes$/.exec(label);
  if (open) {
    return t('buckets.minutesOpen', { values: { min: open[1] } });
  }
  return label;
}

const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * The backend names months in English. Map them to the UI language
 * (long form, e.g. "ஜனவரி"); unknown names are returned unchanged.
 */
export function localizeMonthName(
  name: string,
  locale: string = getStoredLocale(),
  style: 'long' | 'short' = 'long',
): string {
  const index = MONTHS_EN.indexOf(name);
  if (index === -1) return name;
  return new Date(2024, index, 1).toLocaleDateString(locale, { month: style });
}
