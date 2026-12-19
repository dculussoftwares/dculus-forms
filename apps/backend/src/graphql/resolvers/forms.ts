import {
  getFormByShortUrl,
  createForm,
  updateForm,
  deleteForm,
  regenerateShortUrl,
  duplicateForm as duplicateFormService,
} from '../../services/formService.js';
import { getTemplateById } from '../../services/templateService.js';
import { getFormMetadata, constructBackgroundImageUrl, constructBackgroundVideoUrl } from '../../services/formMetadataService.js';
import { BetterAuthContext, requireAuth, requireOrganizationMembership } from '../../middleware/better-auth-middleware.js';
import { checkFormAccess, PermissionLevel } from './formSharing.js';
import { generateId } from '@dculus/utils';
import { copyFileForForm } from '../../services/fileUploadService.js';
import { getFormSchemaFromHocuspocus } from '../../services/hocuspocus.js';
import { createFormFile } from '../../services/formFileService.js';
import { getResponseCount, countAllResponses, getDashboardResponseCounts } from '../../services/responseService.js';
import { analyticsService } from '../../services/analyticsService.js';
import { randomUUID } from 'crypto';
import { createGraphQLError, GraphQLError } from '#graphql-errors';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { sanitizeQuizSettings, resolvePageMode, PageModeType, type FormSettings } from '@dculus/types';
import { checkUsageExceeded } from '../../subscriptions/usageService.js';
import { logger } from '../../lib/logger.js';
import { shouldShowBranding } from '../../lib/branding.js';
import { trackOrgEvent, isOnlyLiveForm, isOnlyPublishedForm } from '../../lib/productAnalyticsContext.js';
import { countSchemaFields, deriveFormCreationSource } from '../../lib/productAnalyticsEvents.js';
import { enforceTimeWindow } from '../../lib/timeWindowEnforcement.js';
import { resolveAccessStatus, requiresRespondentIdentity } from '../../lib/accessControlEnforcement.js';
import { toRespondentForm } from '../../lib/respondentAccess.js';
import { getMyResponse } from '../../services/myResponseService.js';
import { canUseDrafts } from '../../services/responseDraftService.js';
import { formRepository } from '../../repositories/index.js';
import { listShareableQuestionLabels } from '../../services/liveInsightsService.js';
import { hasFormViewerAccess, requireFormViewerAccess } from '../../lib/formFieldAccess.js';
import {
  mergeFormSettings,
  hasAccessControlChanged,
  hasCollectRespondentEmailChanged,
} from '../../lib/formSettingsAccess.js';

// Sibling field resolvers on `Form` only see the raw `parent` DB row, not
// each other's resolved output, so both `accessStatus` and
// `formSchemaPublic` independently parse `parent.settings` via this helper.
const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

/**
 * Live-results link state for a form, or null unless the caller has EDITOR+
 * access (the token is a bearer secret for an unauthenticated page).
 */
async function getLiveResultsStateForEditor(
  formId: string,
  context: { auth?: BetterAuthContext | null }
): Promise<{ enabled: boolean; token: string | null } | null> {
  const userId = context?.auth?.user?.id;
  if (!userId) return null;
  try {
    const access = await checkFormAccess(userId, formId, PermissionLevel.EDITOR);
    if (!access.hasAccess) return null;
  } catch (error) {
    if (error instanceof GraphQLError) return null;
    throw error;
  }
  const row = await formRepository.findUnique({
    where: { id: formId },
    select: { liveResultsEnabled: true, liveResultsToken: true },
  });
  return row ? { enabled: !!row.liveResultsEnabled, token: row.liveResultsToken ?? null } : null;
}

/**
 * Why the form no longer accepts new responses (maximum reached or outside
 * its time window), as the error `formByShortUrl` would throw, or null.
 */
async function findSubmissionClosure(form: { id: string; settings?: FormSettings | null }) {
  const limits = form.settings?.submissionLimits;
  if (!limits) return null;
  if (limits.maxResponses?.enabled && (await countAllResponses(form.id)) >= limits.maxResponses.limit) {
    return createGraphQLError('Form has reached its maximum response limit', GRAPHQL_ERROR_CODES.MAX_RESPONSES_REACHED);
  }
  if (limits.timeWindow) {
    try {
      enforceTimeWindow(limits.timeWindow);
    } catch (error) {
      if (error instanceof GraphQLError) return error;
      throw error;
    }
  }
  return null;
}

function parseFormSettings(parent: any) {
  return parent.settings
    ? JSON.parse(typeof parent.settings === 'string' ? parent.settings : JSON.stringify(parent.settings))
    : null;
}

