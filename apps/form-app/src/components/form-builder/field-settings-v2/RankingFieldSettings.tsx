import React, { useCallback } from 'react';
import { RankingField, type RankingFieldFormData } from '@dculus/types';
import { Controller, useWatch, type FieldErrors } from 'react-hook-form';
import { Settings } from 'lucide-react';
import { Label, Checkbox } from '@dculus/ui';
import { useFieldEditor, useTranslation } from '../../../hooks';
import {
  ValidationSummary,
  FieldSettingsHeader,
  FormInputField,
  OptionsSettings,
  useFieldSettingsConstants,
} from '../field-settings';

interface RankingFieldSettingsProps {
  field: RankingField | null;
  isConnected: boolean;
  isReadOnly?: boolean;
  onUpdate?: (updates: Record<string, any>, fieldId: string) => void;
  onFieldSwitch?: () => void;
}

/**
 * Settings for RANKING_FIELD: the options respondents put in order (2 to 20, no duplicates) and
 * whether answering is required. The answer is always a full ranking, and it isn't graded, so
 * there is no default answer and no answer key.
 */
export const RankingFieldSettings: React.FC<RankingFieldSettingsProps> = ({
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

  const { control, setValue, getValues } = form;
  const errors = formErrors as FieldErrors<RankingFieldFormData>;
  const watched = useWatch({ control }) as Partial<RankingFieldFormData>;
  const options = watched?.options || [];

  const addOption = useCallback(() => {
    const current = (getValues('options') as string[] | undefined) || [];
    setValue('options', [...current, ''], { shouldDirty: true });
  }, [getValues, setValue]);

  const updateOption = useCallback(
    (index: number, value: string) => {
      const next = [...(((getValues('options') as string[] | undefined) || []))];
      next[index] = value;
      setValue('options', next, { shouldDirty: true, shouldValidate: true });
    },
    [getValues, setValue]
  );

  const removeOption = useCallback(
    (index: number) => {
      const current = (getValues('options') as string[] | undefined) || [];
      const next = current.filter((_, i) => i !== index);
      if (next.length === 0) next.push('');
      setValue('options', next, { shouldDirty: true, shouldValidate: true });
    },
    [getValues, setValue]
  );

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

          <div className={constants.CSS_CLASSES.SECTION_SPACING} data-testid="ranking-options-setting">
            <p className="text-xs text-muted-foreground">{t('rankingSettings.hint')}</p>
            <OptionsSettings
              control={control as any}
              errors={formErrors}
              isConnected={isConnected}
              isReadOnly={isReadOnly}
              options={options}
              addOption={addOption}
              updateOption={updateOption}
              removeOption={removeOption}
            />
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
          </div>

          <div className="pb-4"></div>

          <ValidationSummary errors={formErrors} />
        </form>
      </div>
    </div>
  );
};

export default RankingFieldSettings;
