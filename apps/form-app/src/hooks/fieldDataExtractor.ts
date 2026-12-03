import {
  FormField,
  FieldType,
  FillableFormField,
  SelectField,
  RadioField,
  CheckboxField,
  NumberField,
  DateField,
  FileUploadField,
  PhoneNumberField,
  RatingField,
  TimeField,
  YesNoField,
  SliderField,
  ImageChoiceField,
  SignatureField,
  MatrixField,
  AddressField,
  normalizeAddressConfig,
  HiddenField,
  RichTextFormField,
  TextFieldValidation,
  CheckboxFieldValidation,
  FieldGrading,
  GridField,
} from '@dculus/types';
import {
  BaseFieldData,
  OptionFieldData,
  ValidationFieldData,
  NumberRangeFieldData,
  DateRangeFieldData,
  CheckboxValidationFieldData,
  RichTextFieldData,
  FileUploadFieldData,
  PhoneNumberFieldData,
  RatingFieldData,
  TimeFieldData,
  YesNoFieldData,
  SliderFieldData,
  ImageChoiceFieldData,
  SignatureFieldData,
  MatrixFieldData,
  AddressFieldData,
  HiddenFieldData,
} from './types';

/**
 * Type-safe field data extraction utilities
 * Replaces the large switch statement with typed extractors
 */

/**
 * Extract base field data that all fields share
 */
export function extractBaseFieldData(field: FormField): BaseFieldData {
  const fillableField = field as FillableFormField;
  return {
    label: fillableField.label || '',
    hint: fillableField.hint || '',
    placeholder: fillableField.placeholder || '',
    defaultValue: getFieldDefaultValue(field),
    prefix: fillableField.prefix || '',
    suffix: fillableField.suffix || '',
    required: fillableField.validation?.required || false,
  };
}

/**
 * Extract default value with proper type handling
 */
function getFieldDefaultValue(field: FormField): string | string[] {
  const fillableField = field as FillableFormField;

  // Handle checkbox fields with array default values
  if (field.type === FieldType.CHECKBOX_FIELD) {
    return (fillableField as CheckboxField).defaultValues || [];
  }

  // Handle regular default values
  return fillableField.defaultValue || '';
}

/**
 * Extract validation data for text fields
 */
export function extractValidationData(field: FormField): ValidationFieldData {
  const validation = ((field as FillableFormField).validation as TextFieldValidation) || {};

  return {
    validation: {
      required: validation.required || false,
      minLength: validation.minLength ?? undefined,
      maxLength: validation.maxLength ?? undefined,
    },
  };
}

/**
 * Extract validation data for checkbox fields
 */
export function extractCheckboxValidationData(
  field: FormField
): CheckboxValidationFieldData {
  const validation = ((field as FillableFormField).validation as CheckboxFieldValidation) || {};

  return {
    validation: {
      required: validation.required || false,
      minSelections: validation.minSelections ?? undefined,
      maxSelections: validation.maxSelections ?? undefined,
    },
  };
}

/**
 * Extract options data for option-based fields
 */
export function extractOptionData(field: FormField): OptionFieldData {
  const fieldWithOptions = field as SelectField | RadioField | CheckboxField;
  return {
    options: fieldWithOptions.options || [],
  };
}

/**
 * Extract number range data for number fields
 */
export function extractNumberRangeData(field: FormField): NumberRangeFieldData {
  const fieldWithRange = field as NumberField;
  return {
    min: fieldWithRange.min ?? undefined,
    max: fieldWithRange.max ?? undefined,
  };
}

/**
 * Extract date range data for date fields
 */
export function extractDateRangeData(field: FormField): DateRangeFieldData {
  const fieldWithDateRange = field as DateField;
  return {
    minDate: fieldWithDateRange.minDate || '',
    maxDate: fieldWithDateRange.maxDate || '',
  };
}

/**
 * Extract default-country hint for phone number fields
 */
export function extractPhoneNumberData(field: FormField): PhoneNumberFieldData {
  const phoneField = field as PhoneNumberField;
  return {
    defaultCountry: phoneField.defaultCountry,
  };
}

/**
 * Extract the URL parameter name for hidden fields ('' = filled by the field id)
 */
export function extractHiddenFieldData(field: FormField): HiddenFieldData {
  return { paramName: (field as HiddenField).paramName ?? '' };
}

/**
 * Extract rating configuration (style, range, end labels) for rating fields
 */
export function extractRatingData(field: FormField): RatingFieldData {
  const ratingField = field as RatingField;
  return {
    ratingStyle: ratingField.ratingStyle,
    minValue: ratingField.minValue,
    maxValue: ratingField.maxValue,
    lowLabel: ratingField.lowLabel || '',
    highLabel: ratingField.highLabel || '',
  };
}

/**
 * Extract the allowed window and display format for time fields
 */
