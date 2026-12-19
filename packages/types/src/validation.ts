import { z } from 'zod';
import { isValidPhoneNumber } from 'libphonenumber-js/max';
import { FieldType, type FormDesignTokens, type CardOptions, type ResolvedCardOptions } from './index.js';
import { fieldGradingSchema, hasQuantifiedAlternation } from './quiz.js';
import { RATING_MAX_VALUE_MAX, RATING_MAX_VALUE_MIN } from './ratingConstants.js';
import {
  HIDDEN_FIELD_MAX_LENGTH,
  HIDDEN_FIELD_PARAM_MAX_LENGTH,
  HIDDEN_FIELD_PARAM_PATTERN,
  isReservedPrefillParam,
} from './hiddenFieldConstants.js';
import { URL_FIELD_MAX_LENGTH, normalizeUrlValue } from './urlConstants.js';
import { TIME_VALUE_PATTERN, isTimeInRange, normalizeTimeConfig } from './timeConstants.js';
import { YES_NO_LABEL_MAX_LENGTH } from './yesNoConstants.js';
import {
  SLIDER_BOUND_LIMIT,
  SLIDER_LABEL_MAX_LENGTH,
  SLIDER_MAX_STEPS,
  isSliderValueValid,
} from './sliderConstants.js';
import {
  IMAGE_CHOICE_LABEL_MAX_LENGTH,
  IMAGE_CHOICE_MAX_OPTIONS,
  IMAGE_CHOICE_MIN_OPTIONS,
  normalizeOptionImageUrl,
} from './imageChoiceConstants.js';
import {
  MATRIX_ID_PATTERN,
  MATRIX_LABEL_MAX_LENGTH,
  MATRIX_MAX_COLUMNS,
  MATRIX_MAX_ROWS,
  MATRIX_MIN_COLUMNS,
  MATRIX_MIN_ROWS,
} from './matrixConstants.js';
import { ADDRESS_PARTS, ADDRESS_DEFAULT_COUNTRY_MAX_LENGTH } from './addressConstants.js';
import { RANKING_MIN_OPTIONS, RANKING_MAX_OPTIONS } from './rankingConstants.js';
import { MAX_GRID_COLUMNS, MIN_GRID_COLUMN_PERCENT } from './gridConstants.js';

// Mirrors MAX_REGEX_PATTERN_LENGTH in apps/backend/src/services/quiz/gradingEngine.ts —
// the engine silently treats a longer pattern as non-matching (score 0); this schema
// rejects it inline instead, at the point where a human can still fix it.
const MAX_GRADING_REGEX_LENGTH = 200;

/**
 * Authoring-time answer-key validation (Native Quiz Story 08, GitHub issue #297).
 *
 * Extends the canonical `fieldGradingSchema` (the shape the grading engine and the
 * Y.js sanitizer trust) with checks that only matter while a human is editing the
 * key: points can't go negative, an `exact`/`set` question needs at least one
 * correct option, and a `regex` accepted answer must compile and stay under the
 * engine's length cap. Failing these here means field-settings-v2 rejects the save
 * inline — the alternative is silently persisting a key the engine will score as
 * wrong (or, for an over-long/invalid regex, as zero) forever.
 */
export const gradingFormSchema = fieldGradingSchema
  .extend({
    pointValue: z.number().min(0, 'quizGrading:errors.pointValueNegative'),
  })
  .superRefine((grading, ctx) => {
    const nonEmptyAnswers = grading.acceptedAnswers.filter(
      (answer) => answer.trim().length > 0
    );

    if (
      (grading.mode === 'exact' || grading.mode === 'set') &&
      nonEmptyAnswers.length === 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'quizGrading:errors.noCorrectOption',
        path: ['acceptedAnswers'],
      });
    }

    if (grading.mode === 'text' && grading.text?.regex) {
      grading.acceptedAnswers.forEach((pattern, index) => {
        if (pattern.length === 0) return;
        if (pattern.length > MAX_GRADING_REGEX_LENGTH) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'quizGrading:errors.regexTooLong',
            path: ['acceptedAnswers', index],
          });
          return;
        }
        if (hasQuantifiedAlternation(pattern)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'quizGrading:errors.regexUnsafe',
            path: ['acceptedAnswers', index],
          });
          return;
        }
        try {
          // eslint-disable-next-line no-new
          new RegExp(pattern);
        } catch {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'quizGrading:errors.regexInvalid',
            path: ['acceptedAnswers', index],
          });
        }
      });
    }
  });

export type GradingFormData = z.infer<typeof gradingFormSchema>;

// Base validation schema for common field properties
export const baseFieldValidationSchema = z.object({
  label: z
    .string()
    .min(1, 'fieldSettingsConstants:errorMessages.labelRequired')
    .max(200, 'fieldSettingsConstants:errorMessages.labelTooLong'),
  hint: z
    .string()
    .max(500, 'fieldSettingsConstants:errorMessages.hintTooLong')
    .optional(),
  placeholder: z
    .string()
    .max(100, 'fieldSettingsConstants:errorMessages.placeholderTooLong')
    .optional(),
  defaultValue: z
    .string()
    .max(1000, 'fieldSettingsConstants:errorMessages.defaultValueTooLong')
    .optional(),
  prefix: z
    .string()
    .max(10, 'fieldSettingsConstants:errorMessages.prefixTooLong')
    .optional(),
  suffix: z
    .string()
    .max(10, 'fieldSettingsConstants:errorMessages.suffixTooLong')
    .optional(),
  required: z.boolean().default(false),
});

