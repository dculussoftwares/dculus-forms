import React, { useCallback } from 'react';
import { SelectField, RadioField, CheckboxField, MAX_CHOICE_OPTIONS, type CheckboxFieldFormData } from '@dculus/types';
import { type FieldErrors } from 'react-hook-form';
import { Settings } from 'lucide-react';
import { Controller } from 'react-hook-form';
import { 
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Checkbox
} from '@dculus/ui';
import { useFieldEditor } from '../../../hooks';
import { useQuizMode } from '../../../contexts/QuizModeContext';
import {
  ValidationSummary,
  ErrorMessage,
  FieldSettingsHeader,
  FormInputField,
  OptionsSettings,
  useFieldSettingsConstants
} from '../field-settings';
import { GradingSettings } from './GradingSettings';

interface SelectionFieldSettingsProps {
  field: SelectField | RadioField | CheckboxField | null;
  isConnected: boolean;
  isReadOnly?: boolean;
  onUpdate?: (updates: Record<string, any>, fieldId: string) => void;
  onFieldSwitch?: () => void;
}

/**
 * Specialized settings component for selection-based fields
 * Handles SELECT_FIELD, RADIO_FIELD, and CHECKBOX_FIELD types
 */
const SelectionFieldSettings: React.FC<SelectionFieldSettingsProps> = ({
  field,
  isConnected,
  isReadOnly = false,
  onUpdate,
  onFieldSwitch: _onFieldSwitch,
}) => {
  const constants = useFieldSettingsConstants();
  const isEditable = isConnected && !isReadOnly;
  const { enabled: isQuizModeEnabled } = useQuizMode();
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

  const { control, watch, setValue, getValues } = form;
  const errors = formErrors as FieldErrors<CheckboxFieldFormData>;
  const options = watch('options') || [];

  // Option management functions
  const addOption = useCallback(() => {
    const currentOptions = getValues('options') || [];
    setValue('options', [...currentOptions, ''], { shouldDirty: true });
  }, [getValues, setValue]);


  const updateOption = useCallback((index: number, value: string) => {
    const currentOptions = getValues('options') || [];
    const newOptions = [...currentOptions];
    newOptions[index] = value;
    setValue('options', newOptions, { shouldDirty: true, shouldValidate: true });
  }, [getValues, setValue]);

  // Pasting a list (one option per line) fills this row and adds the rest right after it
  const insertOptions = useCallback((index: number, values: string[]) => {
    const currentOptions = getValues('options') || [];
    const next = [...currentOptions];
    next.splice(index, 1, ...values);
    const unique = next.filter((option, i) => option.trim() === '' || next.indexOf(option) === i);
    setValue('options', unique.slice(0, MAX_CHOICE_OPTIONS), { shouldDirty: true, shouldValidate: true });
  }, [getValues, setValue]);

  const removeOption = useCallback((index: number) => {
    const currentOptions = getValues('options') || [];
    const newOptions = currentOptions.filter((_, i) => i !== index);
    // Ensure at least one option remains
    if (newOptions.length === 0) {
      newOptions.push('');
    }
    setValue('options', newOptions, { shouldDirty: true, shouldValidate: true });
  }, [getValues, setValue]);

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

  const isCheckboxField = field.type === 'checkbox_field';
  const isSingleSelectionField = field.type === 'select_field' || field.type === 'radio_field';

  return (
    <div className="h-full flex flex-col">
      <div className="h-full flex flex-col">
        <FieldSettingsHeader field={field} saveStatus={saveStatus} isConnected={isConnected} />

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSave();
            }}
            className="p-4 space-y-6"
          >

            {/* Basic Settings */}
            <div className={constants.CSS_CLASSES.SECTION_SPACING}>
              <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
                {constants.SECTION_TITLES.BASIC_SETTINGS}
              </h4>
              
              {/* Label */}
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

              {/* Hint */}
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


              {/* Default Value - Dropdown for single selection fields (Radio and Select) */}
              {isSingleSelectionField && (
                <div
                  data-settings-field
                  data-field-path="defaultValue"
                  className="space-y-2"
                >
                  <Label className={constants.CSS_CLASSES.LABEL_STYLE}>
                    {constants.LABELS.DEFAULT_VALUE}
                  </Label>
                  <Controller
                    name="defaultValue"
                    control={control}
                    render={({ field: controllerField }) => (
                      <Select
                        value={typeof controllerField.value === 'string' ? controllerField.value || '__no_default__' : '__no_default__'}
                        onValueChange={(value) => {
                          // Convert the special "no default" value back to empty string
                          const actualValue = value === '__no_default__' ? '' : value;
                          controllerField.onChange(actualValue);
                        }}
                        disabled={!isEditable}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder={constants.PLACEHOLDERS.SELECT_DEFAULT_OPTION} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__no_default__">{constants.PLACEHOLDERS.SELECT_DEFAULT_OPTION}</SelectItem>
                          {options.length === 0 ? (
                            <SelectItem value="__no_options__" disabled>
                              Add options first to set default value
                            </SelectItem>
                          ) : (
                            options
                              .filter((option: any) => {
                                // Only show options that have actual content
                                const optionValue = option.value || option.label || option.text || option;
                                return optionValue && String(optionValue).trim();
                              })
                              .map((option: any, index: number) => {
                                // Use the actual option properties as they exist
                                const optionValue = option.value || option.label || option.text || option;
                                const optionLabel = option.label || option.value || option.text || option;
                                
                                return (
                                  <SelectItem key={option.id || index} value={String(optionValue)}>
                                    {String(optionLabel)}
                                  </SelectItem>
                                );
                              })
                          )}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  <ErrorMessage error={errors.defaultValue} />
                </div>
              )}

              {/* Default Value - Multiple selection for Checkbox fields */}
              {field.type === 'checkbox_field' && (
                <div
                  data-settings-field
                  data-field-path="defaultValue"
                  className="space-y-2"
                >
                  <Label className={constants.CSS_CLASSES.LABEL_STYLE}>
                    {constants.LABELS.DEFAULT_VALUE}
                  </Label>
                  <Controller
                    name="defaultValue"
                    control={control}
                    render={({ field: controllerField }) => {
                      const selectedValues = Array.isArray(controllerField.value) ? controllerField.value : [];
                      
                      return (
                        <div className="space-y-2 max-h-40 overflow-y-auto border border-input rounded-lg p-3 bg-background">
                          {options.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                              Add options first to set default selections
                            </p>
                          ) : (
                            options
                              .filter((option: any) => {
                                // Only show options that have actual content
                                const optionValue = option.value || option.label || option.text || option;
                                return optionValue && String(optionValue).trim();
                              })
                              .map((option: any, index: number) => {
                                // Use the actual option properties as they exist
                                const optionValue = option.value || option.label || option.text || option;
                                const optionLabel = option.label || option.value || option.text || option;
                                
                                return (
                                  <div key={option.id || index} className="flex items-center space-x-2">
                                    <Checkbox
                                      id={`default-${option.id || index}`}
                                      checked={selectedValues.includes(String(optionValue))}
                                      onCheckedChange={(checked) => {
                                        const value = String(optionValue);
                                        let newValues;
                                        if (checked) {
                                          newValues = [...selectedValues, value];
                                        } else {
                                          newValues = selectedValues.filter((val: string) => val !== value);
                                        }
                                        controllerField.onChange(newValues);
                                      }}
                                      disabled={!isEditable}
                                    />
                                    <Label 
                                      htmlFor={`default-${option.id || index}`}
                                      className="text-sm font-medium text-foreground cursor-pointer"
                                    >
                                      {String(optionLabel)}
                                    </Label>
                                  </div>
                                );
                              })
                          )}
                        </div>
                      );
                    }}
                  />
                  <ErrorMessage error={errors.defaultValue} />
                </div>
              )}
            </div>

            {/* Options Management */}
            <div className={constants.CSS_CLASSES.SECTION_SPACING}>
              <OptionsSettings
                control={control as any}
                errors={formErrors}
                isConnected={isConnected}
                isReadOnly={isReadOnly}
                options={options}
                addOption={addOption}
                updateOption={updateOption}
                removeOption={removeOption}
                insertOptions={insertOptions}
              />
            </div>

            {/* Selection Limits (for checkbox fields) */}
            {isCheckboxField && (
              <div className={constants.CSS_CLASSES.SECTION_SPACING}>
                <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
                  Selection Limits
                </h4>
                
                <div className="space-y-4">
                  {/* Minimum Selections */}
                  <FormInputField
                    name="validation.minSelections"
                    label={constants.LABELS.MINIMUM}
                    placeholder={constants.PLACEHOLDERS.NO_MINIMUM}
                    type="number"
                    min="0"
                    control={control}
                    error={errors.validation?.minSelections}
                    disabled={!isEditable}
                    transform={{
                      output: (value: string) => value === '' ? undefined : parseInt(value)
                    }}
                  />

                  {/* Maximum Selections */}
                  <FormInputField
                    name="validation.maxSelections"
                    label={constants.LABELS.MAXIMUM}
                    placeholder={constants.PLACEHOLDERS.NO_MAXIMUM}
                    type="number"
                    min="1"
                    control={control}
                    error={errors.validation?.maxSelections}
                    disabled={!isEditable}
                    transform={{
                      output: (value: string) => value === '' ? undefined : parseInt(value)
                    }}
                  />
                </div>
              </div>
            )}

            {/* Validation Settings */}
            <div className={constants.CSS_CLASSES.SECTION_SPACING}>
              <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
                {constants.SECTION_TITLES.VALIDATION}
              </h4>
              
              {/* Required field toggle */}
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
                <Label 
                  htmlFor="field-required" 
                  className={constants.CSS_CLASSES.LABEL_STYLE}
                >
                  {constants.LABELS.REQUIRED_FIELD}
                </Label>
              </div>
            </div>

            {/* Answer key — only when quiz mode is on for this form. Absent/disabled
                quiz settings must render byte-for-byte nothing here (additive guarantee,
                GitHub epic #289). */}
            {isQuizModeEnabled && (
              <GradingSettings
                fieldType={field.type}
                options={options}
                watch={watch}
                setValue={setValue}
                errors={formErrors}
                isEditable={isEditable}
              />
            )}

            {/* Add some bottom padding to prevent content from being hidden behind the floating actions */}
            <div className="pb-4"></div>

            <ValidationSummary errors={formErrors} />
          </form>
        </div>
      </div>
    </div>
  );
};

export default SelectionFieldSettings;