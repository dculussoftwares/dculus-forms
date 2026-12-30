/**
 * Field Helper Functions
 *
 * Utility functions for creating, validating, and serializing form fields.
 */

import * as Y from 'yjs';
import {
  FieldType,
  FormField,
  FillableFormField,
  TextInputField,
  TextAreaField,
  EmailField,
  NumberField,
  SelectField,
  RadioField,
  CheckboxField,
  DateField,
  RichTextFormField,
  FileUploadField,
  PhoneNumberField,
  RatingField,
  UrlField,
  TimeField,
  YesNoField,
  SliderField,
  ImageChoiceField,
  SignatureField,
  MatrixField,
  normalizeMatrixConfig,
  DEFAULT_MATRIX_COLUMN_LABELS,
  DEFAULT_MATRIX_ROW_LABELS,
  AddressField,
  RankingField,
  HiddenField,
  FillableFormFieldValidation,
  TextFieldValidation,
  CheckboxFieldValidation,
  FieldGrading,
  GridField,
  isLayoutField,
  sanitizeGridColumn,
  sanitizeGridColumnWidths,
  sanitizeGridId,
} from '@dculus/types';
import { generateRandomString } from '@dculus/utils';
import { FieldData } from '../collaboration/CollaborationManager';

/**
 * Field configuration for default labels and placeholders
 */
export const FIELD_CONFIGS: Partial<
  Record<FieldType, { label: string; placeholder?: string }>
> = {
  [FieldType.TEXT_INPUT_FIELD]: { label: 'Text Input' },
  [FieldType.TEXT_AREA_FIELD]: { label: 'Text Area' },
  [FieldType.EMAIL_FIELD]: { label: 'Email' },
  [FieldType.NUMBER_FIELD]: { label: 'Number' },
  [FieldType.SELECT_FIELD]: { label: 'Select' },
  [FieldType.RADIO_FIELD]: { label: 'Radio' },
  [FieldType.CHECKBOX_FIELD]: { label: 'Checkbox' },
  [FieldType.DATE_FIELD]: { label: 'Date' },
  [FieldType.FILE_UPLOAD_FIELD]: { label: 'File Upload' },
  [FieldType.PHONE_NUMBER_FIELD]: { label: 'Phone Number' },
  [FieldType.RATING_FIELD]: { label: 'Rating' },
  [FieldType.URL_FIELD]: { label: 'Website URL' },
  [FieldType.TIME_FIELD]: { label: 'Time' },
  [FieldType.YES_NO_FIELD]: { label: 'Yes / No' },
  [FieldType.SLIDER_FIELD]: { label: 'Slider' },
  [FieldType.IMAGE_CHOICE_FIELD]: { label: 'Image choice' },
  [FieldType.SIGNATURE_FIELD]: { label: 'Signature' },
  [FieldType.MATRIX_FIELD]: { label: 'Matrix' },
  [FieldType.ADDRESS_FIELD]: { label: 'Address' },
  [FieldType.RANKING_FIELD]: { label: 'Ranking' },
  [FieldType.HIDDEN_FIELD]: { label: 'Hidden Field' },
  // NOTE: RICH_TEXT_FIELD omitted intentionally - it's non-fillable and shouldn't have a label
};

/**
 * Generate a short unique ID scoped to a single-character entity prefix
 * (e.g. 'f' for fields, 'p' for pages).
 *
 * Short (10-char) alphanumeric IDs instead of full UUIDs — field/page IDs are
 * echoed into the AI chat context on every request, so their length directly
 * drives token cost. Uniqueness only needs to hold within a single form's
 * field/page count, so a 9-char random suffix is more than collision-safe.
 */
export const generateShortEntityId = (prefix: string): string => {
  return `${prefix}${generateRandomString(9)}`;
};

/**
 * Generate a unique ID for fields
 */
export const generateUniqueId = (): string => {
  return generateShortEntityId('f');
};

/**
 * Convert a visual (non-deleted-filtered) field position to its raw Y.Array
 * index. Returns -1 if the visual index is out of range.
 */