function getFormAccessStatus(parent: any, context: { auth: BetterAuthContext }) {
  const settings = parseFormSettings(parent);
  return resolveAccessStatus(settings?.accessControl, settings?.collectRespondentEmail, context.auth);
}

export const formsResolvers = {
  Query: {
    form: async (_: any, { id }: { id: string }, context: { auth: BetterAuthContext }) => {
      requireAuth(context.auth);

      // Check if user has access to this form
      const accessCheck = await checkFormAccess(context.auth.user!.id, id, PermissionLevel.VIEWER);
      if (!accessCheck.hasAccess) {
        throw createGraphQLError('Access denied: You do not have permission to view this form', GRAPHQL_ERROR_CODES.NO_ACCESS);
      }

      return accessCheck.form;
    },
    formByShortUrl: async (_: any, { shortUrl }: { shortUrl: string }, context: { auth: BetterAuthContext }) => {
      const form = await getFormByShortUrl(shortUrl);
      if (!form) throw createGraphQLError("Form not found", GRAPHQL_ERROR_CODES.FORM_NOT_FOUND);
      if (!form.isPublished) throw createGraphQLError("Form is not published", GRAPHQL_ERROR_CODES.FORM_NOT_PUBLISHED);

      // Check subscription usage limits
      const usageExceeded = await checkUsageExceeded(form.organizationId);
      if (usageExceeded.viewsExceeded) {
        throw createGraphQLError("Form view limit exceeded for this organization's subscription plan", GRAPHQL_ERROR_CODES.VIEW_LIMIT_EXCEEDED);
      }

      const closure = await findSubmissionClosure(form);
      if (!closure) return form;

      // A form that stopped taking new responses still opens for a signed-in
      // respondent who already answered, so they can see (and, while the
      // window is open, edit) what they sent. `closedReason` tells the viewer
      // not to offer a new response.
      if (await getMyResponse(toRespondentForm(form), context.auth)) {
        return { ...form, closedReason: closure.extensions.code };
      }
      throw closure;
    },
  },
  Form: {
    // Builder-only fields below (metadata, formSchema, createdBy,
    // responseCount, dashboardStats; `permissions` lives in formSharing.ts)
    // are reachable on the Form returned by the public `formByShortUrl`
    // query, so each one requires VIEWER+ access to the form. The public
    // viewer renders from `formSchemaPublic`, `settings`, `accessStatus` and
    // nothing about the organization or sharing configuration.
    metadata: async (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      const formId = parent.id;
      if (!(await hasFormViewerAccess(formId, context))) return null;
      const metadata = await getFormMetadata(formId);

      if (!metadata) {
        return null;
      }

      return {
        pageCount: metadata.pageCount,
        fieldCount: metadata.fieldCount,
        backgroundImageKey: metadata.backgroundImageKey,
        backgroundImageUrl: constructBackgroundImageUrl(metadata.backgroundImageKey),
        backgroundVideoKey: metadata.backgroundVideoKey,
        backgroundVideoUrl: constructBackgroundVideoUrl(metadata.backgroundVideoKey),
        backgroundDominantColor: metadata.backgroundDominantColor,
        lastUpdated: metadata.lastUpdated.toISOString(),
      };
    },
    // Live-results link state: EDITOR+ only (the token is a bearer secret for
    // an unauthenticated page), null for everyone else.
    liveResultsEnabled: async (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      const state = await getLiveResultsStateForEditor(parent.id, context);
      return state ? state.enabled : null;
    },
    liveResultsToken: async (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      const state = await getLiveResultsStateForEditor(parent.id, context);
      return state && state.enabled ? state.token : null;
    },
    // Labels of the questions a public live link would show (EDITOR+ only; titles, never answers).
    liveResultsQuestions: async (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      const state = await getLiveResultsStateForEditor(parent.id, context);
      if (!state) return null;
      const schema = (await getFormSchemaFromHocuspocus(parent.id)) ?? parent.formSchema ?? null;
      return listShareableQuestionLabels(schema);
    },
    formSchema: async (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      const formId = parent.id;
      if (!(await hasFormViewerAccess(formId, context))) return null;
      const schema = await getFormSchemaFromHocuspocus(formId);
      // Fall back to the DB column when Hocuspocus is unavailable (e.g. pool pressure timeout)
      return schema ?? parent.formSchema ?? null;
    },
    // This is the ONLY resolver the public form-viewer renders from
    // (apps/form-viewer/src/pages/FormViewer.tsx) — it is reachable by any
    // respondent, unauthenticated, before they submit anything. Every field's
    // optional `grading` (Native Quiz answer key: acceptedAnswers, pointValue,
    // etc. — see packages/types/src/quiz.ts) is stripped unconditionally
    // below, regardless of whether quiz mode is on, because leaking it here
    // would hand out the answer key to every respondent ahead of submission.
    // `Form.formSchema` (above) is the builder-only counterpart and keeps
    // `grading` intact for authors.
    //
    // The other two surfaces that read form structure are already safe and
    // need no stripping:
    //   - The Hocuspocus Y.doc (services/hocuspocus.ts) is builder-only —
    //     form-viewer never opens a Y.js connection; only the authenticated
    //     builder does, via CollaborationManager, which sends a bearer token
    //     (apps/form-app/src/store/collaboration/CollaborationManager.ts).
    //   - `Form.settings` (below) is a typed GraphQL object (see
    //     `type FormSettings` in schema.ts), so a client only ever receives
    //     the subfields it explicitly selects in its query — there is no
    //     JSON blob to accidentally over-expose a new settings key through.
    formSchemaPublic: async (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      // Withhold form structure while access control isn't satisfied — this
      // is what lets `formByShortUrl` return a gate-able Form instead of a
      // hard error, so form-viewer can render an appropriate sign-in prompt.
      if (getFormAccessStatus(parent, context) !== 'OPEN') return null;

      const formId = parent.id;
      const schema = await getFormSchemaFromHocuspocus(formId);
      const raw = schema ?? parent.formSchema ?? null;
      if (!raw?.pages) return raw;
      return {
        ...raw,
        pages: raw.pages.map((page: any) => ({
          ...page,
          fields: (page.fields || [])
            .filter((f: any) => !f.deleted)
            .map((f: any) => {
              if (!('grading' in f)) return f;
              const fieldWithoutGrading = { ...f };
              delete fieldWithoutGrading.grading;
              return fieldWithoutGrading;
            }),
        })),
      };
    },
    accessStatus: (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      return getFormAccessStatus(parent, context);
    },
    // Public: whether the viewer shows the "Powered by Dculus" banner (free plans).
    showBranding: (parent: any) => shouldShowBranding(parent.organizationId),
    // The caller's OWN verified email, straight from their validated session
    // — never a lookup keyed by anything the client sent, so there is no way
    // to read another respondent's identity through this. Scoped to forms
    // that actually capture respondent identity; every other form returns
    // null even for a signed-in caller (nothing to disclose). Returned even
    // when the domain allowlist rejects this caller (accessStatus
    // DOMAIN_REJECTED) so the "you can't respond" screen can name the
    // account that needs switching.
    respondentEmail: (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      const settings = parseFormSettings(parent);
      if (!requiresRespondentIdentity(settings?.accessControl, settings?.collectRespondentEmail)) {
        return null;
      }
      return context.auth.user?.email ?? null;
    },
    // Same session-only, same scoping as `respondentEmail` — the caller's own
    // avatar, never anyone else's. Cosmetic only.
    respondentImage: (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      const settings = parseFormSettings(parent);
      if (!requiresRespondentIdentity(settings?.accessControl, settings?.collectRespondentEmail)) {
        return null;
      }
      return context.auth.user?.image ?? null;
    },
    // The caller's own session account on forms that save progress to it (see
    // schema), including forms that don't require sign-in. Gated like the
    // draft itself, so it is null when the caller couldn't save a draft.
    signedInEmail: (parent: any, _args: any, context: { auth: BetterAuthContext }) =>
      canUseDrafts(toRespondentForm(parent), context.auth) ? context.auth.user?.email ?? null : null,
    signedInImage: (parent: any, _args: any, context: { auth: BetterAuthContext }) =>
      canUseDrafts(toRespondentForm(parent), context.auth) ? context.auth.user?.image ?? null : null,
    settings: (parent: any) => {
      // Parse JSON settings from database or return null if no settings
      if (parent.settings) {
        return JSON.parse(typeof parent.settings === 'string' ? parent.settings : JSON.stringify(parent.settings));
      }
      return null;
    },
    createdBy: async (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      await requireFormViewerAccess(parent.id, context);
      return parent.createdBy;
    },
    // Internal configuration: reachable through the public `formByShortUrl`
    // query, so only members with access to the form may read it.
    organization: async (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      await requireFormViewerAccess(parent.id, context);
      return parent.organization;
    },
    sharingScope: async (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      await requireFormViewerAccess(parent.id, context);
      return parent.sharingScope;
    },
    defaultPermission: async (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      await requireFormViewerAccess(parent.id, context);
      return parent.defaultPermission;
    },
    responseCount: async (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      await requireFormViewerAccess(parent.id, context);
      // P3-02: Return pre-fetched _count when available (avoids N+1 on list queries).
      // Fall back to a direct COUNT query for single-form queries where _count is absent.
      if (parent._count?.responses !== undefined) return parent._count.responses;
      return getResponseCount(parent.id);
    },
    dashboardStats: async (parent: any, _args: any, context: { auth: BetterAuthContext }) => {
      const formId = parent.id;
      if (!(await hasFormViewerAccess(formId, context))) return null;

      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const yesterday = new Date(today.getTime() - 1 * 24 * 60 * 60 * 1000);
      const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
      const twoWeeksAgo = new Date(today.getTime() - 14 * 24 * 60 * 60 * 1000);
      const monthAgo = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);

      const [responseCounts, viewCounts, averageCompletionTime] = await Promise.all([
        getDashboardResponseCounts(formId, { today, weekAgo, monthAgo, yesterday, twoWeeksAgo }),
        analyticsService.getDashboardViewCounts(formId, { weekAgo, twoWeeksAgo }),
        analyticsService.getAverageCompletionTime(formId),
      ]);

      const {
        today: responsesToday,
        thisWeek: responsesThisWeek,
        thisMonth: responsesThisMonth,
        total: totalResponses,
        yesterday: responsesYesterday,
        lastWeek: responsesLastWeek,
      } = responseCounts;
      const { total: totalViews, thisWeek: viewsThisWeek, lastWeek: viewsLastWeek } = viewCounts;

      const responseRate = totalViews > 0 ? Math.min(100, (totalResponses / totalViews) * 100) : 0;

      const trendResponsesToday =
        responsesYesterday === 0
          ? null
          : ((responsesToday - responsesYesterday) / responsesYesterday) * 100;

      const trendThisWeek =
        responsesLastWeek === 0
          ? null
          : ((responsesThisWeek - responsesLastWeek) / responsesLastWeek) * 100;

      const rateThisWeek = viewsThisWeek > 0 ? Math.min(100, (responsesThisWeek / viewsThisWeek) * 100) : 0;
      const rateLastWeek = viewsLastWeek > 0 ? Math.min(100, (responsesLastWeek / viewsLastWeek) * 100) : 0;
      const trendResponseRate =
        viewsThisWeek < 10 || viewsLastWeek < 10
          ? null
          : rateThisWeek - rateLastWeek;

      return {
        averageCompletionTime,
        responseRate,
        responsesToday,
        responsesThisWeek,
        responsesThisMonth,
        trendResponsesToday,
        trendThisWeek,
        trendResponseRate,
      };
    },
  },
  Mutation: {
    createForm: async (
      _: any,
      { input }: { input: { templateId?: string; formSchema?: any; pageMode?: string | null; title: string; description?: string; organizationId: string; settings?: FormSettings } },
      context: { auth: BetterAuthContext }
    ) => {
      // 🔒 SECURITY: Verify user is a member of the target organization
      await requireOrganizationMembership(context.auth, input.organizationId);

      // ✅ VALIDATION: title and description length
      if (!input.title || input.title.trim().length === 0) {
        throw createGraphQLError('Title is required', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }
      if (input.title.length > 500) {
        throw createGraphQLError('Title must be 500 characters or less', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }
      if (input.description && input.description.length > 5000) {
        throw createGraphQLError('Description must be 5000 characters or less', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }

      // Quiz is a free, opt-in feature (no plan gating — see epic #289 D8).
      // `settings` is optional so every pre-existing caller (CreateFormPopover,
      // the template flow, tests) is unaffected; only sanitize when the quiz
      // wizard step actually sends a `settings.quiz` payload.
      let settings: FormSettings | undefined = undefined;
      const incomingQuiz = input.settings?.quiz;
      if (incomingQuiz !== undefined) {
        const sanitizedQuiz = sanitizeQuizSettings(incomingQuiz);
        if (!sanitizedQuiz) {
          throw createGraphQLError(
            'Invalid quiz settings: check the pass threshold, grade release, and (if scheduled) releaseAt',
            GRAPHQL_ERROR_CODES.BAD_USER_INPUT
          );
        }
        settings = { ...input.settings, quiz: sanitizedQuiz };
      } else if (input.settings) {
        settings = input.settings;
      }

      // ✅ VALIDATION: Ensure exactly one of templateId or formSchema is provided
      const hasTemplateId = !!input.templateId;
      const hasFormSchema = !!input.formSchema;

      if (!hasTemplateId && !hasFormSchema) {
        throw createGraphQLError('Either templateId or formSchema must be provided', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }

      if (hasTemplateId && hasFormSchema) {
        throw createGraphQLError('Cannot provide both templateId and formSchema', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }
      // The wizard's Form style choice for a template; a formSchema carries its own layout.pageMode
      const requestedPageMode = input.pageMode ?? undefined;
      if (requestedPageMode !== undefined) {
        if (!hasTemplateId) {
          throw createGraphQLError('pageMode is only accepted with templateId', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
        }
        if (requestedPageMode !== PageModeType.MULTIPAGE && requestedPageMode !== PageModeType.CARDS) {
          throw createGraphQLError('pageMode must be "multipage" or "cards"', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
        }
      }

      // Generate form ID upfront
      const newFormId = generateId();

      let formSchema: any;
      let templateInfo: { id: string; slug: string | null; category: string | null; isPublic: boolean } | null = null;

      // 📋 Get schema from template OR use provided schema
      if (hasTemplateId) {
        // Existing flow: Fetch template and clone schema
        const template = await getTemplateById(input.templateId!);
        if (!template) {
          throw createGraphQLError('Template not found', GRAPHQL_ERROR_CODES.TEMPLATE_NOT_FOUND);
        }
        formSchema = JSON.parse(JSON.stringify(template.formSchema));
        if (requestedPageMode !== undefined) {
          formSchema.layout = { ...(formSchema.layout ?? {}), pageMode: requestedPageMode };
        }
        templateInfo = {
          id: template.id,
          slug: (template as { slug?: string | null }).slug ?? null,
          category: template.category ?? null,
          isPublic: Boolean((template as { isPublic?: boolean }).isPublic),
        };

        // Native Quiz (epic #289): FormTemplate has no dedicated settings
        // column, so a quiz template (e.g. seed-templates.ts's "General
        // Knowledge Quiz") carries its quiz policy as an extra top-level
        // `settings` key inside formSchema — serializeFormSchema/
        // deserializeFormSchema round-trip unknown keys unchanged, so it
        // survives storage. Apply it to the new form here so a form created
        // from a quiz template is actually quiz-enabled, then strip the
        // carrier key back out — it was never a real part of the schema.
        // Only fills in `quiz`: checked on `settings?.quiz` (not `settings`)
        // so a caller sending other settings (e.g. collectRespondentEmail)
        // without an explicit quiz policy still gets the template's quiz
        // settings, and an explicitly supplied settings.quiz always wins.
        if (settings?.quiz === undefined && formSchema.settings?.quiz !== undefined) {
          const sanitizedQuiz = sanitizeQuizSettings(formSchema.settings.quiz);
          if (sanitizedQuiz) {
            settings = { ...settings, quiz: sanitizedQuiz };
          }
        }
        delete formSchema.settings;
      } else {
        // New flow: Use provided schema with validation
        formSchema = input.formSchema;

        // Validate schema structure
        if (!formSchema.pages || !Array.isArray(formSchema.pages)) {
          throw createGraphQLError('Invalid formSchema: pages array is required', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
        }

        if (!formSchema.layout || typeof formSchema.layout !== 'object') {
          throw createGraphQLError('Invalid formSchema: layout object is required', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
        }

        // Ensure backgroundImageKey is initialized
        if (!formSchema.layout.backgroundImageKey) {
          formSchema.layout.backgroundImageKey = '';
        }
      }

      // D9 guardrail (epic #289 Story 17, #321): 'afterReview'/'scheduled'
      // grade release can only ever be delivered to a respondent the form
      // can identify later. Checked against the FINAL settings (after the
      // template-carried quiz merge above), not just the raw input, since a
      // template can supply a quiz policy without accessControl — but every
      // shipped template defaults to 'immediate', so this never fires for
      // the existing template flow.
      if (
        settings?.quiz?.enabled &&
        (settings.quiz.gradeRelease === 'afterReview' || settings.quiz.gradeRelease === 'scheduled') &&
        !requiresRespondentIdentity(settings?.accessControl, settings?.collectRespondentEmail)
      ) {
        throw createGraphQLError(
          'Deferred grade release ("afterReview" or "scheduled") requires respondent identity — enable sign-in (access control) or respondent email collection first',
          GRAPHQL_ERROR_CODES.BAD_USER_INPUT
        );
      }

      // Track if we need to create FormFile record after form creation
      let copiedFileInfo: any = null;

      // Always copy background images from templates to ensure unique keys for each form
      // Check for both truthy value AND non-empty string
      if (formSchema.layout && formSchema.layout.backgroundImageKey && formSchema.layout.backgroundImageKey.trim() !== '') {
        try {
          // Always copy the background image to create a unique key with formId
          const copiedFile = await copyFileForForm(formSchema.layout.backgroundImageKey, newFormId);

          // Update the form schema with the new unique key
          formSchema.layout.backgroundImageKey = copiedFile.key;

          // Store file info to create FormFile record AFTER form is created
          copiedFileInfo = copiedFile;
        } catch (copyError) {
          logger.error('Error copying background image:', copyError);
          // Continue with form creation even if image copy fails
          // But remove the backgroundImageKey to avoid broken references
          formSchema.layout.backgroundImageKey = '';
        }
      } else {
        // Ensure backgroundImageKey is set to empty string if not present
        if (formSchema.layout) {
          formSchema.layout.backgroundImageKey = formSchema.layout.backgroundImageKey || '';
        }
      }

      const formData = {
        id: newFormId,
        title: input.title,
        description: input.description,
        shortUrl: '', // Will be generated in createForm service
        isPublished: false,
        organizationId: input.organizationId,
        createdById: context.auth.user!.id,
        settings,
      };

      // Create the form first (this creates the database record)
      // Forms started from a template take the organisation's default brand kit
      const newForm = await createForm(formData, formSchema, { useDefaultBrandKit: hasTemplateId });

      const userId = context.auth.user!.id;
      trackOrgEvent('form_created', input.organizationId, {
        profileId: userId,
        properties: {
          form_id: newFormId,
          source: deriveFormCreationSource({
            hasTemplateId,
            quizEnabled: Boolean(settings?.quiz?.enabled),
            fieldCount: countSchemaFields(formSchema),
          }),
          field_count: countSchemaFields(formSchema),
          template_id: templateInfo?.id,
          quiz: Boolean(settings?.quiz?.enabled),
          page_mode: resolvePageMode(formSchema?.layout),
        },
        extra: async () => ({ is_first: await isOnlyLiveForm(input.organizationId) }),
      });
      if (templateInfo) {
        // `source` (dculus.com link vs in-app gallery) is only known in the browser; is_public
        // tells the public-gallery templates apart.
        trackOrgEvent('template_used', input.organizationId, {
          profileId: userId,
          properties: {
            form_id: newFormId,
            template_id: templateInfo.id,
            slug: templateInfo.slug ?? undefined,
            category: templateInfo.category ?? undefined,
            is_public: templateInfo.isPublic,
          },
        });
      }

      // NOW create the FormFile record after the form exists in the database
      if (copiedFileInfo) {
        try {
          await createFormFile({
            id: randomUUID(),
            key: copiedFileInfo.key,
            type: 'FormBackground',
            formId: newFormId,
            originalName: copiedFileInfo.originalName,
            url: copiedFileInfo.url,
            size: copiedFileInfo.size,
            mimeType: copiedFileInfo.mimeType,
          });
        } catch (formFileError) {
          logger.error('Error creating FormFile record:', formFileError);
          // Don't fail the entire operation if FormFile creation fails
        }
      }

      return newForm;
    },
    updateForm: async (_: any, { id, input }: { id: string; input: any }, context: { auth: BetterAuthContext }) => {
      requireAuth(context.auth);

      // Analyze input to determine required permission level
      const hasProp = (prop: string) =>
        Object.prototype.hasOwnProperty.call(input, prop);
      const hasLayoutChanges =
        ['title', 'description', 'settings'].some(hasProp);
      const hasCriticalChanges =
        ['isPublished', 'shortUrl', 'organizationId'].some(hasProp);

      // Determine required permission level based on update type
      let requiredPermission: string = PermissionLevel.EDITOR;

      if (hasCriticalChanges) {
        // Critical changes like publishing, URL changes, org changes require OWNER
        requiredPermission = PermissionLevel.OWNER;
      } else if (hasLayoutChanges) {
        // Layout and content changes require EDITOR
        requiredPermission = PermissionLevel.EDITOR;
      }

      // Check if user has required access level
      const accessCheck = await checkFormAccess(context.auth.user!.id, id, requiredPermission as any);
      if (!accessCheck.hasAccess) {
        const permissionName = requiredPermission === 'OWNER' ? 'owner' : 'editor';
        throw createGraphQLError(`Access denied: ${permissionName} permissions required for this type of update`, GRAPHQL_ERROR_CODES.NO_ACCESS);
      }

      // Additional validation for specific fields
      if (hasProp('organizationId') && input.organizationId !== accessCheck.form.organizationId) {
        // Only allow moving forms within same organization for now
        throw createGraphQLError('Access denied: Cannot transfer form to different organization', GRAPHQL_ERROR_CODES.NO_ACCESS);
      }

      if (hasProp('createdById')) {
        throw createGraphQLError('Access denied: Cannot change form ownership through update', GRAPHQL_ERROR_CODES.NO_ACCESS);
      }

      // `settings` is persisted as one JSON column, so it is a full replacement.
      // Merge the incoming keys over the PERSISTED settings (absent key =
      // unchanged) before any comparison or write; otherwise an EDITOR could
      // erase the OWNER-only keys below simply by omitting them.
      const persistedSettings = (accessCheck.form.settings as any) ?? null;
      const rawIncomingSettings = input.settings;
      if (rawIncomingSettings === null) {
        delete input.settings;
      } else if (rawIncomingSettings !== undefined) {
        input.settings = mergeFormSettings(persistedSettings, rawIncomingSettings) as FormSettings;
      }

      // 🔒 Access control (who can respond) is security-relevant, so changing
      // it specifically requires OWNER — even though `settings` as a whole is
      // an EDITOR-level field. Compared against the PERSISTED value (not mere
      // presence of the key): useFormSettings.ts always resends the full
      // settings object on every save, so `input.settings.accessControl`
      // would otherwise be present on every unrelated settings save too,
      // once a form has ever visited the Access Control tab.
      const incomingAccessControl = rawIncomingSettings?.accessControl;
      if (input.settings) {
        if (hasAccessControlChanged(persistedSettings, input.settings) && accessCheck.permission !== PermissionLevel.OWNER) {
          throw createGraphQLError(
            'Access denied: owner permissions required to change who can respond to this form',
            GRAPHQL_ERROR_CODES.NO_ACCESS
          );
        }
      }

      if (incomingAccessControl) {
        if (incomingAccessControl.allowedDomains) {
          for (const domain of incomingAccessControl.allowedDomains) {
            if (typeof domain !== 'string' || !DOMAIN_RE.test(domain)) {
              throw createGraphQLError(
                `"${domain}" is not a valid domain (expected e.g. "example.com")`,
                GRAPHQL_ERROR_CODES.BAD_USER_INPUT
              );
            }
          }
          incomingAccessControl.allowedDomains = incomingAccessControl.allowedDomains.map((d: string) => d.toLowerCase());
        }
      }

      // 🔒 Collecting a verified respondent email is equally privacy-relevant
      // even when it doesn't restrict who may respond, so it's gated the same
      // OWNER-only way, compared against the persisted value for the same
      // reason as accessControl above.
      const incomingCollectEmail = rawIncomingSettings?.collectRespondentEmail;
      if (
        input.settings &&
        hasCollectRespondentEmailChanged(persistedSettings, input.settings) &&
        accessCheck.permission !== PermissionLevel.OWNER
      ) {
        throw createGraphQLError(
          'Access denied: owner permissions required to change respondent email collection settings',
          GRAPHQL_ERROR_CODES.NO_ACCESS
        );
      }

      // ✅ VALIDATION: title and description length
      if (hasProp('title')) {
        if (!input.title || input.title.trim().length === 0) {
          throw createGraphQLError('Title cannot be empty', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
        }
        if (input.title.length > 500) {
          throw createGraphQLError('Title must be 500 characters or less', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
        }
      }
      if (hasProp('description') && input.description && input.description.length > 5000) {
        throw createGraphQLError('Description must be 5000 characters or less', GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
      }

      // `responseCopy.mode` is a plain GraphQL String (no enum), so reject anything
      // other than the two values the consent-gating logic understands — an
      // unvalidated value would otherwise be treated as 'always' by responseCopyService.
      const responseCopyMode = rawIncomingSettings?.responseCopy?.mode;
      if (responseCopyMode !== undefined && responseCopyMode !== 'always' && responseCopyMode !== 'respondentChoice') {
        throw createGraphQLError(
          "responseCopy.mode must be 'always' or 'respondentChoice'",
          GRAPHQL_ERROR_CODES.BAD_USER_INPUT
        );
      }

      // Quiz is a free, opt-in feature (no plan gating — see epic #289 D8).
      // Sanitize at the trust boundary: an invalid shape (e.g. gradeRelease
      // 'scheduled' without a releaseAt) is rejected rather than silently
      // persisted, so the panel's save fails loudly instead of corrupting
      // settings.quiz.
      const incomingQuiz = rawIncomingSettings?.quiz;
      if (incomingQuiz !== undefined) {
        const sanitizedQuiz = sanitizeQuizSettings(incomingQuiz);
        if (!sanitizedQuiz) {
          throw createGraphQLError(
            'Invalid quiz settings: check the pass threshold, grade release, and (if scheduled) releaseAt',
            GRAPHQL_ERROR_CODES.BAD_USER_INPUT
          );
        }
        input.settings!.quiz = sanitizedQuiz;
      }

      // D9 guardrail (epic #289 Story 17, #321): 'afterReview'/'scheduled'
      // grade release can only ever be delivered to a respondent the form
      // can identify later. `updateForm` is a partial update, so identity
      // capture may not be part of THIS payload — fall back to the
      // persisted value for anything this call doesn't touch, mirroring the
      // incoming-vs-current pattern used for accessControl/collectRespondentEmail
      // above.
      const effectiveQuiz = input.settings?.quiz ?? (accessCheck.form.settings as any)?.quiz;
      if (
        effectiveQuiz?.enabled &&
        (effectiveQuiz.gradeRelease === 'afterReview' || effectiveQuiz.gradeRelease === 'scheduled')
      ) {
        const effectiveAccessControl =
          incomingAccessControl !== undefined
            ? incomingAccessControl
            : (accessCheck.form.settings as any)?.accessControl;
        const effectiveCollectRespondentEmail =
          incomingCollectEmail !== undefined
            ? incomingCollectEmail
            : (accessCheck.form.settings as any)?.collectRespondentEmail;
        if (!requiresRespondentIdentity(effectiveAccessControl, effectiveCollectRespondentEmail)) {
          throw createGraphQLError(
            'Deferred grade release ("afterReview" or "scheduled") requires respondent identity — enable sign-in (access control) or respondent email collection first',
            GRAPHQL_ERROR_CODES.BAD_USER_INPUT
          );
        }
      }

      const updateData = {
        ...input,
        updatedAt: new Date(),
      };
      const updatedForm = await updateForm(id, updateData, context.auth.user!.id);
      const organizationId = accessCheck.form.organizationId;
      if (input.isPublished === true && !accessCheck.form.isPublished) {
        trackOrgEvent('form_published', organizationId, {
          profileId: context.auth.user!.id,
          properties: { form_id: id, has_brand_kit: Boolean((accessCheck.form as { brandKitId?: string | null }).brandKitId) },
          extra: async () => ({ is_first: await isOnlyPublishedForm(organizationId, id) }),
        });
      } else if (input.isPublished === false && accessCheck.form.isPublished) {
        trackOrgEvent('form_unpublished', organizationId, {
          profileId: context.auth.user!.id,
          properties: { form_id: id },
        });
      }
      if (input.settings?.quiz?.enabled === true && !(persistedSettings as FormSettings | null)?.quiz?.enabled) {
        trackOrgEvent('quiz_enabled', organizationId, {
          profileId: context.auth.user!.id,
          properties: { form_id: id, grade_release: input.settings.quiz.gradeRelease },
        });
      }
      return updatedForm;
    },
    deleteForm: async (_: any, { id }: { id: string }, context: { auth: BetterAuthContext }) => {
      requireAuth(context.auth);

      // Check if user has OWNER access to delete this form
      const accessCheck = await checkFormAccess(context.auth.user!.id, id, PermissionLevel.OWNER);
      if (!accessCheck.hasAccess) {
        throw createGraphQLError('Access denied: Only the form owner can delete this form', GRAPHQL_ERROR_CODES.NO_ACCESS);
      }

      const deleted = await deleteForm(id, context.auth.user!.id);
      if (deleted) {
        trackOrgEvent('form_deleted', accessCheck.form.organizationId, {
          profileId: context.auth.user!.id,
          properties: { form_id: id, was_published: Boolean(accessCheck.form.isPublished) },
        });
      }
      return deleted;
    },
    regenerateShortUrl: async (_: any, { id }: { id: string }, context: { auth: BetterAuthContext }) => {
      requireAuth(context.auth);

      // 🔒 SECURITY: Check if user has OWNER access to regenerate URL
      // Regenerating URL breaks all existing shared links - this is a critical operation
      const accessCheck = await checkFormAccess(context.auth.user!.id, id, PermissionLevel.OWNER);
      if (!accessCheck.hasAccess) {
        throw createGraphQLError('Access denied: Only form owners can regenerate the URL (this breaks all existing shared links)', GRAPHQL_ERROR_CODES.NO_ACCESS);
      }

      return await regenerateShortUrl(id);
    },
    duplicateForm: async (_: any, { id }: { id: string }, context: { auth: BetterAuthContext }) => {
      requireAuth(context.auth);

      // The copy carries the form's automations, plugins and PDF templates (credentials stripped), so
      // it is a write-level operation: it needs EDITOR, not just the VIEWER read access.
      // The duplicate is always a fresh PRIVATE draft owned by the caller; no permissions are inherited.
      const accessCheck = await checkFormAccess(context.auth.user!.id, id, PermissionLevel.EDITOR);
      if (!accessCheck.hasAccess) {
        throw createGraphQLError('Access denied: You need EDITOR access to duplicate this form', GRAPHQL_ERROR_CODES.NO_ACCESS);
      }

      return await duplicateFormService(id, context.auth.user!.id);
    },
  },
};