// Field-specific validation schemas
export const textInputFieldValidationSchema = baseFieldValidationSchema
  .extend({
    grading: gradingFormSchema.optional(),
    validation: z
      .object({
        required: z.boolean().default(false),
        minLength: z
          .number()
          .min(0, 'fieldSettingsConstants:errorMessages.minLengthInvalid')
          .max(
            5000,
            'fieldSettingsConstants:errorMessages.characterLimitExceeded'
          )
          .optional()
          .or(
            z
              .string()
              .regex(
                /^\d*$/,
                'fieldSettingsConstants:errorMessages.minLengthInvalid'
              )
              .refine(
                (val) => !val || parseInt(val) <= 5000,
                'fieldSettingsConstants:errorMessages.characterLimitExceeded'
              )
              .optional()
          ),
        maxLength: z
          .number()
          .min(1, 'fieldSettingsConstants:errorMessages.maxLengthInvalid')
          .max(
            5000,
            'fieldSettingsConstants:errorMessages.characterLimitExceeded'
          )
          .optional()
          .or(
            z
              .string()
              .regex(
                /^\d*$/,
                'fieldSettingsConstants:errorMessages.maxLengthInvalid'
              )
              .refine(
                (val) => !val || parseInt(val) <= 5000,
                'fieldSettingsConstants:errorMessages.characterLimitExceeded'
              )
              .optional()
          ),
      })
      .optional()
      .refine(
        (validation) => {
          if (!validation) return true;
          const { minLength, maxLength } = validation;
          if (
            minLength !== undefined &&
            maxLength !== undefined &&
            minLength !== '' &&
            maxLength !== ''
          ) {
            const minNum =
              typeof minLength === 'string' ? parseInt(minLength) : minLength;
            const maxNum =
              typeof maxLength === 'string' ? parseInt(maxLength) : maxLength;
            return isNaN(minNum) || isNaN(maxNum) || minNum <= maxNum;
          }
          return true;
        },
        {
          message: 'fieldSettingsConstants:errorMessages.minGreaterThanMax',
          path: ['maxLength'],
        }
      ),
  })
  .refine(
    (data) => {
      // Check if default value meets minimum length requirement
      if (!data.defaultValue || !data.validation?.minLength) return true;
      const defaultLength = data.defaultValue.length;
      const minLength =
        typeof data.validation.minLength === 'string'
          ? parseInt(data.validation.minLength)
          : data.validation.minLength;
      return isNaN(minLength) || defaultLength >= minLength;
    },
    {
      message: 'fieldSettingsConstants:errorMessages.defaultValueTooShort',
      path: ['defaultValue'],
    }
  )
  .refine(
    (data) => {
      // Check if default value meets maximum length requirement
      if (!data.defaultValue || !data.validation?.maxLength) return true;
      const defaultLength = data.defaultValue.length;
      const maxLength =
        typeof data.validation.maxLength === 'string'
          ? parseInt(data.validation.maxLength)
          : data.validation.maxLength;
      return isNaN(maxLength) || defaultLength <= maxLength;
    },
    {
      message: 'fieldSettingsConstants:errorMessages.defaultValueTooLongForMax',
      path: ['defaultValue'],
    }
  );

export const textAreaFieldValidationSchema = baseFieldValidationSchema
  .extend({
    grading: gradingFormSchema.optional(),
    validation: z
      .object({
        required: z.boolean().default(false),
        minLength: z
          .number()
          .min(0, 'fieldSettingsConstants:errorMessages.minLengthInvalid')
          .max(
            5000,
            'fieldSettingsConstants:errorMessages.characterLimitExceeded'
          )
          .optional()
          .or(
            z
              .string()
              .regex(
                /^\d*$/,
                'fieldSettingsConstants:errorMessages.minLengthInvalid'
              )
              .refine(
                (val) => !val || parseInt(val) <= 5000,
                'fieldSettingsConstants:errorMessages.characterLimitExceeded'
              )
              .optional()
          ),
        maxLength: z
          .number()
          .min(1, 'fieldSettingsConstants:errorMessages.maxLengthInvalid')
          .max(
            5000,
            'fieldSettingsConstants:errorMessages.characterLimitExceeded'
          )
          .optional()
          .or(
            z
              .string()
              .regex(
                /^\d*$/,
                'fieldSettingsConstants:errorMessages.maxLengthInvalid'
              )
              .refine(
                (val) => !val || parseInt(val) <= 5000,
                'fieldSettingsConstants:errorMessages.characterLimitExceeded'
              )
              .optional()
          ),
      })
      .optional()
      .refine(
        (validation) => {
          if (!validation) return true;
          const { minLength, maxLength } = validation;
          if (
            minLength !== undefined &&
            maxLength !== undefined &&
            minLength !== '' &&
            maxLength !== ''
          ) {
            const minNum =
              typeof minLength === 'string' ? parseInt(minLength) : minLength;
            const maxNum =
              typeof maxLength === 'string' ? parseInt(maxLength) : maxLength;
            return isNaN(minNum) || isNaN(maxNum) || minNum <= maxNum;
          }
          return true;
        },
        {
          message: 'fieldSettingsConstants:errorMessages.minGreaterThanMax',
          path: ['maxLength'],
        }
      ),
  })
  .refine(
    (data) => {
      // Check if default value meets minimum length requirement
      if (!data.defaultValue || !data.validation?.minLength) return true;
      const defaultLength = data.defaultValue.length;
      const minLength =
        typeof data.validation.minLength === 'string'
          ? parseInt(data.validation.minLength)
          : data.validation.minLength;
      return isNaN(minLength) || defaultLength >= minLength;
    },
    {
      message: 'fieldSettingsConstants:errorMessages.defaultValueTooShort',
      path: ['defaultValue'],
    }
  )
  .refine(
    (data) => {
      // Check if default value meets maximum length requirement
      if (!data.defaultValue || !data.validation?.maxLength) return true;
      const defaultLength = data.defaultValue.length;
      const maxLength =
        typeof data.validation.maxLength === 'string'
          ? parseInt(data.validation.maxLength)
          : data.validation.maxLength;
      return isNaN(maxLength) || defaultLength <= maxLength;
    },
    {
      message: 'fieldSettingsConstants:errorMessages.defaultValueTooLongForMax',
      path: ['defaultValue'],
    }
  );

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const emailFieldValidationSchema = baseFieldValidationSchema
  .extend({
    placeholder: z
      .string()
      .max(100, 'fieldSettingsConstants:errorMessages.placeholderTooLong')
      .optional(),
    grading: gradingFormSchema.optional(),
  })
  .refine((data) => !data.defaultValue || EMAIL_PATTERN.test(data.defaultValue.trim()), {
    message: 'fieldSettingsConstants:errorMessages.invalidEmailDefault',
    path: ['defaultValue'],
  });

/** Most options one dropdown / radio / checkbox may list; keeps the canvas and the viewer usable. */
export const MAX_CHOICE_OPTIONS = 200;

