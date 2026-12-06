import React, { useMemo } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@dculus/ui';
import { CheckCircle, BarChart2, Crown, Users } from 'lucide-react';
import { FieldAnalyticsLoader } from './BaseChartComponents';
import { SelectionFieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { useTranslation } from '../../../hooks/useTranslation';
import { StatTile, EmptyState } from './shared';
import { ChoiceDistribution, ChoiceItem } from './ChoiceDistribution';
import { YES_NO, categoricalColor } from './analyticsColors';

type SelectionKind = 'choice' | 'yesno' | 'time' | 'address';

interface SelectionFieldAnalyticsProps {
  data: SelectionFieldAnalyticsData;
  fieldLabel?: string;
  /** Raw field type ('yes_no_field', 'time_field', ...) or the legacy 'select' / 'radio'. */
  fieldType?: string;
  /** Responses to the whole form. */
  totalResponses: number;
  /** Responses that answered this field. Falls back to the sum of the option counts. */
  answeredResponses?: number;
  loading?: boolean;
}

// The server names its catch-all buckets in English
const REMOVED_BUCKET = 'Other (removed options)';
const UNKNOWN_BUCKET = 'Unknown';
const OTHER_BUCKET = 'Other';

const detectKind = (fieldType: string | undefined, options: SelectionFieldAnalyticsData['options']): SelectionKind => {
  if (fieldType === 'yes_no_field') return 'yesno';
  if (fieldType === 'time_field') return 'time';
  if (fieldType === 'address_field') return 'address';
  if (fieldType) return 'choice';
  const labels = options.map((o) => o.option.trim().toLowerCase());
  if (labels.length > 0 && labels.every((l) => l === 'yes' || l === 'no')) return 'yesno';
  if (labels.length > 0 && labels.every((l) => /^\d{1,2}:\d{2}/.test(l))) return 'time';
  return 'choice';
};

export const SelectionFieldAnalytics: React.FC<SelectionFieldAnalyticsProps> = ({
  data,
  fieldType,
  totalResponses,
  answeredResponses,
  loading,
}) => {
  const { t, locale } = useTranslation('selectionFieldAnalytics');

  const options = data?.options;
  const kind = useMemo(() => detectKind(fieldType, options ?? []), [fieldType, options]);

  const items = useMemo<ChoiceItem[]>(() => {
    const translate = (label: string): { label: string; neutral: boolean } => {
      if (label === REMOVED_BUCKET) return { label: t('buckets.removed'), neutral: true };
      if (label === UNKNOWN_BUCKET) return { label: t('buckets.unknown'), neutral: true };
      if (label === OTHER_BUCKET) return { label: t('buckets.other'), neutral: true };
      return { label, neutral: false };
    };
    return (options ?? []).map((o) => {
      const { label, neutral } = translate(o.option);
      const lower = o.option.trim().toLowerCase();
      const color = kind === 'yesno' && lower === 'yes' ? YES_NO.yes : kind === 'yesno' && lower === 'no' ? YES_NO.no : undefined;
      const shown = kind === 'yesno' && !neutral ? (lower === 'yes' ? t('yesNo.yes') : lower === 'no' ? t('yesNo.no') : label) : label;
      return { label: shown, count: o.count, percentage: o.percentage, neutral, color };
    });
  }, [options, kind, t]);

  const ranked = useMemo(() => [...items].filter((i) => !i.neutral).sort((a, b) => b.count - a.count), [items]);

  const rawNames = useMemo(
    () => [...(options ?? [])].filter((o) => o.option !== REMOVED_BUCKET && o.option !== UNKNOWN_BUCKET && o.option !== OTHER_BUCKET).sort((a, b) => b.count - a.count).slice(0, 5).map((o) => o.option),
    [options]
  );
  const trendData = useMemo(
    () =>
      (data?.trend ?? []).map((point) => {
        const row: Record<string, string | number> = {
          name: new Date(point.date).toLocaleDateString(locale, { month: 'short', day: 'numeric' }),
        };
        rawNames.forEach((name) => {
          row[name] = point.options.find((o) => o.option === name)?.count ?? 0;
        });
        return row;
      }),
    [data?.trend, rawNames, locale]
  );

  if (loading) return <FieldAnalyticsLoader />;

  if (!data || !options || options.length === 0) {
    return <EmptyState title={t('emptyState.title')} description={t('emptyState.subtitle')} icon={<CheckCircle className="h-6 w-6" />} />;
  }

  const sumCounts = items.reduce((s, i) => s + i.count, 0);
  const answered = answeredResponses ?? sumCounts;
  const answeredPct = totalResponses > 0 ? Math.min(100, (answered / totalResponses) * 100) : 0;
  const top = ranked[0];
  const second = ranked[1];
  // Options arrive in display order (time buckets in clock order), so rank by count, never by position
  const gap = top && second ? Math.max(0, top.count - second.count) : 0;
  const gapPct = top && second && sumCounts > 0 ? (gap / sumCounts) * 100 : 0;
  const unused = items.filter((i) => !i.neutral && i.count === 0).length;
  const topPct = top && sumCounts > 0 ? (top.count / sumCounts) * 100 : 0;
  const clearWinner = gapPct > 20;

  const distributionTitle = t(`distributionTitle.${kind}`);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile
          label={t('stats.answered')}
          value={answered.toLocaleString()}
          hint={t('stats.ofResponses', { values: { total: totalResponses, percentage: answeredPct.toFixed(0) } })}
          icon={<Users className="h-4 w-4" />}
        />
        <StatTile
          label={t(kind === 'time' ? 'stats.peakTime' : kind === 'address' ? 'stats.topCountry' : 'stats.topOption')}
          value={top ? top.label : '—'}
          hint={top ? t('stats.topShare', { values: { count: top.count, percentage: topPct.toFixed(1) } }) : undefined}
          icon={<Crown className="h-4 w-4" />}
        />
        <StatTile
          label={t(kind === 'address' ? 'stats.countries' : kind === 'time' ? 'stats.timeSlots' : 'stats.options')}
          value={ranked.length}
          hint={unused > 0 ? t('stats.unusedHint', { values: { count: unused } }) : t('stats.allUsed')}
          icon={<BarChart2 className="h-4 w-4" />}
        />
        <StatTile
          label={clearWinner ? t('stats.clearWinner') : t('stats.closeRace')}
          value={second ? `${gapPct.toFixed(1)} ${t('stats.points')}` : '—'}
          hint={second ? t('stats.leadOver', { values: { option: second.label } }) : t('stats.noRunnerUp')}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{distributionTitle}</CardTitle>
        </CardHeader>
        <CardContent>
          <ChoiceDistribution
            items={items}
            ariaLabel={distributionTitle}
            countLabel={t('choice.responses')}
            defaultView={kind === 'yesno' ? 'donut' : 'bars'}
            maxItems={kind === 'address' ? 12 : 10}
          />
          {kind === 'time' && <p className="mt-3 text-xs text-muted-foreground">{t('timeNote')}</p>}
        </CardContent>
      </Card>

      {trendData.length > 1 && rawNames.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('trendsOverTime.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-72" role="img" aria-label={t('trendsOverTime.title')}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  {rawNames.map((name, index) => (
                    <Line key={name} type="monotone" dataKey={name} stroke={categoricalColor(index)} strokeWidth={2} dot={{ r: 3 }} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground">
              {rawNames.map((name, index) => (
                <li key={name} className="flex items-center gap-1.5 min-w-0">
                  <span className="h-2.5 w-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: categoricalColor(index) }} aria-hidden="true" />
                  <span className="truncate max-w-[12rem]" title={name}>{name}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
