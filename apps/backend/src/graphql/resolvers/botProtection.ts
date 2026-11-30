import { isBotProtectionEnabled } from '@dculus/types';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { createGraphQLError } from '#graphql-errors';
import { getFormById } from '../../services/formService.js';
import { issueBotPass } from '../../lib/botPass.js';
import { BOT_LIMITS, hitBotRateLimit } from '../../lib/botRateLimit.js';
import { MAX_TURNSTILE_TOKEN_LENGTH, verifyTurnstileToken } from '../../lib/turnstileService.js';

export interface BotChallengeContext {
  req?: { ip?: string };
}

export const botProtectionResolvers = {
  Mutation: {
    /**
     * Exchanges a solved Turnstile challenge for a short-lived pass that authorises file uploads
     * and the submission of one form. Public: respondents are anonymous.
     */
    verifyBotChallenge: async (
      _: unknown,
      { formId, token }: { formId: string; token: string },
      context: BotChallengeContext
    ) => {
      const form = await getFormById(formId);
      if (!form) {
        throw createGraphQLError('Form not found', GRAPHQL_ERROR_CODES.FORM_NOT_FOUND);
      }

      // No pass for a form that is not protected, so a pass can never outlive the owner's
      // decision to leave protection off and then start authorising a later-enabled form.
      if (!isBotProtectionEnabled(form.settings)) {
        return { botPass: null, expiresAt: null };
      }

      if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TURNSTILE_TOKEN_LENGTH) {
        throw createGraphQLError('Bot check failed', GRAPHQL_ERROR_CODES.BOT_CHECK_FAILED);
      }

      const ip = context.req?.ip;
      if (hitBotRateLimit(`verify:${ip ?? 'unknown'}`, BOT_LIMITS.verifiesPerIpPerWindow, BOT_LIMITS.windowMs)) {
        throw createGraphQLError('Too many bot checks, try again shortly', GRAPHQL_ERROR_CODES.RATE_LIMITED);
      }

      const verdict = await verifyTurnstileToken(token, ip);
      if (!verdict.ok) {
        throw createGraphQLError('Bot check failed', GRAPHQL_ERROR_CODES.BOT_CHECK_FAILED);
      }

      const { pass, expiresAt } = issueBotPass(form.id);
      return { botPass: pass, expiresAt: new Date(expiresAt).toISOString() };
    },
  },
};