const hasRealOption = (options: string[]) => options.some((option) => option.trim() !== '');

const choiceOptionsSchema = (minMessage: string, minCount: number) =>
  z
    .array(z.string().min(1, 'fieldSettingsConstants:errorMessages.optionEmpty'))
    .min(minCount, minMessage)
    .max(MAX_CHOICE_OPTIONS, 'fieldSettingsConstants:errorMessages.tooManyOptions')
    .refine(hasRealOption, minMessage)
    .refine(
      (options) =>
        new Set(options.filter((opt) => opt.trim())).size ===
        options.filter((opt) => opt.trim()).length,
      'fieldSettingsConstants:errorMessages.duplicateOptions'
    );

export const numberFieldValidationSchema = baseFieldValidationSchema
  .extend({
    grading: gradingFormSchema.optional(),
    min: z
      .number()
      .optional()
      .or(
        z
          .string()
          .regex(/^-?\d+(\.\d+)?$/, 'Minimum must be a valid number')
          .optional()
      ),
    max: z
      .number()
      .optional()
      .or(
        z
          .string()
          .regex(/^-?\d+(\.\d+)?$/, 'Maximum must be a valid number')
          .optional()
      ),
    defaultValue: z
      .string()
      .optional()
      .refine(
        (value) => !value || !isNaN(parseFloat(value)),
        'fieldSettingsConstants:errorMessages.invalidNumber'
      ),
  })
  .refine(
    (data) => {
      if (
        data.min !== undefined &&
        data.max !== undefined &&
        data.min !== '' &&
        data.max !== ''
      ) {
        const minNum =
          typeof data.min === 'string' ? parseFloat(data.min) : data.min;
        const maxNum =
          typeof data.max === 'string' ? parseFloat(data.max) : data.max;
        return isNaN(minNum) || isNaN(maxNum) || minNum <= maxNum;
      }
      return true;
    },
    {
      message: 'fieldSettingsConstants:errorMessages.minValueGreaterThanMax',
      path: ['max'],
    }
  )
  .refine(
    (data) => {
      if (data.defaultValue && data.min !== undefined && data.min !== '') {
        const defaultNum = parseFloat(data.defaultValue);
        const minNum =
          typeof data.min === 'string' ? parseFloat(data.min) : data.min;
        return isNaN(defaultNum) || isNaN(minNum) || defaultNum >= minNum;
      }
      return true;
    },
    {
      message: 'fieldSettingsConstants:errorMessages.defaultBelowMin',
      path: ['defaultValue'],
    }
  )
  .refine(
    (data) => {
      if (data.defaultValue && data.max !== undefined && data.max !== '') {
        const defaultNum = parseFloat(data.defaultValue);
        const maxNum =
          typeof data.max === 'string' ? parseFloat(data.max) : data.max;
        return isNaN(defaultNum) || isNaN(maxNum) || defaultNum <= maxNum;
      }
      return true;
    },
    {
      message: 'fieldSettingsConstants:errorMessages.defaultAboveMax',
      path: ['defaultValue'],
    }
  );

export const selectFieldValidationSchema = baseFieldValidationSchema
  .omit({ placeholder: true })
  .extend({
    grading: gradingFormSchema.optional(),
    options: choiceOptionsSchema('fieldSettingsConstants:errorMessages.minOptionsRequired', 1),
  });

export const radioFieldValidationSchema = baseFieldValidationSchema
  .omit({ placeholder: true })
  .extend({
    grading: gradingFormSchema.optional(),
    options: choiceOptionsSchema('fieldSettingsConstants:errorMessages.minRadioOptionsRequired', 2),
  });

export const checkboxFieldValidationSchema = baseFieldValidationSchema
  .extend({
    grading: gradingFormSchema.optional(),
    // Override defaultValue to accept string[] for checkbox fields
    defaultValue: z
      .array(z.string())
      .max(100, 'fieldSettingsConstants:errorMessages.characterLimitExceeded')
      .optional()
      .or(
        z
          .string()
          .max(1000, 'fieldSettingsConstants:errorMessages.defaultValueTooLong')
          .optional()
      ),
    options: choiceOptionsSchema('fieldSettingsConstants:errorMessages.minOptionsRequired', 1),
    validation: z
      .object({
        required: z.boolean().default(false),
        minSelections: z
          .number()
          .min(0, 'Minimum selections must be 0 or greater')
          .optional()
          .or(
            z
              .string()
              .regex(/^\d*$/, 'Minimum selections must be a valid number')
              .optional()
          ),
        maxSelections: z
          .number()
          .min(1, 'Maximum selections must be 1 or greater')
          .optional()
          .or(
            z
              .string()
              .regex(/^\d*$/, 'Maximum selections must be a valid number')
              .optional()
          ),
      })
      .optional()
      .refine(
        (validation) => {
          if (!validation) return true;
          const { minSelections, maxSelections } = validation;
          if (
            minSelections !== undefined &&
            maxSelections !== undefined &&
            minSelections !== '' &&
            maxSelections !== ''
          ) {
            const minNum =
              typeof minSelections === 'string'
                ? parseInt(minSelections)
                : minSelections;
            const maxNum =
              typeof maxSelections === 'string'
                ? parseInt(maxSelections)
                : maxSelections;
            return isNaN(minNum) || isNaN(maxNum) || minNum <= maxNum;
          }
          return true;
        },
        {
          message:
            'fieldSettingsConstants:errorMessages.minSelectionsGreaterThanMax',
          path: ['maxSelections'],
        }
      ),
  })
  .refine(
    (data) => {
      // Validate that default values exist in options
      if (data.defaultValue && data.options) {
        const defaultValues = Array.isArray(data.defaultValue)
          ? data.defaultValue
          : data.defaultValue
            ? data.defaultValue
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
            : [];

        const invalidDefaults = defaultValues.filter(
          (val) => !data.options.includes(val)
        );
        return invalidDefaults.length === 0;
      }
      return true;
    },
    {
      message: 'fieldSettingsConstants:errorMessages.defaultValuesInvalid',
      path: ['defaultValue'],
    }
  )
  .refine(
    (data) => {
      // Validate that selection limits don't exceed available options
      if (data.options && data.validation) {
        const optionsCount = data.options.length;
        const maxSelections = data.validation.maxSelections;
        if (maxSelections !== undefined && maxSelections !== '') {
          const maxNum =
            typeof maxSelections === 'string'
              ? parseInt(maxSelections)
              : maxSelections;
          return isNaN(maxNum) || maxNum <= optionsCount;
        }
      }
      return true;
    },
    {
      message:
        'fieldSettingsConstants:errorMessages.maxSelectionsExceedsOptions',
      path: ['validation', 'maxSelections'],
    }
  )
  .refine(
    (data) => {
      // A minimum above the option count can never be met, so nobody could submit
      if (data.options && data.validation) {
        const minSelections = data.validation.minSelections;
        if (minSelections !== undefined && minSelections !== '') {
          const minNum =
            typeof minSelections === 'string'
              ? parseInt(minSelections)
              : minSelections;
          return isNaN(minNum) || minNum <= data.options.length;
        }
      }
      return true;
    },
    {
      message:
        'fieldSettingsConstants:errorMessages.minSelectionsExceedsOptions',
      path: ['validation', 'minSelections'],
    }
  );

