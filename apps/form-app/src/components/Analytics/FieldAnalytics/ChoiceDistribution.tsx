import React, { useMemo, useState } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { BarChart3, PieChart as PieIcon } from 'lucide-react';
import { cn } from '@dculus/utils';
import { useTranslation } from '../../../hooks/useTranslation';
import { HorizontalBars, DataTableToggle } from './shared';
import { NEUTRAL, categoricalColor } from './analyticsColors';

export interface ChoiceItem {
  label: string;
  count: number;
  /** 0-100. Computed from the total when omitted. */
  percentage?: number;
  /** Explicit colour (yes/no, signed). Overrides the categorical palette. */
  color?: string;
  /** "Other / removed / unknown" bucket: neutral grey and never ranked among the real options. */
  neutral?: boolean;
}

interface ChoiceDistributionProps {
  items: ChoiceItem[];
  ariaLabel: string;
  /** Column header for the count in the table view. */
  countLabel: string;
  /** Show a bars / donut switch. Default true. */
  allowDonut?: boolean;
  /** Start as a donut (e.g. yes/no). */
  defaultView?: 'bars' | 'donut';
  /** Keep this many real options; the long tail folds into one neutral "Other" row. */
  maxItems?: number;
  /** Respondents the percentages are against; shown in the table caption only. */
  className?: string;
}

/** Sort real options by count (desc) with neutral buckets last, then fold the long tail. */
export const prepareChoiceItems = (
  items: ChoiceItem[],
  maxItems: number,
  otherLabel: (count: number) => string
): ChoiceItem[] => {
  const real = items.filter((i) => !i.neutral).sort((a, b) => b.count - a.count);
  const neutral = items.filter((i) => i.neutral).sort((a, b) => b.count - a.count);
  if (real.length <= maxItems) return [...real, ...neutral];
  const kept = real.slice(0, maxItems);
  const tail = real.slice(maxItems);
  const folded: ChoiceItem = {
    label: otherLabel(tail.length),
    count: tail.reduce((s, i) => s + i.count, 0),
    percentage: tail.reduce((s, i) => s + (i.percentage ?? 0), 0),
    neutral: true,
  };
  return [...kept, ...neutral, folded];
};

const fillFor = (item: ChoiceItem, index: number) =>
  item.color ?? (item.neutral ? NEUTRAL : categoricalColor(index));

/** Sorted bars with the count and percentage written on each row, a donut alternative and a table view. */
export const ChoiceDistribution: React.FC<ChoiceDistributionProps> = ({
  items,
  ariaLabel,
  countLabel,
  allowDonut = true,
  defaultView = 'bars',
  maxItems = 10,
  className,
}) => {
  const { t } = useTranslation('selectionFieldAnalytics');
  const [view, setView] = useState<'bars' | 'donut'>(defaultView);

  const prepared = useMemo(
    () => prepareChoiceItems(items, maxItems, (n) => t('choice.otherFolded', { values: { count: n } })),
    [items, maxItems, t]
  );
  const total = prepared.reduce((s, i) => s + i.count, 0);
  const pctOf = (item: ChoiceItem) => item.percentage ?? (total > 0 ? (item.count / total) * 100 : 0);

  const barItems = prepared.map((item, index) => ({
    label: item.label,
    value: item.count,
    percentage: pctOf(item),
    color: fillFor(item, index),
  }));

  const tableRows = [...items]
    .sort((a, b) => b.count - a.count)
    .map((i) => [i.label, i.count, `${(i.percentage ?? (total > 0 ? (i.count / total) * 100 : 0)).toFixed(1)}%`]);

  const switcher = allowDonut && (
    <div className="flex justify-end gap-1" role="group" aria-label={t('choice.viewSwitch')}>
      {(['bars', 'donut'] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          onClick={() => setView(v)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
            view === v ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-[var(--tf-faint)]'
          )}
        >
          {v === 'bars' ? <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" /> : <PieIcon className="h-3.5 w-3.5" aria-hidden="true" />}
          {t(`choice.view.${v}`)}
        </button>
      ))}
    </div>
  );

  return (
    <div className={className}>
      {switcher}
      <DataTableToggle
        caption={ariaLabel}
        columns={[t('choice.option'), countLabel, t('choice.share')]}
        rows={tableRows}
      >
        {view === 'bars' ? (
          <HorizontalBars items={barItems} ariaLabel={ariaLabel} />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4">
            <div className="h-56" role="img" aria-label={ariaLabel}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={prepared.map((i) => ({ name: i.label, value: i.count }))}
                    dataKey="value"
                    nameKey="name"
                    innerRadius="55%"
                    outerRadius="90%"
                    paddingAngle={prepared.length > 1 ? 2 : 0}
                    isAnimationActive={false}
                  >
                    {prepared.map((item, index) => (
                      <Cell key={`${item.label}-${index}`} fill={fillFor(item, index)} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="space-y-1.5 text-sm" aria-label={ariaLabel}>
              {prepared.map((item, index) => (
                <li key={`${item.label}-${index}`} className="flex items-center gap-2 min-w-0">
                  <span className="h-3 w-3 flex-shrink-0 rounded-sm" style={{ backgroundColor: fillFor(item, index) }} aria-hidden="true" />
                  <span className="truncate text-foreground" title={item.label}>{item.label}</span>
                  <span className="ml-auto flex-shrink-0 font-medium tabular-nums text-primary">
                    {item.count.toLocaleString()}
                    <span className="ml-1.5 text-xs text-muted-foreground">{Math.round(pctOf(item))}%</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </DataTableToggle>
    </div>
  );
};
