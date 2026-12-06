import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import type { Prisma } from '#prisma-client';
import { createGraphQLError } from '../../lib/graphqlErrors.js';
import { requireAuth, type BetterAuthContext } from '../../middleware/better-auth-middleware.js';
import { checkFormAccess, PermissionLevel } from './formSharing.js';
import { formRepository } from '../../repositories/index.js';
import { parseInsightsLayout } from '../../lib/insightsLayout.js';
import { hitBotRateLimit } from '../../lib/botRateLimit.js';
import {
  findFormByLiveResultsToken,
  getPublicLiveResults,
  liveInsightsPubSub,
  setLiveResults,
  type FieldAnalyticsUpdate,
} from '../../services/liveInsightsService.js';

type Ctx = { auth: BetterAuthContext; req?: { ip?: string } };

export const PUBLIC_LIVE_LIMITS = {
  windowMs: 60_000,
  perIpPerWindow: 60,
  perTokenPerWindow: 300,
} as const;

const requireFormPermission = async (
  context: Ctx,
  formId: string,
  level: typeof PermissionLevel[keyof typeof PermissionLevel],
  message: string
) => {
  requireAuth(context.auth);
  const access = await checkFormAccess(context.auth.user!.id, formId, level);
  if (!access.hasAccess) {
    throw createGraphQLError(message, GRAPHQL_ERROR_CODES.FORBIDDEN);
  }
  return access.form;
};

const asAsyncIterable = <T>(gen: AsyncGenerator<T, void, undefined>): AsyncIterable<T> => gen;

const identity = (payload: FieldAnalyticsUpdate) => payload;

export const insightsResolvers = {
  Query: {
    formInsightsLayout: async (_: unknown, { formId }: { formId: string }, context: Ctx) => {
      await requireFormPermission(context, formId, PermissionLevel.VIEWER, 'Form not found or access denied');
      const row = await formRepository.findUnique({ where: { id: formId }, select: { insightsLayout: true } });
      return row?.insightsLayout ?? null;
    },

    publicLiveResults: async (_: unknown, { token }: { token: string }, context: Ctx) => {
      const { windowMs, perIpPerWindow, perTokenPerWindow } = PUBLIC_LIVE_LIMITS;
      const ip = context.req?.ip ?? 'unknown';
      if (
        hitBotRateLimit(`live-results:ip:${ip}`, perIpPerWindow, windowMs) ||
        hitBotRateLimit(`live-results:token:${String(token).slice(0, 128)}`, perTokenPerWindow, windowMs)
      ) {
        throw createGraphQLError('Too many requests', GRAPHQL_ERROR_CODES.RATE_LIMITED);
      }
      return getPublicLiveResults(token);
    },
  },

  Mutation: {
    saveFormInsightsLayout: async (
      _: unknown,
      { formId, layout }: { formId: string; layout: unknown },
      context: Ctx
    ) => {
      await requireFormPermission(context, formId, PermissionLevel.EDITOR, 'Access denied: EDITOR access required');
      const parsed = parseInsightsLayout(layout);
      if (!parsed.ok) {
        throw createGraphQLError(parsed.message, GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }
      await formRepository.update({
        where: { id: formId },
        data: { insightsLayout: parsed.layout as unknown as Prisma.InputJsonValue },
      });
      return parsed.layout;
    },

    setFormLiveResults: async (
      _: unknown,
      { formId, enabled }: { formId: string; enabled: boolean },
      context: Ctx
    ) => {
      await requireFormPermission(context, formId, PermissionLevel.EDITOR, 'Access denied: EDITOR access required');
      return setLiveResults(formId, enabled);
    },
  },

  Subscription: {
    fieldAnalyticsUpdated: {
      subscribe: async (_: unknown, { formId }: { formId: string }, context: Ctx) => {
        await requireFormPermission(context, formId, PermissionLevel.VIEWER, 'Form not found or access denied');
        return asAsyncIterable(liveInsightsPubSub.subscribe(formId));
      },
      resolve: identity,
    },

    publicLiveResultsUpdated: {
      subscribe: async (_: unknown, { token }: { token: string }, context: Ctx) => {
        const ip = context.req?.ip ?? 'unknown';
        if (hitBotRateLimit(`live-results:sub:${ip}`, 30, 60_000)) {
          throw createGraphQLError('Too many requests', GRAPHQL_ERROR_CODES.RATE_LIMITED);
        }
        const form = await findFormByLiveResultsToken(token);
        if (!form) {
          throw createGraphQLError('Live results not found', GRAPHQL_ERROR_CODES.NOT_FOUND);
        }
        return asAsyncIterable(liveInsightsPubSub.subscribe(form.id));
      },
      // Never leak which response changed to anonymous viewers.
      resolve: (payload: FieldAnalyticsUpdate) => ({ ...payload, responseId: null }),
    },
  },
};