export const visualToRawIndex = (
  fieldsArray: Y.Array<Y.Map<any>>,
  visualIndex: number
): number => {
  let count = -1;
  for (let i = 0; i < fieldsArray.length; i++) {
    const fm = fieldsArray.get(i);
    if (fm instanceof Y.Map && fm.get('deleted') === true) continue;
    count++;
    if (count === visualIndex) return i;
  }
  return -1;
};

/**
 * Convert a visual INSERT SLOT (0 = before the first visible field, N = after
 * the last of N visible fields) to a raw Y.Array insert index. Unlike
 * visualToRawIndex, a slot always resolves to a valid position — including
 * past any trailing soft-deleted fields — so callers can insert directly.
 */
export const visualSlotToRawIndex = (
  fieldsArray: Y.Array<Y.Map<any>>,
  visualSlot: number
): number => {
  let visibleSeen = 0;
  for (let i = 0; i < fieldsArray.length; i++) {
    const fm = fieldsArray.get(i);
    if (fm instanceof Y.Map && fm.get('deleted') === true) continue;
    if (visibleSeen === visualSlot) return i;
    visibleSeen++;
  }
  return fieldsArray.length;
};

/**
 * Check if a field is fillable (has label, validation, etc.)
 */
export const isFillableFormField = (
  field: FormField
): field is FillableFormField => {
  // The fallback below is true for every real type, so layout fields must be ruled out first
  if (isLayoutField(field)) return false;
  return (
    field instanceof FillableFormField ||
    (field as FillableFormField).label !== undefined ||
    field.type !== FieldType.FORM_FIELD
  );
};

/** Writes the grid pointers only when defined, so grid-less fields keep today's Y.Map shape. */
export const copyLayoutKeys = (
  from: { gridId?: string; gridColumn?: number },
  to: Y.Map<any>
): void => {
  if (from.gridId !== undefined) to.set('gridId', from.gridId);
  if (from.gridColumn !== undefined) to.set('gridColumn', from.gridColumn);
};

/**
 * Create a FormField instance from field type and data
 */
export const createFormField = (
  fieldType: FieldType,
  fieldData: Partial<FieldData> = {}
): FormField => {
  // The AI chat names its fields before they exist, so its logic rules and emails can refer to them
  const fieldId = fieldData.requestedId || generateUniqueId();
  const config = FIELD_CONFIGS[fieldType] || { label: 'Field' };

  const label = fieldData.label || config.label;
  const defaultValue = fieldData.defaultValue || '';
  const prefix = fieldData.prefix || '';
  const hint = fieldData.hint || '';
  const placeholder = fieldData.placeholder || '';

  const field = createFormFieldInstance(fieldType, fieldId, fieldData, {
    label,
    defaultValue,
    prefix,
    hint,
    placeholder,
  });

  // `grading` is deliberately not a constructor parameter (see
  // FillableFormField.grading) — assign after construction instead.
  if (fieldData.grading && field instanceof FillableFormField) {
    field.grading = fieldData.grading;
  }
  if (fieldData.suffix && field instanceof FillableFormField) {
    field.suffix = fieldData.suffix;
  }

  // A grid never nests; other fields keep a valid pointer (e.g. when converting a grid child)
  const gridId = isLayoutField(field) ? undefined : sanitizeGridId(fieldData.gridId);
  if (gridId !== undefined) {
    field.gridId = gridId;
    const gridColumn = sanitizeGridColumn(fieldData.gridColumn);
    if (gridColumn !== undefined) field.gridColumn = gridColumn;
  }

  return field;
};

