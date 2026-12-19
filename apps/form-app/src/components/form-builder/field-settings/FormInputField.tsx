import React, { useState } from 'react';
import { Controller, Control, FieldValues, FieldPath } from 'react-hook-form';
import { Input, Label, Textarea } from '@dculus/ui';
import { ErrorMessage } from './ErrorMessage';
import { useFieldSettingsConstants } from './useFieldSettingsConstants';
import { FieldValidationError } from './types';
import { RecallInput } from '../recall/RecallInput';

interface FormInputFieldProps<T extends FieldValues = FieldValues> {
  /** Field name for form control */
  name: FieldPath<T>;
  /** Display label for the field */
  label: string;
  /** Input placeholder text */
  placeholder?: string;
  /** HTML input type */
  type?: 'text' | 'number' | 'email' | 'date';
  /** Whether to render as textarea */
  multiline?: boolean;
  /** Number of textarea rows (only if multiline=true) */
  rows?: number;
  /** Minimum value for number inputs */
  min?: string | number;
  /** Maximum value for number inputs */
  max?: string | number;
  /** React Hook Form control */
  control: Control<T>;
  /** Form validation errors */
  error?: FieldValidationError;
  /** Whether the input is disabled */
  disabled?: boolean;
  /** Additional CSS classes */
  className?: string;
  /** Id of the field this text belongs to: the input can then quote earlier answers ({{fieldId}}). */
  recallFieldId?: string;
  /** Custom transform function for input values */
  transform?: {
    input?: (value: any) => any;
    output?: (value: any) => any;
  };
}

/**
 * Reusable form input field component with consistent styling and error handling
 * Reduces duplication across field settings components
 */
export function FormInputField<T extends FieldValues = FieldValues>({
  name,
  label,
  placeholder,
  type = 'text',
  multiline = false,
  rows = 2,
  min,
  max,
  control,
  error,
  disabled = false,
  className = '',
  transform,
  recallFieldId,
}: FormInputFieldProps<T>) {
  const constants = useFieldSettingsConstants();
  const hasError = Boolean(error);
  const inputClassName = `${constants.CSS_CLASSES.TEXT_SMALL} ${
    hasError ? constants.CSS_CLASSES.ERROR_INPUT : ''
  } ${className}`;

  const inputId = `field-${name}`;
  // Numeric inputs keep what the user typed while they are editing, so an invalid value (and its
  // error) stays on screen instead of snapping back to the last saved number; it re-syncs on blur.
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <div data-settings-field className={constants.CSS_CLASSES.INPUT_SPACING}>
      <Label 
        htmlFor={inputId}
        onClick={() => {
          if (recallFieldId) document.getElementById(inputId)?.focus();
        }}
        className={constants.CSS_CLASSES.LABEL_STYLE}
      >
        {label}
      </Label>
      
      <Controller
        name={name}
        control={control}
        render={({ field }) => {
          if (recallFieldId && type === 'text') {
            return (
              <RecallInput
                location={{ kind: 'field', fieldId: recallFieldId }}
                id={inputId}
                ariaLabel={label}
                value={typeof field.value === 'string' ? field.value : ''}
                onChange={field.onChange}
                onBlur={field.onBlur}
                multiline={multiline}
                placeholder={placeholder}
                disabled={disabled}
                className={hasError ? constants.CSS_CLASSES.ERROR_INPUT : undefined}
                data-testid={`recall-input-${name}`}
              />
            );
          }
          const fieldValue = transform?.input ? transform.input(field.value) : (field.value || '');
          const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            const value = e.target.value;
            if (type === 'number') setDraft(value);
            const transformedValue = transform?.output ? transform.output(value) : value;
            field.onChange(transformedValue);
          };

          if (multiline) {
            return (
              <Textarea
                {...field}
                id={inputId}
                placeholder={placeholder}
                disabled={disabled}
                className={`${inputClassName} resize-none`}
                rows={rows}
                value={fieldValue}
                onChange={handleChange}
              />
            );
          }

          return (
            <Input
              {...field}
              id={inputId}
              type={type}
              placeholder={placeholder}
              min={min}
              max={max}
              disabled={disabled}
              className={inputClassName}
              value={type === 'number' && draft !== null ? draft : fieldValue}
              onChange={handleChange}
              onBlur={() => {
                setDraft(null);
                field.onBlur();
              }}
            />
          );
        }}
      />
      
      <ErrorMessage error={error} />
    </div>
  );
}