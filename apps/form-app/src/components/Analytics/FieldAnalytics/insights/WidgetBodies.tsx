/**
 * Widget bodies: what each widget kind renders at each size class.
 *   S    headline number (+ sparkline for time series)
 *   M    chart
 *   L    chart + stat tiles
 *   full same as L, with the full views chart for the time series
 * Bodies are pure functions of the data passed in, so a live/refresh or filter layer can feed them later.
 */
import React from 'react';
import { Area, AreaChart, Line, ResponsiveContainer, XAxis, YAxis, Tooltip } from 'recharts';
import { useTranslation } from '../../../../hooks/useTranslation';
import type { FieldAnalyticsData } from '../../../../hooks/useFieldAnalytics';
import { ViewsOverTimeChart } from '../../ViewsOverTimeChart';
import { MiniPreviewChart, MiniPieChart } from '../MiniChartComponents';
import { EmptyState, HorizontalBars, StatTile, getFieldHeadline, getFieldTableData } from '../shared';
import { SERIES_PRIMARY } from '../analyticsColors';
import { AnimatedNumber } from './AnimatedNumber';
import { getFieldChartRows, getFilterableRows } from './fieldChartRows';
import { DeltaBadge } from './DeltaBadge';
import type { ChartType, SizeClass } from './layoutModel';
import type { InsightsData, InsightsScope } from './useInsightsData';

type TFn = (key: string, options?: { values?: Record<string, string | number>; defaultValue?: string }) => string;

const BigNumber: React.FC<{ value: React.ReactNode; hint?: React.ReactNode; label?: React.ReactNode }> = ({ value, hint, label }) => (
  <div className="flex h-full flex-col justify-center min-w-0 py-1">
    {label ? <div className="text-xs text-muted-foreground truncate">{label}</div> : null}
    <div className="text-3xl font-bold text-primary tabular-nums truncate">{value}</div>
    {hint ? <div className="mt-1 text-xs text-muted-foreground line-clamp-2">{hint}</div> : null}
  </div>
);

const answeredText = (t: TFn, answered: number, total: number): string =>
  t(total === 1 ? 'stat.answeredOne' : 'stat.answered', { values: { count: answered, total } });

/* ---------------------------------- field --------------------------------- */

interface FieldBodyProps {
  field: FieldAnalyticsData;
  size: SizeClass;
  chartType?: ChartType;
  totalResponses: number;
  /** When given, closed-choice questions render clickable bars that cross-filter the other widgets. */
  scope?: InsightsScope;
  /** Presenter: the header already shows the count and headline, so the body is just the chart. */
  chartOnly?: boolean;
}

