import React from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@dculus/ui';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { CompletionTimeRange } from '../../hooks/useFormAnalytics';
import { useTranslation } from '../../hooks/useTranslation';
import { localizeCompletionBucket } from '../../lib/analyticsLabels';

interface CompletionTimeChartProps {
  data: CompletionTimeRange[];
  loading?: boolean;
}

const COLORS = [
  '#0E8C70', // fast completion  — emerald
  '#7C3AAE', // normal           — violet
  '#2563EB', // moderate         — blue
  '#D97706', // slow             — amber
  '#E85D4A', // very slow        — coral
  '#a09aa2', // extremely slow   — muted
];

const CustomTooltip = ({ active, payload, t }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="bg-card px-3 py-2.5 border border-[var(--tf-border-medium)] rounded-xl shadow-[var(--shadow-md)] text-sm">
        <p className="font-medium text-primary">{localizeCompletionBucket(data.label, t)}</p>
        <p className="text-sm text-foreground">
          {t('submissionsCount', { values: { count: data.count, percentage: data.percentage.toFixed(1) } })}
        </p>
      </div>
    );
  }
  return null;
};

const CustomPieTooltip = ({ active, payload, t }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="bg-card px-3 py-2.5 border border-[var(--tf-border-medium)] rounded-xl shadow-[var(--shadow-md)] text-sm">
        <p className="font-medium text-primary">{localizeCompletionBucket(data.label, t)}</p>
        <p className="text-sm text-foreground">
          {t('submissionsCount', { values: { count: data.count, percentage: data.percentage.toFixed(1) } })}
        </p>
      </div>
    );
  }
  return null;
};

export const CompletionTimeChart: React.FC<CompletionTimeChartProps> = ({ 
  data, 
  loading = false 
}) => {
  const { t } = useTranslation('completionTimeChart');
  
  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('distributionTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64 flex items-center justify-center">
              <div className="animate-pulse text-muted-foreground">{t('loading')}</div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader>
            <CardTitle>{t('breakdownTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64 flex items-center justify-center">
              <div className="animate-pulse text-muted-foreground">{t('loading')}</div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('distributionTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64 flex items-center justify-center text-muted-foreground">
              {t('noData')}
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader>
            <CardTitle>{t('breakdownTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64 flex items-center justify-center text-muted-foreground">
              {t('noData')}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Prepare data for charts
  const chartData = data.map(item => ({
    ...item,
    label: localizeCompletionBucket(item.label, t),
    name: localizeCompletionBucket(item.label, t) // for recharts compatibility
  }));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Bar Chart */}
      <Card>
        <CardHeader>
          <CardTitle>{t('distributionTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                <CartesianGrid stroke="rgba(81,76,84,0.06)" strokeDasharray="0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#a09aa2' }}
                  axisLine={false}
                  tickLine={false}
                  angle={-45}
                  textAnchor="end"
                  height={80}
                  interval={0}
                />
                <YAxis tick={{ fontSize: 11, fill: '#a09aa2' }} axisLine={false} tickLine={false} />
                <Tooltip content={<CustomTooltip t={t} />} />
                <Bar
                  dataKey="count"
                  fill="#7C3AAE"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      {/* Pie Chart */}
      <Card>
        <CardHeader>
          <CardTitle>{t('breakdownTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  cx="50%"
                  cy="50%"
                  outerRadius={80}
                  dataKey="count"
                  label={(props: any) => `${props.label}: ${(props.percentage as number).toFixed(1)}%`}
                  labelLine={false}
                >
                  {chartData.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip content={<CustomPieTooltip t={t} />} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          
          {/* Legend */}
          <div className="mt-4 grid grid-cols-1 gap-2">
            {chartData.map((item, index) => (
              <div key={item.label} className="flex items-center text-sm">
                <div 
                  className="w-3 h-3 rounded mr-2"
                  style={{ backgroundColor: COLORS[index % COLORS.length] }}
                ></div>
                <span className="text-foreground">
                  {item.label}: {t('submissionsCount', { values: { count: item.count, percentage: item.percentage.toFixed(1) } })}
                </span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};