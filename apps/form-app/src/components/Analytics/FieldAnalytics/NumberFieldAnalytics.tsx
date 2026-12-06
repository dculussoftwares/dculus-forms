import React, { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@dculus/ui';
import { Calculator } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { FieldAnalyticsLoader, FieldAnalyticsEmpty } from './BaseChartComponents';
import { NumberFieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { useTranslation } from '../../../hooks/useTranslation';
import { CATEGORICAL, SERIES_PRIMARY, SERIES_PRIMARY_SOFT } from './analyticsColors';

interface NumberFieldAnalyticsProps {
  data: NumberFieldAnalyticsData;
  fieldLabel: string;
  /** Total responses to the form */
  totalResponses: number;
  /** Responses that answered this field (the server count) */
  answeredResponses?: number;
  loading?: boolean;
}

const MEAN_COLOR = CATEGORICAL[1];
const MEDIAN_COLOR = CATEGORICAL[4];

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** "1.0-2.0" or "-5.0--2.0" -> [lo, hi]; null when it cannot be read. */
export const parseBucketRange = (range: string): [number, number] | null => {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)\s*$/.exec(range ?? '');
  if (!match) return null;
  const lo = Number(match[1]);
  const hi = Number(match[2]);
  return Number.isFinite(lo) && Number.isFinite(hi) ? [lo, hi] : null;
};

const StatTile: React.FC<{ label: string; value: string; hint?: string; testId?: string }> = ({
  label,
  value,
  hint,
  testId,
}) => (
  <div className="rounded-xl border border-[var(--tf-border-medium)] bg-white p-4" data-testid={testId}>
    <div className="text-xs font-medium text-muted-foreground">{label}</div>
    <div className="mt-1 text-2xl font-semibold tabular-nums text-primary">{value}</div>
    {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
  </div>
);

export const NumberFieldAnalytics: React.FC<NumberFieldAnalyticsProps> = ({
  data,
  fieldLabel: _fieldLabel,
  totalResponses,
  answeredResponses,
  loading,
}) => {
  const { t, locale } = useTranslation('numberFieldAnalytics');

  const fmt = (n: number | null | undefined) =>
    finite(n) ? n.toLocaleString(locale, { maximumFractionDigits: 2 }) : '–';

  const buckets = useMemo(
    () =>
      (data?.distribution ?? []).map((item) => ({
        range: item.range,
        bounds: parseBucketRange(item.range),
        count: finite(item.count) ? item.count : 0,
        percentage: finite(item.percentage) ? item.percentage : 0,
      })),
    [data?.distribution]
  );

  const trendData = useMemo(
    () =>
      (data?.trend ?? [])
        .map((item) => ({
          name: new Date(item.date).toLocaleDateString(locale, { month: 'short', day: 'numeric' }),
          value: finite(item.average) ? Number(item.average.toFixed(2)) : 0,
        }))
        .filter((item) => item.name !== 'Invalid Date'),
    [data?.trend, locale]
  );

  if (loading) return <FieldAnalyticsLoader />;

  const bucketTotal = buckets.reduce((sum, b) => sum + b.count, 0);
  const answered = answeredResponses ?? bucketTotal;

  if (!data || answered === 0 || bucketTotal === 0) {
    return (
      <FieldAnalyticsEmpty
        icon={<Calculator className="h-8 w-8 text-[#D97706]" />}
        title={t('emptyState.title')}
        subtitle={t('emptyState.subtitle')}
      />
    );
  }

  const domainMin = finite(data.min) ? data.min : 0;
  const domainMax = finite(data.max) ? data.max : domainMin;
  const span = domainMax - domainMin;
  const position = (value: number) =>
    span > 0 ? Math.min(100, Math.max(0, ((value - domainMin) / span) * 100)) : 50;
  const maxCount = Math.max(1, ...buckets.map((b) => b.count));
  const p = data.percentiles ?? { p25: NaN, p50: NaN, p75: NaN, p90: NaN, p95: NaN };

  // The median card and the p50 percentile are the same number: show one source
  const median = finite(p.p50) ? p.p50 : data.median;

  return (
    <div className="space-y-6" data-testid="number-analytics">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        <StatTile
          label={t('stats.responses')}
          value={String(answered)}
          hint={t('stats.ofFormResponses', { values: { count: totalResponses } })}
          testId="number-stat-responses"
        />
        <StatTile label={t('stats.minimum')} value={fmt(data.min)} />
        <StatTile label={t('stats.maximum')} value={fmt(data.max)} />
        <StatTile label={t('stats.average')} value={fmt(data.average)} />
        <StatTile label={t('stats.median')} value={fmt(median)} testId="number-stat-median" />
        <StatTile label={t('stats.p25')} value={fmt(p.p25)} />
        <StatTile label={t('stats.p75')} value={fmt(p.p75)} />
        <StatTile label={t('stats.stdDev')} value={fmt(data.standardDeviation)} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('valueDistribution.chartTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="relative pt-6">
            <div
              className="flex h-48 items-end gap-1"
              role="img"
              aria-label={t('histogram.ariaLabel', {
                values: { mean: fmt(data.average), median: fmt(median), count: answered },
              })}
            >
              {buckets.map((bucket) => (
                <div key={bucket.range} className="flex h-full min-w-0 flex-1 flex-col justify-end">
                  <div className="mb-1 text-center text-[11px] tabular-nums text-foreground">{bucket.count}</div>
                  <div
                    className="w-full rounded-t"
                    title={t('histogram.bucket', {
                      values: { range: bucket.range, count: bucket.count, percentage: bucket.percentage.toFixed(1) },
                    })}
                    style={{
                      height: `${Math.max(bucket.count > 0 ? 2 : 0, (bucket.count / maxCount) * 80)}%`,
                      backgroundColor: SERIES_PRIMARY,
                    }}
                  />
                </div>
              ))}
            </div>
            {finite(data.average) && (
              <div
                className="pointer-events-none absolute bottom-0 top-0 border-l-2 border-dashed"
                style={{ left: `${position(data.average)}%`, borderColor: MEAN_COLOR }}
                data-testid="number-mean-marker"
              >
                <span
                  className={`absolute -top-0 whitespace-nowrap rounded px-1 text-[11px] font-medium text-white ${
                    // keep the label clear of the median line when the two are close together
                    finite(median) && Math.abs(position(median) - position(data.average)) < 15
                      ? data.average <= median
                        ? '-translate-x-full -ml-0.5'
                        : 'translate-x-0.5'
                      : '-translate-x-1/2'
                  }`}
                  style={{ backgroundColor: MEAN_COLOR }}
                >
                  {t('histogram.mean', { values: { value: fmt(data.average) } })}
                </span>
              </div>
            )}
            {finite(median) && (
              <div
                className="pointer-events-none absolute bottom-0 top-0 border-l-2"
                style={{ left: `${position(median)}%`, borderColor: MEDIAN_COLOR }}
                data-testid="number-median-marker"
              >
                <span
                  className="absolute bottom-0 translate-x-1 whitespace-nowrap rounded px-1 text-[11px] font-medium text-white"
                  style={{ backgroundColor: MEDIAN_COLOR }}
                >
                  {t('histogram.median', { values: { value: fmt(median) } })}
                </span>
              </div>
            )}
          </div>
          <div className="flex gap-1 text-[11px] text-muted-foreground">
            {buckets.map((bucket) => (
              <div key={bucket.range} className="min-w-0 flex-1 truncate text-center" title={bucket.range}>
                {bucket.bounds ? fmt(bucket.bounds[0]) : bucket.range}
              </div>
            ))}
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
            <li className="flex items-center gap-2">
              <span className="inline-block h-0 w-5 border-t-2 border-dashed" style={{ borderColor: MEAN_COLOR }} aria-hidden="true" />
              {t('histogram.legendMean')}
            </li>
            <li className="flex items-center gap-2">
              <span className="inline-block h-0 w-5 border-t-2" style={{ borderColor: MEDIAN_COLOR }} aria-hidden="true" />
              {t('histogram.legendMedian')}
            </li>
          </ul>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('percentiles.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div
              className="relative mb-6 mt-2 h-8"
              role="img"
              aria-label={t('boxPlot.ariaLabel', {
                values: { min: fmt(data.min), p25: fmt(p.p25), median: fmt(median), p75: fmt(p.p75), max: fmt(data.max) },
              })}
            >
              <div className="absolute top-1/2 h-0.5 w-full -translate-y-1/2" style={{ backgroundColor: SERIES_PRIMARY_SOFT }} />
              {finite(p.p25) && finite(p.p75) && (
                <div
                  className="absolute top-1 h-6 rounded border-2"
                  style={{
                    left: `${position(p.p25)}%`,
                    width: `${Math.max(1, position(p.p75) - position(p.p25))}%`,
                    borderColor: SERIES_PRIMARY,
                    backgroundColor: SERIES_PRIMARY_SOFT,
                  }}
                />
              )}
              {finite(median) && (
                <div className="absolute top-0 h-8 w-0.5" style={{ left: `${position(median)}%`, backgroundColor: MEDIAN_COLOR }} />
              )}
            </div>
            <table className="w-full text-sm">
              <tbody>
                {(
                  [
                    ['percentiles.25th', p.p25],
                    ['percentiles.50thMedian', median],
                    ['percentiles.75th', p.p75],
                    ['percentiles.90th', p.p90],
                    ['percentiles.95th', p.p95],
                  ] as const
                ).map(([key, value]) => (
                  <tr key={key} className="border-t border-[var(--tf-border-medium)]">
                    <th scope="row" className="py-1.5 text-left font-normal text-foreground">{t(key)}</th>
                    <td className="py-1.5 text-right font-medium tabular-nums">{fmt(value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        {trendData.length > 1 && (
          <Card>
            <CardHeader>
              <CardTitle>{t('trend.title')}</CardTitle>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={trendData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" />
                  <YAxis />
                  <Tooltip />
                  <Line type="monotone" dataKey="value" stroke={SERIES_PRIMARY} strokeWidth={2} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
};
