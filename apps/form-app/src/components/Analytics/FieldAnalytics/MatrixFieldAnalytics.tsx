import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@dculus/ui';
import { Table } from 'lucide-react';
import { FieldAnalyticsLoader, FieldAnalyticsEmpty } from './BaseChartComponents';
import { MatrixFieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { useTranslation } from '../../../hooks/useTranslation';
import { divergingScale } from './analyticsColors';

interface MatrixFieldAnalyticsProps {
  data: MatrixFieldAnalyticsData;
  fieldLabel: string;
  totalResponses: number;
  /** Responses that answered at least one row, from the server */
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
    <div className="mt-1 text-2xl font-semibold tabular-nums text-primary">{value}</div>
    {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
  </div>
);

/**
 * One diverging stacked bar per row (statement), one segment per column (scale point), coloured
 * negative -> neutral -> positive. Every segment prints its share, and a table view lists the
 * exact counts, so colour is never the only way to read it.
 */
export const MatrixFieldAnalytics: React.FC<MatrixFieldAnalyticsProps> = ({
  data,
  fieldLabel: _fieldLabel,
  totalResponses,
  answeredResponses,
  loading,
}) => {
  const { t } = useTranslation('matrixFieldAnalytics');
  const [view, setView] = useState<'chart' | 'table'>('chart');

  if (loading) return <FieldAnalyticsLoader />;

  const rows = data?.rows ?? [];
  const columns = data?.columns ?? [];
  const totalAnswers = rows.reduce((sum, row) => sum + num(row.answered), 0);
  if (!data || totalAnswers === 0) {
    return (
      <FieldAnalyticsEmpty
        icon={<Table className="h-8 w-8 text-[#7C3AAE]" />}
        title={t('emptyState.title')}
        subtitle={t('emptyState.subtitle')}
      />
    );
  }

  const colors = divergingScale(columns.length);
  // A response that answered any row counts once; never the busiest single row
  const respondents = answeredResponses ?? rows.reduce((max, row) => Math.max(max, num(row.answered)), 0);

  const topTwoBox = (row: MatrixFieldAnalyticsData['rows'][number]) => {
    if (columns.length < 3) return null;
    const lastTwo = new Set(columns.slice(-2).map((c) => c.id));
    return row.distribution.filter((d) => lastTwo.has(d.columnId)).reduce((s, d) => s + num(d.percentage), 0);
  };

  const toggle = (value: 'chart' | 'table', label: string) => (
    <button
      type="button"
      aria-pressed={view === value}
      onClick={() => setView(value)}
      className={`rounded-md px-3 py-1 text-xs font-medium ${
        view === value ? 'bg-primary text-white' : 'bg-background text-foreground hover:bg-muted'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-6" data-testid="matrix-analytics">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <StatTile
          label={t('stats.responses')}
          value={String(respondents)}
          hint={t('stats.ofFormResponses', { values: { count: totalResponses } })}
          testId="matrix-stat-responses"
        />
        <StatTile
          label={t('stats.answers')}
          value={String(totalAnswers)}
          hint={t('stats.acrossRows', { values: { count: rows.length } })}
        />
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>{t('rows.title')}</CardTitle>
            <div className="flex gap-1" role="group" aria-label={t('view.label')}>
              {toggle('chart', t('view.chart'))}
              {toggle('table', t('view.table'))}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {view === 'chart' ? (
            <>
              <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label={t('rows.legend')}>
                {columns.map((column, index) => (
                  <li key={column.id} className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: colors[index] }} aria-hidden="true" />
                    <span className="min-w-0 break-words">{column.label}</span>
                  </li>
                ))}
              </ul>

              {rows.map((row) => {
                const top2 = topTwoBox(row);
                return (
                  <div key={row.rowId} className="space-y-2" data-testid={`matrix-analytics-row-${row.rowId}`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <span className="min-w-0 break-words text-sm font-medium text-foreground">{row.label}</span>
                      <span className="text-xs text-muted-foreground">
                        {t('rows.answered', { values: { count: num(row.answered) } })}
                        {row.average !== null && row.average !== undefined && Number.isFinite(row.average)
                          ? ` · ${t('rows.average', { values: { value: row.average.toFixed(2) } })}`
                          : ''}
                        {top2 !== null ? ` · ${t('rows.topTwo', { values: { value: top2.toFixed(0) } })}` : ''}
                      </span>
                    </div>
                    <div
                      className="flex h-7 w-full overflow-hidden rounded-md bg-muted"
                      role="img"
                      aria-label={t('rows.barLabel', {
                        values: {
                          row: row.label,
                          summary: row.distribution
                            .filter((entry) => entry.count > 0)
                            .map((entry) => `${entry.label} ${num(entry.percentage).toFixed(0)}%`)
                            .join(', '),
                        },
                      })}
                    >
                      {row.distribution.map((entry) => {
                        const index = columns.findIndex((c) => c.id === entry.columnId);
                        const pct = num(entry.percentage);
                        return entry.count > 0 ? (
                          <div
                            key={entry.columnId}
                            className="flex h-full items-center justify-center overflow-hidden text-[11px] font-medium tabular-nums"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: colors[Math.max(0, index)],
                              color: index === Math.floor((columns.length - 1) / 2) && columns.length % 2 === 1 ? '#0f172a' : '#fff',
                            }}
                            title={`${entry.label}: ${entry.count} (${pct.toFixed(1)}%)`}
                          >
                            {pct >= 7 ? `${pct.toFixed(0)}%` : ''}
                          </div>
                        ) : null;
                      })}
                    </div>
                    {/* Counts per column in text: the bar only labels percentages, and screen readers need the numbers */}
                    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      {row.distribution.map((entry) => (
                        <li key={entry.columnId} className="break-words tabular-nums">
                          {`${entry.label}: ${num(entry.count)} (${num(entry.percentage).toFixed(0)}%)`}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm" data-testid="matrix-table">
                <thead>
                  <tr className="border-b border-[var(--tf-border-medium)] text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 font-medium">{t('table.row')}</th>
                    {columns.map((column) => (
                      <th key={column.id} scope="col" className="px-2 py-2 text-right font-medium">{column.label}</th>
                    ))}
                    <th scope="col" className="px-2 py-2 text-right font-medium">{t('table.mean')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.rowId} className="border-b border-[var(--tf-border-medium)]">
                      <th scope="row" className="py-2 pr-3 text-left font-normal text-foreground">{row.label}</th>
                      {columns.map((column) => {
                        const entry = row.distribution.find((d) => d.columnId === column.id);
                        return (
                          <td key={column.id} className="px-2 py-2 text-right tabular-nums">
                            {num(entry?.count)} <span className="text-xs text-muted-foreground">({num(entry?.percentage).toFixed(0)}%)</span>
                          </td>
                        );
                      })}
                      <td className="px-2 py-2 text-right tabular-nums">
                        {row.average !== null && row.average !== undefined && Number.isFinite(row.average) ? row.average.toFixed(2) : '–'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
