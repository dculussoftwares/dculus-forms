import type { BetterAuthContext } from '../../middleware/better-auth-middleware.js';
import { getFormById } from '../../services/formService.js';
import { trackOrgEvent } from '../../lib/productAnalyticsContext.js';
import { toRespondentForm } from '../../lib/respondentAccess.js';
import {
  canUseDrafts,
  discardResponseDraft,
  getResponseDraft,
  requireDraftAccess,
  saveResponseDraft,
} from '../../services/responseDraftService.js';

export interface SaveResponseDraftInput {
  formId: string;
  data: unknown;
  currentPageId?: string | null;
  baseVersion?: number | null;
}

type ResolverContext = { auth: BetterAuthContext };

/**
 * Save-and-resume for signed-in respondents. Every operation is scoped to
 * the caller's own draft (keyed on their session's user id, never on
 * anything the client sends) — the same "is this yours" model as
 * `myQuizResult`, not a builder permission check.
 */
export const responseDraftsResolvers = {
  Form: {
    myDraft: async (parent: any, _args: unknown, context: ResolverContext) => {
      const form = toRespondentForm(parent);
      if (!canUseDrafts(form, context.auth)) return null;
      return getResponseDraft(form.id, context.auth.user!.id);
    },
  },
  Mutation: {
    saveResponseDraft: async (_: unknown, { input }: { input: SaveResponseDraftInput }, context: ResolverContext) => {
      const form = await getFormById(input.formId);
      const userId = requireDraftAccess(form, context.auth);
      const result = await saveResponseDraft({
        formId: input.formId,
        userId,
        data: input.data,
        currentPageId: input.currentPageId,
        baseVersion: input.baseVersion,
      });
      // Only the save that created the draft (no base version, no conflict): later autosaves
      // of the same draft are not tracked. Respondents get no profileId.
      const isFirstSave = (input.baseVersion === null || input.baseVersion === undefined) && !result.conflict;
      if (isFirstSave && form) {
        trackOrgEvent('response_draft_saved', form.organizationId, { properties: { form_id: input.formId } });
      }
      return result;
    },
    discardResponseDraft: async (_: unknown, { formId }: { formId: string }, context: ResolverContext) => {
      const form = await getFormById(formId);
      const userId = requireDraftAccess(form, context.auth);
      return discardResponseDraft(formId, userId);
    },
  },
};
