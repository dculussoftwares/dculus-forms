import React from 'react';
import { AreaChart, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { TrendingUp, Calendar } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';

interface ViewsOverTimeData {
  date: string;
  views: number;
  sessions: number;
}

interface SubmissionsOverTimeData {
  date: string;
  submissions: number;
  sessions: number;
}

interface ViewsOverTimeChartProps {
  data: ViewsOverTimeData[];
  submissionData?: SubmissionsOverTimeData[];
  /** Previous period's daily views, drawn as a dashed ghost line aligned by day position. */
  previousData?: ViewsOverTimeData[];
  loading?: boolean;
  timeRange?: string;
}

const CustomTooltip = ({ active, payload, label, t, locale }: any) => {
  if (active && payload && payload.length) {
    const date = new Date(label).toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
    
    return (
      <div className="bg-white p-3 rounded-lg" style={{ border: '1px solid var(--tf-border)', boxShadow: '0 4px 16px rgba(60,50,62,0.12)' }}>
        <p className="text-xs font-medium mb-2 text-primary">{date}</p>
        <div className="space-y-1">
          {payload.map((entry: any) => {
            let color = entry.color;
            let label = entry.dataKey;
            if (entry.dataKey === 'views') { color = '#4c8dee'; label = t('legend.totalViews'); }
            else if (entry.dataKey === 'sessions') { color = 'var(--tf-green)'; label = t('legend.viewSessions'); }
            else if (entry.dataKey === 'submissions') { color = '#a25fba'; label = t('legend.submissions'); }
            else if (entry.dataKey === 'submissionSessions') { color = '#d9607a'; label = t('legend.subSessions'); }
            else if (entry.dataKey === 'previousViews') { color = '#4c8dee'; label = t('legend.previousViews'); }
            
            return (
              <p key={entry.dataKey} className="text-sm" style={{ color }}>
                {label}: {entry.value || 0}
              </p>
            );
          })}
        </div>
      </div>
    );
  }
  return null;
};

const formatXAxisDate = (tickItem: string, locale: string) => {
  const date = new Date(tickItem);
  return date.toLocaleDateString(locale, { 
    month: 'short', 
    day: 'numeric' 
  });
};

export const ViewsOverTimeChart: React.FC<ViewsOverTimeChartProps> = ({
  data,
  submissionData = [],
  previousData,
  loading = false,
  timeRange = '30d'
}) => {
  const { t, locale } = useTranslation('viewsOverTimeChart');

  // Merge views and submission data by date
  // IMPORTANT: This hook must be called before any conditional returns
  const mergedData = React.useMemo(() => {
    const dataMap = new Map();
    
    // Add views data
    data.forEach(item => {
      dataMap.set(item.date, {
        date: item.date,
        views: item.views,
        sessions: item.sessions,
        submissions: 0,
        submissionSessions: 0
      });
    });
    
    // Add submission data
    submissionData.forEach(item => {
      if (dataMap.has(item.date)) {
        const existing = dataMap.get(item.date);
        existing.submissions = item.submissions;
        existing.submissionSessions = item.sessions;
      } else {
        dataMap.set(item.date, {
          date: item.date,
          views: 0,
          sessions: 0,
          submissions: item.submissions,
          submissionSessions: item.sessions
        });
      }
    });
    
    const merged = Array.from(dataMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    if (!previousData) return merged;
    const previous = [...previousData].sort((a, b) => a.date.localeCompare(b.date));
    return merged.map((row, i) => ({ ...row, previousViews: previous[i]?.views }));
  }, [data, submissionData, previousData]);

  // Check loading state after all hooks are called
  if (loading) {
    return (
      <div className="rounded-xl p-5 animate-pulse bg-white" style={{ border: '1px solid var(--tf-border-medium)', boxShadow: '0 1px 4px var(--tf-overlay)' }}>
        <div className="h-4 rounded w-40 mb-5" style={{ backgroundColor: 'var(--tf-border-light)' }} />
        <div className="h-64 rounded-lg" style={{ backgroundColor: 'rgba(81,76,84,0.04)' }} />
      </div>
    );
  }

  if (!mergedData || mergedData.length === 0) {
    return (
      <div className="rounded-xl p-5 bg-white" style={{ border: '1px solid var(--tf-border-medium)', boxShadow: '0 1px 4px var(--tf-overlay)' }}>
        <div className="flex items-center gap-1.5 mb-4">
          <TrendingUp className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-medium text-primary">{t('title')}</span>
        </div>
        <div className="h-64 flex flex-col items-center justify-center">
          <Calendar className="h-10 w-10 mb-3 text-[var(--tf-icon-gray)]" />
          <p className="text-sm font-medium text-foreground">{t('empty.title')}</p>
          <p className="text-xs mt-1 text-muted-foreground">{t('empty.hint')}</p>
        </div>
      </div>
    );
  }

  const totalViews = mergedData.reduce((sum, item) => sum + item.views, 0);
  const totalSessions = mergedData.reduce((sum, item) => sum + item.sessions, 0);
  const totalSubmissions = mergedData.reduce((sum, item) => sum + item.submissions, 0);
  const totalSubmissionSessions = mergedData.reduce((sum, item) => sum + item.submissionSessions, 0);
  const avgViewsPerDay = Math.round((totalViews / mergedData.length) * 10) / 10;
  const avgSubmissionsPerDay = Math.round((totalSubmissions / mergedData.length) * 10) / 10;

  const getTimeRangeLabel = () => {
    switch (timeRange) {
      case '7d': return t('range.7d');
      case '30d': return t('range.30d');
      case '90d': return t('range.90d');
      case 'all': return t('range.all');
      default: return t('range.custom');
    }
  };

  /* Typeform chart palette — four distinct hues (blue/green/purple/rose), none near-black */
  const TF = { views: '#4c8dee', sessions: 'var(--tf-green)', submissions: '#a25fba', subSessions: '#d9607a' };
  // Darker shades of the series colours for the stat numbers (>= 4.5:1 on white); the
  // lighter TF colours stay for chart strokes and legend swatches.
  const TF_TEXT = { views: '#1d5fa8', sessions: 'var(--tf-green)', submissions: '#7b3f94', subSessions: '#b02a4c' };

  return (
    <div className="rounded-xl p-5 bg-white" style={{ border: '1px solid var(--tf-border-medium)', boxShadow: '0 1px 4px var(--tf-overlay)' }}>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-1.5">
          <TrendingUp className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-medium text-primary">{t('title')}</span>
        </div>
        <span className="text-xs text-muted-foreground">{getTimeRangeLabel()}</span>
      </div>

      {/* Chart */}
      <div className="h-64 mb-4">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={mergedData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
            <defs>
              {Object.entries(TF).map(([key, color]) => (
                <linearGradient key={key} id={`grad-${key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={color} stopOpacity={0.15}/>
                  <stop offset="95%" stopColor={color} stopOpacity={0.02}/>
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid strokeDasharray="0" stroke="var(--tf-border-faint)" vertical={false} />
            <XAxis dataKey="date" tickFormatter={(tick: string) => formatXAxisDate(tick, locale)} tick={{ fontSize: 11, fill: 'var(--tf-muted)' }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: 'var(--tf-muted)' }} axisLine={false} tickLine={false} />
            <Tooltip content={<CustomTooltip t={t} locale={locale} />} />
            {previousData ? (
              <Line type="monotone" dataKey="previousViews" stroke={TF.views} strokeOpacity={0.45} strokeDasharray="5 5" strokeWidth={2} dot={false} />
            ) : null}
            <Area type="monotone" dataKey="views" stroke={TF.views} strokeWidth={2} fill={`url(#grad-views)`} />
            <Area type="monotone" dataKey="sessions" stroke={TF.sessions} strokeWidth={2} fill={`url(#grad-sessions)`} />
            <Area type="monotone" dataKey="submissions" stroke={TF.submissions} strokeWidth={2} fill={`url(#grad-submissions)`} />
            <Area type="monotone" dataKey="submissionSessions" stroke={TF.subSessions} strokeWidth={2} fill={`url(#grad-subSessions)`} />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-3 md:grid-cols-6 gap-3 pt-4" style={{ borderTop: '1px solid var(--tf-border-light)' }}>
        {[
          { value: totalViews, label: t('stats.totalViews'), color: TF_TEXT.views },
          { value: totalSessions, label: t('stats.viewSessions'), color: TF_TEXT.sessions },
          { value: totalSubmissions, label: t('stats.submissions'), color: TF_TEXT.submissions },
          { value: totalSubmissionSessions, label: t('stats.submissionSessions'), color: TF_TEXT.subSessions },
          { value: avgViewsPerDay, label: t('stats.avgViewsPerDay'), color: TF_TEXT.views },
          { value: avgSubmissionsPerDay, label: t('stats.avgSubsPerDay'), color: TF_TEXT.submissions },
        ].map(({ value, label, color }) => (
          <div key={label} className="text-center">
            <p className="text-lg font-light" style={{ color }}>{value}</p>
            <p className="text-[10px] mt-0.5 text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-center gap-3 mt-3 pt-3" style={{ borderTop: '1px solid var(--tf-border-light)' }}>
        {[
          { color: TF.views, label: t('legendItems.views') },
          { color: TF.sessions, label: t('legendItems.viewSessions') },
          { color: TF.submissions, label: t('legendItems.submissions') },
          { color: TF.subSessions, label: t('legendItems.submissionSessions') },
          ...(previousData ? [{ color: TF.views, label: t('legendItems.previousViews') }] : []),
        ].map(({ color, label }) => (
          <div key={label} className="flex items-center gap-1.5">
            <div className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: color }} />
            <span className="text-xs text-muted-foreground">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};