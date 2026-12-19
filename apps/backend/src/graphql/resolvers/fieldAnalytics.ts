import { createGraphQLError } from '#graphql-errors';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { FieldType, resolveLabelForDisplay } from '@dculus/types';
import {
  getFieldAnalytics,
  getAllFieldsAnalytics,
  type FieldAnalytics,
  type UploadedFileSummary,
} from '../../services/fieldAnalytics/index.js';
import {
  analyticsConfigArgs,
  extractFieldAnalyticsConfig,
  isAnalyticsSupportedFieldType,
  type FieldAnalyticsConfig,
} from '../../services/fieldAnalytics/fieldConfig.js';
import { requireAuth, type BetterAuthContext } from '../../middleware/better-auth-middleware.js';
import { getFormById } from '../../services/formService.js';
import { getFormSchemaFromHocuspocus } from '../../services/hocuspocus.js';
import { logger } from '../../lib/logger.js';
import { checkFormAccess, PermissionLevel } from './formSharing.js';
import type { ResponseFilter } from '../../services/responseFilterService.js';
import {
  hasActiveScope,
  loadScopedRows,
  rowsForField,
  toAnalyticsResponses,
  validateScope,
  type AnalyticsDateRange,
  type AnalyticsScope,
} from '../../services/fieldAnalytics/responseScope.js';

export interface ScopeArgs {
  filters?: ResponseFilter[] | null;
  dateRange?: AnalyticsDateRange | null;
}

/** GraphQL passes unset input fields as null; the filter engine expects them absent. */
const toScope = (args: ScopeArgs): AnalyticsScope => ({
  filters: (args.filters ?? []).map((f) => ({
    fieldId: f.fieldId,
    operator: f.operator,
    ...(f.value != null ? { value: f.value } : {}),
    ...(f.values != null ? { values: f.values } : {}),
    ...(f.dateRange != null ? { dateRange: f.dateRange } : {}),
    ...(f.numberRange != null ? { numberRange: f.numberRange } : {}),
  })),
  dateRange: args.dateRange ?? null,
});

