import React, { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@dculus/ui';
import {
  StatCard,
  EnhancedBarChart,
  CHART_COLORS,
  FieldAnalyticsLoader,
  FieldAnalyticsEmpty,
} from './BaseChartComponents';
import { RankingFieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { ListOrdered, Users, Trophy } from 'lucide-react';
import { useTranslation } from '../../../hooks/useTranslation';

interface RankingFieldAnalyticsProps {
  data: RankingFieldAnalyticsData;
  fieldLabel: string;
  totalResponses: number;
  /** Responses that ranked this field (the server count). */
  answeredResponses?: number;
  loading?: boolean;
}

/** Ranking analytics: the options ordered by average rank (1 = best), with first-place counts. */
export const RankingFieldAnalytics: React.FC<RankingFieldAnalyticsProps> = ({
  data,
  fieldLabel: _fieldLabel,
  totalResponses,
  answeredResponses,
  loading,
}) => {
  const { t } = useTranslation('rankingFieldAnalytics');

  const chartData = useMemo(
    () =>
      (data?.options ?? []).map((entry) => ({
        name: entry.option,
        value: entry.firstPlaceCount,
        percentage: entry.firstPlacePercentage,
      })),
    [data?.options]
  );

  if (loading) return <FieldAnalyticsLoader />;

  if (!data || (data.options ?? []).length === 0 || data.positions === 0) {
    return (
      <FieldAnalyticsEmpty
        icon={<ListOrdered className="h-8 w-8 text-[#6d4fc6]" />}
        title={t('emptyState.title')}
        subtitle={t('emptyState.subtitle')}
      />
    );
  }

  // Every ranking places each option once, so any option's position counts add up to the answers
  const answered =
    answeredResponses ?? data.options[0].positionCounts.reduce((sum, count) => sum + count, 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard
          title={t('stats.responses')}
          value={answered}
          subtitle={t('stats.ofFormResponses', { values: { count: totalResponses } })}
          icon={<Users className="h-5 w-5" />}
        />
        <StatCard
          title={t('stats.topOption')}
          value={data.topOption}
          subtitle={t('stats.topOptionHint')}
          icon={<Trophy className="h-5 w-5" />}
        />
      </div>

      <Card data-testid="ranking-average-ranks">
        <CardHeader>
          <CardTitle>{t('averageRank.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-xs text-muted-foreground">{t('averageRank.hint')}</p>
          <ol className="space-y-2">
            {data.options.map((entry, index) => (
              <li key={entry.option} className="flex items-center gap-3 rounded-lg bg-background p-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground" title={entry.option}>
                  {entry.option}
                </span>
                <span className="shrink-0 text-sm text-muted-foreground">
                  {t('averageRank.value', { values: { rank: entry.averageRank.toFixed(2) } })}
                </span>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <EnhancedBarChart
        data={chartData}
        title={t('firstPlace.title')}
        height={300}
        colorPalette={[CHART_COLORS.primary[2]]}
        xAxisLabel={t('firstPlace.xAxis')}
        yAxisLabel={t('firstPlace.yAxis')}
      />
    </div>
  );
};
