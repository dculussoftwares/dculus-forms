import React from 'react';
import {
  YesNoField,
  type YesNoFieldFormData,
} from '@dculus/types';
import { Controller, useWatch, type FieldErrors } from 'react-hook-form';
import { Settings } from 'lucide-react';
import { Label, Checkbox, ToggleGroup, ToggleGroupItem } from '@dculus/ui';
import { useFieldEditor, useTranslation } from '../../../hooks';
import { localizedYesNoLabels } from '../../../lib/yesNoLabels';
import {
  ValidationSummary,
  FieldSettingsHeader,
  FormInputField,
  ErrorMessage,
  useFieldSettingsConstants,
} from '../field-settings';
import { useQuizMode } from '../../../contexts/QuizModeContext';
import { GradingSettings } from './GradingSettings';

interface YesNoFieldSettingsProps {
  field: YesNoField | null;
  isConnected: boolean;
  isReadOnly?: boolean;
  onUpdate?: (updates: Record<string, any>, fieldId: string) => void;
  onFieldSwitch?: () => void;
}

const toggleItemClass =
  'h-8 flex-1 rounded-md border border-input px-3 text-xs data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground';

/** Settings for YES_NO_FIELD: the two button labels (display only; answers are always stored as yes/no), a default and (quiz mode) an answer key. */
export const YesNoFieldSettings: React.FC<YesNoFieldSettingsProps> = ({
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

  const { control, watch, setValue } = form;

  const errors = formErrors as FieldErrors<YesNoFieldFormData>;
  const { enabled: isQuizModeEnabled } = useQuizMode();
  const watched = useWatch({ control }) as Partial<YesNoFieldFormData>;

  const labels = localizedYesNoLabels(
    { yesLabel: watched?.yesLabel, noLabel: watched?.noLabel },
    { yes: t('yesNoSettings.yes'), no: t('yesNoSettings.no') }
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

          <div className={constants.CSS_CLASSES.SECTION_SPACING}>
            <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
              {t('sectionTitles.yesNoSettings')}
            </h4>

            <div data-testid="yes-no-yes-label-setting">
              <FormInputField
                name="yesLabel"
                label={t('labels.yesNoYesLabel')}
                placeholder={t('placeholders.yesNoYesLabel')}
                control={control}
                error={errors.yesLabel}
                disabled={!isEditable}
              />
            </div>
            <div data-testid="yes-no-no-label-setting">
              <FormInputField
                name="noLabel"
                label={t('labels.yesNoNoLabel')}
                placeholder={t('placeholders.yesNoNoLabel')}
                control={control}
                error={errors.noLabel}
                disabled={!isEditable}
              />
            </div>

            <div
              data-settings-field
              data-field-path="defaultValue"
              className={constants.CSS_CLASSES.INPUT_SPACING}
              data-testid="yes-no-default-setting"
            >
              <Label className={constants.CSS_CLASSES.LABEL_STYLE}>{constants.LABELS.DEFAULT_VALUE}</Label>
              <Controller
                name="defaultValue"
                control={control}
                render={({ field: cf }) => (
                  <ToggleGroup
                    type="single"
                    value={(cf.value as string) || 'none'}
                    onValueChange={(next) => cf.onChange(next && next !== 'none' ? next : '')}
                    disabled={!isEditable}
                    className="w-full gap-2"
                  >
                    <ToggleGroupItem value="none" className={toggleItemClass} data-testid="yes-no-default-none">
                      {t('yesNoSettings.noDefault')}
                    </ToggleGroupItem>
                    <ToggleGroupItem value="yes" className={toggleItemClass} data-testid="yes-no-default-yes">
                      {labels.yes}
                    </ToggleGroupItem>
                    <ToggleGroupItem value="no" className={toggleItemClass} data-testid="yes-no-default-no">
                      {labels.no}
                    </ToggleGroupItem>
                  </ToggleGroup>
                )}
              />
              <ErrorMessage error={errors.defaultValue} />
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
          </div>

          {isQuizModeEnabled && (
            <GradingSettings
              fieldType={field.type}
              yesNoLabels={{ yesLabel: watched?.yesLabel, noLabel: watched?.noLabel }}
              watch={watch as any}
              setValue={setValue as any}
              errors={formErrors as any}
              isEditable={isEditable}
            />
          )}

          <div className="pb-4"></div>

          <ValidationSummary errors={formErrors} />
        </form>
      </div>
    </div>
  );
};

export default YesNoFieldSettings;
