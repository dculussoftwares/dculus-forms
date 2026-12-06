import React, { useState } from 'react';
import { cn } from '@dculus/utils';
import { useTranslation } from '../../../../hooks/useTranslation';
import { categoricalColor } from '../analyticsColors';

export interface HorizontalBarItem {
  label: string;
  value: number;
  /** 0-100. Computed from the total when omitted. */
  percentage?: number;
  color?: string;
}

interface HorizontalBarsProps {
  items: HorizontalBarItem[];
  /** Accessible name for the whole chart. */
  ariaLabel: string;
  /** Show only this many rows, with a "+N more" toggle. Default: show all. */
  maxItems?: number;
  /** Colour each row from the categorical palette instead of one colour. */
  categorical?: boolean;
  color?: string;
  formatValue?: (value: number) => string;
  showPercentage?: boolean;
  /** 'label' renders the overflow as plain "+N more" text (for clickable cards). */
  overflow?: 'toggle' | 'label';
  compact?: boolean;
  className?: string;
}

/** Bars with the label, count and percentage written directly on each row (no legend needed). */
export const HorizontalBars: React.FC<HorizontalBarsProps> = ({
  items,
  ariaLabel,
  maxItems,
  categorical = false,
  color,
  formatValue,
  showPercentage = true,
  overflow = 'toggle',
  compact = false,
  className,
}) => {
  const { t } = useTranslation('fieldAnalyticsViewer');
  const [expanded, setExpanded] = useState(false);
  const total = items.reduce((sum, item) => sum + (Number.isFinite(item.value) ? item.value : 0), 0);
  const max = Math.max(1, ...items.map((i) => (Number.isFinite(i.value) ? i.value : 0)));
  const limited = maxItems !== undefined && !expanded && items.length > maxItems;
  const visible = limited ? items.slice(0, maxItems) : items;
  const hidden = items.length - visible.length;

  return (
    <div className={cn(compact ? 'space-y-1.5' : 'space-y-2', className)} role="list" aria-label={ariaLabel}>
      {visible.map((item, index) => {
        const value = Number.isFinite(item.value) ? item.value : 0;
        const pct = item.percentage ?? (total > 0 ? (value / total) * 100 : 0);
        const fill = item.color ?? (categorical ? categoricalColor(index) : color ?? categoricalColor(0));
        return (
          <div key={`${item.label}-${index}`} role="listitem" className={compact ? 'text-xs' : 'text-sm'}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate text-foreground" title={item.label}>{item.label}</span>
              <span className="flex-shrink-0 font-medium text-primary tabular-nums">
                {formatValue ? formatValue(value) : value.toLocaleString()}
                {showPercentage && <span className="ml-1.5 text-xs text-muted-foreground">{Math.round(pct)}%</span>}
              </span>
            </div>
            <div className={cn(compact ? 'mt-0.5 h-1.5' : 'mt-1 h-2', 'w-full rounded-full bg-[var(--tf-faint)] overflow-hidden')} aria-hidden="true">
              <div className="h-full rounded-full" style={{ width: `${Math.min(100, (value / max) * 100)}%`, backgroundColor: fill }} />
            </div>
          </div>
        );
      })}
      {maxItems !== undefined && items.length > maxItems && overflow === 'label' && (
        <div className="text-xs text-muted-foreground">{t('shared.moreItems', { values: { count: hidden } })}</div>
      )}
      {maxItems !== undefined && items.length > maxItems && overflow === 'toggle' && (
        <button
          type="button"
          className="text-xs font-medium text-primary hover:underline"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          {expanded ? t('shared.showLess') : t('shared.moreItems', { values: { count: hidden } })}
        </button>
      )}
    </div>
  );
};
