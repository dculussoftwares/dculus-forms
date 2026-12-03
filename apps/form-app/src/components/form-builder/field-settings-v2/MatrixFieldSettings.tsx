import React from 'react';
import {
  MatrixField,
  MATRIX_MAX_COLUMNS,
  MATRIX_MAX_ROWS,
  MATRIX_MIN_COLUMNS,
  MATRIX_MIN_ROWS,
  createMatrixItemId,
  type MatrixFieldFormData,
  type MatrixItem,
} from '@dculus/types';
import { Controller, type FieldErrors } from 'react-hook-form';
import { Plus, Settings, Trash2 } from 'lucide-react';
import { Button, Checkbox, Input, Label } from '@dculus/ui';
import { useFieldEditor, useTranslation } from '../../../hooks';
import {
  ValidationSummary,
  FieldSettingsHeader,
  FormInputField,
  ErrorMessage,
  useFieldSettingsConstants,
} from '../field-settings';

interface MatrixFieldSettingsProps {
  field: MatrixField | null;
  isConnected: boolean;
  isReadOnly?: boolean;
  onUpdate?: (updates: Record<string, any>, fieldId: string) => void;
  onFieldSwitch?: () => void;
}

interface ItemListProps {
  kind: 'row' | 'column';
  items: MatrixItem[];
  onChange: (items: MatrixItem[]) => void;
  min: number;
  max: number;
  disabled: boolean;
  itemErrors?: Array<{ label?: { message?: string } } | undefined>;
}

