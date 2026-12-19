import { z } from 'zod';
import { isValidPhoneNumber } from 'libphonenumber-js/max';
import { parseCalendarDate } from '@dculus/utils';
import {
  FormField,
  FormPage,
  FieldType,
  FillableFormField,
  NumberField,
  RatingField,
  normalizeRatingConfig,
  normalizeUrlValue,
  describeAddressIssue,
  getAddressIssue,
  isCompleteRanking,
  RankingField,
  normalizeTimeConfig,
  isTimeInRange,
  isStoredTimeValue,
  TimeField,
  SliderField,
  ImageChoiceField,
  normalizeSliderConfig,
  isSliderValueValid,
  isImageChoiceAnswer,
  normalizeImageChoiceOptions,
  normalizeImageChoiceMultiple,
  MatrixField,
  normalizeMatrixConfig,
  validateMatrixAnswer,
  SIGNATURE_MIME_TYPE,
  SIGNATURE_MAX_FILE_BYTES,
  DateField,
  CheckboxField,
  FileUploadField,
  hasRecallTokens,
  isLayoutField,
  stripRecallTokens,
} from '@dculus/types';

export interface ValidationError {
  field: string;
  message: string;
}

export interface PageValidationResult {
  isValid: boolean;
  errors: ValidationError[];
}

/**
 * Applies conditional required/unrequired overrides to a form field.
 * Returns a copy of the field with the validation.required property replaced
 * by the override value. Does NOT mutate the input field.
 */
export const applyRequiredOverrides = (
  field: FillableFormField,
  requiredOverride?: boolean
): FillableFormField => {
  if (requiredOverride === undefined) return field;
  return {
    ...field,
    validation: {
      ...field.validation,
      required: requiredOverride,
    },
  };
};

