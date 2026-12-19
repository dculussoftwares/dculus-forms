/**
 * Per-question page: header (type icon, label, answered stats, prev/next) and a content slot
 * where the per-type analytics component renders, with an accessible "View as table" toggle.
 */

import React, { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getFieldTypeDisplayName } from '@dculus/utils';
import { Button } from '@dculus/ui';
import { FieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { getAnalyticsComponent, getAnalyticsDataKey, getAnalyticsIcon } from './registry';
import { EmptyState, DataTableToggle, getFieldTheme, getFieldTableData, FIELD_ICON_THEME, DEFAULT_ICON_THEME } from './shared';

// Re-exported for backwards compatibility with earlier imports
export { FIELD_ICON_THEME, DEFAULT_ICON_THEME };

type TFn = (key: string, options?: { values?: Record<string, string | number>; defaultValue?: string }) => string;

interface FieldAnalyticsPanelProps {
  field: FieldAnalyticsData;
  totalFormResponses: number;
  loading: boolean;
  t: TFn;
  /** 1-based position and total, for prev/next navigation. */
  position?: { current: number; total: number };
  onPrev?: () => void;
  onNext?: () => void;
}

const TYPES_WITH_OWN_TABLE_TOGGLE = new Set<string>([
  'select_field', 'radio_field', 'yes_no_field', 'time_field', 'address_field', 'signature_field',
  'checkbox_field', 'image_choice_field', 'email_field', 'matrix_field',
  'text_input_field', 'text_area_field', 'phone_number_field', 'url_field', 'hidden_field',
]);

export const FieldAnalyticsPanel: React.FC<FieldAnalyticsPanelProps> = ({
  field,
  totalFormResponses,
  loading,
  t,
  position,
  onPrev,
  onNext,
}) => {
  const Icon = getAnalyticsIcon(field.fieldType as any);
  const theme = getFieldTheme(field.fieldType);
  const label = field.fieldLabel || `${t('fieldHeader.fieldPrefix')} ${field.fieldId}`;
  // These components render their own chart/table toggle; wrapping them again stacks two toggles
  const tableData = useMemo(
    () => (TYPES_WITH_OWN_TABLE_TOGGLE.has(field.fieldType) ? null : getFieldTableData(field, t)),
    [field, t]
  );

  const renderAnalytics = () => {
    const Component = getAnalyticsComponent(field.fieldType as any);
    const dataKey = getAnalyticsDataKey(field.fieldType as any);

    if (!Component || !dataKey) {
      return (
        <EmptyState
          title={t('detailView.notSupported')}
          description={`${t('detailView.fieldType')}: ${field.fieldType}`}
        />
      );
    }

    const data = field[dataKey];
    if (!data) {
      return <EmptyState title={t(`noDataMessages.${String(dataKey)}`, { defaultValue: t('noDataMessages.default') })} />;
    }

    const props: any = {
      data,
      fieldLabel: field.fieldLabel,
      totalResponses: totalFormResponses,
      // Responses that answered this field (a matrix counts a response once if any row is answered)
      answeredResponses: field.totalResponses,
      loading,
    };
    // Raw type for every field: shared processors (selection, text) specialise on it
    // (yes/no, time, address, phone/url/hidden "top values")
    props.fieldType = field.fieldType;
    const chart = <Component {...props} />;

    return tableData ? (
      <DataTableToggle columns={tableData.columns} rows={tableData.rows} caption={t('detail.tableCaption', { values: { label } })}>
        {chart}
      </DataTableToggle>
    ) : (
      chart
    );
  };

  return (
    <div className="w-full">
      <header className="mb-6 rounded-xl border border-[var(--tf-border-medium)] bg-card p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-xl flex-shrink-0" style={{ backgroundColor: theme.bg, color: theme.color }} aria-hidden="true">
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl font-bold text-primary break-words">{label}</h2>
              <p className="text-sm text-foreground">
                {getFieldTypeDisplayName(field.fieldType, (key: string) => t(key))}
                {' • '}
                {t('detail.answeredStat', { values: { answered: field.totalResponses, total: Math.max(totalFormResponses - (field.hiddenByLogic ?? 0), field.totalResponses) } })}
                {field.hiddenByLogic ? ` • ${t('detail.hiddenByLogic', { values: { count: field.hiddenByLogic } })}` : ''}
                {' • '}
                {t('detail.answeredRate', { values: { rate: Number.isFinite(field.responseRate) ? field.responseRate.toFixed(1) : '0' } })}
              </p>
            </div>
          </div>
          {position && position.total > 1 && (
            <nav className="flex items-center gap-2 flex-shrink-0" aria-label={t('detail.questionOf', { values: { current: position.current, total: position.total } })}>
              <Button onClick={onPrev} variant="outline" size="sm" disabled={position.current <= 1} aria-label={t('detail.previous')} title={t('detail.previous')}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-sm text-foreground px-1 tabular-nums" aria-live="polite">
                {t('detail.questionOf', { values: { current: position.current, total: position.total } })}
              </span>
              <Button onClick={onNext} variant="outline" size="sm" disabled={position.current >= position.total} aria-label={t('detail.next')} title={t('detail.next')}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </nav>
          )}
        </div>
      </header>

      <section aria-label={label}>{renderAnalytics()}</section>
    </div>
  );
};