export const dateFieldValidationSchema = baseFieldValidationSchema
  .extend({
    grading: gradingFormSchema.optional(),
    minDate: z
      .string()
      .optional()
      .refine(
        (date) => !date || !isNaN(Date.parse(date)),
        'fieldSettingsConstants:errorMessages.invalidDate'
      ),
    maxDate: z
      .string()
      .optional()
      .refine(
        (date) => !date || !isNaN(Date.parse(date)),
        'fieldSettingsConstants:errorMessages.invalidDate'
      ),
    defaultValue: z
      .string()
      .optional()
      .refine(
        (date) => !date || !isNaN(Date.parse(date)),
        'fieldSettingsConstants:errorMessages.invalidDate'
      ),
  })
  .refine(
    (data) => {
      if (
        data.minDate &&
        data.maxDate &&
        data.minDate.trim() &&
        data.maxDate.trim()
      ) {
        return new Date(data.minDate) <= new Date(data.maxDate);
      }
      return true;
    },
    {
      message: 'fieldSettingsConstants:errorMessages.minDateAfterMax',
      path: ['maxDate'],
    }
  )
  .refine(
    (data) => {
      if (
        data.defaultValue &&
        data.minDate &&
        data.defaultValue.trim() &&
        data.minDate.trim()
      ) {
        return new Date(data.defaultValue) >= new Date(data.minDate);
      }
      return true;
    },
    {
      message: 'fieldSettingsConstants:errorMessages.defaultDateBelowMin',
      path: ['defaultValue'],
    }
  )
  .refine(
    (data) => {
      if (
        data.defaultValue &&
        data.maxDate &&
        data.defaultValue.trim() &&
        data.maxDate.trim()
      ) {
        return new Date(data.defaultValue) <= new Date(data.maxDate);
      }
      return true;
    },
    {
      message: 'fieldSettingsConstants:errorMessages.defaultDateAboveMax',
      path: ['defaultValue'],
    }
  );

export const fileUploadFieldValidationSchema = z.object({
  label: z
    .string()
    .min(1, 'fieldSettingsConstants:errorMessages.labelRequired')
    .max(200, 'fieldSettingsConstants:errorMessages.labelTooLong'),
  hint: z
    .string()
    .max(500, 'fieldSettingsConstants:errorMessages.hintTooLong')
    .optional(),
  prefix: z
    .string()
    .max(10, 'fieldSettingsConstants:errorMessages.prefixTooLong')
    .optional(),
  required: z.boolean().default(false),
  allowedMimeTypes: z.array(z.string()).optional(),
  maxFileSizeMb: z
    .number()
    .min(1, 'fieldSettingsConstants:errorMessages.minFileSizeInvalid')
    .max(25, 'fieldSettingsConstants:errorMessages.maxFileSizeExceeded')
    .optional(),
  maxFiles: z
    .number()
    .min(1, 'fieldSettingsConstants:errorMessages.minFilesInvalid')
    .max(10, 'fieldSettingsConstants:errorMessages.maxFilesExceeded')
    .optional(),
});

// Phone number field validation schema
// The stored/submitted value (defaultValue here, response value elsewhere) is a plain
// E.164 string (e.g. "+14155552671"); defaultCountry is only a UI hint for pre-selecting
// the country selector and is passed to isValidPhoneNumber so a defaultValue typed in
// national format (no leading "+") can still be validated against it.
export const phoneNumberFieldValidationSchema = baseFieldValidationSchema
  .extend({
    defaultCountry: z
      .string()
      .length(2, 'fieldSettingsConstants:errorMessages.invalidCountryCode')
      .optional(),
  })
  .refine(
    (data) => {
      if (!data.defaultValue) return true;
      return isValidPhoneNumber(data.defaultValue, data.defaultCountry as any);
    },
    {
      message: 'fieldSettingsConstants:errorMessages.invalidPhoneNumber',
      path: ['defaultValue'],
    }
  );

// Rating field validation schema. The style/min/max combination is sanitized by
// normalizeRatingConfig (stars always start at 1; a scale may start at 0 or 1).
export const ratingFieldValidationSchema = z.object({
  label: z
    .string()
    .min(1, 'fieldSettingsConstants:errorMessages.labelRequired')
    .max(200, 'fieldSettingsConstants:errorMessages.labelTooLong'),
  hint: z
    .string()
    .max(500, 'fieldSettingsConstants:errorMessages.hintTooLong')
    .optional(),
  prefix: z
    .string()
    .max(10, 'fieldSettingsConstants:errorMessages.prefixTooLong')
    .optional(),
  required: z.boolean().default(false),
  ratingStyle: z.enum(['stars', 'scale']).default('stars'),
  minValue: z.union([z.literal(0), z.literal(1)]).default(1),
  maxValue: z
    .number()
    .int('fieldSettingsConstants:errorMessages.invalidRatingMax')
    .min(
      RATING_MAX_VALUE_MIN,
      'fieldSettingsConstants:errorMessages.invalidRatingMax'
    )
    .max(
      RATING_MAX_VALUE_MAX,
      'fieldSettingsConstants:errorMessages.invalidRatingMax'
    )
    .default(5),
  lowLabel: z
    .string()
    .max(40, 'fieldSettingsConstants:errorMessages.ratingLabelTooLong')
    .optional(),
  highLabel: z
    .string()
    .max(40, 'fieldSettingsConstants:errorMessages.ratingLabelTooLong')
    .optional(),
});

