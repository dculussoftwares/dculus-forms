import React, { useEffect, useState } from 'react';
import { X, Plus } from 'lucide-react';
import { Button } from '@dculus/ui';
import { useTranslation } from '../../hooks/useTranslation';
import { FilterRow } from './FilterRow';
import { FillableFormField } from '@dculus/types';
import type { RecallLabelSource } from '@dculus/types';
import { FilterState } from './FilterPanel';
import { MetaFilterField } from './metaFilterFields';

interface FilterModalProps {
  open: boolean;
  onClose: () => void;
  fields: FillableFormField[];
  metaFields?: MetaFilterField[];
  /** Scopes AsyncValueCombobox's suggestion query for suggestible meta fields. */
  formId?: string;
  filters: Record<string, FilterState>;
  filterLogic: 'AND' | 'OR';
  onApplyFilters: (filters: Record<string, FilterState>, filterLogic: 'AND' | 'OR') => void;
  /** Whole form schema, so recalled field labels resolve even when they quote a deleted field. */
  labelSource?: RecallLabelSource | null;
}

export const FilterModal: React.FC<FilterModalProps> = ({
  open,
  onClose,
  fields,
  metaFields,
  formId,
  filters,
  filterLogic,
  onApplyFilters,
  labelSource,
}) => {
  const { t } = useTranslation('filterModal');

  // Local draft state: edits here only reach the GraphQL query once "Apply" is clicked,
  // so typing/selecting in the modal never triggers a responses refetch on its own.
  const [draftFilters, setDraftFilters] = useState<Record<string, FilterState>>(filters);
  const [draftFilterLogic, setDraftFilterLogic] = useState<'AND' | 'OR'>(filterLogic);

  useEffect(() => {
    if (open) {
      setDraftFilters(filters);
      setDraftFilterLogic(filterLogic);
    }
  }, [open, filters, filterLogic]);

  const activeFilters = Object.entries(draftFilters);

  const updateDraftFilter = (filterId: string, filterUpdate: Partial<FilterState>) => {
    setDraftFilters((prev) => ({
      ...prev,
      [filterId]: {
        ...prev[filterId],
        fieldId: filterId,
        ...filterUpdate,
      },
    }));
  };

  const handleAddFilter = () => {
    const newFilterId = `filter_${Date.now()}`;
    updateDraftFilter(newFilterId, {
      fieldId: '',
      operator: '',
      value: undefined,
      values: undefined,
      dateRange: undefined,
      numberRange: undefined,
      active: false,
    });
  };

  const handleRemoveFilter = (filterId: string) => {
    setDraftFilters((prev) => {
      const next = { ...prev };
      delete next[filterId];
      return next;
    });
  };

  // Clearing is a single explicit action (not per-keystroke), so it commits immediately
  // instead of waiting for "Apply" — otherwise "Apply" would stay disabled with 0 filters.
  const handleClearAllFilters = () => {
    setDraftFilters({});
    onApplyFilters({}, draftFilterLogic);
  };

  const handleApply = () => {
    onApplyFilters(draftFilters, draftFilterLogic);
    onClose();
  };

  const activeFilterCount = Object.values(draftFilters).filter(f => f.active).length;

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-black bg-opacity-50" 
        onClick={onClose}
      />
      
      {/* Modal Content */}
      <div className="relative bg-white rounded-lg shadow-xl max-w-4xl w-full mx-4 max-h-[90vh] overflow-hidden" data-testid="filter-modal">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b">
          <div>
            <h2 className="text-2xl font-semibold text-primary">
              {t('title')}
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              {t('subtitle')}
            </p>
            {activeFilters.length > 1 && (
              <div className="mt-3 flex items-center gap-2">
                <span className="text-xs text-foreground font-medium">{t('match.label')}</span>
                <div className="inline-flex rounded-lg shadow-sm" role="group">
                  <Button
                    type="button"
                    onClick={() => setDraftFilterLogic('AND')}
                    variant={draftFilterLogic === 'AND' ? 'default' : 'outline'}
                    className="px-3 py-1 text-xs font-medium rounded-r-none h-auto"
                  >
                    {t('match.all')}
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setDraftFilterLogic('OR')}
                    variant={draftFilterLogic === 'OR' ? 'default' : 'outline'}
                    className="px-3 py-1 text-xs font-medium rounded-l-none h-auto"
                  >
                    {t('match.any')}
                  </Button>
                </div>
                <span className="text-xs text-muted-foreground">
                  ({draftFilterLogic === 'AND' ? t('match.allHint') : t('match.anyHint')})
                </span>
              </div>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            className="h-8 w-8 p-0 hover:bg-[var(--tf-border-faint)]"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          <div className="space-y-4">
            {/* Show existing filters */}
            {activeFilters.length > 0 ? (
              <div className="max-h-96 overflow-y-auto space-y-4 pr-2">
                {activeFilters.map(([filterId, filter], index) => (
                  <FilterRow
                    key={filterId}
                    fields={fields}
                    metaFields={metaFields}
                    formId={formId}
                    filter={filter}
                    onChange={(updates) => updateDraftFilter(filterId, updates)}
                    onRemove={() => handleRemoveFilter(filterId)}
                    isFirst={index === 0}
                    filterLogic={draftFilterLogic}
                    labelSource={labelSource}
                  />
                ))}
              </div>
            ) : (
              <div className="text-center py-12">
                <div className="text-muted-foreground text-lg mb-4">{t('emptyState.title')}</div>
                <p className="text-muted-foreground text-sm mb-6">
                  {t('emptyState.description')}
                </p>
              </div>
            )}

            {/* Add filter button */}
            <div className="flex items-center justify-center pt-4">
              <Button
                variant="outline"
                onClick={handleAddFilter}
                className="text-foreground hover:text-primary border-dashed border-2 hover:border-solid hover:border-[var(--tf-border-strong)]"
                data-testid="add-filter-button"
              >
                <Plus className="h-4 w-4 mr-2" />
                {t('buttons.addFilter')}
              </Button>
            </div>

          </div>
        </div>

        {/* Footer with actions */}
        <div className="flex items-center justify-between p-6 border-t border-[var(--tf-border-medium)] bg-white">
          <div className="flex items-center gap-4">
            {activeFilterCount > 0 && (
              <Button
                variant="ghost"
                onClick={handleClearAllFilters}
                className="text-foreground hover:text-primary"
                data-testid="clear-all-filters-button"
              >
                {t('buttons.clearAll')}
              </Button>
            )}
          </div>
          
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              onClick={onClose}
            >
              {t('buttons.cancel')}
            </Button>
            <Button
              onClick={handleApply}
              className=""
              disabled={activeFilterCount === 0}
              data-testid="apply-filters-button"
            >
              {t('buttons.apply')} {activeFilterCount > 0 && `(${activeFilterCount})`}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