const createFormFieldInstance = (
  fieldType: FieldType,
  fieldId: string,
  fieldData: Partial<FieldData>,
  { label, defaultValue, prefix, hint, placeholder }: {
    label: string;
    defaultValue: string;
    prefix: string;
    hint: string;
    placeholder: string;
  }
): FormField => {
  switch (fieldType) {
    case FieldType.TEXT_INPUT_FIELD: {
      const textValidation = new TextFieldValidation(
        fieldData.required || false,
        fieldData.min,
        fieldData.max
      );
      return new TextInputField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        placeholder,
        textValidation
      );
    }
    case FieldType.TEXT_AREA_FIELD: {
      const textValidation = new TextFieldValidation(
        fieldData.required || false,
        fieldData.min,
        fieldData.max
      );
      return new TextAreaField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        placeholder,
        textValidation
      );
    }
    case FieldType.EMAIL_FIELD: {
      const validation = new FillableFormFieldValidation(
        fieldData.required || false
      );
      return new EmailField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        placeholder,
        validation
      );
    }
    case FieldType.NUMBER_FIELD: {
      const validation = new FillableFormFieldValidation(
        fieldData.required || false
      );
      return new NumberField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        placeholder,
        validation,
        fieldData.min,
        fieldData.max
      );
    }
    case FieldType.SELECT_FIELD: {
      const validation = new FillableFormFieldValidation(
        fieldData.required || false
      );
      // Initialize with default options if none provided
      const defaultOptions = fieldData.options || [
        'Option 1',
        'Option 2',
        'Option 3',
      ];
      return new SelectField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        validation,
        defaultOptions
      );
    }
    case FieldType.RADIO_FIELD: {
      const validation = new FillableFormFieldValidation(
        fieldData.required || false
      );
      // Initialize with default options if none provided
      const defaultOptions = fieldData.options || [
        'Option 1',
        'Option 2',
        'Option 3',
      ];
      return new RadioField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        validation,
        defaultOptions
      );
    }
    case FieldType.CHECKBOX_FIELD: {
      const validation = new CheckboxFieldValidation(
        fieldData.required || false,
        fieldData.validation?.minSelections,
        fieldData.validation?.maxSelections
      );
      // For checkbox fields, use defaultValue as array (it could be string or array from fieldData)
      const checkboxDefaults = fieldData.defaultValue || [];
      // Initialize with default options if none provided
      const defaultOptions = fieldData.options || [
        'Option 1',
        'Option 2',
        'Option 3',
      ];
      return new CheckboxField(
        fieldId,
        label,
        checkboxDefaults,
        prefix,
        hint,
        placeholder,
        validation,
        defaultOptions
      );
    }
    case FieldType.DATE_FIELD: {
      const validation = new FillableFormFieldValidation(
        fieldData.required || false
      );
      return new DateField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        placeholder,
        validation,
        fieldData.minDate,
        fieldData.maxDate
      );
    }
    case FieldType.PHONE_NUMBER_FIELD: {
      const validation = new FillableFormFieldValidation(
        fieldData.required || false
      );
      return new PhoneNumberField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        placeholder,
        validation,
        fieldData.defaultCountry
      );
    }
    case FieldType.HIDDEN_FIELD:
      // Never required: the constructor pins validation.required to false
      return new HiddenField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        placeholder,
        new FillableFormFieldValidation(false),
        fieldData.paramName
      );
    case FieldType.URL_FIELD:
      return new UrlField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        placeholder,
        new FillableFormFieldValidation(fieldData.required || false)
      );
    case FieldType.TIME_FIELD:
      return new TimeField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        placeholder,
        new FillableFormFieldValidation(fieldData.required || false),
        fieldData.minTime,
        fieldData.maxTime,
        fieldData.timeFormat
      );
    case FieldType.SIGNATURE_FIELD:
      return new SignatureField(
        fieldId,
        label,
        prefix,
        hint,
        new FillableFormFieldValidation(fieldData.required || false),
        fieldData.allowTyped
      );
    case FieldType.MATRIX_FIELD:
      return new MatrixField(
        fieldId,
        label,
        prefix,
        hint,
        new FillableFormFieldValidation(fieldData.required || false),
        // A matrix created without a config (e.g. converted from another type) starts with the default scale
        fieldData.rows ?? DEFAULT_MATRIX_ROW_LABELS,
        fieldData.columns ?? DEFAULT_MATRIX_COLUMN_LABELS,
        fieldData.requireAllRows
      );
    case FieldType.YES_NO_FIELD:
      return new YesNoField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        placeholder,
        new FillableFormFieldValidation(fieldData.required || false),
        fieldData.yesLabel,
        fieldData.noLabel
      );
    case FieldType.SLIDER_FIELD:
      return new SliderField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        placeholder,
        new FillableFormFieldValidation(fieldData.required || false),
        fieldData.minValue,
        fieldData.maxValue,
        fieldData.step,
        fieldData.lowLabel,
        fieldData.highLabel,
        fieldData.showValue
      );
    case FieldType.IMAGE_CHOICE_FIELD:
      return new ImageChoiceField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        new FillableFormFieldValidation(fieldData.required || false),
        // Two starter options when none are given, like the other choice types
        fieldData.options ?? ['Option 1', 'Option 2'],
        fieldData.optionImages,
        fieldData.multiple
      );
    case FieldType.ADDRESS_FIELD:
      return new AddressField(
        fieldId,
        label,
        '',
        prefix,
        hint,
        placeholder,
        new FillableFormFieldValidation(fieldData.required || false),
        fieldData.shownParts,
        fieldData.requiredParts,
        fieldData.defaultCountry
      );
    case FieldType.RANKING_FIELD:
      return new RankingField(
        fieldId,
        label,
        '',
        prefix,
        hint,
        new FillableFormFieldValidation(fieldData.required || false),
        // Same starter list as the other choice types
        fieldData.options || ['Option 1', 'Option 2', 'Option 3']
      );
    case FieldType.RATING_FIELD: {
      const validation = new FillableFormFieldValidation(
        fieldData.required || false
      );
      return new RatingField(
        fieldId,
        label,
        defaultValue,
        prefix,
        hint,
        placeholder,
        validation,
        fieldData.ratingStyle,
        fieldData.minValue,
        fieldData.maxValue,
        fieldData.lowLabel,
        fieldData.highLabel
      );
    }
    case FieldType.RICH_TEXT_FIELD: {
      const content =
        (fieldData as RichTextFormField).content ||
        '<p>Enter your rich text content here...</p>';
      console.log('🏗️ createFormField - Creating Rich Text Field:', {
        fieldId,
        contentLength: content.length,
        content: content.substring(0, 100) + '...',
      });
      return new RichTextFormField(fieldId, content);
    }
    case FieldType.FILE_UPLOAD_FIELD: {
      const validation = new FillableFormFieldValidation(
        fieldData.required || false
      );
      return new FileUploadField(
        fieldId,
        label,
        prefix,
        hint,
        validation,
        (fieldData as FileUploadField).allowedMimeTypes,
        (fieldData as FileUploadField).maxFileSizeMb,
        (fieldData as FileUploadField).maxFiles
      );
    }
    case FieldType.GRID_FIELD:
      return new GridField(fieldId, fieldData.columnWidths);
    default:
      return new FormField(fieldId);
  }
};