// Hidden field validation schema. There is no `required`: the respondent never
// sees the field. A blank paramName means "fill it by the field id".
export const hiddenFieldValidationSchema = z.object({
  label: z
    .string()
    .min(1, 'fieldSettingsConstants:errorMessages.labelRequired')
    .max(200, 'fieldSettingsConstants:errorMessages.labelTooLong'),
  defaultValue: z
    .string()
    .max(HIDDEN_FIELD_MAX_LENGTH, 'fieldSettingsConstants:errorMessages.defaultValueTooLong')
    .optional(),
  paramName: z
    .string()
    .trim()
    .max(HIDDEN_FIELD_PARAM_MAX_LENGTH, 'fieldSettingsConstants:errorMessages.hiddenParamNameTooLong')
    .refine((name) => name === '' || HIDDEN_FIELD_PARAM_PATTERN.test(name), {
      message: 'fieldSettingsConstants:errorMessages.invalidHiddenParamName',
    })
    .refine((name) => !isReservedPrefillParam(name), {
      message: 'fieldSettingsConstants:errorMessages.reservedHiddenParamName',
    })
    .optional(),
});

// URL field: a default must already be a web address (the field stores it as typed, plus "https://")
export const urlFieldValidationSchema = baseFieldValidationSchema
  .extend({
    grading: gradingFormSchema.optional(),
  })
  .refine(
    (data) => {
      if (!data.defaultValue) return true;
      const normalized = normalizeUrlValue(data.defaultValue);
      return normalized !== null && normalized.length <= URL_FIELD_MAX_LENGTH;
    },
    {
      message: 'fieldSettingsConstants:errorMessages.invalidUrl',
      path: ['defaultValue'],
    }
  );

const optionalTimeSchema = z
  .string()
  .refine((value) => value === '' || TIME_VALUE_PATTERN.test(value), {
    message: 'fieldSettingsConstants:errorMessages.invalidTime',
  })
  .optional();

// Time field: min/max are "HH:mm"; a min after the max is allowed and wraps midnight
export const timeFieldValidationSchema = baseFieldValidationSchema
  .extend({
    minTime: optionalTimeSchema,
    maxTime: optionalTimeSchema,
    timeFormat: z.enum(['12h', '24h']).default('12h'),
  })
  .refine((data) => !data.defaultValue || TIME_VALUE_PATTERN.test(data.defaultValue), {
    message: 'fieldSettingsConstants:errorMessages.invalidTime',
    path: ['defaultValue'],
  })
  // A default outside the field's own window would be prefilled but could never be submitted
  .refine(
    (data) =>
      !data.defaultValue ||
      !TIME_VALUE_PATTERN.test(data.defaultValue) ||
      isTimeInRange(data.defaultValue, normalizeTimeConfig(data)),
    {
      message: 'fieldSettingsConstants:errorMessages.defaultTimeOutOfRange',
      path: ['defaultValue'],
    }
  );

const yesNoLabelSchema = z
  .string()
  .max(YES_NO_LABEL_MAX_LENGTH, 'fieldSettingsConstants:errorMessages.yesNoLabelTooLong')
  .optional();

// Yes/No field: the two labels are display only; the stored answer is 'yes' or 'no'
export const yesNoFieldValidationSchema = baseFieldValidationSchema
  .extend({
    grading: gradingFormSchema.optional(),
    yesLabel: yesNoLabelSchema,
    noLabel: yesNoLabelSchema,
  })
  .refine((data) => !data.defaultValue || data.defaultValue === 'yes' || data.defaultValue === 'no', {
    message: 'fieldSettingsConstants:errorMessages.invalidYesNoDefault',
    path: ['defaultValue'],
  });

const sliderLabelSchema = z
  .string()
  .max(SLIDER_LABEL_MAX_LENGTH, 'fieldSettingsConstants:errorMessages.sliderLabelTooLong')
  .optional();

const sliderBoundSchema = (message: string) =>
  z
    .number(message)
    .finite(message)
    .min(-SLIDER_BOUND_LIMIT, message)
    .max(SLIDER_BOUND_LIMIT, message);

// Slider field: a numeric range. The default (a string, like every default) must be an allowed position
export const sliderFieldValidationSchema = baseFieldValidationSchema
  .omit({ placeholder: true })
  .extend({
    grading: gradingFormSchema.optional(),
    minValue: sliderBoundSchema('fieldSettingsConstants:errorMessages.invalidSliderBound'),
    maxValue: sliderBoundSchema('fieldSettingsConstants:errorMessages.invalidSliderBound'),
    step: z
      .number('fieldSettingsConstants:errorMessages.invalidSliderStep')
      .finite('fieldSettingsConstants:errorMessages.invalidSliderStep')
      .gt(0, 'fieldSettingsConstants:errorMessages.invalidSliderStep'),
    lowLabel: sliderLabelSchema,
    highLabel: sliderLabelSchema,
    showValue: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.maxValue <= data.minValue) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'fieldSettingsConstants:errorMessages.sliderMaxBelowMin',
        path: ['maxValue'],
      });
      return;
    }
    const range = data.maxValue - data.minValue;
    if (data.step > range || range / data.step > SLIDER_MAX_STEPS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'fieldSettingsConstants:errorMessages.invalidSliderStep',
        path: ['step'],
      });
      return;
    }
    if (data.defaultValue) {
      const value = Number(data.defaultValue);
      if (!isSliderValueValid(value, data)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'fieldSettingsConstants:errorMessages.invalidSliderDefault',
          path: ['defaultValue'],
        });
      }
    }
  });

