import { UseFormReturn, FieldErrors } from 'react-hook-form';
import { FormField, FieldFormData, type AddressPart } from '@dculus/types';

/**
 * Autosave state of the field settings panel:
 * - idle: nothing edited since the field was selected
 * - pending: edits waiting for the debounce (or for the connection to return)
 * - saved: every edit has been written to the collaborative document
 * - invalid: edits are held back until validation errors are fixed
 */
export type FieldSaveStatus = 'idle' | 'pending' | 'saved' | 'invalid';

/**
 * Props for the useFieldEditor hook
 */
export interface UseFieldEditorProps {
  /** The form field being edited (null when no field selected) */
  field: FormField | null;
  /** Writes changed properties to the field; `fieldId` is the field the values belong to */
  onSave: (updates: Record<string, any>, fieldId: string) => void;
  /** When false (read-only or disconnected), edits are held instead of saved */
  enabled?: boolean;
}

/**
 * Return type for the useFieldEditor hook
 */
export interface UseFieldEditorReturn {
  /** React Hook Form instance */
  form: UseFormReturn<FieldFormData>;
  /** Whether form data is valid */
  isValid: boolean;
  /** Form validation errors */
  errors: FieldErrors<FieldFormData>;
  /** Autosave state for the status indicator */
  saveStatus: FieldSaveStatus;
  /** Save pending edits immediately (skips the debounce) */
  handleSave: () => void;
  /** Add a new option (for option-based fields) */
  addOption: () => void;
  /** Update an option at specific index */
  updateOption: (index: number, value: string) => void;
  /** Remove an option at specific index */
  removeOption: (index: number) => void;
  /** Set a form field value */
  setValue: (name: any, value: any) => void;
  /** Get form field values */
  getValues: (name?: string) => any;
}

/**
 * Options configuration for option-based fields
 */
export interface OptionFieldData {
  options: string[];
}

/**
 * Validation configuration for text fields
 */
export interface ValidationFieldData {
  validation: {
    required: boolean;
    minLength?: number;
    maxLength?: number;
  };
}

/**
 * Range configuration for number fields
 */
export interface NumberRangeFieldData {
  min?: number;
  max?: number;
}

/**
 * Date range configuration for date fields
 */
export interface DateRangeFieldData {
  minDate?: string;
  maxDate?: string;
}

/**
 * Selection validation configuration for checkbox fields
 */
export interface CheckboxValidationFieldData {
  validation: {
    required: boolean;
    minSelections?: number;
    maxSelections?: number;
  };
}

/**
 * Rich text content configuration for rich text fields
 */
export interface RichTextFieldData {
  content: string;
}

/**
 * File upload configuration for file upload fields
 */
export interface FileUploadFieldData {
  allowedMimeTypes?: string[];
  maxFileSizeMb?: number;
  maxFiles?: number;
}

/**
 * Default-country hint for phone number fields
 */
export interface PhoneNumberFieldData {
  defaultCountry?: string;
}

/**
 * Hidden field configuration: the URL parameter that fills it
 */
export interface HiddenFieldData {
  paramName: string;
}

/**
 * Rating field configuration (style, range and end labels)
 */
export interface RatingFieldData {
  ratingStyle: 'stars' | 'scale';
  minValue: number;
  maxValue: number;
  lowLabel?: string;
  highLabel?: string;
}

/**
 * Time field configuration: the allowed window ("HH:mm", a min after the max wraps midnight)
 * and how the picker is drawn
 */
export interface TimeFieldData {
  minTime?: string;
  maxTime?: string;
  timeFormat: '12h' | '24h';
}

/**
 * Matrix field configuration: rows (statements) and columns (scale points) with stable ids
 */
export interface MatrixFieldData {
  rows: Array<{ id: string; label: string }>;
  columns: Array<{ id: string; label: string }>;
  requireAllRows: boolean;
}

/**
 * Signature field configuration
 */
export interface SignatureFieldData {
  allowTyped: boolean;
}

/**
 * Yes/No field configuration: the two button labels (the stored answer is always yes or no)
 */
export interface YesNoFieldData {
  yesLabel?: string;
  noLabel?: string;
}

/**
 * Slider field configuration: the numeric range, step and display options
 */
export interface SliderFieldData {
  minValue: number;
  maxValue: number;
  step: number;
  showValue: boolean;
  lowLabel?: string;
  highLabel?: string;
}

/**
 * Image choice field configuration: one image address per option (parallel to `options`) and the pick mode
 */
export interface ImageChoiceFieldData {
  optionImages: string[];
  multiple: boolean;
}

/**
 * Address field configuration: the shown and required sub-parts and the pre-filled country
 */
export interface AddressFieldData {
  shownParts: AddressPart[];
  requiredParts: AddressPart[];
  defaultCountry?: string;
}

/**
 * Base field data that all fields share
 */
export interface BaseFieldData {
  label: string;
  hint?: string;
  placeholder?: string;
  defaultValue?: string | string[];
  prefix?: string;
  suffix?: string;
  required: boolean;
}