export function extractTimeData(field: FormField): TimeFieldData {
  const timeField = field as TimeField;
  return {
    minTime: timeField.minTime,
    maxTime: timeField.maxTime,
    timeFormat: timeField.timeFormat,
  };
}

/**
 * Extract the two button labels for yes/no fields
 */
export function extractYesNoData(field: FormField): YesNoFieldData {
  const yesNoField = field as YesNoField;
  return {
    yesLabel: yesNoField.yesLabel || '',
    noLabel: yesNoField.noLabel || '',
  };
}

/**
 * Extract the range, step and display options for slider fields
 */
export function extractSliderData(field: FormField): SliderFieldData {
  const sliderField = field as SliderField;
  return {
    minValue: sliderField.minValue,
    maxValue: sliderField.maxValue,
    step: sliderField.step,
    showValue: sliderField.showValue !== false,
    lowLabel: sliderField.lowLabel || '',
    highLabel: sliderField.highLabel || '',
  };
}

/**
 * Extract the option images and pick mode for image choice fields
 */
export function extractImageChoiceData(field: FormField): ImageChoiceFieldData {
  const imageChoiceField = field as ImageChoiceField;
  return {
    optionImages: imageChoiceField.optionImages || [],
    multiple: imageChoiceField.multiple === true,
  };
}

/**
 * Extract the sub-part settings for address fields (repaired the same way the field class repairs them)
 */
export function extractAddressData(field: FormField): AddressFieldData {
  const config = normalizeAddressConfig(field as AddressField);
  return {
    shownParts: config.shownParts,
    requiredParts: config.requiredParts,
    defaultCountry: config.defaultCountry || '',
  };
}

/**
 * Extract rich text content data for rich text fields
 */
export function extractRichTextData(field: FormField): RichTextFieldData {
  const richTextField = field as RichTextFormField;
  const extractedContent = richTextField.content || '';
  return {
    content: extractedContent,
  };
}

/**
 * Field type specific data extractors
 */
/**
 * Extract the answer key for a gradable field. Absent on non-quiz fields (and on
 * field types field-settings-v2 never composes GradingSettings into) — mirrors the
 * additive guarantee: reading `undefined` through means nothing new gets written
 * back on save (see useFieldEditor's updateField skip-if-undefined behavior).
 */
function extractGradingData(field: FormField): { grading?: FieldGrading } {
  return { grading: (field as FillableFormField).grading };
}

const FIELD_DATA_EXTRACTORS: Partial<
  Record<FieldType, (field: FormField) => Record<string, any>>