// Image choice field: 2..12 uniquely labelled options, each with an optional image address.
// `optionImages` runs parallel to `options`, so the two must have the same length.
export const imageChoiceFieldValidationSchema = baseFieldValidationSchema
  .omit({ placeholder: true, defaultValue: true })
  .extend({
    grading: gradingFormSchema.optional(),
    multiple: z.boolean().default(false),
    options: z
      .array(
        z
          .string()
          .trim()
          .min(1, 'fieldSettingsConstants:errorMessages.optionEmpty')
          .max(IMAGE_CHOICE_LABEL_MAX_LENGTH, 'fieldSettingsConstants:errorMessages.imageChoiceLabelTooLong')
      )
      .min(IMAGE_CHOICE_MIN_OPTIONS, 'fieldSettingsConstants:errorMessages.minImageChoiceOptions')
      .max(IMAGE_CHOICE_MAX_OPTIONS, 'fieldSettingsConstants:errorMessages.maxImageChoiceOptions')
      .refine(
        (options) => new Set(options).size === options.length,
        'fieldSettingsConstants:errorMessages.duplicateOptions'
      ),
    optionImages: z
      .array(
        z
          .string()
          .refine(
            (url) => url === '' || normalizeOptionImageUrl(url) !== '',
            'fieldSettingsConstants:errorMessages.invalidImageUrl'
          )
      )
      .default([]),
  })
  .refine((data) => data.optionImages.length === 0 || data.optionImages.length === data.options.length, {
    message: 'fieldSettingsConstants:errorMessages.invalidImageUrl',
    path: ['optionImages'],
  })
  // A single-pick field can only be answered with one option, so a 'set' key of several
  // (scored 'all') could never be matched
  .refine((data) => data.multiple || (data.grading?.acceptedAnswers?.length ?? 0) <= 1, {
    message: 'fieldSettingsConstants:errorMessages.singlePickKeyTooLong',
    path: ['grading', 'acceptedAnswers'],
  });

// Signature field: no default value or placeholder (a signature can't be pre-filled); the typed-name option is a toggle
export const signatureFieldValidationSchema = z.object({
  label: z
    .string()
    .min(1, 'fieldSettingsConstants:errorMessages.labelRequired')
    .max(200, 'fieldSettingsConstants:errorMessages.labelTooLong'),
  hint: z
    .string()
    .max(500, 'fieldSettingsConstants:errorMessages.hintTooLong')
    .optional(),
  prefix: z
    .string()
    .max(10, 'fieldSettingsConstants:errorMessages.prefixTooLong')
    .optional(),
  required: z.boolean().default(false),
  allowTyped: z.boolean().default(true),
});

const matrixItemSchema = (maxCount: number, minCount: number, tooFew: string, tooMany: string) =>
  z
    .array(
      z.object({
        id: z.string().regex(MATRIX_ID_PATTERN),
        label: z
          .string()
          .trim()
          .min(1, 'fieldSettingsConstants:errorMessages.matrixLabelRequired')
          .max(MATRIX_LABEL_MAX_LENGTH, 'fieldSettingsConstants:errorMessages.matrixLabelTooLong'),
      })
    )
    .min(minCount, tooFew)
    .max(maxCount, tooMany)
    .refine(
      (items) => new Set(items.map((item) => item.label.trim().toLowerCase())).size === items.length,
      { message: 'fieldSettingsConstants:errorMessages.matrixLabelsDuplicate' }
    );

// Matrix field: rows and columns are { id, label } items; duplicate labels are rejected so the grid stays unambiguous
export const matrixFieldValidationSchema = z.object({
  label: z
    .string()
    .min(1, 'fieldSettingsConstants:errorMessages.labelRequired')
    .max(200, 'fieldSettingsConstants:errorMessages.labelTooLong'),
  hint: z
    .string()
    .max(500, 'fieldSettingsConstants:errorMessages.hintTooLong')
    .optional(),
  prefix: z
    .string()
    .max(10, 'fieldSettingsConstants:errorMessages.prefixTooLong')
    .optional(),
  required: z.boolean().default(false),
  requireAllRows: z.boolean().default(true),
  rows: matrixItemSchema(
    MATRIX_MAX_ROWS,
    MATRIX_MIN_ROWS,
    'fieldSettingsConstants:errorMessages.matrixRowsMin',
    'fieldSettingsConstants:errorMessages.matrixRowsMax'
  ),
  columns: matrixItemSchema(
    MATRIX_MAX_COLUMNS,
    MATRIX_MIN_COLUMNS,
    'fieldSettingsConstants:errorMessages.matrixColumnsMin',
    'fieldSettingsConstants:errorMessages.matrixColumnsMax'
  ),
});

// Address field: which sub-parts are shown and which of those must be filled in. The answer is an
// object, so there is no text default; the country can be pre-filled with defaultCountry.
export const addressFieldValidationSchema = baseFieldValidationSchema
  .omit({ placeholder: true, defaultValue: true })
  .extend({
    shownParts: z
      .array(z.enum(ADDRESS_PARTS))
      .min(1, 'fieldSettingsConstants:errorMessages.addressNoParts'),
    requiredParts: z.array(z.enum(ADDRESS_PARTS)),
    defaultCountry: z
      .string()
      .max(ADDRESS_DEFAULT_COUNTRY_MAX_LENGTH, 'fieldSettingsConstants:errorMessages.defaultCountryTooLong')
      .optional(),
  })
  .refine((data) => data.requiredParts.every((part) => data.shownParts.includes(part)), {
    message: 'fieldSettingsConstants:errorMessages.addressRequiredPartHidden',
    path: ['requiredParts'],
  });

// Ranking field: the options to put in order (no default answer, no placeholder)
export const rankingFieldValidationSchema = baseFieldValidationSchema
  .omit({ placeholder: true, defaultValue: true })
  .extend({
    options: z
      .array(z.string().min(1, 'fieldSettingsConstants:errorMessages.optionEmpty'))
      .min(RANKING_MIN_OPTIONS, 'fieldSettingsConstants:errorMessages.minRankingOptionsRequired')
      .max(RANKING_MAX_OPTIONS, 'fieldSettingsConstants:errorMessages.maxRankingOptionsExceeded')
      .refine(
        (options) =>
          new Set(options.filter((opt) => opt.trim())).size === options.filter((opt) => opt.trim()).length,
        'fieldSettingsConstants:errorMessages.duplicateOptions'
      ),
  });

// Rich text field validation schema
export const richTextFieldValidationSchema = z.object({
  content: z
    .string()
    .max(50000, 'fieldSettingsConstants:errorMessages.characterLimitExceeded')
    .default(''),
});

