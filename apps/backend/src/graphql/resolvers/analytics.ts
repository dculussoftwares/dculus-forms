import { createGraphQLError, GraphQLError } from '#graphql-errors';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { analyticsService } from '../../services/analyticsService.js';
import { requireAuth, requireOrganizationMembership, type BetterAuthContext } from '../../middleware/better-auth-middleware.js';
import { getFormById } from '../../services/formService.js';
import { getResponseById } from '../../services/responseService.js';
import { emitFormViewed } from '../../subscriptions/events.js';
import { logger } from '../../lib/logger.js';
import { shouldCountFormView } from '../../lib/formViewDedupe.js';
import { getFormSchemaFromHocuspocus } from '../../services/hocuspocus.js';
import { computeCardDropoff, validateStepProgress } from '../../lib/cardDropoff.js';
import { checkFormAccess, PermissionLevel } from './formSharing.js';

// UUID v4 / cuid pattern — rejects obviously bogus session IDs
const SESSION_ID_RE = /^[a-zA-Z0-9_-]{8,128}$/;
const UA_MAX_LEN = 512;

function validatePublicAnalyticsInput(sessionId: string, userAgent: string): void {
  if (!SESSION_ID_RE.test(sessionId)) {
    throw createGraphQLError('Invalid sessionId format', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
  }
  if (!userAgent || userAgent.length > UA_MAX_LEN) {
    throw createGraphQLError('Invalid userAgent', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
  }
}

function validateTimeRange(timeRange: TimeRangeInput): { start: Date; end: Date } {
  const start = new Date(timeRange.start);
  const end = new Date(timeRange.end);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    throw createGraphQLError('Invalid date range: dates must be valid ISO 8601 strings', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
  }
  if (start >= end) {
    throw createGraphQLError('Invalid date range: start must be before end', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
  }
  return { start, end };
}

export const analyticsResolvers = {
  Mutation: {
    trackFormView: async (_: any, { input }: { input: TrackFormViewInput }, context: any) => {
      try {
        validatePublicAnalyticsInput(input.sessionId, input.userAgent);

        // Get client IP from request
        const clientIP = context.req?.ip ||
          context.req?.connection?.remoteAddress ||
          context.req?.socket?.remoteAddress ||
          (context.req?.headers?.['x-forwarded-for'] as string)?.split(',')[0];

        // Verify form exists and is published
        const form = await getFormById(input.formId);

        if (!form) {
          throw createGraphQLError('Form not found', GRAPHQL_ERROR_CODES.FORM_NOT_FOUND);
        }

        if (!form.isPublished) {
          throw createGraphQLError('Form is not published', GRAPHQL_ERROR_CODES.FORM_NOT_PUBLISHED);
        }

        // S04-05: repeat/flooded views are acknowledged but not counted.
        if (!shouldCountFormView(input.formId, input.sessionId, clientIP)) {
          return { success: true };
        }

        const visitorGeo = context.req?.visitorGeo || context.res?.locals?.visitorGeo;

        // Track the analytics
        await analyticsService.trackFormView({
          formId: input.formId,
          sessionId: input.sessionId,
          userAgent: input.userAgent,
          timezone: input.timezone,
          language: input.language,
          embedContext: input.embedContext,
          embedHost: input.embedHost,
          visitorGeo
        }, clientIP);

        // Emit subscription event for usage tracking
        try {
          emitFormViewed(
            form.organizationId,
            input.formId,
            input.sessionId,
            input.userAgent
          );
        } catch (error) {
          logger.error('Error emitting subscription event:', error);
        }

        return {
          success: true
        };
      } catch (error) {
        logger.error('Error in trackFormView mutation:', error);

        if (error instanceof GraphQLError) {
          throw error;
        }

        // Don't throw error for analytics failures to avoid disrupting form viewing
        return {
          success: false
        };
      }
    },

    updateFormStartTime: async (_: any, { input }: { input: UpdateFormStartTimeInput }) => {
      try {
        if (!SESSION_ID_RE.test(input.sessionId)) {
          throw createGraphQLError('Invalid sessionId format', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
        }
        if (!input.startedAt || isNaN(new Date(input.startedAt).getTime())) {
          throw createGraphQLError('Invalid startedAt: must be a valid ISO 8601 date string', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
        }

        // Verify form exists and is published
        const form = await getFormById(input.formId);

        if (!form) {
          throw createGraphQLError('Form not found', GRAPHQL_ERROR_CODES.FORM_NOT_FOUND);
        }

        if (!form.isPublished) {
          throw createGraphQLError('Form is not published', GRAPHQL_ERROR_CODES.FORM_NOT_PUBLISHED);
        }

        await analyticsService.updateFormStartTime({
          formId: input.formId,
          sessionId: input.sessionId,
          startedAt: input.startedAt
        });

        return {
          success: true
        };
      } catch (error) {
        logger.error('Error in updateFormStartTime mutation:', error);
        return {
          success: false
        };
      }
    },

    // Card-mode drop-off. Public like the other view tracking (the global /graphql rate limiter
    // applies); validated, monotonic, and it can only update an existing view row.
    trackFormStep: async (_: any, { input }: { input: TrackFormStepInput }) => {
      try {
        if (!SESSION_ID_RE.test(input.sessionId)) {
          throw createGraphQLError('Invalid sessionId format', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
        }
        const problem = validateStepProgress(input);
        if (problem) {
          throw createGraphQLError(problem, GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
        }

        const form = await getFormById(input.formId);
        if (!form) {
          throw createGraphQLError('Form not found', GRAPHQL_ERROR_CODES.FORM_NOT_FOUND);
        }
        if (!form.isPublished) {
          throw createGraphQLError('Form is not published', GRAPHQL_ERROR_CODES.FORM_NOT_PUBLISHED);
        }

        await analyticsService.updateFurthestStep({
          formId: input.formId,
          sessionId: input.sessionId,
          stepKey: input.stepKey,
          stepIndex: input.stepIndex,
          stepCount: input.stepCount,
        });
        return { success: true };
      } catch (error) {
        logger.error('Error in trackFormStep mutation:', error);
        if (error instanceof GraphQLError) throw error;
        return { success: false };
      }
    },

    trackFormSubmission: async (_: any, { input }: { input: TrackFormSubmissionInput }, context: any) => {
      try {
        validatePublicAnalyticsInput(input.sessionId, input.userAgent);

        // Get client IP from request
        const clientIP = context.req?.ip ||
          context.req?.connection?.remoteAddress ||
          context.req?.socket?.remoteAddress ||
          (context.req?.headers?.['x-forwarded-for'] as string)?.split(',')[0];

        // Verify form exists and is published
        const form = await getFormById(input.formId);

        if (!form) {
          throw createGraphQLError('Form not found', GRAPHQL_ERROR_CODES.FORM_NOT_FOUND);
        }

        if (!form.isPublished) {
          throw createGraphQLError('Form is not published', GRAPHQL_ERROR_CODES.FORM_NOT_PUBLISHED);
        }

        // Verify response exists
        const response = await getResponseById(input.responseId);

        if (!response) {
          throw createGraphQLError('Response not found', GRAPHQL_ERROR_CODES.RESPONSE_NOT_FOUND);
        }

        if (response.formId !== input.formId) {
          throw createGraphQLError('Response does not belong to this form', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
        }

        const visitorGeo = context.req?.visitorGeo || context.res?.locals?.visitorGeo;

        // Track the submission analytics
        await analyticsService.trackFormSubmission({
          formId: input.formId,
          responseId: input.responseId,
          sessionId: input.sessionId,
          userAgent: input.userAgent,
          timezone: input.timezone,
          language: input.language,
          completionTimeSeconds: input.completionTimeSeconds,
          embedContext: input.embedContext,
          embedHost: input.embedHost,
          visitorGeo
        }, clientIP);

        return {
          success: true
        };
      } catch (error) {
        logger.error('Error in trackFormSubmission mutation:', error);

        if (error instanceof GraphQLError) {
          throw error;
        }

        // Don't throw error for analytics failures to avoid disrupting form submission
        return {
          success: false
        };
      }
    }
  },

  Query: {
    formAnalytics: async (_: any, { formId, timeRange }: { formId: string; timeRange?: TimeRangeInput }, context: { auth: BetterAuthContext }) => {
      try {
        // 🔒 SECURITY: require auth + form-level access (respects NO_ACCESS and sharing scopes)
        requireAuth(context.auth);
        const accessCheck = await checkFormAccess(context.auth.user!.id, formId, PermissionLevel.VIEWER);
        if (!accessCheck.hasAccess) {
          throw createGraphQLError('Access denied: You do not have permission to view analytics for this form', GRAPHQL_ERROR_CODES.NO_ACCESS);
        }

        const parsedTimeRange = timeRange ? validateTimeRange(timeRange) : undefined;

        // Get analytics data
        const analytics = await analyticsService.getFormAnalytics(formId, parsedTimeRange);

        return analytics;
      } catch (error) {
        logger.error('Error in formAnalytics query:', error);

        if (error instanceof GraphQLError) {
          throw error;
        }

        throw createGraphQLError('Failed to fetch analytics data', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },

    formSubmissionAnalytics: async (_: any, { formId, timeRange }: { formId: string; timeRange?: TimeRangeInput }, context: { auth: BetterAuthContext }) => {
      try {
        // 🔒 SECURITY: require auth + form-level access (respects NO_ACCESS and sharing scopes)
        requireAuth(context.auth);
        const accessCheck = await checkFormAccess(context.auth.user!.id, formId, PermissionLevel.VIEWER);
        if (!accessCheck.hasAccess) {
          throw createGraphQLError('Access denied: You do not have permission to view analytics for this form', GRAPHQL_ERROR_CODES.NO_ACCESS);
        }

        const parsedTimeRange = timeRange ? validateTimeRange(timeRange) : undefined;

        // Get submission analytics data
        const submissionAnalytics = await analyticsService.getFormSubmissionAnalytics(formId, parsedTimeRange);

        return submissionAnalytics;
      } catch (error) {
        logger.error('Error in formSubmissionAnalytics query:', error);

        if (error instanceof GraphQLError) {
          throw error;
        }

        throw createGraphQLError('Failed to fetch submission analytics data', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },

    cardDropoff: async (_: any, { formId, timeRange }: { formId: string; timeRange?: TimeRangeInput }, context: { auth: BetterAuthContext }) => {
      try {
        requireAuth(context.auth);
        const accessCheck = await checkFormAccess(context.auth.user!.id, formId, PermissionLevel.VIEWER);
        if (!accessCheck.hasAccess) {
          throw createGraphQLError('Access denied: You do not have permission to view analytics for this form', GRAPHQL_ERROR_CODES.NO_ACCESS);
        }
        const parsedTimeRange = timeRange ? validateTimeRange(timeRange) : undefined;

        const form = await getFormById(formId);
        if (!form) {
          throw createGraphQLError('Form not found', GRAPHQL_ERROR_CODES.FORM_NOT_FOUND);
        }
        const schema = (await getFormSchemaFromHocuspocus(formId)) ?? (form as any).formSchema ?? null;
        const { groups, completions } = await analyticsService.getCardDropoffGroups(formId, parsedTimeRange);
        return computeCardDropoff(schema, groups, completions);
      } catch (error) {
        logger.error('Error in cardDropoff query:', error);
        if (error instanceof GraphQLError) throw error;
        throw createGraphQLError('Failed to fetch card drop-off data', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    },

    orgDailyUsage: async (
      _: any,
      { organizationId, periodStart, periodEnd }: { organizationId: string; periodStart: string; periodEnd: string },
      context: { auth: BetterAuthContext }
    ) => {
      try {
        requireAuth(context.auth);
        await requireOrganizationMembership(context.auth, organizationId);

        const start = new Date(periodStart);
        const end = new Date(periodEnd);
        if (isNaN(start.getTime()) || isNaN(end.getTime())) {
          throw createGraphQLError('Invalid period dates', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
        }

        return await analyticsService.getOrgDailyUsage(organizationId, start, end);
      } catch (error) {
        logger.error('Error in orgDailyUsage query:', error);
        if (error instanceof GraphQLError) throw error;
        throw createGraphQLError('Failed to fetch org daily usage', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    }
  }
};

// TypeScript interfaces for input types
export interface TrackFormViewInput {
  formId: string;
  sessionId: string;
  userAgent: string;
  timezone?: string;
  language?: string;
  // Form Embed v1 — sanitised in analyticsService before storage.
  embedContext?: string;
  embedHost?: string;
}

export interface UpdateFormStartTimeInput {
  formId: string;
  sessionId: string;
  startedAt: string;
}

export interface TrackFormStepInput {
  formId: string;
  sessionId: string;
  stepKey: string;
  stepIndex: number;
  stepCount: number;
}

export interface TrackFormSubmissionInput {
  formId: string;
  responseId: string;
  sessionId: string;
  userAgent: string;
  timezone?: string;
  language?: string;
  completionTimeSeconds?: number;
  embedContext?: string;
  embedHost?: string;
}

export interface TimeRangeInput {
  start: string;
  end: string;
}
