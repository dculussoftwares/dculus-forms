/**
 * Question list: one compact card per question with type icon, mini chart, headline stat and
 * an "n answered of N" badge, plus a search box and type filter chips.
 */

import React, { useMemo, useState } from 'react';
import { Input } from '@dculus/ui';
import { Search, X } from 'lucide-react';
import { cn } from '@dculus/utils';
import { getFieldTypeDisplayName } from '@dculus/utils';
import { FieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { useTranslation } from '../../../hooks/useTranslation';
import { MiniPreviewChart } from './MiniChartComponents';
import { getAnalyticsIcon } from './registry';
import { EmptyState, getFieldTheme, getFieldHeadline } from './shared';

interface FieldSelectionGridProps {
  fields: FieldAnalyticsData[];
  selectedFieldId: string | null;
  onFieldSelect: (fieldId: string) => void;
  totalFormResponses: number;
  t: (key: string, options?: { values?: Record<string, string | number>; defaultValue?: string }) => string;
}

export const FieldSelectionGrid: React.FC<FieldSelectionGridProps> = ({
  fields,
  selectedFieldId,
  onFieldSelect,
  totalFormResponses,
  t,
}) => {
  const { t: tSel } = useTranslation('selectionFieldAnalytics');
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string | null>(null);

  const typeChips = useMemo(() => {
    const counts = new Map<string, number>();
    fields.forEach((f) => counts.set(f.fieldType, (counts.get(f.fieldType) ?? 0) + 1));
    return Array.from(counts.entries()).map(([type, count]) => ({
      type,
      count,
      label: getFieldTypeDisplayName(type, (key: string) => t(key)),
    }));
  }, [fields, t]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return fields.filter((f) => {
      if (typeFilter && f.fieldType !== typeFilter) return false;
      if (!q) return true;
      return (f.fieldLabel || '').toLowerCase().includes(q);
    });
  }, [fields, query, typeFilter]);

  if (fields.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--tf-border-medium)] bg-card">
        <EmptyState title={t('fieldList.noFieldsTitle')} description={t('fieldList.noFieldsDescription')} />
      </div>
    );
  }

  const clearFilters = () => {
    setQuery('');
    setTypeFilter(null);
  };

  return (
    <div className="space-y-4">
      {/* Search + type filters */}
      <div className="space-y-3">
        <div className="relative max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('list.searchPlaceholder')}
            aria-label={t('list.searchLabel')}
            className="pl-9"
          />
        </div>
        {typeChips.length > 1 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('list.filterLabel')}>
            <FilterChip active={typeFilter === null} onClick={() => setTypeFilter(null)}>
              {t('list.allTypes')} <span className="opacity-70">{fields.length}</span>
            </FilterChip>
            {typeChips.map((chip) => (
              <FilterChip key={chip.type} active={typeFilter === chip.type} onClick={() => setTypeFilter(typeFilter === chip.type ? null : chip.type)}>
                {chip.label} <span className="opacity-70">{chip.count}</span>
              </FilterChip>
            ))}
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[var(--tf-border-medium)] bg-card">
          <EmptyState title={t('list.noMatchesTitle')} description={t('list.noMatchesDescription')} />
          <div className="pb-6 text-center">
            <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              {t('list.clearFilters')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {t('list.showingCount', { values: { shown: filtered.length, total: fields.length } })}
          </p>
          <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map((field) => {
              const isSelected = selectedFieldId === field.fieldId;
              const theme = getFieldTheme(field.fieldType);
              const Icon = getAnalyticsIcon(field.fieldType as any);
              const label = field.fieldLabel || `${t('fieldHeader.fieldPrefix')} ${field.fieldId}`;
              const headline = getFieldHeadline(field, t, tSel);
              return (
                <li key={field.fieldId}>
                  <div
                    role="button"
                    tabIndex={0}
                    data-testid="field-analytics-card"
                    data-field-label={label}
                    aria-label={t('list.openQuestion', { values: { label } })}
                    onClick={() => onFieldSelect(field.fieldId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onFieldSelect(field.fieldId);
                      }
                    }}
                    className={cn(
                      'h-full flex flex-col rounded-xl border bg-card cursor-pointer transition-shadow hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
                      isSelected ? 'border-primary shadow-md' : 'border-[var(--tf-border-medium)]'
                    )}
                  >
                    <div className="flex items-start gap-3 p-4 pb-3">
                      <div className="p-2 rounded-lg flex-shrink-0" style={{ backgroundColor: theme.bg, color: theme.color }} aria-hidden="true">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-primary text-sm leading-snug line-clamp-2" title={label}>{label}</div>
                        <div className="text-xs text-muted-foreground mt-0.5">{getFieldTypeDisplayName(field.fieldType, (key: string) => t(key))}</div>
                      </div>
                    </div>
                    <div className="mx-4 rounded-lg bg-[var(--tf-faint)] min-h-[132px] flex items-center justify-center overflow-hidden">
                      <MiniPreviewChart field={field} />
                    </div>
                    <div className="mt-auto flex items-center justify-between gap-2 p-4 pt-3">
                      <span className="text-xs font-medium text-foreground truncate" title={headline ?? undefined}>{headline}</span>
                      <span
                        data-testid="field-analytics-answered"
                        data-count={field.totalResponses}
                        className="flex-shrink-0 rounded-full bg-[var(--tf-faint)] px-2.5 py-1 text-xs font-medium text-foreground tabular-nums"
                      >
                        {t('list.answeredBadge', { values: { answered: field.totalResponses, total: totalFormResponses } })}
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
};

const FilterChip: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode }> = ({ active, onClick, children }) => (
  <button
    type="button"
    aria-pressed={active}
    onClick={onClick}
    className={cn(
      'rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
      active ? 'border-primary bg-primary text-primary-foreground' : 'border-[var(--tf-border-medium)] bg-card text-foreground hover:bg-[var(--tf-faint)]'
    )}
  >
    {children}
  </button>
);