// Grid (layout) field: no answer to validate, only its column widths (same rules as sanitizeGridColumnWidths)
export const gridFieldValidationSchema = z.object({
  columnWidths: z
    .array(z.number().int().min(MIN_GRID_COLUMN_PERCENT))
    .min(1)
    .max(MAX_GRID_COLUMNS)
    .refine((widths) => widths.reduce((sum, width) => sum + width, 0) === 100, {
      message: 'Column widths must add up to 100',
    })
    .default([50, 50]),
});

// Factory function to get validation schema by field type
export function getFieldValidationSchema(fieldType: FieldType) {
  switch (fieldType) {
    case FieldType.TEXT_INPUT_FIELD:
      return textInputFieldValidationSchema;
    case FieldType.TEXT_AREA_FIELD:
      return textAreaFieldValidationSchema;
    case FieldType.EMAIL_FIELD:
      return emailFieldValidationSchema;
    case FieldType.NUMBER_FIELD:
      return numberFieldValidationSchema;
    case FieldType.SELECT_FIELD:
      return selectFieldValidationSchema;
    case FieldType.RADIO_FIELD:
      return radioFieldValidationSchema;
    case FieldType.CHECKBOX_FIELD:
      return checkboxFieldValidationSchema;
    case FieldType.DATE_FIELD:
      return dateFieldValidationSchema;
    case FieldType.FILE_UPLOAD_FIELD:
      return fileUploadFieldValidationSchema;
    case FieldType.PHONE_NUMBER_FIELD:
      return phoneNumberFieldValidationSchema;
    case FieldType.RATING_FIELD:
      return ratingFieldValidationSchema;
    case FieldType.HIDDEN_FIELD:
      return hiddenFieldValidationSchema;
    case FieldType.URL_FIELD:
      return urlFieldValidationSchema;
    case FieldType.TIME_FIELD:
      return timeFieldValidationSchema;
    case FieldType.YES_NO_FIELD:
      return yesNoFieldValidationSchema;
    case FieldType.SLIDER_FIELD:
      return sliderFieldValidationSchema;
    case FieldType.IMAGE_CHOICE_FIELD:
      return imageChoiceFieldValidationSchema;
    case FieldType.SIGNATURE_FIELD:
      return signatureFieldValidationSchema;
    case FieldType.MATRIX_FIELD:
      return matrixFieldValidationSchema;
    case FieldType.ADDRESS_FIELD:
      return addressFieldValidationSchema;
    case FieldType.RANKING_FIELD:
      return rankingFieldValidationSchema;
    case FieldType.RICH_TEXT_FIELD:
      return richTextFieldValidationSchema;
    case FieldType.GRID_FIELD:
      return gridFieldValidationSchema;
    default:
      return baseFieldValidationSchema;
  }
}

// Type inference for form data
export type BaseFieldFormData = z.infer<typeof baseFieldValidationSchema>;
export type TextInputFieldFormData = z.infer<
  typeof textInputFieldValidationSchema
>;
export type TextAreaFieldFormData = z.infer<
  typeof textAreaFieldValidationSchema
>;
export type EmailFieldFormData = z.infer<typeof emailFieldValidationSchema>;
export type NumberFieldFormData = z.infer<typeof numberFieldValidationSchema>;
export type SelectFieldFormData = z.infer<typeof selectFieldValidationSchema>;
export type RadioFieldFormData = z.infer<typeof radioFieldValidationSchema>;
export type CheckboxFieldFormData = z.infer<
  typeof checkboxFieldValidationSchema
>;
export type DateFieldFormData = z.infer<typeof dateFieldValidationSchema>;
export type FileUploadFieldFormData = z.infer<
  typeof fileUploadFieldValidationSchema
>;
export type PhoneNumberFieldFormData = z.infer<
  typeof phoneNumberFieldValidationSchema
>;
export type RatingFieldFormData = z.infer<typeof ratingFieldValidationSchema>;
export type HiddenFieldFormData = z.infer<typeof hiddenFieldValidationSchema>;
export type UrlFieldFormData = z.infer<typeof urlFieldValidationSchema>;
export type TimeFieldFormData = z.infer<typeof timeFieldValidationSchema>;
export type YesNoFieldFormData = z.infer<typeof yesNoFieldValidationSchema>;
export type SliderFieldFormData = z.infer<typeof sliderFieldValidationSchema>;
export type ImageChoiceFieldFormData = z.infer<typeof imageChoiceFieldValidationSchema>;
export type SignatureFieldFormData = z.infer<typeof signatureFieldValidationSchema>;
export type MatrixFieldFormData = z.infer<typeof matrixFieldValidationSchema>;
export type AddressFieldFormData = z.infer<typeof addressFieldValidationSchema>;
export type RankingFieldFormData = z.infer<typeof rankingFieldValidationSchema>;
export type RichTextFieldFormData = z.infer<
  typeof richTextFieldValidationSchema
>;
export type GridFieldFormData = z.infer<typeof gridFieldValidationSchema>;

// Union type for all field form data
export type FieldFormData =
  | TextInputFieldFormData
  | TextAreaFieldFormData
  | EmailFieldFormData
  | NumberFieldFormData
  | SelectFieldFormData
  | RadioFieldFormData
  | CheckboxFieldFormData
  | DateFieldFormData
  | PhoneNumberFieldFormData
  | RatingFieldFormData
  | HiddenFieldFormData
  | UrlFieldFormData
  | TimeFieldFormData
  | YesNoFieldFormData
  | SliderFieldFormData
  | ImageChoiceFieldFormData
  | SignatureFieldFormData
  | MatrixFieldFormData
  | AddressFieldFormData
  | RankingFieldFormData
  | FileUploadFieldFormData
  | RichTextFieldFormData
  | GridFieldFormData;

const designTokenHexSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Invalid hex color format');

const FORM_FONT_IDS = [
  'inter',
  'roboto',
  'poppins',
  'lora',
  'playfair',
  'merriweather',
  'space-grotesk',
  'dm-sans',
  'noto-sans-tamil',
  'mukta-malar',
  'system',
] as const;

