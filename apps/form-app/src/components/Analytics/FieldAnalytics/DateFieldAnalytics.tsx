import React, { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@dculus/ui';
import { Calendar } from 'lucide-react';
import { FieldAnalyticsLoader, FieldAnalyticsEmpty } from './BaseChartComponents';
import { DateFieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { useTranslation } from '../../../hooks/useTranslation';
import { SERIES_PRIMARY, sequentialBlue } from './analyticsColors';

interface DateFieldAnalyticsProps {
  data: DateFieldAnalyticsData;
  fieldLabel: string;
  totalResponses: number;
  /** Responses that answered this field (the server count) */
  answeredResponses?: number;
  loading?: boolean;
}

const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAY_MS = 24 * 60 * 60 * 1000;

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/**
 * Turn whatever the API sent into a local calendar day, or null.
 * The server serialises Date objects through GraphQL's String scalar, which yields
 * "Sat Dec 05 2026 00:00:00 GMT+0000 (...)", not "YYYY-MM-DD". Date-only strings are read as
 * local calendar days; everything else is a UTC-midnight instant, so its UTC parts are the day.
 */
export const toCalendarDay = (value: unknown): Date | null => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (dateOnly) {
      return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    }
  }
  const instant =
    typeof value === 'number' || (typeof value === 'string' && /^\d{9,}$/.test(value.trim()))
      ? new Date(Number(value))
      : new Date(value as string);
  if (Number.isNaN(instant.getTime())) return null;
  return new Date(instant.getUTCFullYear(), instant.getUTCMonth(), instant.getUTCDate());
};

const dayDiff = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY_MS);

