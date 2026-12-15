import { requireAuth, requireOrganizationMembership, type BetterAuthContext } from '../../middleware/better-auth-middleware.js';
import { createGraphQLError } from '#graphql-errors';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { countGeneratedSections, generateFormWithAI, type AIFormMode } from '../../services/aiService.js';
import { checkAITokenBudget, recordAITokenUsage, getAITokenUsage } from '../../services/aiUsageService.js';
import { logger } from '../../lib/logger.js';
import { trackOrgEvent } from '../../lib/productAnalyticsContext.js';

export const aiResolvers = {
  Query: {
    aiTokenUsage: async (
      _: any,
      { organizationId }: { organizationId: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      await requireOrganizationMembership(context.auth, organizationId);
      return getAITokenUsage(organizationId);
    },

  },

  Mutation: {
    generateFormWithAI: async (
      _: any,
      { prompt, organizationId, mode = 'standard', quiz = false }: { prompt: string; organizationId: string; mode?: AIFormMode; quiz?: boolean },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      await requireOrganizationMembership(context.auth, organizationId);

      if (!prompt || prompt.trim().length < 3) {
        throw createGraphQLError('Prompt must be at least 3 characters', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }
      if (prompt.length > 1000) {
        throw createGraphQLError('Prompt must be 1000 characters or less', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }

      const budget = await checkAITokenBudget(organizationId);
      if (!budget.allowed) {
        throw createGraphQLError(
          `AI credit limit reached (${budget.used.toLocaleString()} / ${budget.limit.toLocaleString()} credits used this month). Upgrade your plan to continue.`,
          GRAPHQL_ERROR_CODES.AI_TOKEN_LIMIT_EXCEEDED
        );
      }

      try {
        const result = await generateFormWithAI(prompt.trim(), mode, { quiz });
        // generateFormWithAI always calls getPrimaryModel() (lib/ai.ts) — the 'mini' tier.
        await recordAITokenUsage(organizationId, result.tokensUsed, 'mini');
        // Shape only: never the prompt, labels or options
        trackOrgEvent('ai_form_generated', organizationId, {
          profileId: context.auth.user!.id,
          properties: {
            mode,
            quiz: Boolean(quiz),
            field_count: result.fields.length,
            section_count: countGeneratedSections(result.fields),
          },
        });
        return result;
      } catch (error) {
        logger.error({ err: error, organizationId }, 'AI form generation failed');
        throw createGraphQLError(
          'AI form generation failed. Please try again.',
          GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR
        );
      }
    },

  },
};