> = {
  [FieldType.TEXT_INPUT_FIELD]: (field: FormField) => ({
    ...extractBaseFieldData(field),
    ...extractValidationData(field),
    ...extractGradingData(field),
  }),

  [FieldType.TEXT_AREA_FIELD]: (field: FormField) => ({
    ...extractBaseFieldData(field),
    ...extractValidationData(field),
    ...extractGradingData(field),
  }),

  [FieldType.EMAIL_FIELD]: (field: FormField) => ({
    ...extractBaseFieldData(field),
    ...extractGradingData(field),
  }),

  [FieldType.NUMBER_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    return {
      ...restBaseData,
      required,
      ...extractNumberRangeData(field),
      ...extractGradingData(field),
      validation: {
        required: required,
      },
    };
  },

  [FieldType.SELECT_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    return {
      ...restBaseData,
      required,
      ...extractOptionData(field),
      ...extractGradingData(field),
      validation: {
        required: required,
      },
    };
  },

  [FieldType.RADIO_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    return {
      ...restBaseData,
      required,
      ...extractOptionData(field),
      ...extractGradingData(field),
      validation: {
        required: required,
      },
    };
  },

  [FieldType.CHECKBOX_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    const checkboxValidation = extractCheckboxValidationData(field);
    return {
      ...restBaseData,
      required,
      ...extractOptionData(field),
      ...extractGradingData(field),
      validation: {
        ...checkboxValidation.validation,
        required: required,
      },
      multiple: ('multiple' in field && field.multiple) || true,
    };
  },

  [FieldType.DATE_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    return {
      ...restBaseData,
      required,
      ...extractDateRangeData(field),
      ...extractGradingData(field),
      validation: {
        required: required,
      },
    };
  },

  [FieldType.PHONE_NUMBER_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    return {
      ...restBaseData,
      required,
      ...extractPhoneNumberData(field),
      validation: {
        required: required,
      },
    };
  },

  // No `required`: a hidden field never is, and its settings schema has no such key
  [FieldType.HIDDEN_FIELD]: (field: FormField) => {
    const { label, defaultValue } = extractBaseFieldData(field);
    return {
      label,
      defaultValue,
      ...extractHiddenFieldData(field),
    };
  },

  [FieldType.RATING_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    return {
      ...restBaseData,
      required,
      ...extractRatingData(field),
      validation: {
        required: required,
      },
    };
  },

  // Same shape as email: base settings plus the answer key
  [FieldType.URL_FIELD]: (field: FormField) => ({
    ...extractBaseFieldData(field),
    ...extractGradingData(field),
  }),

  [FieldType.TIME_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    return {
      ...restBaseData,
      required,
      ...extractTimeData(field),
      validation: {
        required: required,
      },
    };
  },

  [FieldType.SIGNATURE_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    const data: SignatureFieldData = { allowTyped: (field as SignatureField).allowTyped };
    return { ...restBaseData, required, ...data, validation: { required } };
  },

  [FieldType.MATRIX_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    const matrix = field as MatrixField;
    const data: MatrixFieldData = {
      rows: matrix.rows,
      columns: matrix.columns,
      requireAllRows: matrix.requireAllRows,
    };
    return { ...restBaseData, required, ...data, validation: { required } };
  },

  [FieldType.YES_NO_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    return {
      ...restBaseData,
      required,
      ...extractYesNoData(field),
      ...extractGradingData(field),
      validation: {
        required: required,
      },
    };
  },

  [FieldType.SLIDER_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    return {
      ...restBaseData,
      required,
      ...extractSliderData(field),
      ...extractGradingData(field),
      validation: {
        required: required,
      },
    };
  },

  [FieldType.IMAGE_CHOICE_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    return {
      ...restBaseData,
      required,
      ...extractOptionData(field),
      ...extractImageChoiceData(field),
      ...extractGradingData(field),
      validation: {
        required: required,
      },
    };
  },

  [FieldType.ADDRESS_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    return {
      ...restBaseData,
      required,
      ...extractAddressData(field),
      validation: {
        required: required,
      },
    };
  },

  // Options are a plain list of labels, like radio; no answer key (a ranking isn't gradable)
  [FieldType.RANKING_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    return {
      ...restBaseData,
      required,
      ...extractOptionData(field),
      validation: {
        required: required,
      },
    };
  },

  [FieldType.FILE_UPLOAD_FIELD]: (field: FormField) => {
    const baseData = extractBaseFieldData(field);
    const { required, ...restBaseData } = baseData;
    return {
      ...restBaseData,
      required,
      ...extractFileUploadData(field),
      validation: {
        required: required,
      },
    };
  },

  [FieldType.RICH_TEXT_FIELD]: (field: FormField) => ({
    ...extractRichTextData(field),
  }),

  [FieldType.GRID_FIELD]: (field: FormField) => ({
    id: field.id,
    type: field.type,
    columnWidths: (field as GridField).columnWidths,
  }),
};

/**
 * Main field data extraction function
 * Type-safe replacement for the extractFieldData function
 */
export function extractFieldData(field: FormField): Record<string, any> {
  const extractor = FIELD_DATA_EXTRACTORS[field.type];

  if (!extractor) {
    // Fallback to base data for unknown field types
    return extractBaseFieldData(field);
  }

  return extractor(field);
}

/**
 * Type predicate to check if a field has options
 */
export function fieldHasOptions(
  field: FormField
): field is FormField & OptionFieldData {
  return 'options' in field;
}

/**
 * Type predicate to check if a field has validation settings
 */
export function fieldHasValidation(
  field: FormField
): field is FormField & ValidationFieldData {
  return (
    field.type === FieldType.TEXT_INPUT_FIELD ||
    field.type === FieldType.TEXT_AREA_FIELD
  );
}

/**
 * Type predicate to check if a field has checkbox validation settings
 */
export function fieldHasCheckboxValidation(
  field: FormField
): field is FormField & CheckboxValidationFieldData {
  return field.type === FieldType.CHECKBOX_FIELD;
}

/**
 * Extract file upload specific data
 */
export function extractFileUploadData(field: FormField): FileUploadFieldData {
  const f = field as FileUploadField;
  return {
    allowedMimeTypes: f.allowedMimeTypes || [],
    maxFileSizeMb: f.maxFileSizeMb,
    maxFiles: f.maxFiles,
  };
}

/**
 * Type predicate to check if a field has number range settings
 */
export function fieldHasNumberRange(
  field: FormField
): field is FormField & NumberRangeFieldData {
  return field.type === FieldType.NUMBER_FIELD;
}

/**
 * Type predicate to check if a field has file upload settings
 */
export function fieldHasFileUpload(
  field: FormField
): field is FormField & FileUploadFieldData {
  return field.type === FieldType.FILE_UPLOAD_FIELD;
}

/**
 * Type predicate to check if a field has date range settings
 */
export function fieldHasDateRange(
  field: FormField
): field is FormField & DateRangeFieldData {
  return field.type === FieldType.DATE_FIELD;
}

/**
 * Type predicate to check if a field has rich text content
 */
export function fieldHasRichTextContent(
  field: FormField
): field is FormField & RichTextFieldData {
  return field.type === FieldType.RICH_TEXT_FIELD;
}