/**
 * Build (or repopulate) the `grading` Y.Map for a field, giving `acceptedAnswers`
 * and `optionFeedback` the same explicit Y.Array treatment as `options` /
 * `allowedMimeTypes` above, and the mode-specific option objects
 * (`text`/`numeric`/`set`) their own nested Y.Map — mirrors `validation`.
 * Only called when `fieldData.grading` is present; callers skip this
 * entirely otherwise so a non-quiz field's Y.Map has no `grading` key at all.
 *
 * Pass an existing `grading` Y.Map as `target` to update it in place instead of
 * replacing it wholesale — fieldsSlice's `updateField` does this on every save so
 * the map's own identity survives across saves rather than being orphaned each
 * time. NOTE this does NOT give per-key CRDT merge granularity: every key
 * (including nested `text`/`numeric`/`set` sub-maps and the `acceptedAnswers` /
 * `optionFeedback` arrays) is cleared and fully rewritten from the caller's
 * complete `FieldGrading` snapshot on every call, the same "whole settings
 * panel, one save" model every other field property in this file already uses.
 * Two collaborators concurrently editing different parts of the same field's
 * grading can still have one save overwrite the other's change with a stale
 * value — that would need real per-key diffing, which this doesn't attempt.
 * Existing keys are cleared first so a mode switch (e.g. 'set' -> 'text')
 * doesn't leave a stale `set`/`numeric` sub-map behind.
 */
