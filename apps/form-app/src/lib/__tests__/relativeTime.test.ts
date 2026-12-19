import { formatRelativeFromNow } from '../relativeTime';
import { localizeCompletionBucket, localizeMonthName } from '../analyticsLabels';

describe('formatRelativeFromNow', () => {
  const now = Date.UTC(2026, 11, 19, 12, 0, 0);

  it('formats past dates without any English suffix in Tamil', () => {
    const text = formatRelativeFromNow(now - 180 * 86_400_000, 'ta', now);
    expect(text).not.toMatch(/ago/i);
    expect(text).toMatch(/\p{Script=Tamil}/u);
  });

  it('formats English relative dates', () => {
    expect(formatRelativeFromNow(now - 3 * 3_600_000, 'en', now)).toBe('3 hours ago');
    expect(formatRelativeFromNow(now + 2 * 86_400_000, 'en', now)).toBe('in 2 days');
  });

  it('returns an empty string for an invalid date', () => {
    expect(formatRelativeFromNow('not a date', 'en', now)).toBe('');
  });
});

describe('analytics label localization', () => {
  const t = (key: string, options?: { values?: Record<string, string | number> }) =>
    `${key}:${JSON.stringify(options?.values ?? {})}`;

  it('rebuilds completion-time bucket labels from their numbers', () => {
    expect(localizeCompletionBucket('0-30 seconds', t)).toBe('buckets.seconds:{"min":"0","max":"30"}');
    expect(localizeCompletionBucket('1-2 minutes', t)).toBe('buckets.minutes:{"min":"1","max":"2"}');
    expect(localizeCompletionBucket('10+ minutes', t)).toBe('buckets.minutesOpen:{"min":"10"}');
    expect(localizeCompletionBucket('whatever', t)).toBe('whatever');
  });

  it('maps English month names to the requested language', () => {
    expect(localizeMonthName('January', 'en')).toBe('January');
    expect(localizeMonthName('January', 'ta')).toMatch(/\p{Script=Tamil}/u);
    expect(localizeMonthName('Smarch', 'ta')).toBe('Smarch');
  });
});