/** An editable list of { id, label } items. Ids never change after creation, so edits keep existing answers. */
const MatrixItemList: React.FC<ItemListProps> = ({ kind, items, onChange, min, max, disabled, itemErrors }) => {
  const { t } = useTranslation('fieldSettingsConstants');
  const prefix = kind === 'row' ? 'matrixRow' : 'matrixColumn';
  const idPrefix = kind === 'row' ? 'r' : 'c';

  const update = (index: number, label: string) =>
    onChange(items.map((item, i) => (i === index ? { ...item, label } : item)));
  const remove = (index: number) => onChange(items.filter((_, i) => i !== index));
  const add = () => {
    let id = createMatrixItemId(idPrefix);
    while (items.some((item) => item.id === id)) id = createMatrixItemId(idPrefix);
    onChange([...items, { id, label: '' }]);
  };

  return (
    <div className="space-y-2" data-testid={`matrix-${kind}s-list`}>
      {items.map((item, index) => (
        <div key={item.id} className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <Input
              value={item.label}
              onChange={(e) => update(index, e.target.value)}
              placeholder={t(`placeholders.${prefix}`, { values: { number: index + 1 } })}
              aria-label={t(`matrixSettings.${prefix}Aria`, { values: { number: index + 1 } })}
              aria-invalid={itemErrors?.[index]?.label ? true : undefined}
              maxLength={120}
              disabled={disabled}
              data-testid={`matrix-${kind}-input-${index}`}
            />
            {itemErrors?.[index]?.label?.message ? (
              <p className="mt-1 text-xs text-[#ce5d55]" role="alert">
                {t(String(itemErrors[index]?.label?.message).replace('fieldSettingsConstants:', ''))}
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => remove(index)}
            disabled={disabled || items.length <= min}
            aria-label={t(`matrixSettings.remove${kind === 'row' ? 'Row' : 'Column'}Aria`, {
              values: { number: index + 1 },
            })}
            data-testid={`matrix-${kind}-remove-${index}`}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={add}
        disabled={disabled || items.length >= max}
        data-testid={`matrix-add-${kind}`}
      >
        <Plus className="mr-1 h-4 w-4" />
        {t(`matrixSettings.add${kind === 'row' ? 'Row' : 'Column'}`)}
      </Button>
    </div>
  );
};

/** Settings for MATRIX_FIELD: rows (statements), columns (scale points), and whether every row must be answered. Not gradable. */
export const MatrixFieldSettings: React.FC<MatrixFieldSettingsProps> = ({
  field,
  isConnected,
  isReadOnly = false,
  onUpdate,
  onFieldSwitch: _onFieldSwitch,
}) => {
  const constants = useFieldSettingsConstants();
  const { t } = useTranslation('fieldSettingsConstants');
  const isEditable = isConnected && !isReadOnly;
  const {
    form,
    errors: formErrors,
    saveStatus,
    handleSave,
  } = useFieldEditor({
    field,
    enabled: isEditable && !!onUpdate,
    onSave: (updates, fieldId) => onUpdate?.(updates, fieldId),
  });

  const { control } = form;
  const errors = formErrors as FieldErrors<MatrixFieldFormData>;

  if (!field) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground dark:text-gray-400">
        <div className="text-center">
          <Settings className="w-8 h-8 mx-auto mb-2 opacity-50" />
          <p className="text-sm">{constants.INFO_MESSAGES.SELECT_FIELD_TO_EDIT}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <FieldSettingsHeader field={field} saveStatus={saveStatus} isConnected={isConnected} />

      <div className="flex-1 overflow-y-auto">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
          className="p-4 space-y-6"
        >
          <div className={constants.CSS_CLASSES.SECTION_SPACING}>
            <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
              {constants.SECTION_TITLES.BASIC_SETTINGS}
            </h4>

            <FormInputField
              name="label"
              recallFieldId={field.id}
              label={constants.LABELS.LABEL}
              placeholder={constants.PLACEHOLDERS.FIELD_LABEL}
              multiline={true}
              rows={2}
              control={control}
              error={errors.label}
              disabled={!isEditable}
            />

            <FormInputField
              name="hint"
              recallFieldId={field.id}
              label={constants.LABELS.HELP_TEXT}
              placeholder={constants.PLACEHOLDERS.HELP_TEXT}
              multiline={true}
              rows={2}
              control={control}
              error={errors.hint}
              disabled={!isEditable}
            />
          </div>

          <div className={constants.CSS_CLASSES.SECTION_SPACING}>
            <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
              {t('sectionTitles.matrixSettings')}
            </h4>

            <div
              data-settings-field
              data-field-path="rows"
              className={constants.CSS_CLASSES.INPUT_SPACING}
              data-testid="matrix-rows-setting"
            >
              <Label className={constants.CSS_CLASSES.LABEL_STYLE}>{t('labels.matrixRows')}</Label>
              <Controller
                name="rows"
                control={control}
                render={({ field: cf }) => (
                  <MatrixItemList
                    kind="row"
                    items={(cf.value as MatrixItem[]) ?? []}
                    onChange={cf.onChange}
                    min={MATRIX_MIN_ROWS}
                    max={MATRIX_MAX_ROWS}
                    disabled={!isEditable}
                    itemErrors={errors.rows as any}
                  />
                )}
              />
              <ErrorMessage error={(errors.rows as any)?.root ?? (errors.rows as any)} />
            </div>

            <div
              data-settings-field
              data-field-path="columns"
              className={constants.CSS_CLASSES.INPUT_SPACING}
              data-testid="matrix-columns-setting"
            >
              <Label className={constants.CSS_CLASSES.LABEL_STYLE}>{t('labels.matrixColumns')}</Label>
              <Controller
                name="columns"
                control={control}
                render={({ field: cf }) => (
                  <MatrixItemList
                    kind="column"
                    items={(cf.value as MatrixItem[]) ?? []}
                    onChange={cf.onChange}
                    min={MATRIX_MIN_COLUMNS}
                    max={MATRIX_MAX_COLUMNS}
                    disabled={!isEditable}
                    itemErrors={errors.columns as any}
                  />
                )}
              />
              <ErrorMessage error={(errors.columns as any)?.root ?? (errors.columns as any)} />
            </div>
          </div>

          <div className={constants.CSS_CLASSES.SECTION_SPACING}>
            <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
              {constants.SECTION_TITLES.VALIDATION}
            </h4>

            <div className="flex items-center space-x-2">
              <Controller
                name="required"
                control={control}
                render={({ field: controllerField }) => (
                  <Checkbox
                    id="field-required"
                    checked={controllerField.value || false}
                    onCheckedChange={controllerField.onChange}
                    disabled={!isEditable}
                  />
                )}
              />
              <Label htmlFor="field-required" className={constants.CSS_CLASSES.LABEL_STYLE}>
                {constants.LABELS.REQUIRED_FIELD}
              </Label>
            </div>

            <div className="flex items-center space-x-2" data-testid="matrix-require-all-rows-setting">
              <Controller
                name="requireAllRows"
                control={control}
                render={({ field: controllerField }) => (
                  <Checkbox
                    id="matrix-require-all-rows"
                    checked={controllerField.value ?? true}
                    onCheckedChange={controllerField.onChange}
                    disabled={!isEditable}
                  />
                )}
              />
              <Label htmlFor="matrix-require-all-rows" className={constants.CSS_CLASSES.LABEL_STYLE}>
                {t('labels.matrixRequireAllRows')}
              </Label>
            </div>
            <p className="text-xs text-muted-foreground">{t('matrixSettings.requireAllRowsHelp')}</p>
          </div>

          <div className="pb-4"></div>

          <ValidationSummary errors={formErrors} />
        </form>
      </div>
    </div>
  );
};

export default MatrixFieldSettings;
