import { useQuery } from '@apollo/client/react';
import { Card, LoadingSpinner } from '@dculus/ui';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { Eye, FileText } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import { GET_ORG_DAILY_USAGE } from '../../graphql/subscription';

interface UsageChartProps {
  organizationId: string;
  viewsUsed: number;
  submissionsUsed: number;
  viewsLimit: number | null;
  submissionsLimit: number | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
}

export const UsageChart = ({
  organizationId,
  viewsUsed,
  submissionsUsed,
  viewsLimit,
  submissionsLimit,
  currentPeriodStart,
  currentPeriodEnd,
}: UsageChartProps) => {
  const { t, locale } = useTranslation('usageChart');
  const formatDay = (value: string) => {
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
    return Number.isNaN(d.getTime())
      ? value
      : d.toLocaleDateString(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  };

  const { data, loading } = useQuery(GET_ORG_DAILY_USAGE, {
    variables: {
      organizationId,
      periodStart: new Date(Number(currentPeriodStart)).toISOString(),
      periodEnd: new Date(Number(currentPeriodEnd)).toISOString(),
    },
    skip: !organizationId,
  });

  const chartData: Array<{ date: string; views: number; submissions: number }> =
    data?.orgDailyUsage ?? [];

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-white dark:bg-gray-800 border border-[var(--tf-border-medium)] dark:border-gray-700 rounded-lg p-3 shadow-lg">
          <p className="font-medium text-sm mb-2">{formatDay(payload[0].payload.date)}</p>
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm">
              <Eye className="h-3 w-3 text-blue-500" />
              <span className="text-foreground dark:text-gray-400">{t('tooltip.views')}</span>
              <span className="font-medium">{payload[0].value.toLocaleString()}</span>
              {viewsLimit && (
                <span className="text-xs text-muted-foreground">
                  / {viewsLimit.toLocaleString()}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-sm">
              <FileText className="h-3 w-3 text-purple-500" />
              <span className="text-foreground dark:text-gray-400">{t('tooltip.submissions')}</span>
              <span className="font-medium">{payload[1].value.toLocaleString()}</span>
              {submissionsLimit && (
                <span className="text-xs text-muted-foreground">
                  / {submissionsLimit.toLocaleString()}
                </span>
              )}
            </div>
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <Card className="p-6">
      <div className="mb-6">
        <h3 className="text-lg font-semibold mb-1">{t('title')}</h3>
        <p className="text-sm text-muted-foreground">
          {t('subtitle', { 
            values: { 
              startDate: new Date(Number(currentPeriodStart)).toLocaleDateString(locale),
              endDate: new Date(Number(currentPeriodEnd)).toLocaleDateString(locale)
            } 
          })}
        </p>
      </div>

      {loading ? (
        <div className="h-[300px] flex items-center justify-center">
          <LoadingSpinner />
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={300}>
          <AreaChart
            data={chartData}
            margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
          >
          <defs>
            <linearGradient id="colorViews" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
              <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="colorSubmissions" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#a855f7" stopOpacity={0.3} />
              <stop offset="95%" stopColor="#a855f7" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
          <XAxis
            dataKey="date"
            stroke="#6b7280"
            tick={{ fontSize: 12 }}
            tickLine={false}
            tickFormatter={formatDay}
          />
          <YAxis
            stroke="#6b7280"
            tick={{ fontSize: 12 }}
            tickLine={false}
            tickFormatter={(value) => value.toLocaleString()}
          />
          <Tooltip content={<CustomTooltip />} />
          <Legend
            verticalAlign="top"
            height={36}
            iconType="circle"
            formatter={(value) => (
              <span className="text-sm font-medium">
                {value}
              </span>
            )}
          />
          <Area
            type="monotone"
            dataKey="views"
            stroke="#3b82f6"
            strokeWidth={2}
            fillOpacity={1}
            fill="url(#colorViews)"
            name={t('legend.formViews')}
          />
          <Area
            type="monotone"
            dataKey="submissions"
            stroke="#a855f7"
            strokeWidth={2}
            fillOpacity={1}
            fill="url(#colorSubmissions)"
            name={t('legend.formSubmissions')}
          />
        </AreaChart>
        </ResponsiveContainer>
      )}

      <div className="mt-4 pt-4 border-t border-[var(--tf-border-medium)] dark:border-gray-700">
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <div className="h-3 w-3 rounded-full bg-blue-500"></div>
              <span className="font-medium">{t('totals.views')}</span>
            </div>
            <p className="text-2xl font-bold text-blue-600">
              {viewsUsed.toLocaleString()}
            </p>
            {viewsLimit && (
              <p className="text-xs text-muted-foreground">
                {t('totals.ofLimit', { values: { limit: viewsLimit.toLocaleString() } })}
              </p>
            )}
          </div>
          <div>
            <div className="flex items-center gap-2 mb-1">
              <div className="h-3 w-3 rounded-full bg-purple-500"></div>
              <span className="font-medium">{t('totals.submissions')}</span>
            </div>
            <p className="text-2xl font-bold text-purple-600">
              {submissionsUsed.toLocaleString()}
            </p>
            {submissionsLimit && (
              <p className="text-xs text-muted-foreground">
                {t('totals.ofLimit', { values: { limit: submissionsLimit.toLocaleString() } })}
              </p>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
};
