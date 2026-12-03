import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@dculus/ui';
import { Table, Users, ListChecks } from 'lucide-react';
import {
  StatCard,
  CHART_COLORS,
  FieldAnalyticsLoader,
  FieldAnalyticsEmpty,
} from './BaseChartComponents';
import { MatrixFieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { useTranslation } from '../../../hooks/useTranslation';

interface MatrixFieldAnalyticsProps {
  data: MatrixFieldAnalyticsData;
  fieldLabel: string;
  totalResponses: number;
  /** Responses that answered at least one row, from the server */
  answeredResponses?: number;
  loading?: boolean;
}

const COLUMN_COLORS = CHART_COLORS.primary;
const columnColor = (index: number) => COLUMN_COLORS[index % COLUMN_COLORS.length];

/**
 * One stacked bar per row (statement), one segment per column (scale point). Every segment is also
 * listed in text with its count and share, so the colors are never the only way to read it.
 */
export const MatrixFieldAnalytics: React.FC<MatrixFieldAnalyticsProps> = ({
  data,
  fieldLabel: _fieldLabel,
  totalResponses,
  answeredResponses,
  loading,
}) => {
  const { t } = useTranslation('matrixFieldAnalytics');

  if (loading) return <FieldAnalyticsLoader />;

  const rows = data?.rows ?? [];
  const columns = data?.columns ?? [];
  const totalAnswers = rows.reduce((sum, row) => sum + row.answered, 0);
  if (!data || totalAnswers === 0) {
    return (
      <FieldAnalyticsEmpty
        icon={<Table className="h-8 w-8 text-[#7C3AAE]" />}
        title={t('emptyState.title')}
        subtitle={t('emptyState.subtitle')}
      />
    );
  }

  // A response that answered any row counts once; never the busiest single row
  const respondents = answeredResponses ?? rows.reduce((max, row) => Math.max(max, row.answered), 0);

  return (
    <div className="space-y-6" data-testid="matrix-analytics">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard
          title={t('stats.responses')}
          value={respondents}
          subtitle={t('stats.ofFormResponses', { values: { count: totalResponses } })}
          icon={<Users className="h-5 w-5" />}
        />
        <StatCard
          title={t('stats.answers')}
          value={totalAnswers}
          subtitle={t('stats.acrossRows', { values: { count: rows.length } })}
          icon={<ListChecks className="h-5 w-5" />}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('rows.title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label={t('rows.legend')}>
            {columns.map((column, index) => (
              <li key={column.id} className="flex items-center gap-2 text-xs text-muted-foreground">
                <span
                  className="h-3 w-3 shrink-0 rounded-sm"
                  style={{ backgroundColor: columnColor(index) }}
                  aria-hidden="true"
                />
                <span className="min-w-0 break-words">{column.label}</span>
              </li>
            ))}
          </ul>

          {rows.map((row) => (
            <div key={row.rowId} className="space-y-2" data-testid={`matrix-analytics-row-${row.rowId}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className="min-w-0 break-words text-sm font-medium text-foreground">{row.label}</span>
                <span className="text-xs text-muted-foreground">
                  {t('rows.answered', { values: { count: row.answered } })}
                  {row.average !== null && row.average !== undefined
                    ? ` · ${t('rows.average', { values: { value: row.average.toFixed(2) } })}`
                    : ''}
                </span>
              </div>
              <div
                className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-muted"
                role="img"
                aria-label={t('rows.barLabel', {
                  values: {
                    row: row.label,
                    summary: row.distribution
                      .filter((entry) => entry.count > 0)
                      .map((entry) => `${entry.label} ${entry.percentage.toFixed(0)}%`)
                      .join(', '),
                  },
                })}
              >
                {row.distribution.map((entry, index) =>
                  entry.count > 0 ? (
                    <div
                      key={entry.columnId}
                      className="h-full"
                      style={{ width: `${entry.percentage}%`, backgroundColor: columnColor(index) }}
                    />
                  ) : null
                )}
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {row.distribution.map((entry) => (
                  <li key={entry.columnId} className="min-w-0 break-words">
                    {t('rows.entry', {
                      values: {
                        label: entry.label,
                        count: entry.count,
                        percentage: entry.percentage.toFixed(1),
                      },
                    })}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
};
