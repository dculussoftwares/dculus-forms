import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@dculus/ui';
import { ListOrdered } from 'lucide-react';
import { FieldAnalyticsLoader, FieldAnalyticsEmpty } from './BaseChartComponents';
import { RankingFieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { useTranslation } from '../../../hooks/useTranslation';
import { sequentialBlue } from './analyticsColors';

interface RankingFieldAnalyticsProps {
  data: RankingFieldAnalyticsData;
  fieldLabel: string;
  totalResponses: number;
  /** Responses that ranked this field (the server count). */
  answeredResponses?: number;
  loading?: boolean;
}

const num = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? n : 0);

const StatTile: React.FC<{ label: string; value: string; hint?: string; testId?: string }> = ({
  label,
  value,
  hint,
  testId,
}) => (
  <div className="rounded-xl border border-[var(--tf-border-medium)] bg-white p-4" data-testid={testId}>
    <div className="text-xs font-medium text-muted-foreground">{label}</div>
    <div className="mt-1 break-words text-2xl font-semibold tabular-nums text-primary">{value}</div>
    {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
  </div>
);

/** Ranking analytics: options ordered by average rank (1 = best), a position heat strip each, first-place share. */
export const RankingFieldAnalytics: React.FC<RankingFieldAnalyticsProps> = ({
  data,
  fieldLabel: _fieldLabel,
  totalResponses,
  answeredResponses,
  loading,
}) => {
  const { t } = useTranslation('rankingFieldAnalytics');

  if (loading) return <FieldAnalyticsLoader />;

  const options = data?.options ?? [];
  if (!data || options.length === 0 || data.positions === 0) {
    return (
      <FieldAnalyticsEmpty
        icon={<ListOrdered className="h-8 w-8 text-[#6d4fc6]" />}
        title={t('emptyState.title')}
        subtitle={t('emptyState.subtitle')}
      />
    );
  }

  // Every ranking places each option once, so any option's position counts add up to the answers
  const answered = answeredResponses ?? (options[0].positionCounts ?? []).reduce((sum, count) => sum + num(count), 0);
  const positions = Math.max(data.positions, ...options.map((o) => (o.positionCounts ?? []).length));
  const sorted = [...options].sort((a, b) => num(a.averageRank) - num(b.averageRank));

  return (
    <div className="space-y-6" data-testid="ranking-analytics">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <StatTile
          label={t('stats.responses')}
          value={String(answered)}
          hint={t('stats.ofFormResponses', { values: { count: totalResponses } })}
          testId="ranking-stat-responses"
        />
        <StatTile label={t('stats.topOption')} value={data.topOption} hint={t('stats.topOptionHint')} />
      </div>

      <Card data-testid="ranking-average-ranks">
        <CardHeader>
          <CardTitle>{t('averageRank.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-xs text-muted-foreground">{t('averageRank.hint')}</p>
          <div className="mb-1 flex items-center gap-3 pl-9 text-[11px] text-muted-foreground">
            <span className="min-w-0 flex-1 sm:flex-none sm:w-48">{t('heat.option')}</span>
            <span className="hidden flex-1 text-center sm:block">{t('heat.positionAxis')}</span>
            <span className="w-14 shrink-0 text-right">{t('heat.firstPlace')}</span>
          </div>
          <ol className="space-y-2">
            {sorted.map((entry, index) => {
              const counts = Array.from({ length: positions }, (_, i) => num(entry.positionCounts?.[i]));
              const max = Math.max(1, ...counts);
              return (
                <li key={entry.option} className="flex flex-wrap items-center gap-3 rounded-lg bg-background p-3 sm:flex-nowrap">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1 sm:w-48 sm:flex-none">
                    <div className="truncate text-sm font-medium text-foreground" title={entry.option}>{entry.option}</div>
                    <div className="text-xs text-muted-foreground">
                      {t('averageRank.value', { values: { rank: num(entry.averageRank).toFixed(2) } })}
                    </div>
                  </div>
                  <div
                    className="order-last grid w-full flex-1 gap-1 sm:order-none sm:w-auto"
                    style={{ gridTemplateColumns: `repeat(${positions}, minmax(0, 1fr))` }}
                    role="img"
                    aria-label={t('heat.ariaLabel', {
                      values: { option: entry.option, summary: counts.map((c, i) => `#${i + 1}: ${c}`).join(', ') },
                    })}
                  >
                    {counts.map((count, i) => (
                      <div
                        key={i}
                        className="flex h-9 flex-col items-center justify-center rounded text-[11px] font-medium tabular-nums"
                        style={{ backgroundColor: sequentialBlue(count / max), color: count / max > 0.55 ? '#fff' : '#0f172a' }}
                        title={t('heat.cell', { values: { option: entry.option, position: i + 1, count } })}
                      >
                        <span className="text-[9px] opacity-70">#{i + 1}</span>
                        {count}
                      </div>
                    ))}
                  </div>
                  <span className="w-14 shrink-0 text-right text-sm font-semibold tabular-nums text-primary">
                    {num(entry.firstPlacePercentage).toFixed(0)}%
                  </span>
                </li>
              );
            })}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
};