export const FieldWidgetBody: React.FC<FieldBodyProps> = ({ field, size, chartType, totalResponses, scope, chartOnly = false }) => {
  const { t } = useTranslation('insights');
  const { t: tv } = useTranslation('fieldAnalyticsViewer');
  const { t: tSel } = useTranslation('selectionFieldAnalytics');
  const label = field.fieldLabel || field.fieldId;
  const headline = getFieldHeadline(field, tv as TFn, tSel as TFn);
  // A question that is itself filtered still shows its own full distribution (so another option can
  // be picked), so its answered count can exceed the filtered response total: never show "25 of 8".
  const answeredBadge = (
    <span
      data-testid="field-analytics-answered"
      data-count={field.totalResponses}
      className="flex-shrink-0 rounded-full bg-[var(--tf-faint)] px-2.5 py-1 text-xs font-medium text-foreground tabular-nums"
    >
      {tv('list.answeredBadge', { values: { answered: field.totalResponses, total: Math.max(totalResponses - (field.hiddenByLogic ?? 0), field.totalResponses) } })}
      {field.hiddenByLogic ? (
        <span className="ml-1 font-normal text-muted-foreground" data-testid="field-analytics-hidden-by-logic">
          {tv('list.hiddenByLogic', { values: { count: field.hiddenByLogic } })}
        </span>
      ) : null}
    </span>
  );

  if (size === 'S') {
    return (
      <div className="flex h-full flex-col justify-between gap-2 min-w-0">
        <BigNumber value={<AnimatedNumber value={field.totalResponses} />} label={t('field.answered')} hint={headline} />
        <div data-testid="field-analytics-answered" data-count={field.totalResponses} className="sr-only">{field.totalResponses}</div>
      </div>
    );
  }

  const rows = getFieldChartRows(field);
  let chart: React.ReactNode;
  if (chartType === 'table') {
    const table = getFieldTableData(field, tv as TFn);
    chart = table ? (
      <div className="h-full w-full overflow-auto">
        <table className="w-full text-xs">
          <caption className="sr-only">{t('field.tableCaption', { values: { label } })}</caption>
          <thead className="bg-[var(--tf-faint)] text-left">
            <tr>{table.columns.map((c) => <th key={c} scope="col" className="px-2 py-1.5 font-medium text-foreground">{c}</th>)}</tr>
          </thead>
          <tbody>
            {table.rows.map((r, i) => (
              <tr key={i} className="border-t border-[var(--tf-border-medium)]">
                {r.map((cell, j) => <td key={j} className="px-2 py-1 tabular-nums text-foreground">{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <EmptyState className="py-4" title={t('field.noChartData')} />
    );
  } else if (chartType === 'donut' && rows) {
    chart = <MiniPieChart data={rows} legendLimit={size === 'M' ? 4 : 8} yesNo={field.fieldType === 'yes_no_field'} />;
  } else if (rows && getFilterableRows(field) && (chartType === undefined || chartType === 'bar')) {
    // Closed-choice question: the bars are toggle buttons that filter every other widget. Without a scope
    // (layout edit mode) the same bars render as plain rows, so editing previews what the board shows.
    const filterable = getFilterableRows(field)!;
    chart = (
      <div className="w-full px-3 py-2">
        <HorizontalBars
          items={filterable.map((r) => ({ label: r.name, value: r.value, percentage: r.percentage, selectable: r.filterValue !== undefined }))}
          ariaLabel={label}
          maxItems={size === 'M' ? 5 : 10}
          overflow="label"
          compact
          categorical
          onSelect={
            scope
              ? (_, i) => {
                  const v = filterable[i]?.filterValue;
                  if (v !== undefined) scope.toggleFilter(field.fieldId, v);
                }
              : undefined
          }
          isSelected={
            scope
              ? (_, i) => {
                  const v = filterable[i]?.filterValue;
                  return v !== undefined && scope.isSelected(field.fieldId, v);
                }
              : undefined
          }
          selectLabel={scope ? (item, count) => t('filters.optionLabel', { values: { question: label, option: item.label, count } }) : undefined}
        />
      </div>
    );
  } else if (chartType === 'bar' && rows) {
    chart = (
      <div className="w-full px-3 py-2">
        <HorizontalBars
          items={rows.map((r) => ({ label: r.name, value: r.value, percentage: r.percentage }))}
          ariaLabel={label}
          maxItems={size === 'M' ? 5 : 10}
          overflow="label"
          compact
          categorical
        />
      </div>
    );
  } else {
    chart = <MiniPreviewChart field={field} large={chartOnly} />;
  }

  return (
    <div className="flex h-full flex-col gap-2 min-w-0">
      <div className="flex-1 min-h-0 rounded-lg bg-[var(--tf-faint)] flex items-center justify-center overflow-auto">{chart}</div>
      {!chartOnly && (size === 'L' || size === 'full') ? (
        <div className="grid grid-cols-2 gap-2">
          <StatTile label={t('field.answered')} value={<AnimatedNumber value={field.totalResponses} />} className="p-3" />
          <StatTile label={t('field.responseRate')} value={`${Math.round(Number.isFinite(field.responseRate) ? field.responseRate : 0)}%`} className="p-3" />
        </div>
      ) : null}
      {chartOnly ? null : (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-foreground truncate" title={headline ?? undefined}>{headline}</span>
          {answeredBadge}
        </div>
      )}
    </div>
  );
};

/* ------------------------------ summary widgets --------------------------- */

export const StatWidgetBody: React.FC<{ data: InsightsData; size: SizeClass }> = ({ data, size }) => {
  const { t } = useTranslation('insights');
  const fields = data.allFields;
  const avg = fields.length
    ? Math.round(fields.reduce((s, f) => s + (Number.isFinite(f.responseRate) ? f.responseRate : 0), 0) / fields.length)
    : 0;
  // A question logic hid for every submission was never shown, so it cannot count as unanswered
  const shownFields = fields.filter((f) => !(data.totalResponses > 0 && (f.hiddenByLogic ?? 0) >= data.totalResponses));
  const answered = shownFields.filter((f) => f.totalResponses > 0).length;
  const delta = data.previous ? <DeltaBadge current={data.totalResponses} previous={data.previous.responses} /> : null;
  if (size === 'S') {
    return (
      <BigNumber
        value={<AnimatedNumber value={data.totalResponses} />}
        label={t('stat.responses')}
        hint={<span className="inline-flex flex-wrap items-center gap-1.5">{answeredText(t, answered, shownFields.length)}{delta}</span>}
      />
    );
  }
  return (
    <div className="grid h-full grid-cols-1 sm:grid-cols-3 gap-2 content-center">
      <StatTile label={t('stat.responses')} value={<AnimatedNumber value={data.totalResponses} />} hint={delta} />
      <StatTile label={t('stat.questions')} value={fields.length} hint={answeredText(t, answered, shownFields.length)} />
      <StatTile label={t('stat.avgRate')} value={`${avg}%`} />
    </div>
  );
};

export const CompletionWidgetBody: React.FC<{ data: InsightsData; size: SizeClass }> = ({ data, size }) => {
  const { t } = useTranslation('insights');
  const { totalViews, totalSubmissions } = data.traffic;
  const rate = totalViews > 0 ? Math.min(100, (totalSubmissions / totalViews) * 100) : null;
  const value = rate === null ? '-' : `${Math.round(rate * 10) / 10}%`;
  const hint = rate === null ? t('completion.noViews') : t('completion.ofViews', { values: { submissions: totalSubmissions.toLocaleString(), views: totalViews.toLocaleString() } });
  const prev = data.previous;
  const prevRate = prev && prev.totalViews && prev.totalViews > 0 && prev.totalSubmissions !== null ? Math.min(100, (prev.totalSubmissions / prev.totalViews) * 100) : null;
  if (size === 'S') {
    return (
      <BigNumber
        value={value}
        hint={<span className="inline-flex flex-wrap items-center gap-1.5">{hint}{rate !== null && prevRate !== null ? <DeltaBadge current={Math.round(rate * 10) / 10} previous={Math.round(prevRate * 10) / 10} /> : null}</span>}
        label={t('widgets.completionRate')}
      />
    );
  }
  return (
    <div className="grid h-full grid-cols-1 sm:grid-cols-3 gap-2 content-center">
      <StatTile
        label={t('widgets.completionRate')}
        value={value}
        hint={<span className="inline-flex flex-wrap items-center gap-1.5">{hint}{rate !== null && prevRate !== null ? <DeltaBadge current={Math.round(rate * 10) / 10} previous={Math.round(prevRate * 10) / 10} /> : null}</span>}
      />
      <StatTile label={t('completion.views')} value={totalViews.toLocaleString()} hint={prev ? <DeltaBadge current={totalViews} previous={prev.totalViews} /> : null} />
      <StatTile label={t('completion.submissions')} value={totalSubmissions.toLocaleString()} hint={prev ? <DeltaBadge current={totalSubmissions} previous={prev.totalSubmissions} /> : null} />
    </div>
  );
};

export const ViewsWidgetBody: React.FC<{ data: InsightsData; size: SizeClass }> = ({ data, size }) => {
  const { t } = useTranslation('insights');
  const { viewsOverTime, submissionsOverTime, totalViews, loading, timeRange } = data.traffic;
  const previous = data.previous;
  const rangeLabel = t(`range.labels.${timeRange}`);

  // Ghost series: the previous period's days laid over the current ones by position
  const series = React.useMemo(
    () => viewsOverTime.map((d, i) => ({ ...d, previousViews: previous ? previous.viewsOverTime[i]?.views : undefined })),
    [viewsOverTime, previous]
  );

  // One or two points make a lone dot, not a trend: show the total and say so
  if (!loading && viewsOverTime.length < 3 && size !== 'S') {
    return (
      <div className="flex h-full flex-col justify-center min-w-0" data-testid="views-not-enough-data">
        <div className="text-xs text-muted-foreground">{t('views.totalViews')}</div>
        <div className="text-3xl font-bold text-primary tabular-nums">{totalViews.toLocaleString()}</div>
        <div className="mt-1 text-xs text-muted-foreground">{t('views.notEnoughData')}</div>
      </div>
    );
  }
  if (size === 'L' || size === 'full') {
    return (
      <div className="h-full overflow-auto">
        <ViewsOverTimeChart
          data={viewsOverTime}
          submissionData={submissionsOverTime}
          previousData={previous ? previous.viewsOverTime : undefined}
          loading={loading}
          timeRange={timeRange}
        />
      </div>
    );
  }
  if (size === 'S') {
    return (
      <div className="flex h-full flex-col justify-between min-w-0">
        <BigNumber
          value={totalViews.toLocaleString()}
          label={t('views.totalViews')}
          hint={<span className="inline-flex flex-wrap items-center gap-1.5">{rangeLabel}{previous ? <DeltaBadge current={totalViews} previous={previous.totalViews} /> : null}</span>}
        />
        {viewsOverTime.length < 3 ? null : (
        <div className="h-8" role="img" aria-label={t('views.chartLabelRange', { values: { range: rangeLabel } })}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
              {previous ? <Line type="monotone" dataKey="previousViews" stroke={SERIES_PRIMARY} strokeOpacity={0.4} strokeDasharray="3 3" dot={false} strokeWidth={1.5} isAnimationActive={false} /> : null}
              <Area type="monotone" dataKey="views" stroke={SERIES_PRIMARY} fill={SERIES_PRIMARY} fillOpacity={0.15} strokeWidth={1.5} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        )}
      </div>
    );
  }
  if (!viewsOverTime.length) return <EmptyState className="py-4" title={t('field.noChartData')} />;
  return (
    <div className="h-full w-full" role="img" aria-label={t('views.chartLabelRange', { values: { range: rangeLabel } })}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={series} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(d: string) => new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} axisLine={false} tickLine={false} minTickGap={24} />
          <YAxis tick={{ fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
          <Tooltip />
          {previous ? <Line type="monotone" dataKey="previousViews" name={t('compare.previousPeriod')} stroke={SERIES_PRIMARY} strokeOpacity={0.4} strokeDasharray="4 4" dot={false} strokeWidth={2} isAnimationActive={false} /> : null}
          <Area type="monotone" dataKey="views" name={t('views.totalViews')} stroke={SERIES_PRIMARY} fill={SERIES_PRIMARY} fillOpacity={0.15} strokeWidth={2} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};
