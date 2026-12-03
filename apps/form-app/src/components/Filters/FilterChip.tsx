import React from 'react';
import { Chip } from '@dculus/ui';
import { FilterState } from './FilterPanel';
import { FillableFormField } from '@dculus/types';
import { getFieldIcon } from '../utils/fieldIcons';
import { useTranslation } from '../../hooks/useTranslation';

interface FilterChipProps {
  field: FillableFormField;
  filter: FilterState;
  onRemove: () => void;
}

type TranslateFn = (key: string, options?: { values?: Record<string, string | number> }) => string;

/** Up to two values, then "+N more" — e.g. "a, b +3 more". */
const listLabel = (values: string[] | undefined, t: TranslateFn): string => {
  const list = values ?? [];
  const shown = list.slice(0, 2).join(', ');
  const extra = list.length - 2;
  return extra > 0 ? t('chip.more', { values: { values: shown, count: extra } }) : shown;
};

export const getFilterLabel = (filter: FilterState, t: TranslateFn): string => {
  const value = String(filter.value ?? '');
  switch (filter.operator) {
    case 'EQUALS':
      if (filter.values && filter.values.length > 0) {
        return t('chip.equalsList', { values: { values: listLabel(filter.values, t) } });
      }
      return t('chip.equals', { values: { value } });
    case 'NOT_EQUALS':
      return t('chip.notEquals', { values: { value } });
    case 'CONTAINS':
      return t('chip.contains', { values: { value } });
    case 'NOT_CONTAINS':
      return t('chip.notContains', { values: { value } });
    case 'STARTS_WITH':
      return t('chip.startsWith', { values: { value } });
    case 'ENDS_WITH':
      return t('chip.endsWith', { values: { value } });
    case 'IS_EMPTY':
      return t('chip.isEmpty');
    case 'IS_NOT_EMPTY':
      return t('chip.isNotEmpty');
    case 'GREATER_THAN':
      return t('chip.greaterThan', { values: { value } });
    case 'LESS_THAN':
      return t('chip.lessThan', { values: { value } });
    case 'BETWEEN':
      return t('chip.between', {
        values: { min: filter.numberRange?.min ?? '', max: filter.numberRange?.max ?? '' },
      });
    case 'DATE_EQUALS':
      return t('chip.dateEquals', { values: { value } });
    case 'DATE_BEFORE':
    case 'TIME_BEFORE':
      return t('chip.before', { values: { value } });
    case 'DATE_AFTER':
    case 'TIME_AFTER':
      return t('chip.after', { values: { value } });
    case 'RANKED_FIRST':
      return t('chip.rankedFirst', { values: { value } });
    case 'DATE_BETWEEN':
      return t('chip.between', {
        values: { min: filter.dateRange?.from ?? '', max: filter.dateRange?.to ?? '' },
      });
    case 'IN':
      return t('chip.isIn', { values: { values: listLabel(filter.values, t) } });
    case 'NOT_IN':
      return t('chip.isNotIn', { values: { values: listLabel(filter.values, t) } });
    case 'CONTAINS_ALL':
      return t('chip.hasAll', { values: { values: listLabel(filter.values, t) } });
    default:
      return t('chip.filtered');
  }
};

const truncateLabel = (label: string, maxLength = 30): string => {
  return label.length > maxLength ? `${label.slice(0, maxLength)}...` : label;
};

export const FilterChip: React.FC<FilterChipProps> = ({
  field,
  filter,
  onRemove,
}) => {
  const truncatedLabel = truncateLabel(field.label);
  const { t } = useTranslation('filterRow');
  const filterLabel = getFilterLabel(filter, t);

  return (
    <Chip
      variant="filter"
      icon={getFieldIcon(field.type)}
      onRemove={onRemove}
    >
      <span className="font-semibold">{truncatedLabel}</span>
      <span className="font-normal ml-1">{filterLabel}</span>
    </Chip>
  );
};