const formatDateForDisplay = (isoDate: string): string => {
  try {
    const [year, month, day] = isoDate.split('-').map(Number);
    return new Date(year, month - 1, day).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return isoDate;
  }
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const isFillableField = (field: FormField): field is FillableFormField =>
  !isLayoutField(field) &&
  (field instanceof FillableFormField ||
  (field as any).label !== undefined ||
  field.type !== FieldType.FORM_FIELD);

/**
 * Validation messages are built once per page, not per keystroke, so a label that quotes
 * an answer ({{fieldId}}) names the question without the quote: "Thanks! Which session…".
 */
const withMessageLabel = (field: FillableFormField): FillableFormField => {
  if (!hasRecallTokens(field.label)) return field;
  const label = stripRecallTokens(field.label) || 'This question';
  return Object.assign(Object.create(Object.getPrototypeOf(field)), field, { label });
};

/**
 * Creates a Zod schema for a single form field based on its validation properties
 */
export const createFieldSchema = (field: FormField): z.ZodTypeAny => {
  // Layout containers hold no answer; checked before the fillable heuristic, which accepts every real type
  if (isLayoutField(field)) return z.any().optional();

  const fillableField = isFillableField(field)
    ? withMessageLabel(field as FillableFormField)
    : null;

  if (!fillableField) {
    // Non-fillable fields don't require validation
    return z.any().optional();
  }

  const isRequired = fillableField.validation?.required || false;

  switch (field.type) {
    case FieldType.TEXT_INPUT_FIELD:
    case FieldType.TEXT_AREA_FIELD: {
      const textField = field as any;
      const textValidation = textField.validation;

      let schema: z.ZodString = z.string().trim();

      if (
        textValidation?.minLength !== undefined &&
        textValidation.minLength > 0
      ) {
        schema = schema.min(
          textValidation.minLength,
          `${fillableField.label} must be at least ${plural(textValidation.minLength, 'character')} long`
        );
      }

      if (
        textValidation?.maxLength !== undefined &&
        textValidation.maxLength > 0
      ) {
        schema = schema.max(
          textValidation.maxLength,
          `${fillableField.label} cannot exceed ${plural(textValidation.maxLength, 'character')}`
        );
      }

      if (isRequired) {
        return schema.min(1, `${fillableField.label} is required`);
      }

      // For optional fields with length constraints, allow blank (unfilled) submissions
      const hasConstraints =
        (textValidation?.minLength ?? 0) > 0 || (textValidation?.maxLength ?? 0) > 0;
      return hasConstraints
        ? z.union([z.literal(''), schema]).optional()
        : schema.optional();
    }

    case FieldType.HIDDEN_FIELD:
      // Never required and never blocks the page: the respondent can't see or fix it.
      // The viewer already cuts link values to HIDDEN_FIELD_MAX_LENGTH, and the server re-checks.
      return z.union([z.string(), z.null()]).optional();

    case FieldType.EMAIL_FIELD: {
      const invalidEmailMsg = `${fillableField.label} must be a valid email address (e.g. name@example.com)`;
      if (isRequired) {
        return z
          .string()
          .trim()
          .min(1, `${fillableField.label} is required`)
          .email(invalidEmailMsg);
      } else {
        return z
          .union([
            z.literal(''),
            z.string().trim().email(invalidEmailMsg),
          ])
          .optional();
      }
    }

    case FieldType.PHONE_NUMBER_FIELD: {
      // Stored/submitted value is a plain E.164 string (e.g. "+14155552671"),
      // same shape as every other fillable field — PhoneNumberInput only ever
      // commits a value once it's a complete, valid number.
      const invalidPhoneMsg = `${fillableField.label} must be a valid phone number`;
      const phoneSchema = z
        .string()
        .trim()
        .refine((val) => !val || isValidPhoneNumber(val), invalidPhoneMsg);

      if (isRequired) {
        return phoneSchema.refine(
          (val) => val.length > 0,
          `${fillableField.label} is required`
        );
      }
      return z.union([z.literal(''), phoneSchema]).optional();
    }

    case FieldType.RATING_FIELD: {
      // Stored answer is a plain integer within minValue..maxValue. The widget
      // clears to '' (not required only), which becomes undefined here.
      // Same rules as backend lib/responseAnswerValidation.ts.
      const { minValue, maxValue } = normalizeRatingConfig(field as RatingField);
      const label = fillableField.label;
      const ratingSchema = z
        .union([
          z.string().length(0),
          z.number({ message: `${label} must be a number between ${minValue} and ${maxValue}` }),
        ])
        .transform((val) => (val === '' ? undefined : (val as number)))
        .refine(
          (val) =>
            val === undefined ||
            (Number.isInteger(val) && val >= minValue && val <= maxValue),
          { message: `${label} must be a whole number between ${minValue} and ${maxValue}` }
        );

      if (!isRequired) return ratingSchema.optional();
      return ratingSchema.refine((val) => val !== undefined, {
        message: `${label} is required`,
      });
    }

    case FieldType.URL_FIELD: {
      // Same rules as backend lib/responseAnswerValidation.ts (checkUrl): a complete http(s)
      // address. A value missing only its scheme passes here because the widget (and the
      // final submit step) completes it to https:// before it is stored.
      const label = fillableField.label;
      const urlSchema = z.string().refine((val) => val === '' || normalizeUrlValue(val) !== null, {
        message: `${label} must be a valid web address (e.g. https://example.com)`,
      });
      if (!isRequired) return urlSchema.optional();
      return urlSchema.refine((val) => val.trim() !== '', { message: `${label} is required` });
    }

    case FieldType.TIME_FIELD: {
      // Stored answer is "HH:mm" on a 24-hour clock, within the optional min/max window
      // (a min after the max wraps midnight). Same rules as the backend (checkTime).
      const { minTime, maxTime } = normalizeTimeConfig(field as TimeField);
      const label = fillableField.label;
      const rangeText =
        minTime && maxTime
          ? `between ${minTime} and ${maxTime}`
          : minTime
            ? `at or after ${minTime}`
            : `at or before ${maxTime}`;
      const timeSchema = z
        .string()
        .refine((val) => val === '' || isStoredTimeValue(val), {
          message: `${label} must be a valid time`,
        })
        .refine(
          (val) => val === '' || !isStoredTimeValue(val) || isTimeInRange(val, { minTime, maxTime }),
          { message: `${label} must be ${rangeText}` }
        );
      if (!isRequired) return timeSchema.optional();
      return timeSchema.refine((val) => val !== '', { message: `${label} is required` });
    }

    case FieldType.YES_NO_FIELD: {
      // Stored answer is exactly 'yes' or 'no' (never a boolean or the button label)
      const label = fillableField.label;
      const yesNoSchema = z.union([z.literal(''), z.literal('yes'), z.literal('no')], {
        message: `${label} must be yes or no`,
      });
      if (!isRequired) return yesNoSchema.optional();
      return yesNoSchema.refine((val) => val !== '', { message: `${label} is required` });
    }

    case FieldType.SLIDER_FIELD: {
      // Stored answer is a number on the slider's step grid within minValue..maxValue.
      // The widget clears to '' (optional only), which becomes undefined here.
      // Same rules as backend lib/responseAnswerValidation.ts (checkSlider).
      const config = normalizeSliderConfig(field as SliderField);
      const label = fillableField.label;
      const sliderSchema = z
        .union([
          z.string().length(0),
          z.number({ message: `${label} must be a number between ${config.minValue} and ${config.maxValue}` }),
        ])
        .transform((val) => (val === '' ? undefined : (val as number)))
        .refine((val) => val === undefined || isSliderValueValid(val, config), {
          message: `${label} must be between ${config.minValue} and ${config.maxValue}, in steps of ${config.step}`,
        });

      if (!isRequired) return sliderSchema.optional();
      return sliderSchema.refine((val) => val !== undefined, {
        message: `${label} is required`,
      });
    }

    case FieldType.IMAGE_CHOICE_FIELD: {
      // Stored answer is always an array of option labels (one entry unless multiple is on).
      // Same rules as backend lib/responseAnswerValidation.ts (checkImageChoice).
      const icf = field as ImageChoiceField;
      const config = {
        options: normalizeImageChoiceOptions(icf.options, []).options,
        multiple: normalizeImageChoiceMultiple(icf.multiple),
      };
      const label = fillableField.label;
      const choiceSchema = z
        .array(z.string())
        .refine((val) => val.length === 0 || isImageChoiceAnswer(val, config), {
          message: config.multiple
            ? `Choose only from the options for ${label}`
            : `Choose a single option for ${label}`,
        });
      if (!isRequired) return choiceSchema.optional();
      return choiceSchema.refine((val) => val.length > 0, {
        message: `Please select an option for ${label}`,
      });
    }

    case FieldType.ADDRESS_FIELD: {
      // Same rules as backend lib/responseAnswerValidation.ts (checkAddress), via the shared
      // getAddressIssue: an object of text parts, every required part filled once any is.
      const label = fillableField.label;
      return z.any().superRefine((val, ctx) => {
        const issue = getAddressIssue(val, field as any, isRequired);
        if (issue) ctx.addIssue({ code: 'custom', message: `${label} ${describeAddressIssue(issue)}` });
      });
    }

    case FieldType.RANKING_FIELD: {
      // The options in rank order, a complete ranking (see isCompleteRanking). Same as backend checkRanking.
      const label = fillableField.label;
      const options = (field as RankingField).options;
      return z.any().superRefine((val, ctx) => {
        const blank = val === undefined || val === null || val === '' || (Array.isArray(val) && val.length === 0);
        if (blank) {
          if (isRequired) ctx.addIssue({ code: 'custom', message: `${label} is required` });
          return;
        }
        if (!isCompleteRanking(val, options)) {
          ctx.addIssue({ code: 'custom', message: `Please rank every option for ${label}` });
        }
      });
    }

    case FieldType.NUMBER_FIELD: {
      const numberField = field as NumberField;

      // Create a schema that handles empty strings and numbers
      let schema: z.ZodTypeAny = z
        .union([
          z.string().length(0), // Allow empty string
          z.number({
            message: `${fillableField.label} must be a valid number`,
          }),
        ])
        .transform((val) => {
          // Transform empty string to undefined, keep numbers as is
          if (val === '') return undefined;
          return val as number;
        });

      // Add min/max constraints if specified
      if (numberField.min !== undefined || numberField.max !== undefined) {
        let rangeMsg: string;
        if (numberField.min !== undefined && numberField.max !== undefined) {
          rangeMsg = `${fillableField.label} must be between ${numberField.min} and ${numberField.max}`;
        } else if (numberField.min !== undefined) {
          rangeMsg = `${fillableField.label} must be at least ${numberField.min}`;
        } else {
          rangeMsg = `${fillableField.label} must be no more than ${numberField.max}`;
        }

        schema = (schema as any).refine(
          (val: any) => {
            // Empty is never a range problem: optional fields allow it, required ones fail the "is required" check below
            if (val === undefined) return true;
            if (typeof val !== 'number') return false;
            if (numberField.min !== undefined && val < numberField.min) return false;
            if (numberField.max !== undefined && val > numberField.max) return false;
            return true;
          },
          { message: rangeMsg }
        );
      }

      if (!isRequired) {
        return (schema as any).optional();
      }

      // For required fields, ensure we have a number
      return (schema as any).refine(
        (val: any) => val !== undefined && typeof val === 'number',
        {
          message: `${fillableField.label} is required`,
        }
      );
    }

    case FieldType.DATE_FIELD: {
      const dateField = field as DateField;
      let schema: z.ZodTypeAny = z.string();

      if (isRequired) {
        schema = (schema as z.ZodString).min(
          1,
          `${fillableField.label} is required`
        );
      }

      // Convert string to date for validation — use local midnight to avoid UTC day shift
      schema = schema.refine(
        (dateStr: unknown) => {
          if (typeof dateStr !== 'string') return false;
          if (!dateStr && !isRequired) return true;
          if (!dateStr && isRequired) return false;

          const date = parseCalendarDate(dateStr);
          return !isNaN(date.getTime());
        },
        {
          message: `${fillableField.label} must be a valid date`,
        }
      );

      // Add min/max date constraints if specified
      if (dateField.minDate || dateField.maxDate) {
        let dateRangeMsg: string;
        if (dateField.minDate && dateField.maxDate) {
          dateRangeMsg = `${fillableField.label} must be between ${formatDateForDisplay(dateField.minDate)} and ${formatDateForDisplay(dateField.maxDate)}`;
        } else if (dateField.minDate) {
          dateRangeMsg = `${fillableField.label} must be on or after ${formatDateForDisplay(dateField.minDate)}`;
        } else {
          dateRangeMsg = `${fillableField.label} must be on or before ${formatDateForDisplay(dateField.maxDate!)}`;
        }

        schema = (schema as any).refine(
          (dateStr: unknown) => {
            if (typeof dateStr !== 'string') return false;
            if (!dateStr) return !isRequired;

            const date = parseCalendarDate(dateStr);

            if (dateField.minDate && date < parseCalendarDate(dateField.minDate)) {
              return false;
            }

            if (dateField.maxDate && date > parseCalendarDate(dateField.maxDate)) {
              return false;
            }

            return true;
          },
          { message: dateRangeMsg }
        );
      }

      if (!isRequired) {
        return schema.optional();
      }

      return schema;
    }

    case FieldType.SELECT_FIELD: {
      // SelectField is always single-select (no multiple property)
      if (isRequired) {
        return z
          .string()
          .min(1, `Please select an option for ${fillableField.label}`);
      } else {
        return z.string().optional();
      }
    }

    case FieldType.RADIO_FIELD: {
      if (isRequired) {
        return z
          .string()
          .min(1, `Please select an option for ${fillableField.label}`);
      } else {
        return z.string().optional();
      }
    }

    case FieldType.CHECKBOX_FIELD: {
      const checkboxField = field as CheckboxField;
      const checkboxValidation = checkboxField.validation;

      let schema: z.ZodTypeAny = z.array(z.string());

      // If field is required OR has minSelections, apply validation
      if (
        isRequired ||
        (checkboxValidation?.minSelections !== undefined &&
          checkboxValidation.minSelections > 0)
      ) {
        const minSelections = checkboxValidation?.minSelections || 1;

        if (isRequired) {
          // Required: enforce minimum selections
          schema = (schema as z.ZodArray<z.ZodString>).min(
            minSelections,
            `Please select at least ${plural(minSelections, 'option')} for ${fillableField.label}`
          );
        } else {
          // Not required but has minSelections: allow empty OR enforce min when selected
          schema = (schema as z.ZodArray<z.ZodString>).refine(
            (val) => val.length === 0 || val.length >= minSelections,
            {
              message: `For ${fillableField.label}, select at least ${plural(minSelections, 'option')} or leave all unchecked`,
            }
          );
        }
      }

      // Add maxSelections validation if specified
      if (
        checkboxValidation?.maxSelections !== undefined &&
        checkboxValidation.maxSelections > 0
      ) {
        schema = (schema as z.ZodArray<z.ZodString>).refine(
          (val) => val.length <= checkboxValidation.maxSelections!,
          {
            message: `${fillableField.label} allows a maximum of ${plural(checkboxValidation.maxSelections, 'selection')}`,
          }
        );
      }

      // Make optional if not required and no minSelections
      if (!isRequired && !checkboxValidation?.minSelections) {
        return schema.optional();
      }

      return schema;
    }

    case FieldType.FILE_UPLOAD_FIELD: {
      const fileUploadField = field as FileUploadField;
      // Values are File[] objects stored by the UI; validate presence for required fields
      let schema: z.ZodTypeAny = z.array(z.any());

      if (isRequired) {
        schema = (schema as z.ZodArray<z.ZodTypeAny>).min(
          1,
          `Please upload at least one file for ${fillableField.label}`
        );
      }

      if (fileUploadField.maxFiles) {
        schema = (schema as z.ZodArray<z.ZodTypeAny>).max(
          fileUploadField.maxFiles,
          `${fillableField.label} allows a maximum of ${plural(fileUploadField.maxFiles, 'file')}`
        );
      }

      if (!isRequired) {
        return schema.optional();
      }

      return schema;
    }

    case FieldType.SIGNATURE_FIELD: {
      // File[] while filling (one PNG), or string[] of stored keys when a response is edited.
      // Mirrors backend checkSignature: at most one entry; required means one is present.
      const label = fillableField.label;
      const isPng = (item: unknown): boolean =>
        typeof item === 'string'
          ? /\.png$/i.test(item)
          : typeof File !== 'undefined' &&
            item instanceof File &&
            item.type === SIGNATURE_MIME_TYPE &&
            item.size <= SIGNATURE_MAX_FILE_BYTES;
      let schema: z.ZodTypeAny = z
        .array(z.any())
        .max(1, `${label} allows a single signature`)
        .refine((items) => items.every(isPng), { message: `${label} must be a drawn or typed signature` });
      if (isRequired) {
        schema = (schema as z.ZodArray<z.ZodTypeAny>).refine((items) => items.length >= 1, {
          message: `Please sign for ${label}`,
        });
        return schema;
      }
      return schema.optional();
    }

    case FieldType.MATRIX_FIELD: {
      // Stored answer is { rowId: columnId }. Same shared rule set as backend checkMatrix.
      const config = normalizeMatrixConfig(field as MatrixField);
      const label = fillableField.label;
      return z.any().superRefine((val, ctx) => {
        const problem = validateMatrixAnswer(config, val, { required: isRequired });
        if (problem) ctx.addIssue({ code: 'custom', message: `${label}: ${problem}` });
      });
    }

    default:
      return z.any().optional();
  }
};

/**
 * Creates a Zod schema for an entire form page.
 *
 * Fields hidden by conditional logic are omitted from the schema entirely
 * (not relaxed to .optional()) so no validation rule of a hidden field can
 * ever error or block navigation — see docs/conditional-logic-v1-strategy.md §4.
 *
 * @param requiredOverrides - Map of fieldId → boolean from condition evaluation.
 *   When an override exists for a field, its validation.required is replaced
 *   by the override value (true = required, false = not required).
 */
export const createPageSchema = (
  page: FormPage,
  hiddenFieldIds?: ReadonlySet<string>,
  requiredOverrides?: ReadonlyMap<string, boolean>
): z.ZodObject<any> => {
  const schemaFields: Record<string, z.ZodTypeAny> = {};

  page.fields.forEach((field) => {
    // No key at all for a layout field, so it can never reach the submitted payload
    if (isLayoutField(field) || hiddenFieldIds?.has(field.id)) return;
    const override = requiredOverrides?.get(field.id);
    const effectiveField = override !== undefined && isFillableField(field)
      ? applyRequiredOverrides(field as FillableFormField, override)
      : field;
    schemaFields[field.id] = createFieldSchema(effectiveField);
  });

  return z.object(schemaFields);
};

/**
 * Creates default values for a page based on field types and default values
 */
export const createPageDefaultValues = (
  page: FormPage
): Record<string, any> => {
  const defaultValues: Record<string, any> = {};

  page.fields.forEach((field) => {
    if (isLayoutField(field)) return;
    const fillableField = isFillableField(field)
      ? (field as FillableFormField)
      : null;

    switch (field.type) {
      case FieldType.TEXT_INPUT_FIELD:
      case FieldType.TEXT_AREA_FIELD:
      case FieldType.EMAIL_FIELD:
      case FieldType.DATE_FIELD:
      case FieldType.SELECT_FIELD:
      case FieldType.RADIO_FIELD:
      case FieldType.PHONE_NUMBER_FIELD:
      case FieldType.HIDDEN_FIELD:
      case FieldType.URL_FIELD:
      case FieldType.TIME_FIELD:
      case FieldType.YES_NO_FIELD:
        defaultValues[field.id] = fillableField?.defaultValue || '';
        break;
      case FieldType.NUMBER_FIELD:
      case FieldType.RATING_FIELD:
      case FieldType.SLIDER_FIELD:
        defaultValues[field.id] = fillableField?.defaultValue
          ? Number(fillableField.defaultValue)
          : '';
        break;
      case FieldType.CHECKBOX_FIELD:
      case FieldType.IMAGE_CHOICE_FIELD:
      case FieldType.FILE_UPLOAD_FIELD:
      case FieldType.SIGNATURE_FIELD:
      case FieldType.RANKING_FIELD:
        defaultValues[field.id] = [];
        break;
      case FieldType.MATRIX_FIELD:
        defaultValues[field.id] = {};
        break;
      case FieldType.ADDRESS_FIELD:
        // The object answer starts empty; a default country is shown by the widget, not stored
        defaultValues[field.id] = '';
        break;
      default:
        defaultValues[field.id] = '';
    }
  });

  return defaultValues;
};

/**
 * Validates a page's data and returns validation result.
 *
 * Must receive the same hiddenFieldIds as the RHF resolver — this second,
 * independent validation runs on navigation (submitCurrentValues) and would
 * otherwise silently fail on hidden required fields and drop the page's
 * visible answers (strategy doc §4.2).
 */
export const validatePageData = (
  page: FormPage,
  data: Record<string, any>,
  hiddenFieldIds?: ReadonlySet<string>,
  requiredOverrides?: ReadonlyMap<string, boolean>
): PageValidationResult => {
  const schema = createPageSchema(page, hiddenFieldIds, requiredOverrides);

  try {
    schema.parse(data);
    return {
      isValid: true,
      errors: [],
    };
  } catch (error: unknown) {
    if (error instanceof z.ZodError) {
      const validationErrors: ValidationError[] = error.issues.map(
        (err: any) => ({
          field: err.path.join('.'),
          message: err.message,
        })
      );

      return {
        isValid: false,
        errors: validationErrors,
      };
    }

    return {
      isValid: false,
      errors: [{ field: 'general', message: 'Validation failed' }],
    };
  }
};

/**
 * Gets validation error for a specific field
 */
export const getFieldError = (
  validationResult: PageValidationResult,
  fieldId: string
): string | undefined => {
  const error = validationResult.errors.find((err) => err.field === fieldId);
  return error?.message;
};
