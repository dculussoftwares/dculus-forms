const UNITS: { unit: Intl.RelativeTimeFormatUnit; ms: number }[] = [
  { unit: 'year', ms: 365 * 86_400_000 },
  { unit: 'month', ms: 30 * 86_400_000 },
  { unit: 'week', ms: 7 * 86_400_000 },
  { unit: 'day', ms: 86_400_000 },
  { unit: 'hour', ms: 3_600_000 },
  { unit: 'minute', ms: 60_000 },
];

/**
 * Localized relative time ("6 months ago", "in 3 days", Tamil included), the
 * replacement for date-fns `formatDistanceToNow(..., { addSuffix: true })` whose
 * English output cannot be translated and ended up duplicated with a Tamil suffix.
 */
export function formatRelativeFromNow(
  value: string | number | Date,
  locale: string,
  now: number = Date.now(),
): string {
  const time = new Date(value).getTime();
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (Number.isNaN(time)) return '';
  const diff = time - now; // negative = past
  for (const { unit, ms } of UNITS) {
    if (Math.abs(diff) >= ms) {
      return formatter.format(Math.round(diff / ms), unit);
    }
  }
  return formatter.format(0, 'second');
}
