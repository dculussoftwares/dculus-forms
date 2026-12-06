/**
 * Field analytics configuration shared by the service orchestrator and the GraphQL resolver:
 * which field types have analytics, and how a schema field's settings are extracted for a processor.
 */

import { FieldType, normalizeImageChoiceOptions } from '@dculus/types';
import type {
  FileUploadFieldConfig,
  MatrixFieldConfig,
  RatingFieldConfig,
  YesNoFieldConfig,
} from './types.js';

/** The single allow-list of field types that have analytics (resolver and orchestrator both derive from it). */
export const ANALYTICS_SUPPORTED_FIELD_TYPES: ReadonlySet<string> = new Set<string>([
  FieldType.TEXT_INPUT_FIELD,
  FieldType.TEXT_AREA_FIELD,
  FieldType.NUMBER_FIELD,
  FieldType.RATING_FIELD,
  FieldType.SELECT_FIELD,
  FieldType.RADIO_FIELD,
  FieldType.CHECKBOX_FIELD,
  FieldType.DATE_FIELD,
  FieldType.EMAIL_FIELD,
  FieldType.PHONE_NUMBER_FIELD,
  FieldType.URL_FIELD,
  FieldType.TIME_FIELD,
  FieldType.YES_NO_FIELD,
  FieldType.SLIDER_FIELD,
  FieldType.IMAGE_CHOICE_FIELD,
  FieldType.SIGNATURE_FIELD,
  FieldType.MATRIX_FIELD,
  FieldType.ADDRESS_FIELD,
  FieldType.RANKING_FIELD,
  FieldType.HIDDEN_FIELD,
  FieldType.FILE_UPLOAD_FIELD,
]);

export const isAnalyticsSupportedFieldType = (type: unknown): type is FieldType =>
  typeof type === 'string' && ANALYTICS_SUPPORTED_FIELD_TYPES.has(type);

/** Extra, optional inputs for getFieldAnalytics (additive; omit everything for the old behaviour). */
export interface FieldAnalyticsExtras {
  /** Already-loaded form responses, so a many-field page does one load instead of one per field. */
  responses?: Array<{ responseId: string; data: Record<string, any>; submittedAt: Date }>;
  /** Slider min / max / step (normalised by the processor). */
  sliderConfig?: { minValue?: unknown; maxValue?: unknown; step?: unknown };
  /** Address settings; only shown parts are used for grouping. */
  addressConfig?: { shownParts?: unknown };
  /** Configured choice options (select, radio, checkbox, image choice, ranking). */
  options?: string[];
}

export interface FieldAnalyticsConfig {
  fileUploadConfig?: FileUploadFieldConfig;
  ratingConfig?: RatingFieldConfig;
  yesNoConfig?: YesNoFieldConfig;
  matrixConfig?: MatrixFieldConfig;
  extras?: FieldAnalyticsExtras;
}

const stringOptions = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/** Reads a schema field's analytics-relevant settings. The one place this extraction lives. */
export const extractFieldAnalyticsConfig = (field: any): FieldAnalyticsConfig => {
  switch (field?.type) {
    case FieldType.FILE_UPLOAD_FIELD:
      return {
        fileUploadConfig: {
          maxFileSizeMb: field.maxFileSizeMb,
          maxFiles: field.maxFiles,
          allowedMimeTypes: field.allowedMimeTypes,
        },
      };
    case FieldType.RATING_FIELD:
      return {
        ratingConfig: { ratingStyle: field.ratingStyle, minValue: field.minValue, maxValue: field.maxValue },
      };
    case FieldType.YES_NO_FIELD:
      return { yesNoConfig: { yesLabel: field.yesLabel, noLabel: field.noLabel } };
    case FieldType.MATRIX_FIELD:
      return { matrixConfig: { rows: field.rows, columns: field.columns } };
    case FieldType.SLIDER_FIELD:
      return {
        extras: {
          sliderConfig: { minValue: field.minValue, maxValue: field.maxValue, step: field.step },
        },
      };
    case FieldType.ADDRESS_FIELD:
      return { extras: { addressConfig: { shownParts: field.shownParts } } };
    case FieldType.IMAGE_CHOICE_FIELD: {
      const { options } = normalizeImageChoiceOptions(field.options, field.optionImages);
      return options.length > 0 ? { extras: { options } } : {};
    }
    case FieldType.SELECT_FIELD:
    case FieldType.RADIO_FIELD:
    case FieldType.CHECKBOX_FIELD:
    case FieldType.RANKING_FIELD: {
      const options = stringOptions(field.options);
      return options.length > 0 ? { extras: { options } } : {};
    }
    default:
      return {};
  }
};

export type AnalyticsConfigArgs = [
  FileUploadFieldConfig?,
  RatingFieldConfig?,
  YesNoFieldConfig?,
  MatrixFieldConfig?,
  FieldAnalyticsExtras?,
];

/** The trailing positional arguments of getFieldAnalytics, with trailing undefineds dropped. */
export const analyticsConfigArgs = (config: FieldAnalyticsConfig, extras?: FieldAnalyticsExtras): AnalyticsConfigArgs => {
  const merged = config.extras || extras ? { ...config.extras, ...extras } : undefined;
  const args: AnalyticsConfigArgs = [
    config.fileUploadConfig,
    config.ratingConfig,
    config.yesNoConfig,
    config.matrixConfig,
    merged,
  ];
  while (args.length > 0 && args[args.length - 1] === undefined) args.pop();
  return args;
};

