/**
 * Field Analytics Service - Main Orchestrator
 *
 * Coordinates all field analytics processors and provides the main API
 * for retrieving field analytics.
 */

import { FieldType, isLayoutField } from '@dculus/types';
import { formRepository } from '../../repositories/index.js';
import { getFormSchemaFromHocuspocus } from '../hocuspocus.js';

// Import types
import {
  FieldAnalytics,
  FileUploadFieldConfig,
  MatrixFieldConfig,
  RatingFieldConfig,
  YesNoFieldConfig,
} from './types.js';

// Import base utilities
import { getFormResponses, extractFieldValues } from './base.js';

// Import field processors
import { processTextFieldAnalytics } from './textFieldAnalytics.js';
import { processNumberFieldAnalytics } from './numberFieldAnalytics.js';
import { processRatingFieldAnalytics } from './ratingFieldAnalytics.js';
import { processSelectionFieldAnalytics } from './selectionFieldAnalytics.js';
import { processCheckboxFieldAnalytics } from './checkboxFieldAnalytics.js';
import { processDateFieldAnalytics } from './dateFieldAnalytics.js';
import { processEmailFieldAnalytics } from './emailFieldAnalytics.js';
import { processFileUploadFieldAnalytics } from './fileUploadFieldAnalytics.js';
import { processTimeFieldAnalytics } from './timeFieldAnalytics.js';
import { processYesNoFieldAnalytics } from './yesNoFieldAnalytics.js';
import { processMatrixFieldAnalytics } from './matrixFieldAnalytics.js';
import { processSignatureFieldAnalytics } from './signatureFieldAnalytics.js';
import { processAddressFieldAnalytics } from './addressFieldAnalytics.js';
import { processRankingFieldAnalytics } from './rankingFieldAnalytics.js';
import {
  isResponseFileKeyForForm,
  loadFileRecords,
} from '../responseFiles/responseFileCatalog.js';

/**
 * Main function to get field analytics for any field type
 */
export const getFieldAnalytics = async (
  formId: string,
  fieldId: string,
  fieldType: FieldType,
  fieldLabel: string,
  fileUploadConfig?: FileUploadFieldConfig,
  ratingConfig?: RatingFieldConfig,
  yesNoConfig?: YesNoFieldConfig,
  matrixConfig?: MatrixFieldConfig
): Promise<FieldAnalytics> => {
  // Get all form responses
  const responses = await getFormResponses(formId);
  const totalFormResponses = responses.length;

  // Extract field values
  const fieldResponses = extractFieldValues(responses, fieldId);

  let result: FieldAnalytics;

  // Process based on field type
  switch (fieldType) {
    // Phone numbers are stored as plain E.164 strings — reuse the text
    // analytics processor (response count, recent values, etc.) rather than
    // adding a bespoke by-country analytics shape. Hidden fields (campaign tags,
    // referrers) are plain strings too.
    case FieldType.TEXT_INPUT_FIELD:
    case FieldType.TEXT_AREA_FIELD:
    case FieldType.PHONE_NUMBER_FIELD:
    case FieldType.URL_FIELD:
    case FieldType.HIDDEN_FIELD:
      result = {
        ...processTextFieldAnalytics(
          fieldResponses,
          fieldId,
          fieldLabel,
          totalFormResponses
        ),
        fieldType,
      } as FieldAnalytics;
      break;

    // A slider answer is a plain number: same statistics as a number field, labelled as a slider
    case FieldType.NUMBER_FIELD:
    case FieldType.SLIDER_FIELD:
      result = {
        ...processNumberFieldAnalytics(
          fieldResponses,
          fieldId,
          fieldLabel,
          totalFormResponses
        ),
        fieldType,
      } as FieldAnalytics;
      break;

    case FieldType.RATING_FIELD:
      result = processRatingFieldAnalytics(
        fieldResponses,
        fieldId,
        fieldLabel,
        totalFormResponses,
        ratingConfig
      ) as FieldAnalytics;
      break;

    case FieldType.SELECT_FIELD:
    case FieldType.RADIO_FIELD:
      result = {
        ...processSelectionFieldAnalytics(
          fieldResponses,
          fieldId,
          fieldLabel,
          totalFormResponses
        ),
        fieldType,
      } as FieldAnalytics;
      break;

    // Time answers are bucketed by hour and reported in the selection shape;
    // Yes/No answers are counted like a two-option choice.
    case FieldType.TIME_FIELD:
      result = processTimeFieldAnalytics(
        fieldResponses,
        fieldId,
        fieldLabel,
        totalFormResponses
      ) as FieldAnalytics;
      break;

    case FieldType.YES_NO_FIELD:
      result = processYesNoFieldAnalytics(
        fieldResponses,
        fieldId,
        fieldLabel,
        totalFormResponses,
        yesNoConfig
      ) as FieldAnalytics;
      break;

    // An address is counted by its most useful place part (selection shape); a ranking reports
    // each option's average rank.
    case FieldType.ADDRESS_FIELD:
      result = processAddressFieldAnalytics(
        fieldResponses,
        fieldId,
        fieldLabel,
        totalFormResponses
      ) as FieldAnalytics;
      break;

    case FieldType.RANKING_FIELD:
      result = processRankingFieldAnalytics(
        fieldResponses,
        fieldId,
        fieldLabel,
        totalFormResponses
      ) as FieldAnalytics;
      break;

    // Image choice stores option labels as an array, exactly like a checkbox
    case FieldType.SIGNATURE_FIELD:
      result = processSignatureFieldAnalytics(
        fieldResponses,
        fieldId,
        fieldLabel,
        totalFormResponses
      ) as FieldAnalytics;
      break;

    case FieldType.MATRIX_FIELD:
      result = processMatrixFieldAnalytics(
        fieldResponses,
        fieldId,
        fieldLabel,
        totalFormResponses,
        matrixConfig
      ) as FieldAnalytics;
      break;

    case FieldType.CHECKBOX_FIELD:
    case FieldType.IMAGE_CHOICE_FIELD:
      result = {
        ...processCheckboxFieldAnalytics(
          fieldResponses,
          fieldId,
          fieldLabel,
          totalFormResponses
        ),
        fieldType,
      } as FieldAnalytics;
      break;

    case FieldType.DATE_FIELD:
      result = processDateFieldAnalytics(
        fieldResponses,
        fieldId,
        fieldLabel,
        totalFormResponses
      ) as FieldAnalytics;
      break;

    case FieldType.EMAIL_FIELD:
      result = processEmailFieldAnalytics(
        fieldResponses,
        fieldId,
        fieldLabel,
        totalFormResponses
      ) as FieldAnalytics;
      break;

    case FieldType.FILE_UPLOAD_FIELD: {
      // Same rule as the Files view: keys outside this form's own prefix are ignored.
      const formFileResponses = fieldResponses.map((r) => ({
        ...r,
        value: Array.isArray(r.value)
          ? r.value.filter((key: unknown) => isResponseFileKeyForForm(key, formId))
          : [],
      }));
      const keys = formFileResponses.flatMap((r) => r.value as string[]);
      const fileRecords = await loadFileRecords(formId, keys);
      result = processFileUploadFieldAnalytics(
        formFileResponses,
        fieldId,
        fieldLabel,
        totalFormResponses,
        fileRecords,
        fileUploadConfig
      ) as FieldAnalytics;
      break;
    }

    default:
      throw new Error(`Unsupported field type: ${fieldType}`);
  }

  return result;
};

