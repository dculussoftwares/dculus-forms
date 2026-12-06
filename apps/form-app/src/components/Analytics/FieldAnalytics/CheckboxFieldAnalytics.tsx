import React, { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@dculus/ui';
import { CheckSquare, BarChart3, Crown, Layers } from 'lucide-react';
import { FieldAnalyticsLoader } from './BaseChartComponents';
import { CheckboxFieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { useTranslation } from '../../../hooks/useTranslation';
import { StatTile, EmptyState, HorizontalBars } from './shared';
import { ChoiceDistribution } from './ChoiceDistribution';
import { NEUTRAL, SERIES_PRIMARY } from './analyticsColors';

interface CheckboxFieldAnalyticsProps {
  data: CheckboxFieldAnalyticsData;
  fieldLabel?: string;
  fieldType?: string;
  /** Responses to the whole form. */
  totalResponses: number;
  /** Responses that answered this field. */
  answeredResponses?: number;
  loading?: boolean;
}

const REMOVED_BUCKET = 'Other (removed options)';

/** Multi-choice answers (checkboxes, image choice). Percentages are shares of respondents, so they can add up to more than 100%. */
export const CheckboxFieldAnalytics: React.FC<CheckboxFieldAnalyticsProps> = ({
  data,
  totalResponses,
  answeredResponses,
  loading,
}) => {
  const { t } = useTranslation('checkboxFieldAnalytics');

  const items = useMemo(
    () =>
      (data?.individualOptions ?? []).map((o) => ({
        label: o.option === REMOVED_BUCKET ? t('buckets.removed') : o.option,
        count: o.count,
        percentage: o.percentage,
        neutral: o.option === REMOVED_BUCKET,
      })),
    [data?.individualOptions, t]
  );

  if (loading) return <FieldAnalyticsLoader />;

  if (!data || !data.individualOptions || data.individualOptions.length === 0) {
    return <EmptyState title={t('emptyState.title')} description={t('emptyState.subtitle')} icon={<CheckSquare className="h-6 w-6" />} />;
  }

  const respondents = answeredResponses ?? data.selectionDistribution.reduce((s, d) => s + d.responseCount, 0);
  const answeredPct = totalResponses > 0 ? Math.min(100, (respondents / totalResponses) * 100) : 0;
  const ranked = [...items].filter((i) => !i.neutral).sort((a, b) => b.count - a.count);
  const top = ranked[0];
  const unused = ranked.filter((i) => i.count === 0).length;
  const combos = data.combinations ?? [];
  const distribution = [...(data.selectionDistribution ?? [])].sort((a, b) => a.selectionCount - b.selectionCount);
  const strongPairs = (data.correlations ?? []).slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile
          label={t('stats.respondents')}
          value={respondents.toLocaleString()}
          hint={t('stats.ofResponses', { values: { total: totalResponses, percentage: answeredPct.toFixed(0) } })}
          icon={<CheckSquare className="h-4 w-4" />}
        />
        <StatTile
          label={t('stats.averagePicks')}
          value={data.averageSelections.toFixed(1)}
          hint={t('stats.optionsPerResponse')}
          icon={<BarChart3 className="h-4 w-4" />}
        />
        <StatTile
          label={t('stats.topOption')}
          value={top ? top.label : '—'}
          hint={top ? t('stats.topShare', { values: { count: top.count, percentage: (top.percentage ?? 0).toFixed(1) } }) : undefined}
          icon={<Crown className="h-4 w-4" />}
        />
        <StatTile
          label={t('stats.uniqueCombos')}
          value={combos.length}
          hint={unused > 0 ? t('stats.unusedHint', { values: { count: unused } }) : t('stats.differentCombinationsUsed')}
          icon={<Layers className="h-4 w-4" />}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('charts.individualPopularity')}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-xs text-muted-foreground">{t('charts.shareNote')}</p>
          <ChoiceDistribution
            items={items}
            ariaLabel={t('charts.individualPopularity')}
            countLabel={t('charts.times')}
            allowDonut={false}
            maxItems={12}
          />
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {distribution.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>{t('selectionDistribution.title')}</CardTitle>
            </CardHeader>
            <CardContent>
              <HorizontalBars
                ariaLabel={t('selectionDistribution.title')}
                color={SERIES_PRIMARY}
                items={distribution.map((d) => ({
                  label: t('selectionDistribution.picks', { values: { count: d.selectionCount } }),
                  value: d.responseCount,
                  percentage: d.percentage,
                }))}
              />
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>{t('combinations.mostPopularTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            {combos.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('combinations.noCombinationData')}</p>
            ) : (
              <ol className="space-y-3">
                {combos.slice(0, 5).map((combo, index) => (
                  <li key={combo.combination.join('|') || index} className="flex items-start justify-between gap-3">
                    <div className="flex flex-wrap gap-1.5 min-w-0">
                      {combo.combination.map((option) => (
                        <span key={option} className="max-w-full break-words rounded-md border border-[var(--tf-border-medium)] bg-[var(--tf-faint)] px-2 py-0.5 text-xs text-foreground">
                          {option}
                        </span>
                      ))}
                    </div>
                    <span className="flex-shrink-0 text-sm font-medium tabular-nums text-primary">
                      {combo.count.toLocaleString()}
                      <span className="ml-1.5 text-xs text-muted-foreground">{Math.round(combo.percentage)}%</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {combos.length > 5 && (
              <p className="mt-3 text-xs text-muted-foreground">{t('combinations.showingTopOf', { values: { shown: 5, total: combos.length } })}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {strongPairs.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('correlations.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-3 text-xs text-muted-foreground">{t('correlations.note')}</p>
            <ul className="space-y-2">
              {strongPairs.map((pair) => (
                <li key={`${pair.option1}|${pair.option2}`} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 break-words text-foreground">
                    {pair.option1} + {pair.option2}
                  </span>
                  <span className="flex-shrink-0 rounded-md px-2 py-0.5 text-xs font-medium tabular-nums text-primary" style={{ backgroundColor: `${NEUTRAL}33` }}>
                    {t('correlations.times', { values: { value: pair.correlation.toFixed(1) } })}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
