import React, { useState } from 'react';
import { cn } from '@dculus/utils';
import { useTranslation } from '../../../../hooks/useTranslation';
import { categoricalColor } from '../analyticsColors';

export interface HorizontalBarItem {
  label: string;
  value: number;
  /** 0-100. Computed from the total when omitted. */
  percentage?: number;
  /** Replaces the "count" part of the row's value text (e.g. "3 of 3"). */
  valueText?: string;
  color?: string;
  /** Interactive mode only: false makes this row plain (e.g. a bucket that is not a real answer). */
  selectable?: boolean;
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
  /** Presenter size: bigger type and thicker bars. */
  large?: boolean;
  className?: string;
  /**
   * Makes rows toggle buttons (aria-pressed). Used for cross-filtering: the caller owns which
   * rows are selected. `selectLabel` is the accessible name of a row button.
   */
  onSelect?: (item: HorizontalBarItem, index: number) => void;
  isSelected?: (item: HorizontalBarItem, index: number) => boolean;
  selectLabel?: (item: HorizontalBarItem, count: number) => string;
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
  large = false,
  className,
  onSelect,
  isSelected,
  selectLabel,
}) => {
  const { t } = useTranslation('fieldAnalyticsViewer');
  const [expanded, setExpanded] = useState(false);
  const total = items.reduce((sum, item) => sum + (Number.isFinite(item.value) ? item.value : 0), 0);
  const max = Math.max(1, ...items.map((i) => (Number.isFinite(i.value) ? i.value : 0)));
  const limited = maxItems !== undefined && !expanded && items.length > maxItems;
  const visible = limited ? items.slice(0, maxItems) : items;
  const hidden = items.length - visible.length;
  const anySelected = !!onSelect && !!isSelected && visible.some((item, i) => item.selectable !== false && isSelected(item, i));

  return (
    <div className={cn(large ? 'space-y-5' : compact ? 'space-y-1.5' : 'space-y-2', className)} role="list" aria-label={ariaLabel}>
      {visible.map((item, index) => {
        const value = Number.isFinite(item.value) ? item.value : 0;
        const pct = item.percentage ?? (total > 0 ? (value / total) * 100 : 0);
        const fill = item.color ?? (categorical ? categoricalColor(index) : color ?? categoricalColor(0));
        const interactive = !!onSelect && item.selectable !== false;
        const selected = interactive && !!isSelected?.(item, index);
        const body = (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate text-foreground" title={item.label}>{item.label}</span>
              <span className="flex-shrink-0 font-medium text-primary tabular-nums">
                {item.valueText ?? (formatValue ? formatValue(value) : value.toLocaleString())}
                {showPercentage && <span className={cn('ml-1.5 text-muted-foreground', large ? 'text-base' : 'text-xs')}>{`· ${Math.round(pct)}%`}</span>}
              </span>
            </div>
            <div className={cn(large ? 'mt-2 h-7' : compact ? 'mt-0.5 h-1.5' : 'mt-1 h-2', 'w-full rounded-full bg-[var(--tf-faint)] overflow-hidden')} aria-hidden="true">
              <div className="h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${Math.min(100, Math.max(0, showPercentage ? pct : (value / max) * 100))}%`, backgroundColor: fill }} />
            </div>
          </>
        );
        return (
          <div key={`${item.label}-${index}`} role="listitem" className={large ? 'text-xl md:text-2xl' : compact ? 'text-xs' : 'text-sm'}>
            {interactive ? (
              <button
                type="button"
                aria-pressed={selected}
                aria-label={selectLabel ? selectLabel(item, value) : undefined}
                data-testid="insight-filter-option"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect?.(item, index);
                }}
                onKeyDown={(e) => e.stopPropagation()}
                className={cn(
                  'relative z-10 block w-full cursor-pointer rounded-md text-left transition-[opacity,background-color] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
                  large ? '-mx-2 px-2 py-1' : '-mx-1 px-1 py-0.5',
                  'hover:bg-black/[0.06]',
                  selected && 'bg-primary/10 ring-1 ring-primary',
                  anySelected && !selected && 'opacity-60'
                )}
              >
                {body}
              </button>
            ) : (
              body
            )}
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