const checkedScope = (args: ScopeArgs): AnalyticsScope => {
  const scope = toScope(args);
  const check = validateScope(scope);
  if (!check.ok) throw createGraphQLError(check.message, GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
  return scope;
};

/**
 * Get field info from form schema
 */
const getFieldInfo = (
  formSchema: any,
  fieldId: string
): ({
  type: FieldType;
  label: string;
} & FieldAnalyticsConfig) | null => {
  if (!formSchema.pages) return null;

  for (const page of formSchema.pages) {
    if (page.fields) {
      const field = page.fields.find((f: any) => f.id === fieldId);
      if (field) {
        return {
          type: field.type as FieldType,
          label: resolveLabelForDisplay(field.label, formSchema) || `Field ${fieldId}`,
          ...extractFieldAnalyticsConfig(field),
        };
      }
    }
  }

  logger.info('❌ Field not found:', fieldId);
  return null;
};

const toUploadedFile = (file: UploadedFileSummary) => ({
  ...file,
  submittedAt: file.submittedAt.toISOString(),
});

/**
 * Transform analytics data to match GraphQL schema structure
 */
export const transformAnalyticsToGraphQL = (analytics: FieldAnalytics) => {
  const base: any = {
    fieldId: analytics.fieldId,
    fieldType: analytics.fieldType,
    fieldLabel: analytics.fieldLabel,
    totalResponses: analytics.totalResponses,
    responseRate: analytics.responseRate,
    hiddenByLogic: analytics.hiddenByLogic ?? 0,
    lastUpdated: analytics.lastUpdated.toISOString(),
    textAnalytics: null,
    numberAnalytics: null,
    ratingAnalytics: null,
    matrixAnalytics: null,
    rankingAnalytics: null,
    selectionAnalytics: null,
    checkboxAnalytics: null,
    dateAnalytics: null,
    emailAnalytics: null,
    fileUploadAnalytics: null,
  };

  // Add field-specific analytics based on type
  switch (analytics.fieldType) {
    case FieldType.TEXT_INPUT_FIELD:
    case FieldType.TEXT_AREA_FIELD:
    case FieldType.PHONE_NUMBER_FIELD:
    case FieldType.URL_FIELD:
    case FieldType.HIDDEN_FIELD:
      if ('averageLength' in analytics) {
        base.textAnalytics = {
          averageLength: analytics.averageLength,
          minLength: analytics.minLength,
          maxLength: analytics.maxLength,
          wordCloud: analytics.wordCloud,
          lengthDistribution: analytics.lengthDistribution,
          commonPhrases: analytics.commonPhrases,
          recentResponses: analytics.recentResponses.map((r) => ({
            value: r.value,
            submittedAt: r.submittedAt.toISOString(),
            responseId: r.responseId,
          })),
        };
      }
      break;

    case FieldType.NUMBER_FIELD:
    case FieldType.SLIDER_FIELD:
      if ('min' in analytics && 'max' in analytics) {
        base.numberAnalytics = {
          min: analytics.min,
          max: analytics.max,
          average: analytics.average,
          median: analytics.median,
          standardDeviation: analytics.standardDeviation,
          distribution: analytics.distribution,
          trend: analytics.trend,
          percentiles: analytics.percentiles,
        };
      }
      break;

    case FieldType.RATING_FIELD:
      if ('distribution' in analytics && 'isNps' in analytics) {
        base.ratingAnalytics = {
          ratingStyle: analytics.ratingStyle,
          minValue: analytics.minValue,
          maxValue: analytics.maxValue,
          average: analytics.average,
          distribution: analytics.distribution,
          isNps: analytics.isNps,
          nps: analytics.nps,
        };
      }
      break;

    case FieldType.MATRIX_FIELD:
      if ('rows' in analytics && 'columns' in analytics) {
        base.matrixAnalytics = {
          columns: analytics.columns,
          rows: analytics.rows,
        };
      }
      break;

    case FieldType.RANKING_FIELD:
      if ('positions' in analytics) {
        base.rankingAnalytics = {
          positions: analytics.positions,
          options: analytics.options,
          topOption: analytics.topOption,
        };
      }
      break;

    case FieldType.SELECT_FIELD:
    case FieldType.RADIO_FIELD:
    case FieldType.TIME_FIELD:
    case FieldType.YES_NO_FIELD:
    case FieldType.SIGNATURE_FIELD:
    case FieldType.ADDRESS_FIELD:
      if ('options' in analytics) {
        base.selectionAnalytics = {
          options: analytics.options,
          trend: analytics.trend,
          topOption: analytics.topOption,
          responseDistribution: analytics.responseDistribution,
        };
      }
      break;

    case FieldType.CHECKBOX_FIELD:
    case FieldType.IMAGE_CHOICE_FIELD:
      if ('individualOptions' in analytics) {
        base.checkboxAnalytics = {
          individualOptions: analytics.individualOptions,
          combinations: analytics.combinations,
          averageSelections: analytics.averageSelections,
          selectionDistribution: analytics.selectionDistribution,
          correlations: analytics.correlations,
        };
      }
      break;

    case FieldType.DATE_FIELD:
      if ('earliestDate' in analytics) {
        base.dateAnalytics = {
          earliestDate: analytics.earliestDate.toISOString(),
          latestDate: analytics.latestDate.toISOString(),
          mostCommonDate: analytics.mostCommonDate.toISOString(),
          dateDistribution: analytics.dateDistribution,
          weekdayDistribution: analytics.weekdayDistribution,
          monthlyDistribution: analytics.monthlyDistribution,
          seasonalPatterns: analytics.seasonalPatterns,
        };
      }
      break;

    case FieldType.EMAIL_FIELD:
      if ('validEmails' in analytics) {
        base.emailAnalytics = {
          validEmails: analytics.validEmails,
          invalidEmails: analytics.invalidEmails,
          validationRate: analytics.validationRate,
          domains: analytics.domains,
          topLevelDomains: analytics.topLevelDomains,
          corporateVsPersonal: analytics.corporateVsPersonal,
          popularProviders: analytics.popularProviders,
        };
      }
      break;

    case FieldType.FILE_UPLOAD_FIELD:
      if ('totalFilesUploaded' in analytics) {
        base.fileUploadAnalytics = {
          totalFilesUploaded: analytics.totalFilesUploaded,
          averageFilesPerResponse: analytics.averageFilesPerResponse,
          extensionDistribution: analytics.extensionDistribution,
          responsesWithFiles: analytics.responsesWithFiles,
          responsesWithoutFiles: analytics.responsesWithoutFiles,
          totalBytes: analytics.totalBytes,
          averageFileSize: analytics.averageFileSize,
          filesWithKnownSize: analytics.filesWithKnownSize,
          largestFile: analytics.largestFile && toUploadedFile(analytics.largestFile),
          sizeDistribution: analytics.sizeDistribution,
          categoryDistribution: analytics.categoryDistribution,
          filesPerResponseDistribution: analytics.filesPerResponseDistribution,
          uploadTrend: analytics.uploadTrend,
          recentFiles: analytics.recentFiles.map(toUploadedFile),
          limits: analytics.limits,
        };
      }
      break;
  }

  return base;
};

export const fieldAnalyticsResolvers = {
  Query: {
    /**
     * Get analytics for a specific field
     */
    fieldAnalytics: async (
      _: any,
      args: { formId: string; fieldId: string } & ScopeArgs,
      context: { auth: BetterAuthContext }
    ) => {
      const { formId, fieldId } = args;
      requireAuth(context.auth);

      // Check form access — uses comprehensive permission check (respects NO_ACCESS, sharing scopes)
      const accessResult = await checkFormAccess(context.auth.user!.id, formId, PermissionLevel.VIEWER);
      if (!accessResult.hasAccess) {
        throw createGraphQLError('Form not found or access denied', GRAPHQL_ERROR_CODES.FORBIDDEN);
      }
      const form = accessResult.form;
      const scope = checkedScope(args);

      logger.info(
        '🔍 Getting form schema from Hocuspocus collaborative document...'
      );

      // Get the proper form schema from YJS collaborative document
      const formSchemaFromHocuspocus =
        await getFormSchemaFromHocuspocus(formId);

      logger.info('📋 Hocuspocus schema structure:', {
        hasSchema: !!formSchemaFromHocuspocus,
        hasPages: !!formSchemaFromHocuspocus?.pages,
        pagesCount: formSchemaFromHocuspocus?.pages?.length || 0,
        firstPageFields:
          formSchemaFromHocuspocus?.pages?.[0]?.fields?.length || 0,
      });

      if (!formSchemaFromHocuspocus) {
        logger.info(
          '❌ No collaborative schema found, falling back to database schema'
        );

        // Fallback to database schema if collaborative document doesn't exist
        // Access already verified above — only fetching schema here
        const fallbackForm = await getFormById(formId);
        const fallbackSchema = fallbackForm?.formSchema as any;

        logger.info('📋 Fallback DB schema structure:', {
          hasFormSchema: !!fallbackSchema,
          hasPages: !!fallbackSchema?.pages,
          pagesCount: fallbackSchema?.pages?.length || 0,
          firstPageFields: fallbackSchema?.pages?.[0]?.fields?.length || 0,
        });

        if (!fallbackSchema) {
          throw createGraphQLError(
            'No form schema found in either collaborative document or database',
            GRAPHQL_ERROR_CODES.NOT_FOUND
          );
        }

        // Get field information from fallback schema
        const fieldInfo = getFieldInfo(fallbackSchema, fieldId);
        if (!fieldInfo) {
          throw createGraphQLError(
            `Field not found: ${fieldId}`,
            GRAPHQL_ERROR_CODES.NOT_FOUND
          );
        }
      } else {
        // Get field information from Hocuspocus schema
        const fieldInfo = getFieldInfo(formSchemaFromHocuspocus, fieldId);
        if (!fieldInfo) {
          throw createGraphQLError(
            `Field not found: ${fieldId}`,
            GRAPHQL_ERROR_CODES.NOT_FOUND
          );
        }
      }

      // Use the schema we found (prefer Hocuspocus over database)
      const activeSchema = formSchemaFromHocuspocus || (form.formSchema as any);
      const fieldInfo = getFieldInfo(activeSchema, fieldId);
      if (!fieldInfo) {
        throw createGraphQLError(
          `Field not found: ${fieldId}`,
          GRAPHQL_ERROR_CODES.NOT_FOUND
        );
      }

      // Check if field type is supported for analytics (same allow-list as allFieldsAnalytics)
      if (!isAnalyticsSupportedFieldType(fieldInfo.type)) {
        throw createGraphQLError(
          `Analytics not supported for field type: ${fieldInfo.type}`,
          GRAPHQL_ERROR_CODES.UNSUPPORTED_FIELD_TYPE
        );
      }

      try {
        // This question ignores its own filters, like in the board (see responseScope.ts)
        const responses = hasActiveScope(scope)
          ? toAnalyticsResponses(rowsForField(await loadScopedRows(formId, scope), fieldId))
          : undefined;
        const analytics = await getFieldAnalytics(
          formId,
          fieldId,
          fieldInfo.type,
          fieldInfo.label,
          ...analyticsConfigArgs(fieldInfo, responses ? { responses } : undefined)
        );

        return transformAnalyticsToGraphQL(analytics);
      } catch (error) {
        logger.error('Error getting field analytics:', error);
        throw createGraphQLError(
          'Failed to get field analytics',
          GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR
        );
      }
    },

    /**
     * Get analytics for all fields in a form
     */
    allFieldsAnalytics: async (
      _: any,
      args: { formId: string } & ScopeArgs,
      context: { auth: BetterAuthContext }
    ) => {
      const { formId } = args;
      requireAuth(context.auth);

      // Check form access — uses comprehensive permission check (respects NO_ACCESS, sharing scopes)
      const accessResult = await checkFormAccess(context.auth.user!.id, formId, PermissionLevel.VIEWER);
      if (!accessResult.hasAccess) {
        throw createGraphQLError('Form not found or access denied', GRAPHQL_ERROR_CODES.FORBIDDEN);
      }
      const scope = checkedScope(args);

      try {
        const analytics = await getAllFieldsAnalytics(formId, scope);

        return {
          formId: analytics.formId,
          totalResponses: analytics.totalResponses,
          overallResponses: analytics.overallResponses,
          fields: analytics.fields.map(transformAnalyticsToGraphQL),
        };
      } catch (error) {
        logger.error('Error getting all fields analytics:', error);
        throw createGraphQLError(
          'Failed to get all fields analytics',
          GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR
        );
      }
    },

    /**
     * Number of responses matching the scope (used for previous-period comparison). Every filter
     * applies here: there is no question to exclude.
     */
    analyticsResponseCount: async (
      _: any,
      args: { formId: string } & ScopeArgs,
      context: { auth: BetterAuthContext }
    ) => {
      const { formId } = args;
      requireAuth(context.auth);
      const accessResult = await checkFormAccess(context.auth.user!.id, formId, PermissionLevel.VIEWER);
      if (!accessResult.hasAccess) {
        throw createGraphQLError('Form not found or access denied', GRAPHQL_ERROR_CODES.FORBIDDEN);
      }
      const scope = checkedScope(args);
      try {
        return rowsForField(await loadScopedRows(formId, scope)).length;
      } catch (error) {
        logger.error('Error counting analytics responses:', error);
        throw createGraphQLError('Failed to count responses', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },
  },
  Mutation: {},
};
