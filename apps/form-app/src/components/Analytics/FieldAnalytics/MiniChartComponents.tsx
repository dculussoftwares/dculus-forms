/**
 * Mini Chart Components
 *
 * Small previews shown on each question card. Every analytics type has a preview, and
 * previews never silently drop data: they show everything that fits or an explicit "+N more".
 */

import React from 'react';
import { PieChart, Pie, Cell } from 'recharts';
import { useTranslation } from '../../../hooks/useTranslation';
import { localizeMonthName } from '../../../lib/analyticsLabels';
import { FieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { categoricalColor, SERIES_PRIMARY, SIGNATURE, NEUTRAL, YES_NO } from './analyticsColors';
import { HorizontalBars, EmptyState } from './shared';

const MORE = (n: number) => n;

/** "+N more" caption used under truncated previews. */
const MoreCaption: React.FC<{ count: number }> = ({ count }) => {
  const { t } = useTranslation('fieldAnalyticsViewer');
  if (count <= 0) return null;
  return <div className="text-xs text-muted-foreground">{t('miniCharts.more', { values: { count: MORE(count) } })}</div>;
};

const NoPreviewData: React.FC = () => {
  const { t } = useTranslation('fieldAnalyticsViewer');
  return <EmptyState className="py-4" title={t('miniCharts.noData')} />;
};

/** Top words sized by frequency; shows "+N more" when words are left out. */
export const MiniWordCloud: React.FC<{ words: Array<{ word: string; count: number }>; limit?: number }> = ({ words, limit = 8 }) => {
  const { t } = useTranslation('fieldAnalyticsViewer');
  if (!words || words.length === 0) return <NoPreviewData />;

  const topWords = words.slice(0, limit);
  const maxCount = Math.max(1, ...topWords.map((w) => w.count));

  const getWordSize = (word: string, count: number) => {
    const byFrequency = 13 + (count / maxCount) * 11;
    const byLength = Math.floor(220 / Math.max(1, word.length * 0.6));
    return Math.max(12, Math.min(24, byFrequency, byLength));
  };

  return (
    <div className="flex flex-col items-center justify-center gap-1 h-full p-3 overflow-hidden">
      <div className="flex flex-wrap gap-x-2 gap-y-0.5 items-center justify-center">
        {topWords.map((word) => {
          const opacity = Math.max(0.6, Math.min(1, word.count / maxCount)) || 1;
          return (
            <span
              key={word.word}
              className="px-1 font-semibold cursor-default max-w-full truncate text-foreground"
              style={{ fontSize: `${getWordSize(word.word, word.count)}px`, opacity }}
              title={t('tooltips.wordAppears', { values: { word: word.word, count: word.count } })}
            >
              {word.word}
            </span>
          );
        })}
      </div>
      <MoreCaption count={words.length - topWords.length} />
    </div>
  );
};

/**
 * Column chart that always draws every bin. Value on top of each column, label below;
 * with many bins only the first, middle and last labels are written (all stay in tooltips).
 */
export const MiniBarChart: React.FC<{ data: Array<{ name: string; value: number }>; ariaLabel?: string }> = ({ data, ariaLabel }) => {
  if (!data || data.length === 0) return <NoPreviewData />;
  const max = Math.max(1, ...data.map((d) => d.value || 0));
  const dense = data.length > 8;
  const labelAt = (i: number) => !dense || i === 0 || i === data.length - 1 || i === Math.floor(data.length / 2);
  return (
    <div className="h-full w-full px-3 pt-2 pb-1 flex flex-col" role="img" aria-label={ariaLabel ?? data.map((d) => `${d.name}: ${d.value}`).join(', ')}>
      <div className="flex-1 flex items-end gap-1 min-h-[64px]">
        {data.map((d, i) => (
          <div key={`${d.name}-${i}`} className="flex-1 min-w-0 h-full flex flex-col justify-end items-center" title={`${d.name}: ${d.value}`}>
            {!dense && <span className="text-[10px] leading-3 text-foreground tabular-nums">{d.value}</span>}
            <div
              className="w-full rounded-t"
              style={{ height: `${Math.max(2, ((d.value || 0) / max) * 100)}%`, maxHeight: dense ? '100%' : 'calc(100% - 12px)', backgroundColor: SERIES_PRIMARY }}
            />
          </div>
        ))}
      </div>
      <div className="flex gap-1 mt-1" aria-hidden="true">
        {data.map((d, i) => (
          <div key={`l-${i}`} className="flex-1 min-w-0 text-[10px] leading-3 text-muted-foreground text-center truncate">
            {labelAt(i) ? d.name : ''}
          </div>
        ))}
      </div>
    </div>
  );
};

/** Donut of every option, with a legend of the top entries and "+N more". */
export const MiniPieChart: React.FC<{ data: Array<{ name: string; value: number }>; legendLimit?: number; yesNo?: boolean }> = ({ data, legendLimit = 4, yesNo = false }) => {
  // Yes/No answers keep their meaning colours; anything else cycles the categorical palette
  const colorAt = (i: number): string => {
    const name = data[i]?.name?.trim().toLowerCase();
    if (yesNo && name === 'yes') return YES_NO.yes;
    if (yesNo && name === 'no') return YES_NO.no;
    return categoricalColor(i);
  };
  if (!data || data.length === 0) return <NoPreviewData />;
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const legend = data.slice(0, legendLimit);
  return (
    <div className="h-full w-full flex items-center justify-center gap-4 px-3 py-2" role="img" aria-label={data.map((d) => `${d.name}: ${d.value}`).join(', ')}>
      <PieChart width={96} height={96}>
        <Pie data={data} dataKey="value" cx="50%" cy="50%" innerRadius={26} outerRadius={46} paddingAngle={data.length > 1 ? 2 : 0} isAnimationActive={false}>
          {data.map((_e, i) => (
            <Cell key={i} fill={colorAt(i)} />
          ))}
        </Pie>
      </PieChart>
      <div className="space-y-1 min-w-0 flex-1">
        {legend.map((item, i) => (
          <div key={`${item.name}-${i}`} className="flex items-center gap-2 text-xs min-w-0">
            <span className="h-2.5 w-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: colorAt(i) }} aria-hidden="true" />
            <span className="truncate text-foreground" title={item.name}>{item.name}</span>
            <span className="ml-auto flex-shrink-0 font-medium text-primary tabular-nums">
              {item.value} <span className="text-muted-foreground font-normal">{Math.round((item.value / total) * 100)}%</span>
            </span>
          </div>
        ))}
        <MoreCaption count={data.length - legend.length} />
      </div>
    </div>
  );
};

/** Latest raw answers, for fields where counts say little (phone, URL, hidden). */
export const MiniRecentList: React.FC<{ values: string[]; more?: number }> = ({ values, more = 0 }) => (
  <ul className="h-full w-full flex flex-col justify-center gap-1 px-3 py-2">
    {values.map((value, index) => (
      <li key={`${value}-${index}`} className="text-xs font-mono text-foreground truncate" title={value}>
        {value}
      </li>
    ))}
    {more > 0 && (
      <li><MoreCaption count={more} /></li>
    )}
  </ul>
);

const BARS_LIMIT = 4;

const MiniBars: React.FC<{ items: Array<{ label: string; value: number; percentage?: number; valueText?: string; color?: string }>; ariaLabel: string; categorical?: boolean; large?: boolean }> = ({ items, ariaLabel, categorical, large }) => (
  <div className="w-full px-3 py-2">
    <HorizontalBars items={items} ariaLabel={ariaLabel} maxItems={large ? 8 : BARS_LIMIT} overflow="label" compact={!large} large={large} categorical={categorical} />
  </div>
);

/**
 * Mini Preview Chart Router: a correct preview for every analytics type.
 */
export const MiniPreviewChart: React.FC<{ field: FieldAnalyticsData; /** Presenter size: bigger bars and type. */ large?: boolean }> = ({ field, large }) => {
  const { t: tSel } = useTranslation('selectionFieldAnalytics');
  const { t } = useTranslation('fieldAnalyticsViewer');
  const label = field.fieldLabel || field.fieldId;

  if (!field.totalResponses) return <NoPreviewData />;
  const sel = field.selectionAnalytics?.options;
  const columns = (rows: Array<{ name: string; value: number }>) => <MiniBarChart data={rows} ariaLabel={`${label}: ${rows.map((d) => `${d.name} ${d.value}`).join(', ')}`} />;

  switch (field.fieldType) {
    case 'text_input_field':
    case 'text_area_field': {
      const a = field.textAnalytics;
      if (a?.wordCloud?.length) return <MiniWordCloud words={a.wordCloud} />;
      if (a?.recentResponses?.length) return <MiniRecentList values={a.recentResponses.slice(0, 4).map((r) => r.value)} more={Math.max(0, field.totalResponses - 4)} />;
      break;
    }
    case 'phone_number_field':
    case 'url_field':
    case 'hidden_field': {
      const recent = field.textAnalytics?.recentResponses;
      if (recent?.length) {
        const shown = recent.slice(0, 4);
        return <MiniRecentList values={shown.map((r) => r.value)} more={Math.max(0, field.totalResponses - shown.length)} />;
      }
      break;
    }
    case 'number_field':
    case 'slider_field': {
      const d = field.numberAnalytics?.distribution;
      if (d?.length) return columns(d.map((x) => ({ name: x.range, value: x.count })));
      break;
    }
    case 'rating_field': {
      const d = field.ratingAnalytics?.distribution;
      if (d?.length) return columns(d.map((x) => ({ name: String(x.value), value: x.count })));
      break;
    }
    case 'matrix_field': {
      const rows = field.matrixAnalytics?.rows;
      // Each row reads in respondents ("3 of 3 · 100%"), not as a share of all answers across rows
      if (rows?.length) {
        const respondents = field.totalResponses;
        return (
          <MiniBars
            large={large}
            ariaLabel={label}
            items={rows.map((r) => ({
              label: r.label,
              value: r.answered,
              percentage: respondents > 0 ? Math.min(100, (r.answered / respondents) * 100) : 0,
              valueText: t('shared.countOfTotal', { values: { count: r.answered, total: respondents } }),
            }))}
          />
        );
      }
      break;
    }
    case 'email_field': {
      const d = field.emailAnalytics?.domains;
      if (d?.length) return <MiniBars large={large} ariaLabel={label} items={d.map((x) => ({ label: x.domain, value: x.count, percentage: x.percentage }))} />;
      break;
    }
    case 'date_field': {
      const d = field.dateAnalytics?.monthlyDistribution;
      if (d?.length) return columns(d.map((x) => ({ name: localizeMonthName(x.month), value: x.count })));
      break;
    }
    case 'time_field': {
      if (sel?.length) return columns(sel.map((x) => ({ name: x.option, value: x.count })));
      break;
    }
    case 'select_field':
    case 'radio_field':
    case 'yes_no_field': {
      if (sel?.length) {
        const rows = sel.map((x) => ({ name: x.option, value: x.count }));
        return sel.length <= 6 ? <MiniPieChart data={rows} yesNo={field.fieldType === 'yes_no_field'} /> : <MiniBars large={large} ariaLabel={label} categorical items={sel.map((x) => ({ label: x.option, value: x.count, percentage: x.percentage }))} />;
      }
      break;
    }
    case 'address_field': {
      if (sel?.length) return <MiniBars large={large} ariaLabel={label} items={sel.map((x) => ({ label: x.option, value: x.count, percentage: x.percentage }))} />;
      break;
    }
    case 'signature_field': {
      if (sel?.length) {
        const items = sel.map((x) => {
          const signed = x.option === 'Signed';
          const notSigned = x.option === 'Not signed';
          return {
            label: signed ? tSel('signature.signed') : notSigned ? tSel('signature.notSigned') : x.option,
            value: x.count,
            percentage: x.percentage,
            color: signed ? SIGNATURE.signed : notSigned ? SIGNATURE.notSigned : NEUTRAL,
          };
        });
        return <MiniBars large={large} ariaLabel={label} items={items} />;
      }
      break;
    }
    case 'ranking_field': {
      const o = field.rankingAnalytics?.options;
      if (o?.length) return <MiniBars large={large} ariaLabel={label} items={o.map((x) => ({ label: x.option, value: x.firstPlaceCount, percentage: x.firstPlacePercentage }))} />;
      break;
    }
    case 'checkbox_field':
    case 'image_choice_field': {
      const o = field.checkboxAnalytics?.individualOptions;
      if (o?.length) return <MiniBars large={large} ariaLabel={label} items={[...o].sort((a, b) => b.count - a.count).map((x) => ({ label: x.option, value: x.count, percentage: x.percentage }))} />;
      break;
    }
    case 'file_upload_field': {
      const e = field.fileUploadAnalytics?.extensionDistribution;
      if (e?.length) return <MiniBars large={large} ariaLabel={label} items={e.map((x) => ({ label: `.${x.extension}`, value: x.count, percentage: x.percentage }))} />;
      break;
    }
    default:
      break;
  }
  return <NoPreviewData />;
};