/**
 * Get analytics for all fields in a form
 */
export const getAllFieldsAnalytics = async (
  formId: string
): Promise<{
  formId: string;
  totalResponses: number;
  fields: FieldAnalytics[];
}> => {
  // First, get the form to extract field information
  const form = await formRepository.findUnique({
    where: { id: formId },
    select: { formSchema: true },
  });

  if (!form) {
    throw new Error(`Form not found: ${formId}`);
  }

  // Always try to get schema from YJS collaborative document first
  let formSchema = await getFormSchemaFromHocuspocus(formId);

  if (!formSchema) {
    // Fallback to database schema if YJS document doesn't exist
    formSchema = form.formSchema as any;

    if (!formSchema || Object.keys(formSchema).length === 0) {
      return {
        formId,
        totalResponses: 0,
        fields: [],
      };
    }
  }

  const responses = await getFormResponses(formId);
  const totalResponses = responses.length;

  // Extract all fields from all pages
  const allFields: Array<{
    id: string;
    type: FieldType;
    label: string;
    fileUploadConfig?: FileUploadFieldConfig;
    ratingConfig?: RatingFieldConfig;
    yesNoConfig?: YesNoFieldConfig;
    matrixConfig?: MatrixFieldConfig;
  }> = [];

  if (formSchema.pages) {
    formSchema.pages.forEach((page: any) => {
      if (page.fields) {
        page.fields.forEach((field: any) => {
          // Only process fillable fields
          if (
            !isLayoutField(field) &&
            field.type !== FieldType.RICH_TEXT_FIELD &&
            field.type !== FieldType.FORM_FIELD &&
            field.type !== FieldType.FILLABLE_FORM_FIELD &&
            field.type !== FieldType.NON_FILLABLE_FORM_FIELD
          ) {
            const fieldLabel = field.label || `Field ${field.id}`;
            allFields.push({
              id: field.id,
              type: field.type,
              label: fieldLabel,
              ...(field.type === FieldType.FILE_UPLOAD_FIELD && {
                fileUploadConfig: {
                  maxFileSizeMb: field.maxFileSizeMb,
                  maxFiles: field.maxFiles,
                  allowedMimeTypes: field.allowedMimeTypes,
                },
              }),
              ...(field.type === FieldType.RATING_FIELD && {
                ratingConfig: {
                  ratingStyle: field.ratingStyle,
                  minValue: field.minValue,
                  maxValue: field.maxValue,
                },
              }),
              ...(field.type === FieldType.YES_NO_FIELD && {
                yesNoConfig: {
                  yesLabel: field.yesLabel,
                  noLabel: field.noLabel,
                },
              }),
              ...(field.type === FieldType.MATRIX_FIELD && {
                matrixConfig: { rows: field.rows, columns: field.columns },
              }),
            });
          }
        });
      }
    });
  }

  // Process fields in batches to avoid overwhelming the system
  const batchSize = 5;
  const fieldAnalytics: FieldAnalytics[] = [];

  for (let i = 0; i < allFields.length; i += batchSize) {
    const batch = allFields.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      batch.map((field) =>
        field.matrixConfig
          ? getFieldAnalytics(formId, field.id, field.type, field.label, undefined, undefined, undefined, field.matrixConfig)
          : field.yesNoConfig
          ? getFieldAnalytics(formId, field.id, field.type, field.label, undefined, undefined, field.yesNoConfig)
          : field.fileUploadConfig
          ? getFieldAnalytics(formId, field.id, field.type, field.label, field.fileUploadConfig)
          : field.ratingConfig
            ? getFieldAnalytics(formId, field.id, field.type, field.label, undefined, field.ratingConfig)
            : getFieldAnalytics(formId, field.id, field.type, field.label)
      )
    );
    fieldAnalytics.push(...batchResults);
  }

  return {
    formId,
    totalResponses,
    fields: fieldAnalytics,
  };
};

// Re-export all types for external use
export * from './types.js';