export const createGradingYMap = (
  grading: FieldGrading,
  target?: Y.Map<any>
): Y.Map<any> => {
  const gradingMap = target ?? new Y.Map();
  if (target) {
    Array.from(target.keys()).forEach((key) => target.delete(key));
  }

  gradingMap.set('mode', grading.mode);
  gradingMap.set('pointValue', grading.pointValue);

  const acceptedAnswersArray = new Y.Array();
  (grading.acceptedAnswers || []).forEach((answer) =>
    acceptedAnswersArray.push([answer])
  );
  gradingMap.set('acceptedAnswers', acceptedAnswersArray);

  if (grading.text) {
    const textMap = new Y.Map();
    Object.entries(grading.text).forEach(([key, value]) => {
      if (value !== undefined) textMap.set(key, value);
    });
    gradingMap.set('text', textMap);
  }
  if (grading.numeric) {
    const numericMap = new Y.Map();
    Object.entries(grading.numeric).forEach(([key, value]) => {
      if (value !== undefined) numericMap.set(key, value);
    });
    gradingMap.set('numeric', numericMap);
  }
  if (grading.set) {
    const setMap = new Y.Map();
    Object.entries(grading.set).forEach(([key, value]) => {
      if (value !== undefined) setMap.set(key, value);
    });
    gradingMap.set('set', setMap);
  }

  if (grading.whenCorrect !== undefined) gradingMap.set('whenCorrect', grading.whenCorrect);
  if (grading.whenIncorrect !== undefined) gradingMap.set('whenIncorrect', grading.whenIncorrect);
  if (grading.general !== undefined) gradingMap.set('general', grading.general);

  if (grading.optionFeedback) {
    const optionFeedbackArray = new Y.Array();
    grading.optionFeedback.forEach((entry) => {
      const entryMap = new Y.Map();
      entryMap.set('option', entry.option);
      entryMap.set('feedback', entry.feedback);
      optionFeedbackArray.push([entryMap]);
    });
    gradingMap.set('optionFeedback', optionFeedbackArray);
  }

  if (grading.shuffleOptions !== undefined) {
    gradingMap.set('shuffleOptions', grading.shuffleOptions);
  }

  return gradingMap;
};

/**
 * `options` drops blank names when written, so a parallel `optionImages` array must drop the
 * same slots or every picture after a blank would slide onto the wrong option.
 */
export const alignOptionImages = (options: unknown, images: unknown[]): unknown[] =>
  Array.isArray(options)
    ? images.filter((_image, index) => {
        const option = options[index];
        return typeof option === 'string' ? option.trim() !== '' : !!option;
      })
    : images;

/**
 * Create a YJS Map from field data
 */