const designTokenFontSchema = z.enum(FORM_FONT_IDS);
const designTokenRadiusSchema = z.enum(['none', 'sm', 'md', 'lg', 'pill']);
const designTokenInputStyleSchema = z.enum(['outlined', 'filled', 'underline']);
const designTokenButtonStyleSchema = z.enum(['solid', 'outline', 'soft']);
// cuid / uuid style ids only
const designTokenKitIdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
// Brand images live only in the public org-logo folder, never an arbitrary URL
const designTokenLogoKeySchema = z
  .string()
  .max(300)
  .regex(/^files\/organization-logo\/[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+\.(png|jpe?g|webp|gif)$/i);

// Form design tokens validation schema (all token keys optional)
export const formDesignTokensSchema = z.object({
  version: z.literal(1),
  primaryColor: designTokenHexSchema.optional(),
  surfaceColor: designTokenHexSchema.optional(),
  headingFont: designTokenFontSchema.optional(),
  bodyFont: designTokenFontSchema.optional(),
  radius: designTokenRadiusSchema.optional(),
  inputStyle: designTokenInputStyleSchema.optional(),
  buttonStyle: designTokenButtonStyleSchema.optional(),
  kitId: designTokenKitIdSchema.optional(),
  logoKey: designTokenLogoKeySchema.optional(),
  logoDarkKey: designTokenLogoKeySchema.optional(),
  markKey: designTokenLogoKeySchema.optional(),
});

const DESIGN_TOKEN_KEY_SCHEMAS = {
  primaryColor: designTokenHexSchema,
  surfaceColor: designTokenHexSchema,
  headingFont: designTokenFontSchema,
  bodyFont: designTokenFontSchema,
  radius: designTokenRadiusSchema,
  inputStyle: designTokenInputStyleSchema,
  buttonStyle: designTokenButtonStyleSchema,
  kitId: designTokenKitIdSchema,
  logoKey: designTokenLogoKeySchema,
  logoDarkKey: designTokenLogoKeySchema,
  markKey: designTokenLogoKeySchema,
} as const;

/**
 * Validates untrusted design tokens (Y.js / DB / client input). Never throws:
 * invalid keys are dropped individually, and `undefined` is returned when
 * nothing valid remains (so the form keeps its legacy look).
 */
export function sanitizeDesignTokens(input: unknown): FormDesignTokens | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return undefined;
  }
  const raw = input as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(DESIGN_TOKEN_KEY_SCHEMAS)) {
    const parsed = schema.safeParse(raw[key]);
    if (parsed.success) {
      result[key] = parsed.data;
    }
  }
  if (Object.keys(result).length === 0) {
    return undefined;
  }
  return { version: 1, ...result } as FormDesignTokens;
}

const CARD_OPTION_KEY_SCHEMAS = {
  autoAdvance: z.boolean(),
  showQuestionNumbers: z.boolean(),
  progressStyle: z.enum(['bar', 'fraction', 'none']),
  showQuestionList: z.boolean(),
  presentation: z.enum(['card', 'fullscreen']),
} as const;

export const cardOptionsSchema = z.object(CARD_OPTION_KEY_SCHEMAS).partial();

/**
 * Validates untrusted card options (Y.js / DB / client / AI input). Never
 * throws: unknown keys and wrong types are dropped individually, and
 * `undefined` is returned when nothing valid remains.
 */
export function sanitizeCardOptions(input: unknown): CardOptions | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return undefined;
  }
  const raw = input as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(CARD_OPTION_KEY_SCHEMAS)) {
    const parsed = schema.safeParse(raw[key]);
    if (parsed.success) {
      result[key] = parsed.data;
    }
  }
  return Object.keys(result).length === 0 ? undefined : (result as CardOptions);
}

/**
 * Resolve a layout's card options with defaults filled in. Untrusted input is
 * run through `sanitizeCardOptions`, so garbage never changes behaviour.
 */
export function resolveCardOptions(
  layout: { cards?: unknown } | null | undefined
): ResolvedCardOptions {
  const options = sanitizeCardOptions(layout?.cards);
  return {
    autoAdvance: options?.autoAdvance ?? true,
    showQuestionNumbers: options?.showQuestionNumbers ?? true,
    progressStyle: options?.progressStyle ?? 'bar',
    showQuestionList: options?.showQuestionList ?? false,
    // Card forms are always full screen. A stored `presentation` is accepted but ignored.
    presentation: 'fullscreen',
  };
}

// Form layout validation schema
export const formLayoutValidationSchema = z
  .object({
    theme: z.enum(['light', 'dark', 'auto']),
    textColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Invalid hex color format'),
    spacing: z.enum(['compact', 'normal', 'spacious']),
    code: z.string().regex(/^L[1-9]$/, 'Invalid layout code'),
    content: z.string().max(10000, 'Content is too long'),
    // No .default() here: this file has a circular import with index.ts
    // (index.ts does `export * from './validation.js'`, and this file imports
    // from index.ts) — eagerly reading an index.ts `const` value at this
    // module's top level hits it while still in the TDZ mid-cycle and crashes
    // (`Cannot access 'X' before initialization`) the moment anything imports
    // @dculus/types, which is effectively everywhere. Validate emptiness at
    // the call site instead, once this schema actually gets a caller.
    thankYouContent: z.string().max(10000, 'Thank-you content is too long'),
    customBackGroundColor: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/, 'Invalid hex color format'),
    customCTAButtonName: z.string().max(50, 'Button name is too long').optional(),
    backgroundImageKey: z.string().max(200, 'Background image key is too long'),
    backgroundVideoKey: z
      .string()
      .max(200, 'Background video key is too long')
      .optional(),
    backgroundDominantColor: z
      .string()
      .refine(
        (v) => v === '' || /^#[0-9A-Fa-f]{6}$/.test(v),
        'Invalid hex color format'
      )
      .optional(),
    pageMode: z.enum(['multipage', 'cards']),
    tokens: formDesignTokensSchema.optional(),
    cards: cardOptionsSchema.optional(),
  })
  // Only one background source is ever active at a time — the builder UI clears the
  // other key when applying an image or video (see LayoutSidebar.tsx), so both being
  // set at once signals a bug upstream rather than a state this schema should accept.
  .refine(
    (layout) => !(layout.backgroundImageKey && layout.backgroundVideoKey),
    { message: 'backgroundImageKey and backgroundVideoKey are mutually exclusive', path: ['backgroundVideoKey'] }
  );

export type FormLayoutFormData = z.infer<typeof formLayoutValidationSchema>;