const StatTile: React.FC<{ label: string; value: string; hint?: string; testId?: string }> = ({
  label,
  value,
  hint,
  testId,
}) => (
  <div className="rounded-xl border border-[var(--tf-border-medium)] bg-white p-4" data-testid={testId}>
    <div className="text-xs font-medium text-muted-foreground">{label}</div>
    <div className="mt-1 text-lg font-semibold text-primary sm:text-xl">{value}</div>
    {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
  </div>
);

/** A strip of labelled cells shaded by share, always with the count printed. */
const HeatStrip: React.FC<{
  title: string;
  ariaLabel: string;
  testId: string;
  cells: Array<{ key: string; label: string; count: number; percentage: number }>;
}> = ({ title, ariaLabel, testId, cells }) => {
  const max = Math.max(1, ...cells.map((c) => c.count));
  return (
    <Card data-testid={testId}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }} role="img" aria-label={ariaLabel}>
          {cells.map((cell) => {
            const ratio = cell.count / max;
            return (
              <div
                key={cell.key}
                className="flex flex-col items-center rounded-md px-0.5 py-2 text-center"
                style={{ backgroundColor: sequentialBlue(ratio * 0.85), color: ratio > 0.5 ? '#fff' : undefined }}
                title={`${cell.label}: ${cell.count} (${cell.percentage.toFixed(1)}%)`}
              >
                <span className="text-[11px] font-medium">{cell.label}</span>
                <span className="mt-1 text-sm font-semibold tabular-nums">{cell.count}</span>
                <span className="text-[10px] tabular-nums opacity-80">{cell.percentage.toFixed(0)}%</span>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
};

export const DateFieldAnalytics: React.FC<DateFieldAnalyticsProps> = ({
  data,
  fieldLabel: _fieldLabel,
  totalResponses,
  answeredResponses,
  loading,
}) => {
  const { t, locale } = useTranslation('dateFieldAnalytics');

  const days = useMemo(
    () =>
      (data?.dateDistribution ?? [])
        .map((item) => ({ day: toCalendarDay(item.date), count: finite(item.count) ? item.count : 0 }))
        .filter((item): item is { day: Date; count: number } => item.day !== null && item.count > 0)
        .sort((a, b) => a.day.getTime() - b.day.getTime()),
    [data?.dateDistribution]
  );

  const weekdayCells = useMemo(() => {
    const byName = new Map((data?.weekdayDistribution ?? []).map((w) => [w.weekday, w]));
    return WEEKDAYS_EN.map((name, index) => {
      const found = byName.get(name);
      // 2024-01-07 is a Sunday
      const label = new Date(2024, 0, 7 + index).toLocaleDateString(locale, { weekday: 'short' });
      return {
        key: name,
        label,
        count: finite(found?.count) ? found!.count : 0,
        percentage: finite(found?.percentage) ? found!.percentage : 0,
      };
    });
  }, [data?.weekdayDistribution, locale]);

  const monthCells = useMemo(() => {
    const byName = new Map((data?.monthlyDistribution ?? []).map((m) => [m.month, m]));
    return MONTHS_EN.map((name, index) => {
      const found = byName.get(name);
      return {
        key: name,
        label: new Date(2024, index, 1).toLocaleDateString(locale, { month: 'short' }),
        count: finite(found?.count) ? found!.count : 0,
        percentage: finite(found?.percentage) ? found!.percentage : 0,
      };
    });
  }, [data?.monthlyDistribution, locale]);

  if (loading) return <FieldAnalyticsLoader />;

  if (!data || days.length === 0) {
    return (
      <FieldAnalyticsEmpty
        icon={<Calendar className="h-8 w-8 text-[#E85D4A]" />}
        title={t('emptyState.title')}
        subtitle={t('emptyState.subtitle')}
      />
    );
  }

  const answered = answeredResponses ?? days.reduce((sum, d) => sum + d.count, 0);
  const earliest = days[0].day;
  const latest = days[days.length - 1].day;
  const spanDays = dayDiff(earliest, latest);
  const mostCommon = days.reduce((best, d) => (d.count > best.count ? d : best), days[0]);

  const fmtLong = (d: Date) =>
    d.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
  const fmtShort = (d: Date) => d.toLocaleDateString(locale, { month: 'short', day: 'numeric' });

  // Timeline: one bar per day for short spans, one per month for long ones
  const byMonth = spanDays > 90;
  const timeline: Array<{ key: string; label: string; count: number }> = [];
  if (byMonth) {
    const counts = new Map<string, { label: string; count: number }>();
    days.forEach(({ day, count }) => {
      const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}`;
      const entry = counts.get(key) ?? {
        label: day.toLocaleDateString(locale, { month: 'short', year: '2-digit' }),
        count: 0,
      };
      entry.count += count;
      counts.set(key, entry);
    });
    Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([key, entry]) => timeline.push({ key, ...entry }));
  } else {
    const counts = new Map(days.map((d) => [d.day.getTime(), d.count]));
    for (let i = 0; i <= spanDays; i += 1) {
      const day = new Date(earliest.getFullYear(), earliest.getMonth(), earliest.getDate() + i);
      timeline.push({ key: String(i), label: fmtShort(day), count: counts.get(day.getTime()) ?? 0 });
    }
  }
  const maxCount = Math.max(1, ...timeline.map((b) => b.count));
  const labelEvery = Math.max(1, Math.ceil(timeline.length / 8));

  const peak = (cells: typeof weekdayCells) => cells.reduce((a, b) => (b.count > a.count ? b : a), cells[0]);
  const peakWeekday = peak(weekdayCells);
  const peakMonth = peak(monthCells);

  return (
    <div className="space-y-6" data-testid="date-analytics">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile
          label={t('stats.totalResponses')}
          value={String(answered)}
          hint={t('stats.ofFormResponses', { values: { count: totalResponses } })}
          testId="date-stat-responses"
        />
        <StatTile label={t('rangeOverview.earliest')} value={fmtLong(earliest)} testId="date-stat-earliest" />
        <StatTile label={t('rangeOverview.latest')} value={fmtLong(latest)} testId="date-stat-latest" />
        <StatTile
          label={t('rangeOverview.mostCommon')}
          value={fmtLong(mostCommon.day)}
          hint={t('stats.onThatDay', { values: { count: mostCommon.count } })}
          testId="date-stat-common"
        />
        <StatTile
          label={t('rangeOverview.timeSpan')}
          value={`${spanDays} ${t('rangeOverview.days')}`}
          testId="date-stat-span"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('timeline.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-2 text-xs text-muted-foreground">
            {byMonth ? t('timeline.perMonth') : t('timeline.perDay')}
          </p>
          <div
            className="flex h-40 items-end gap-0.5"
            role="img"
            aria-label={t('timeline.ariaLabel', {
              values: { count: answered, from: fmtLong(earliest), to: fmtLong(latest) },
            })}
          >
            {timeline.map((bucket) => (
              <div
                key={bucket.key}
                className="flex h-full min-w-0 flex-1 flex-col justify-end"
                title={`${bucket.label}: ${bucket.count}`}
              >
                {bucket.count > 0 && timeline.length <= 40 && (
                  <div className="text-center text-[10px] tabular-nums text-foreground">{bucket.count}</div>
                )}
                <div
                  className="w-full rounded-t-sm"
                  style={{
                    height: `${bucket.count > 0 ? Math.max(3, (bucket.count / maxCount) * 80) : 0}%`,
                    backgroundColor: SERIES_PRIMARY,
                  }}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-0.5 text-[10px] text-muted-foreground">
            {timeline.map((bucket, index) => (
              <div key={bucket.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">
                {index % labelEvery === 0 ? bucket.label : ''}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <HeatStrip
        title={t('dayOfWeek.title')}
        testId="date-weekday-strip"
        cells={weekdayCells}
        ariaLabel={t('dayOfWeek.ariaLabel', {
          values: { summary: weekdayCells.map((c) => `${c.label} ${c.count}`).join(', ') },
        })}
      />
      <HeatStrip
        title={t('monthly.title')}
        testId="date-month-strip"
        cells={monthCells}
        ariaLabel={t('monthly.ariaLabel', {
          values: { summary: monthCells.map((c) => `${c.label} ${c.count}`).join(', ') },
        })}
      />

      <p className="text-sm text-muted-foreground">
        {t('insights.peak', { values: { day: peakWeekday.label, month: peakMonth.label } })}
      </p>
    </div>
  );
};