export const createYJSFieldMap = (fieldData: FieldData): Y.Map<any> => {
  const fieldMap = new Y.Map();

  Object.entries(fieldData).forEach(([key, value]) => {
    if (key === 'optionImages' && Array.isArray(value)) {
      // A plain array replaced as one value (never a Y.Array: it is only ever rewritten whole)
      fieldMap.set('optionImages', alignOptionImages(fieldData.options, value));
    } else if (key === 'options' && Array.isArray(value)) {
      const optionsArray = new Y.Array();
      value
        .filter((option) => option && option.trim() !== '')
        .forEach((option) => optionsArray.push([option]));
      fieldMap.set('options', optionsArray);
    } else if (key === 'allowedMimeTypes' && Array.isArray(value)) {
      const mimeArray = new Y.Array();
      value.forEach((mime: string) => mimeArray.push([mime]));
      fieldMap.set('allowedMimeTypes', mimeArray);
    } else if ((key === 'rows' || key === 'columns') && Array.isArray(value) && fieldData.type === FieldType.MATRIX_FIELD) {
      // Plain array (whole-array last-write-wins), never a Y.Array: ids stay stable across concurrent edits
      const config = normalizeMatrixConfig({ [key]: value });
      fieldMap.set(key, key === 'rows' ? config.rows : config.columns);
    } else if (key === 'grading' && value) {
      fieldMap.set('grading', createGradingYMap(value as FieldGrading));
    } else if (key === 'columnWidths' && value) {
      // Plain array (whole-array last-write-wins), never a Y.Array: two concurrent resizes must not interleave
      fieldMap.set('columnWidths', sanitizeGridColumnWidths(value));
    } else if (value !== undefined) {
      fieldMap.set(key, value);
    }
  });

  // Store validation object for fields that have specialized validation
  if (
    fieldData.type === FieldType.TEXT_INPUT_FIELD ||
    fieldData.type === FieldType.TEXT_AREA_FIELD
  ) {
    const validationMap = new Y.Map();
    validationMap.set('required', fieldData.required || false);
    validationMap.set('type', FieldType.TEXT_FIELD_VALIDATION);
    if (fieldData.min !== undefined) {
      validationMap.set('minLength', fieldData.min);
    }
    if (fieldData.max !== undefined) {
      validationMap.set('maxLength', fieldData.max);
    }
    fieldMap.set('validation', validationMap);
  } else if (fieldData.type === FieldType.CHECKBOX_FIELD) {
    const validationMap = new Y.Map();
    validationMap.set('required', fieldData.required || false);
    validationMap.set('type', FieldType.CHECKBOX_FIELD_VALIDATION);
    if (fieldData.validation?.minSelections !== undefined) {
      validationMap.set('minSelections', fieldData.validation.minSelections);
    }
    if (fieldData.validation?.maxSelections !== undefined) {
      validationMap.set('maxSelections', fieldData.validation.maxSelections);
    }
    fieldMap.set('validation', validationMap);
  } else if (fieldData.type === FieldType.RICH_TEXT_FIELD) {
    // Rich Text fields don't have validation - skip validation setup
    // Content is already handled in the Object.entries loop above
  } else if (fieldData.type === FieldType.GRID_FIELD) {
    // Layout containers have no answer, so no validation map
  } else if (fieldData.type === FieldType.FILE_UPLOAD_FIELD) {
    // File upload fields use basic required validation
    const validationMap = new Y.Map();
    validationMap.set('required', fieldData.required || false);
    validationMap.set('type', FieldType.FILLABLE_FORM_FIELD);
    fieldMap.set('validation', validationMap);
  } else {
    // For other field types, store basic validation
    const validationMap = new Y.Map();
    validationMap.set('required', fieldData.required || false);
    validationMap.set('type', FieldType.FILLABLE_FORM_FIELD);
    fieldMap.set('validation', validationMap);
  }

  return fieldMap;
};

/**
 * Serialize a FormField instance to YJS Map
 */
