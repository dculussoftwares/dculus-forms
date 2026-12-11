import React, { useEffect, useRef } from 'react';
import { useQuery } from '@apollo/client/react';
import { Card, CardHeader, CardTitle, CardContent, LoadingSpinner } from '@dculus/ui';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { Layers } from 'lucide-react';
import { GET_CARD_DROPOFF } from '../../graphql/queries';
import { useTranslation } from '../../hooks/useTranslation';
import type { TimeRange } from '../../hooks/useFormAnalytics';

export interface CardDropoffStep {
  stepKey: string;
  label: string;
  index: number;
  reached: number;
}

export interface CardDropoffData {
  isCardMode: boolean;
  steps: CardDropoffStep[];
  sessions: number;
  completions: number;
}

/** Percentage lost between consecutive cards (0 for the first card or when nothing reached it). */
export const dropoffPercent = (previous: number, current: number): number =>
  previous > 0 ? Math.max(0, Math.round(((previous - current) / previous) * 100)) : 0;

interface ViewProps {
  data: CardDropoffData | null | undefined;
  loading?: boolean;
  error?: boolean;
}

export const CardDropoffView: React.FC<ViewProps> = ({ data, loading = false, error = false }) => {
  const { t } = useTranslation('cardDropoff');
  const steps = data?.steps ?? [];

  const rows = steps.map((step, i) => ({
    ...step,
    name: step.label || t('cardLabel', { values: { number: i + 1 } }),
    dropoff: i === 0 ? 0 : dropoffPercent(steps[i - 1].reached, step.reached),
  }));
  const hasData = rows.some((row) => row.reached > 0);

  return (
    <Card data-testid="card-dropoff">
      <CardHeader>
        <CardTitle className="flex items-center gap-3">
          <div className="bg-blue-50 p-3 rounded-xl">
            <Layers className="h-5 w-5 text-blue-600" />
          </div>
          <div>
            <div>{t('title')}</div>
            <p className="text-sm font-normal text-muted-foreground">{t('description')}</p>
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex justify-center py-10" data-testid="card-dropoff-loading">
            <LoadingSpinner />
          </div>
        ) : error ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{t('error')}</p>
        ) : !hasData ? (
          <p className="py-8 text-center text-sm text-muted-foreground" data-testid="card-dropoff-empty">
            {t('empty')}
          </p>
        ) : (
          <>
            <p className="mb-3 text-sm text-muted-foreground">
              {t('summary', { values: { sessions: data!.sessions, completions: data!.completions } })}
            </p>
            <div style={{ height: Math.max(180, rows.length * 44) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 64 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="name" width={160} tick={{ fontSize: 12 }} />
                  <Tooltip
                    formatter={(value) => t('tooltipReached', { values: { count: Number(value) } })}
                  />
                  <Bar
                    dataKey="reached"
                    name={t('reachedLabel')}
                    radius={[0, 6, 6, 0]}
                    label={{ position: 'right', fontSize: 12 }}
                  >
                    {rows.map((row) => (
                      <Cell key={row.stepKey} fill="#2563EB" />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ul className="mt-3 space-y-1 text-xs text-muted-foreground" data-testid="card-dropoff-list">
              {rows.slice(1).map((row) => (
                <li key={row.stepKey} className="flex justify-between gap-4">
                  <span className="truncate">{row.name}</span>
                  <span>
                    {row.dropoff > 0
                      ? t('dropoff', { values: { percent: row.dropoff } })
                      : t('noDropoff')}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
};

interface Props {
  formId: string;
  timeRange?: TimeRange | null;
  /** Bumped by the page's Refresh action, so the funnel reloads with the other analytics. */
  refreshKey?: number;
}

export const CardDropoffChart: React.FC<Props> = ({ formId, timeRange, refreshKey = 0 }) => {
  const { data, loading, error, refetch } = useQuery(GET_CARD_DROPOFF, {
    variables: { formId, timeRange: timeRange ?? undefined },
    skip: !formId,
    fetchPolicy: 'cache-and-network',
    errorPolicy: 'all',
  });
  const lastRefreshKey = useRef(refreshKey);
  useEffect(() => {
    if (refreshKey === lastRefreshKey.current) return;
    lastRefreshKey.current = refreshKey;
    void refetch();
  }, [refreshKey, refetch]);
  const result: CardDropoffData | undefined = data?.cardDropoff;
  return <CardDropoffView data={result} loading={loading && !result} error={!!error && !result} />;
};
