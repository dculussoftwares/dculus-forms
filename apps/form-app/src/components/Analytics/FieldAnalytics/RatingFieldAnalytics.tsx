import React, { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@dculus/ui';
import { Star } from 'lucide-react';
import { FieldAnalyticsLoader, FieldAnalyticsEmpty } from './BaseChartComponents';
import { RatingFieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { useTranslation } from '../../../hooks/useTranslation';
import { NPS, SERIES_PRIMARY, CATEGORICAL, NEUTRAL_SOFT } from './analyticsColors';

interface RatingFieldAnalyticsProps {
  data: RatingFieldAnalyticsData;
  fieldLabel: string;
  totalResponses: number;
  /** Responses that answered this field (the server count) */
  answeredResponses?: number;
  loading?: boolean;
}

const STAR_COLOR = CATEGORICAL[1];
const num = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? n : 0);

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

const npsColor = (value: number) => (value <= 6 ? NPS.detractor : value <= 8 ? NPS.passive : NPS.promoter);

/** Vertical columns, one per scale point, with direct count and percentage labels. */
const DistributionColumns: React.FC<{
  rows: Array<{ value: number; count: number; percentage: number }>;
  colorFor: (value: number) => string;
  stars: boolean;
  title: string;
  ariaLabel: string;
  testId: string;
}> = ({ rows, colorFor, stars, title, ariaLabel, testId }) => {
  const { t } = useTranslation('ratingFieldAnalytics');
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <Card data-testid={testId}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex h-52 items-end gap-2" role="img" aria-label={ariaLabel}>
          {rows.map((row) => (
            <div key={row.value} className="flex h-full min-w-0 flex-1 flex-col justify-end text-center">
              <div className="text-xs font-medium tabular-nums text-foreground">{row.count}</div>
              <div className="mb-1 text-[11px] tabular-nums text-muted-foreground">{row.percentage.toFixed(0)}%</div>
              <div
                className="w-full rounded-t"
                data-testid={`rating-bar-${row.value}`}
                title={t('distribution.bar', { values: { value: row.value, count: row.count, percentage: row.percentage.toFixed(1) } })}
                style={{
                  height: `${row.count > 0 ? Math.max(3, (row.count / max) * 70) : 0}%`,
                  backgroundColor: colorFor(row.value),
                }}
              />
            </div>
          ))}
        </div>
        <div className="mt-2 flex gap-2">
          {rows.map((row) => (
            <div key={row.value} className="min-w-0 flex-1 text-center text-xs font-medium text-foreground">
              {row.value}
              {stars && <span style={{ color: STAR_COLOR }} aria-hidden="true"> ★</span>}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
};

const NpsPanel: React.FC<{ nps: NonNullable<RatingFieldAnalyticsData['nps']> }> = ({ nps }) => {
  const { t } = useTranslation('ratingFieldAnalytics');
  const score = num(nps.score);
  const marker = Math.min(100, Math.max(0, ((score + 100) / 200) * 100));
  const rows = [
    { key: 'detractors', color: NPS.detractor, count: nps.detractors, pct: num(nps.detractorPercentage) },
    { key: 'passives', color: NPS.passive, count: nps.passives, pct: num(nps.passivePercentage) },
    { key: 'promoters', color: NPS.promoter, count: nps.promoters, pct: num(nps.promoterPercentage) },
  ] as const;

  return (
    <Card data-testid="rating-nps-breakdown">
      <CardHeader>
        <CardTitle>{t('nps.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div data-testid="rating-nps-gauge">
          <div className="mb-1 flex items-baseline justify-between">
            <span className="text-3xl font-semibold tabular-nums text-primary">{score.toFixed(1)}</span>
            <span className="text-xs text-muted-foreground">{t('stats.npsRange')}</span>
          </div>
          <div
            className="relative h-3 w-full rounded-full"
            role="img"
            aria-label={t('nps.gaugeLabel', { values: { score: score.toFixed(1) } })}
            style={{ background: `linear-gradient(to right, ${NPS.detractor}, ${NEUTRAL_SOFT} 50%, ${NPS.promoter})` }}
          >
            <span
              className="absolute top-1/2 h-5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded bg-primary ring-2 ring-white"
              style={{ left: `${marker}%` }}
            />
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
            <span>-100</span>
            <span>0</span>
            <span>+100</span>
          </div>
        </div>

        <div>
          <div
            className="flex h-6 w-full overflow-hidden rounded-md"
            role="img"
            aria-label={t('nps.barLabel', {
              values: {
                detractors: num(nps.detractorPercentage).toFixed(1),
                passives: num(nps.passivePercentage).toFixed(1),
                promoters: num(nps.promoterPercentage).toFixed(1),
              },
            })}
          >
            {rows
              .filter((row) => row.pct > 0)
              .map((row) => (
                <div
                  key={row.key}
                  className="flex h-full items-center justify-center text-[11px] font-medium text-white"
                  style={{ width: `${row.pct}%`, backgroundColor: row.color }}
                >
                  {row.pct >= 8 ? `${row.pct.toFixed(0)}%` : ''}
                </div>
              ))}
          </div>
          <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {rows.map((row) => (
              <li key={row.key} className="flex items-center gap-3 rounded-lg bg-background p-3">
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: row.color }} aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-primary">{t(`nps.${row.key}`)}</div>
                  <div className="text-xs text-muted-foreground">{t(`nps.${row.key}Range`)}</div>
                  <div className="text-sm text-foreground">
                    {t('nps.countAndPercentage', { values: { count: num(row.count), percentage: row.pct.toFixed(1) } })}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
};

export const RatingFieldAnalytics: React.FC<RatingFieldAnalyticsProps> = ({
  data,
  fieldLabel: _fieldLabel,
  totalResponses,
  answeredResponses,
  loading,
}) => {
  const { t } = useTranslation('ratingFieldAnalytics');

  // One column per scale point, including the ones nobody picked
  const rows = useMemo(() => {
    if (!data) return [];
    const byValue = new Map((data.distribution ?? []).map((e) => [e.value, e]));
    const lo = Number.isFinite(data.minValue) ? data.minValue : Math.min(...byValue.keys());
    const hi = Number.isFinite(data.maxValue) ? data.maxValue : Math.max(...byValue.keys());
    const out: Array<{ value: number; count: number; percentage: number }> = [];
    for (let v = lo; v <= hi && out.length < 101; v += 1) {
      const entry = byValue.get(v);
      out.push({ value: v, count: num(entry?.count), percentage: num(entry?.percentage) });
    }
    return out;
  }, [data]);

  if (loading) return <FieldAnalyticsLoader />;

  const counted = rows.reduce((sum, r) => sum + r.count, 0);
  const answered = answeredResponses ?? counted;
  if (!data || counted === 0) {
    return (
      <FieldAnalyticsEmpty
        icon={<Star className="h-8 w-8 text-[#D97706]" />}
        title={t('emptyState.title')}
        subtitle={t('emptyState.subtitle')}
      />
    );
  }

  const isNps = Boolean(data.isNps && data.nps);
  const average = num(data.average);
  const scale = `${data.minValue}-${data.maxValue}`;
  const summary = rows.map((r) => `${r.value}: ${r.count}`).join(', ');

  return (
    <div className="space-y-6" data-testid="rating-analytics">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile
          label={t('stats.responses')}
          value={String(answered)}
          hint={t('stats.ofFormResponses', { values: { count: totalResponses } })}
          testId="rating-stat-responses"
        />
        <StatTile
          label={t('stats.average')}
          value={average.toFixed(isNps ? 1 : 2)}
          hint={t('stats.onScale', { values: { scale } })}
          testId="rating-stat-average"
        />
        {isNps && data.nps && (
          <StatTile
            label={t('stats.npsScore')}
            value={num(data.nps.score).toFixed(1)}
            hint={t('stats.npsRange')}
            testId="rating-stat-nps"
          />
        )}
      </div>

      {isNps && data.nps && <NpsPanel nps={data.nps} />}

      <DistributionColumns
        rows={rows}
        stars={data.ratingStyle === 'stars'}
        colorFor={isNps ? npsColor : () => SERIES_PRIMARY}
        title={t('distribution.title')}
        ariaLabel={t('distribution.ariaLabel', { values: { summary } })}
        testId="rating-distribution"
      />
    </div>
  );
};