export const serializeFieldToYMap = (field: FormField): Y.Map<any> => {
  if (isLayoutField(field)) {
    const fieldMap = new Y.Map();
    fieldMap.set('id', field.id);
    fieldMap.set('type', field.type);
    fieldMap.set('columnWidths', sanitizeGridColumnWidths(field.columnWidths));
    return fieldMap;
  }

  // Checked explicitly and before the heuristic below: isFillableFormField's
  // `field.type !== FieldType.FORM_FIELD` fallback is true for every real
  // field type (including rich text), which made this non-fillable branch
  // unreachable and dropped rich-text `content` on add.
  if (field.type === FieldType.RICH_TEXT_FIELD) {
    const fieldMap = new Y.Map();
    fieldMap.set('id', field.id);
    fieldMap.set('type', field.type);
    fieldMap.set('content', (field as RichTextFormField).content || '');
    copyLayoutKeys(field, fieldMap);
    return fieldMap;
  }

  if (!(field instanceof FillableFormField) && !isFillableFormField(field)) {
    const fieldMap = new Y.Map();
    fieldMap.set('id', field.id);
    fieldMap.set('type', field.type);
    copyLayoutKeys(field, fieldMap);

    return fieldMap;
  }

  const fillableField = field as FillableFormField;
  const fieldData: FieldData = {
    id: field.id,
    type: field.type,
    label: fillableField.label || '',
    defaultValue: fillableField.defaultValue || '',
    prefix: fillableField.prefix || '',
    suffix: fillableField.suffix || '',
    hint: fillableField.hint || '',
    required: fillableField.validation?.required || false,
    placeholder: fillableField.placeholder || '',
    options: (fillableField as SelectField | RadioField | CheckboxField).options,
    min: (fillableField.validation as TextFieldValidation)?.minLength ?? (fillableField as NumberField).min,
    max: (fillableField.validation as TextFieldValidation)?.maxLength ?? (fillableField as NumberField).max,
    minDate: (fillableField as DateField).minDate,
    maxDate: (fillableField as DateField).maxDate,
    allowedMimeTypes: (fillableField as FileUploadField).allowedMimeTypes,
    maxFileSizeMb: (fillableField as FileUploadField).maxFileSizeMb,
    maxFiles: (fillableField as FileUploadField).maxFiles,
    grading: fillableField.grading,
    defaultCountry: (fillableField as PhoneNumberField).defaultCountry,
    ...(field.type === FieldType.HIDDEN_FIELD
      ? { paramName: (fillableField as HiddenField).paramName }
      : {}),
    ...(field.type === FieldType.RATING_FIELD
      ? {
          ratingStyle: (fillableField as RatingField).ratingStyle,
          minValue: (fillableField as RatingField).minValue,
          maxValue: (fillableField as RatingField).maxValue,
          lowLabel: (fillableField as RatingField).lowLabel,
          highLabel: (fillableField as RatingField).highLabel,
        }
      : {}),
    ...(field.type === FieldType.TIME_FIELD
      ? {
          minTime: (fillableField as TimeField).minTime,
          maxTime: (fillableField as TimeField).maxTime,
          timeFormat: (fillableField as TimeField).timeFormat,
        }
      : {}),
    ...(field.type === FieldType.SIGNATURE_FIELD
      ? { allowTyped: (fillableField as SignatureField).allowTyped }
      : {}),
    ...(field.type === FieldType.MATRIX_FIELD
      ? {
          rows: (fillableField as MatrixField).rows,
          columns: (fillableField as MatrixField).columns,
          requireAllRows: (fillableField as MatrixField).requireAllRows,
        }
      : {}),
    ...(field.type === FieldType.ADDRESS_FIELD
      ? {
          shownParts: (fillableField as AddressField).shownParts,
          requiredParts: (fillableField as AddressField).requiredParts,
          defaultCountry: (fillableField as AddressField).defaultCountry,
        }
      : {}),
    ...(field.type === FieldType.YES_NO_FIELD
      ? {
          yesLabel: (fillableField as YesNoField).yesLabel,
          noLabel: (fillableField as YesNoField).noLabel,
        }
      : {}),
    ...(field.type === FieldType.SLIDER_FIELD
      ? {
          minValue: (fillableField as SliderField).minValue,
          maxValue: (fillableField as SliderField).maxValue,
          step: (fillableField as SliderField).step,
          showValue: (fillableField as SliderField).showValue,
          lowLabel: (fillableField as SliderField).lowLabel,
          highLabel: (fillableField as SliderField).highLabel,
        }
      : {}),
    ...(field.type === FieldType.IMAGE_CHOICE_FIELD
      ? {
          optionImages: (fillableField as ImageChoiceField).optionImages,
          multiple: (fillableField as ImageChoiceField).multiple,
        }
      : {}),
    gridId: field.gridId,
    gridColumn: field.gridColumn,
  };

  return createYJSFieldMap(fieldData);
};
