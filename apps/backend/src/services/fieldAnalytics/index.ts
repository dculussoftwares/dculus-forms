/**
 * Field Analytics Service - Main Orchestrator
 *
 * Coordinates all field analytics processors and provides the main API
 * for retrieving field analytics.
 */

import { FieldType, resolveLabelForDisplay, deserializeFormSchema, evaluateConditions } from '@dculus/types';
import { logger } from '../../lib/logger.js';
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
import {
  hasActiveScope,
  loadScopedRows,
  rowsForField,
  toAnalyticsResponses,
  type AnalyticsScope,
} from './responseScope.js';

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
  analyticsConfigArgs,
  extractFieldAnalyticsConfig,
  isAnalyticsSupportedFieldType,
  type FieldAnalyticsExtras,
} from './fieldConfig.js';
import {
  isResponseFileKeyForForm,
  loadFileRecords,
} from '../responseFiles/responseFileCatalog.js';

type AnalyticsResponseRow = { responseId: string; data: Record<string, any>; submittedAt: Date };

/**
 * Per field, how many of the given submissions had it hidden by conditional logic. A question
 * logic hid was never shown, so it must not be counted as "not answered". Any evaluation problem
 * counts nothing as hidden (the old behaviour) rather than failing the page.
 */
export const countHiddenByLogic = (
  rawSchema: unknown,
  responses: AnalyticsResponseRow[]
): Map<string, number> => {
  const counts = new Map<string, number>();
  try {
    const schema = deserializeFormSchema(rawSchema as any);
    if (!schema.conditions || schema.conditions.length === 0) return counts;
    for (const response of responses) {
      const byPage: Record<string, Record<string, unknown>> = {};
      for (const page of schema.pages) {
        byPage[page.id] = {};
        for (const field of page.fields) {
          if (Object.prototype.hasOwnProperty.call(response.data ?? {}, field.id)) {
            byPage[page.id][field.id] = response.data[field.id];
          }
        }
      }
      const visibility = evaluateConditions(schema.conditions, byPage, schema);
      const hidden = new Set(visibility.hiddenFieldIds);
      for (const page of schema.pages) {
        if (visibility.hiddenPageIds.has(page.id)) page.fields.forEach((field) => hidden.add(field.id));
      }
      hidden.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1));
    }
  } catch (error) {
    logger.warn('Could not evaluate conditional logic for field analytics', error);
    counts.clear();
  }
  return counts;
};

// URL, phone and hidden answers are counted as whole values (domain / country code / value), not as prose
const TEXT_KIND_BY_TYPE: Partial<Record<FieldType, 'url' | 'phone' | 'hidden'>> = {
  [FieldType.URL_FIELD]: 'url',
  [FieldType.PHONE_NUMBER_FIELD]: 'phone',
  [FieldType.HIDDEN_FIELD]: 'hidden',
};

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
  matrixConfig?: MatrixFieldConfig,
  extras?: FieldAnalyticsExtras
): Promise<FieldAnalytics> => {
  // Use the caller's already-loaded responses when given (getAllFieldsAnalytics loads them once)
  const responses = extras?.responses ?? (await getFormResponses(formId));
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
          totalFormResponses,
          ...(TEXT_KIND_BY_TYPE[fieldType] ? [TEXT_KIND_BY_TYPE[fieldType]!] : [])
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
          totalFormResponses,
          ...(fieldType === FieldType.SLIDER_FIELD && extras?.sliderConfig ? [extras.sliderConfig] : [])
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
          totalFormResponses,
          ...(extras?.options ? [extras.options] : [])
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
        totalFormResponses,
        ...(extras?.addressConfig ? [extras.addressConfig] : [])
      ) as FieldAnalytics;
      break;

    case FieldType.RANKING_FIELD:
      result = processRankingFieldAnalytics(
        fieldResponses,
        fieldId,
        fieldLabel,
        totalFormResponses,
        ...(extras?.options ? [extras.options] : [])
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
          totalFormResponses,
          ...(extras?.options ? [extras.options] : [])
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
  formId: string,
  scope?: AnalyticsScope | null
): Promise<{
  formId: string;
  totalResponses: number;
  /** Every response regardless of scope (what live updates count against). */
  overallResponses: number;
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
        overallResponses: 0,
        fields: [],
      };
    }
  }

  // Load the responses once and share them with every field. With a scope (cross-filters / date
  // range) each field gets the responses matching every filter except its own.
  const scoped = hasActiveScope(scope) ? await loadScopedRows(formId, scope) : null;
  const responses = scoped ? toAnalyticsResponses(rowsForField(scoped)) : await getFormResponses(formId);
  const totalResponses = responses.length;
  const overallResponses = scoped ? scoped.overall : totalResponses;

  const allFields: Array<{ id: string; type: FieldType; label: string; config: ReturnType<typeof extractFieldAnalyticsConfig> }> = [];

  const pages: any[] = Array.isArray(formSchema.pages) ? formSchema.pages : [];
  for (const page of pages) {
    const fields: any[] = Array.isArray(page?.fields) ? page.fields : [];
    for (const field of fields) {
      try {
        // Allow-list: layout, rich text, legacy ('text') and newer-client types are skipped, never fatal.
        // Soft-deleted fields are skipped too, like the response export does.
        if (!field || field.deleted || typeof field.id !== 'string') continue;
        if (!isAnalyticsSupportedFieldType(field.type)) continue;
        allFields.push({
          id: field.id,
          type: field.type,
          label: resolveLabelForDisplay(field.label, formSchema) || `Field ${field.id}`,
          config: extractFieldAnalyticsConfig(field),
        });
      } catch (error) {
        logger.warn(`Skipping field in analytics (bad config): ${field?.id}`, error);
      }
    }
  }

  const hiddenCounts = scoped ? new Map<string, number>() : countHiddenByLogic(formSchema, responses);

  // Process fields in batches to avoid overwhelming the system
  const batchSize = 5;
  const fieldAnalytics: FieldAnalytics[] = [];

  for (let i = 0; i < allFields.length; i += batchSize) {
    const batch = allFields.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      batch.map(async (field) => {
        try {
          const fieldResponses = scoped ? toAnalyticsResponses(rowsForField(scoped, field.id)) : responses;
          const analytics = await getFieldAnalytics(
            formId,
            field.id,
            field.type,
            field.label,
            ...analyticsConfigArgs(field.config, { responses: fieldResponses })
          );
          const hidden = (scoped ? countHiddenByLogic(formSchema, fieldResponses) : hiddenCounts).get(field.id) ?? 0;
          if (hidden === 0) return analytics;
          // Only the submissions that could see the question count towards its response rate
          const visible = fieldResponses.length - hidden;
          return {
            ...analytics,
            hiddenByLogic: hidden,
            responseRate: visible > 0 ? Math.min(100, (analytics.totalResponses / visible) * 100) : 0,
          } as FieldAnalytics;
        } catch (error) {
          // One broken field must not fail the whole page
          logger.warn(`Skipping field analytics for ${field.id} (${field.type}):`, error);
          return null;
        }
      })
    );
    fieldAnalytics.push(...batchResults.filter((result): result is FieldAnalytics => result !== null));
  }

  return {
    formId,
    totalResponses,
    overallResponses,
    fields: fieldAnalytics,
  };
};

// Re-export all types for external use
export * from './types.js';
export * from './fieldConfig.js';
