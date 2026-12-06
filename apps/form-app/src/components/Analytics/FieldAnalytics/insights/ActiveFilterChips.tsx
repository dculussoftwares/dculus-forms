/**
 * Chips for the active cross-filters ("Q3 = Option B"), with remove-one and clear-all.
 * Plain buttons (no portals) so it also works inside the fullscreen presenter.
 */
import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import { cn } from '@dculus/utils';
import { useTranslation } from '../../../../hooks/useTranslation';
import type { FieldAnalyticsData } from '../../../../hooks/useFieldAnalytics';
import { getFilterableRows } from './fieldChartRows';
import type { InsightsScope } from './useInsightsData';

interface Props {
  scope: InsightsScope;
  fields: FieldAnalyticsData[];
  /** Responses matching all filters / range, and all responses. */
  matching: number;
  total: number;
  updating?: boolean;
  large?: boolean;
  className?: string;
}

export const ActiveFilterChips: React.FC<Props> = ({ scope, fields, matching, total, updating = false, large = false, className }) => {
  const { t } = useTranslation('insights');
  const fieldById = useMemo(() => new Map(fields.map((f) => [f.fieldId, f])), [fields]);

  const chips = scope.filters.map((f) => {
    const field = fieldById.get(f.fieldId);
    const question = field?.fieldLabel || t('widgets.fieldFallback', { values: { id: f.fieldId } });
    const answer = (field && getFilterableRows(field)?.find((r) => r.filterValue === f.value)?.name) || f.value;
    return { ...f, question, answer };
  });

  if (chips.length === 0) return null;

  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)} data-testid="insights-active-filters" role="group" aria-label={t('filters.groupLabel')}>
      {chips.map((chip) => (
        <button
          key={`${chip.fieldId}:${chip.value}`}
          type="button"
          data-testid="insights-filter-chip"
          onClick={() => scope.removeFilter(chip.fieldId, chip.value)}
          aria-label={t('filters.removeLabel', { values: { question: chip.question, answer: chip.answer } })}
          className={cn(
            'inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 font-medium text-primary hover:bg-primary/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
            large ? 'px-4 py-1.5 text-lg' : 'px-3 py-1 text-xs'
          )}
        >
          <span className="truncate">{t('filters.chip', { values: { question: chip.question, answer: chip.answer } })}</span>
          <X className={large ? 'h-5 w-5 flex-shrink-0' : 'h-3.5 w-3.5 flex-shrink-0'} aria-hidden="true" />
        </button>
      ))}
      <button
        type="button"
        onClick={scope.clearFilters}
        className={cn('font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary', large ? 'text-lg' : 'text-xs')}
      >
        {t('filters.clearAll')}
      </button>
      <span className={cn('text-muted-foreground tabular-nums', large ? 'text-lg' : 'text-xs')} data-testid="insights-filter-summary" aria-busy={updating}>
        {t('filters.summary', { values: { matching, total } })}
      </span>
      <span className="sr-only" role="status" aria-live="polite">
        {updating ? '' : t('filters.announce', { values: { count: chips.length, matching, total } })}
      </span>
    </div>
  );
};
