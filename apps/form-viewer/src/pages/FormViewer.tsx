import React, { useState, useRef, useMemo, useCallback, useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { useBrandFavicon } from '../hooks/useBrandFavicon';
import { useParams } from 'react-router';
import { useQuery, useMutation } from '@apollo/client/react';
import { CombinedGraphQLErrors } from '@apollo/client';
import { Button, FormRenderer, LoadingSpinner, useFormResponseStore, type UploadFileOptions } from '@dculus/ui';
import {
  deserializeFormSchema,
  extractEmailFields,
  FieldType,
  isOneResponsePerRespondent,
  isBotProtectionEnabled,
  isRespondentEditEnabled,
  isSaveProgressEnabled,
} from '@dculus/types';
import { RendererMode, trackEvent } from '@dculus/utils';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { EDIT_MY_RESPONSE, GET_FORM_BY_SHORT_URL, SUBMIT_RESPONSE, type MyResponseData } from '../graphql/queries';
import { useFormAnalytics } from '../hooks/useFormAnalytics';
import { cardStepProgress } from '../lib/cardStepProgress';
import { useFormSubmissionAnalytics } from '../hooks/useFormSubmissionAnalytics';
import { useBotChallenge } from '../hooks/useBotChallenge';
import { useSubmitState } from '../hooks/useSubmitState';
import { useConnectionRetry } from '../hooks/useConnectionRetry';
import { useSubmissionKey } from '../hooks/useSubmissionKey';
import { useDeviceDraft } from '../hooks/useDeviceDraft';
import { readDeviceDraft } from '../lib/deviceDraft';
import { withoutNulls } from '../lib/withoutNulls';
import { botErrorFromGraphQL, graphQLErrorCode, isBotChallengeError } from '../lib/turnstile';
import { getCdnEndpoint, getUploadUrl } from '../lib/config';
import { buildCompletionTimeInput } from '../lib/completionTime';
import { getFormErrorMessage, isUnavailableError, isAccessControlError } from '../lib/formError';
import { usePageMeta } from '../hooks/usePageMeta';
import { viewerShellLabels, truncateTitle } from '../locales/viewerShell';
import {
  quizResultLabels,
  quizResultLinkLabel,
  quizResultLinkDescription,
  quizResultLinkCopyLabel,
  quizResultLinkCopiedLabel,
  quizResultLinkOpenLabel,
} from '../locales/quizResult';
import SignInGate from '../components/SignInGate';
import AccessDeniedScreen from '../components/AccessDeniedScreen';
import PoweredByBanner from '../components/PoweredByBanner';
import RespondentBadge from '../components/RespondentBadge';
import SaveProgressPrompt from '../components/SaveProgressPrompt';
import OfflineSubmitNotice from '../components/OfflineSubmitNotice';
import { saveProgressLabels } from '../locales/saveProgress';
import { signOut } from '../lib/auth-client';
import DraftNotice, { DraftSaveStatusText } from '../components/DraftNotice';
import { useResponseDraft, type ResponseDraft } from '../hooks/useResponseDraft';
import { buildPageResponses, classicEditSchema, resolveResumePosition, type DraftData, type PageResponses } from '../lib/draftData';
import { clearPendingAnswers, readCurrentAnswers, readCurrentFileAnswers, takePendingAnswers } from '../lib/pendingAnswers';
import { EMPTY_PREFILL, mergePrefillWithDraft, readViewerPrefill, seedPrefillIntoStore } from '../lib/prefill';
import AlreadyRespondedScreen from '../components/AlreadyRespondedScreen';
import FormStatusScreen, { VIEWPORT_HEIGHT } from '../components/FormStatusScreen';
import MyResponseNotice from '../components/MyResponseNotice';
import MyResponseSummary from '../components/MyResponseSummary';
import { myResponseLabels } from '../locales/myResponse';
import { formatDate } from '../lib/dateFormat';
import {
  createSharedUploads,
  describeUploadWait,
  hasPendingFiles,
  uploadFormResponseFile,
  uploadPendingFiles,
  validateFiles,
} from '../lib/uploads';
import {
  NETWORK_FAILURE_MESSAGE,
  isBrowserOffline,
  isNetworkFailure,
  isUnansweredSubmit,
  withSubmissionTimeout,
} from '../lib/submission';


const isResponseCopyMode = (mode: string): mode is 'always' | 'respondentChoice' =>
  mode === 'always' || mode === 'respondentChoice';

/** What the signed-in respondent is looking at: the form, their response, or an edit of it. */
type RespondentView = 'form' | 'review' | 'edit';

export interface FormViewerProps {
  /**
   * Form Embed v1 — render for a host page's iframe instead of a full window:
   * the shell hugs its content (so the host can size the frame), overlays are
   * contained rather than viewport-fixed, and every state renders compact.
   * Set only by `EmbedFormViewer`; `/f/:shortUrl` leaves it undefined.
   */
  embedded?: boolean;
  /**
   * Called after a successful submission so an embedded host can be notified.
   * Deliberately given no arguments — no answer data may cross the frame.
   */
  onSubmitted?: () => void;
  /**
   * Set false to render the form without recording a view or a start time.
   * Only the owner's own embed preview does this — see EmbedPreview.
   */
  trackAnalytics?: boolean;
  /**
   * Fires with the visible page's id on first render and on every page
   * change. The embed uses it to ask the host to bring the frame back into
   * view when a new page starts above the fold.
   */
  onPageNavigated?: (pageId: string) => void;
}

const FormViewer: React.FC<FormViewerProps> = ({
  embedded = false,
  onSubmitted,
  trackAnalytics = true,
  onPageNavigated,
}) => {
  const { shortUrl } = useParams<{ shortUrl: string }>();
  const cdnEndpoint = getCdnEndpoint();
  // The submit lifecycle (idle → submitting → waiting | error | success) with its double-submit guard.
  const submit = useSubmitState();
  // Idempotency key of the submit attempt in progress, kept in this tab across
  // retries and reloads (the server may already have stored the response),
  // dropped once the server answers either way or the respondent starts over.
  const submissionKey = useSubmissionKey();
  // The answers of the submit waiting for the connection, for the retry.
  const pendingSubmitRef = useRef<{ formId: string; responses: Record<string, unknown> } | null>(null);
  const submissionState = submit.state.status;
  const submissionMessage = submit.state.status === 'error' ? submit.state.message : '';
  const thankYouData = submit.state.status === 'success' ? submit.state.thankYou : null;
  const [hasStartedForm, setHasStartedForm] = useState<boolean>(false);
  const [sendResponseCopy, setSendResponseCopy] = useState<boolean>(false);
  // Set when a submit fails with SIGN_IN_REQUIRED/EMAIL_DOMAIN_NOT_ALLOWED
  // (token expired/revoked mid-fill) — renders the gate as an overlay ON TOP
  // of the still-mounted FormRenderer so in-progress answers survive.
  const [needsReauth, setNeedsReauth] = useState<boolean>(false);

  const { loading, error, data, refetch } = useQuery(GET_FORM_BY_SHORT_URL, {
    variables: { shortUrl: shortUrl || '' },
    skip: !shortUrl,
  });

  // Tab title and share tags follow the form (capped like the share image's); the `/f/*` link-preview
  // worker covers crawlers, this covers the legacy `/:shortUrl` route and the browser tab.
  const loadedTitle = data?.formByShortUrl?.title;
  usePageMeta({
    title: loadedTitle ? truncateTitle(loadedTitle) : undefined,
    share: !!loadedTitle && !embedded,
  });

  const [submitResponse] = useMutation(SUBMIT_RESPONSE);
  const [editMyResponse] = useMutation(EDIT_MY_RESPONSE);

  // The respondent's own latest response: from the form query until this
  // page submits or edits one, then the mutation's copy.
  const [myResponseOverride, setMyResponseOverride] = useState<MyResponseData | null | undefined>(undefined);

  // Track form analytics when form is loaded
  const { trackFormStartTime, trackStepProgress, startNewView } = useFormAnalytics({
    formId: data?.formByShortUrl?.id || '',
    enabled: trackAnalytics && !!data?.formByShortUrl?.id,
  });

  // Hook for gathering submission analytics data
  const { getSubmissionAnalyticsData } = useFormSubmissionAnalytics({
    formId: data?.formByShortUrl?.id || '',
    enabled: trackAnalytics && !!data?.formByShortUrl?.id,
  });

  // Memoized deserialization — placed here (before any early returns) to satisfy Rules of Hooks
  const rawSchema = data?.formByShortUrl?.formSchemaPublic;
  const formSchema = useMemo(
    () => (rawSchema ? deserializeFormSchema(rawSchema) : null),
    [rawSchema]
  );
  // Editing a submitted response always uses the classic paged layout, even on card forms.
  const [view, setView] = useState<RespondentView>('form');
  const rendererSchema = useMemo(
    () => (formSchema && view === 'edit' ? classicEditSchema(formSchema) : formSchema),
    [formSchema, view]
  );
  // The brand kit's mark as the tab icon
  useBrandFavicon(formSchema?.layout?.tokens?.markKey, cdnEndpoint);

  // The question each field asks, so an upload failure at submit names it.
  const fieldLabelOf = useMemo(() => {
    const labels = new Map<string, string>();
    for (const page of formSchema?.pages ?? []) {
      for (const field of page.fields) {
        const label = (field as { label?: unknown }).label;
        if (typeof label === 'string' && label.trim()) labels.set(field.id, label);
      }
    }
    return (fieldId: string) => labels.get(fieldId);
  }, [formSchema]);

  // URL prefill and hidden fields: the answers the link this page opened with carries.
  const prefill = useMemo(
    () => (formSchema ? readViewerPrefill(formSchema, window.location.search) : EMPTY_PREFILL),
    [formSchema]
  );

  // Save-and-resume (signed-in respondents on identity-gated forms). The
  // draft is applied to the response store once per form + account, before
  // FormRenderer mounts, so every page initialises from the restored answers.
  const loadedForm = data?.formByShortUrl;
  // GraphQL's nulls as the absent values the shared settings helpers expect.
  const rawSettings = loadedForm?.settings;
  const formSettings = useMemo(() => withoutNulls(rawSettings ?? undefined), [rawSettings]);
  // Bot protection only matters once the respondent can actually see the form.
  const botProtected =
    !!formSchema && loadedForm?.accessStatus === 'OPEN' && isBotProtectionEnabled(formSettings);
  const botChallenge = useBotChallenge({ formId: loadedForm?.id, enabled: botProtected });
  const { ensurePass: ensureBotPass, invalidate: invalidateBotPass } = botChallenge;

  // The pass is reused by every upload and the submit; one retry covers a
  // pass the server no longer accepts (expired, or another instance).
  const withBotPass = useCallback(
    async <T,>(run: (botPass: string | null) => Promise<T>): Promise<T> => {
      try {
        return await run(await ensureBotPass());
      } catch (error) {
        const botError = isBotChallengeError(error) ? error : botErrorFromGraphQL(error);
        if (botError?.kind !== 'required') throw error;
        invalidateBotPass();
        return run(await ensureBotPass());
      }
    },
    [ensureBotPass, invalidateBotPass]
  );

  // One upload per picked File: the file field starts it when the file is
  // picked, and a submit before it finishes waits for the same upload. A
  // failed upload is forgotten, so trying again starts a new one. Progress
  // reaches every caller, so a chip shows it whoever started the upload.
  const [shareUpload] = useState(createSharedUploads);
  const loadedFormId = loadedForm?.id;
  const uploadResponseFile = useCallback(
    (file: File, _fieldId?: string, options?: UploadFileOptions): Promise<string> =>
      shareUpload(
        file,
        (onProgress) =>
          loadedFormId
            ? withBotPass((botPass) =>
                uploadFormResponseFile(file, loadedFormId, getUploadUrl(), botPass, onProgress)
              )
            : Promise.reject(new Error(`Could not upload "${file.name}". Please try again.`)),
        options
      ),
    [loadedFormId, withBotPass, shareUpload]
  );
  // Uploads still on their way, for the submit overlay and the leave-page warning.
  const uploadActivity = useSyncExternalStore(shareUpload.subscribe, shareUpload.getSnapshot);
  useEffect(() => {
    if (uploadActivity.count === 0) return;
    // Leaving now would lose a file that hasn't finished uploading: ask first.
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [uploadActivity.count]);
  const trapRef = useRef<HTMLInputElement | null>(null);
  const myResponse: MyResponseData | null =
    myResponseOverride !== undefined ? myResponseOverride : (loadedForm?.myResponse ?? null);
  // `signedInEmail` is the caller's own account, and only set when the server
  // would accept a draft from them (published, access rules met, save-and-resume
  // not turned off). It is also set on forms that don't require sign-in.
  const draftsEnabled =
    !!formSchema && loadedForm?.accessStatus === 'OPEN' && !!loadedForm?.signedInEmail && !loadedForm?.closedReason;
  const draftSessionKey = draftsEnabled ? `${loadedForm.id}:${loadedForm.signedInEmail}` : null;
  const [restoredSessionKey, setRestoredSessionKey] = useState<string | null>(null);
  const [resumePageId, setResumePageId] = useState<string | undefined>(undefined);
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  // Bumped to remount FormRenderer when its answers are replaced wholesale
  // ("Start over", or taking another device's copy after a conflict).
  const [rendererKey, setRendererKey] = useState(0);
  const draftStartedAtRef = useRef<string | null>(null);
  const isDraftReady = !draftSessionKey || restoredSessionKey === draftSessionKey;

  // `unsaved` are answers typed before the draft could be saved (before
  // signing in); they win over the same fields in an older saved draft.
  // `files` are picked files from the same moment: drafts never hold files, so
  // they are put back as they were.
  const applyDraftToStore = useCallback(
    (draft: ResponseDraft | null, unsaved: DraftData = {}, files: PageResponses = {}, unsavedIsComplete = false) => {
      const store = useFormResponseStore.getState();
      store.clearAllResponses();
      if (formSchema) {
        const answers = mergePrefillWithDraft(prefill, draft?.data, unsaved, unsavedIsComplete);
        const pages = buildPageResponses(formSchema, answers);
        for (const [pageId, fileAnswers] of Object.entries(files)) {
          pages[pageId] = { ...pages[pageId], ...fileAnswers };
        }
        for (const [pageId, responses] of Object.entries(pages)) {
          store.setPageResponses(pageId, responses);
        }
      }
      setResumePageId(formSchema ? resolveResumePosition(formSchema, draft?.currentPageId) : undefined);
      draftStartedAtRef.current = draft?.startedAt ?? null;
    },
    [formSchema, prefill]
  );

  const replaceAnswers = useCallback(
    (draft: ResponseDraft | null) => {
      applyDraftToStore(draft);
      setRendererKey((key) => key + 1);
    },
    [applyDraftToStore]
  );

  const draftsActive =
    isDraftReady &&
    !!draftSessionKey &&
    view === 'form' &&
    !needsReauth &&
    submissionState !== 'submitting' &&
    submissionState !== 'success';
  const responseDraft = useResponseDraft({
    formId: loadedForm?.id ?? '',
    enabled: draftsActive,
    applyDraft: replaceAnswers,
    baseline: prefill.baseline,
    seededDefaults: prefill.seededDefaults,
  });
  const seedDraft = responseDraft.seed;

  // Set once the link's answers (or this browser's kept ones) are in the store.
  const [prefilledFormId, setPrefilledFormId] = useState<string | null>(null);
  const prefillFormId = formSchema ? (loadedForm?.id ?? null) : null;
  const isPrefillReady = !prefillFormId || prefilledFormId === prefillFormId;

  // Respondents who aren't signed in keep their answers in this browser instead
  // (lib/deviceDraft.ts). Off where the owner turned save-and-resume off.
  const deviceDraftsActive =
    !!formSchema &&
    loadedForm?.accessStatus === 'OPEN' &&
    !loadedForm?.closedReason &&
    !draftSessionKey &&
    isSaveProgressEnabled(formSettings) &&
    isPrefillReady &&
    view === 'form' &&
    !needsReauth &&
    submissionState !== 'submitting' &&
    submissionState !== 'success';
  const deviceDraft = useDeviceDraft({
    formId: loadedForm?.id ?? '',
    enabled: deviceDraftsActive,
    baseline: prefill.baseline,
    seededDefaults: prefill.seededDefaults,
  });
  const { setCurrentPage: setDevicePage, discard: discardDeviceDraft, seedPage: seedDevicePage } = deviceDraft;
  // When the answers restored from this browser were saved; null hides the notice.
  const [deviceRestoredAt, setDeviceRestoredAt] = useState<string | null>(null);
  // Whether the draft remembers which page the respondent is on
  const tracksDraftPage = !!draftSessionKey && view === 'form' && submissionState !== 'success';
  const setDraftPage = responseDraft.setCurrentPage;
  const handlePageChange = useCallback(
    (pageId: string) => {
      if (tracksDraftPage) setDraftPage(pageId);
      else setDevicePage(pageId);
      onPageNavigated?.(pageId);
      // Card-mode drop-off: submission view only, never while editing a submitted response
      if (view === 'form' && submissionState !== 'success') {
        const progress = cardStepProgress(formSchema, pageId);
        if (progress) trackStepProgress?.(pageId, progress.index, progress.count);
      }
    },
    [tracksDraftPage, setDraftPage, setDevicePage, onPageNavigated, view, submissionState, formSchema, trackStepProgress]
  );
  const flushDraft = responseDraft.flush;
  // Answers carried over from before sign-in are not on the server yet.
  const [hasUnsavedAnswers, setHasUnsavedAnswers] = useState(false);
  // Set only by the optional "save your progress" sign-in, the one flow where
  // the answers on screen belong to the account that just signed in. Any other
  // restore (account switch, cancelling an edit) must not merge them in.
  const carryOverAnswersRef = useRef(false);

  useLayoutEffect(() => {
    if (!draftSessionKey || !loadedForm || restoredSessionKey === draftSessionKey) return;
    const draft = (loadedForm?.myDraft as ResponseDraft | null) ?? null;
    // Typed before signing in: still in the store after an in-page sign-in,
    // or stashed across Google's redirect.
    const carryOver = carryOverAnswersRef.current;
    carryOverAnswersRef.current = false;
    const stashed = takePendingAnswers(loadedForm.id);
    // Signing in from the form (in the page, or through a redirect that stashed
    // them) takes the answers into the account: none stay behind on the device.
    if (carryOver || Object.keys(stashed).length > 0) {
      discardDeviceDraft();
      setDeviceRestoredAt(null);
    }
    const unsaved = { ...stashed, ...(carryOver ? readCurrentAnswers() : {}) };
    // Carried-over answers are everything that was on screen, cleared link values included
    const unsavedIsComplete = carryOver || Object.keys(stashed).length > 0;
    applyDraftToStore(draft, unsaved, carryOver ? readCurrentFileAnswers() : {}, unsavedIsComplete);
    seedDraft(draft);
    setHasUnsavedAnswers(Object.keys(unsaved).length > 0);
    setRestoredAt(draft?.updatedAt ?? null);
    setRestoredSessionKey(draftSessionKey);
  }, [draftSessionKey, restoredSessionKey, loadedForm, applyDraftToStore, seedDraft, discardDeviceDraft]);

  // Forms without drafts get the link's answers once, before FormRenderer mounts
  // (with drafts, the restore above applies them). Never re-run for the same
  // form: a later sign-out must not wipe the answers already typed.
  // Answers this browser kept from an earlier visit are restored here too.
  useLayoutEffect(() => {
    if (!prefillFormId || !formSchema || prefilledFormId === prefillFormId) return;
    if (!draftSessionKey) {
      const kept = isSaveProgressEnabled(formSettings) ? readDeviceDraft(prefillFormId) : null;
      if (kept) {
        applyDraftToStore({
          data: kept.answers,
          currentPageId: kept.currentPageId,
          version: 0,
          startedAt: kept.savedAt,
          updatedAt: kept.savedAt,
        });
        // A started-at from the server draft would skew completion time; this one is only local.
        draftStartedAtRef.current = null;
        seedDevicePage(kept.currentPageId);
        setDeviceRestoredAt(kept.savedAt);
      } else {
        seedPrefillIntoStore(formSchema, prefill);
      }
    }
    setPrefilledFormId(prefillFormId);
  }, [prefillFormId, prefilledFormId, formSchema, prefill, draftSessionKey, loadedForm, formSettings, applyDraftToStore, seedDevicePage]);

  /** Empties the answers, then puts back the ones the form link carries. */
  const resetToPrefill = () => {
    useFormResponseStore.getState().clearAllResponses();
    if (formSchema) seedPrefillIntoStore(formSchema, prefill);
  };

  // Save carried-over answers right away instead of waiting for the next keystroke.
  useEffect(() => {
    if (!hasUnsavedAnswers || !draftsActive) return;
    setHasUnsavedAnswers(false);
    void flushDraft();
  }, [hasUnsavedAnswers, draftsActive, flushDraft]);

  const hasFileFields = useMemo(
    () =>
      !!formSchema?.pages.some((page) =>
        page.fields.some(
          (field) =>
            !field.deleted &&
            (field.type === FieldType.FILE_UPLOAD_FIELD || field.type === FieldType.SIGNATURE_FIELD)
        )
      ),
    [formSchema]
  );

  // "Send me a copy of my responses" — only offered when the form owner enabled
  // it AND the configured recipient field still exists on the form (it could
  // have been deleted/renamed since the setting was saved).
  const responseCopyRawSettings = formSettings?.responseCopy;
  const responseCopyEmailFieldId: string | undefined = responseCopyRawSettings?.emailFieldId;
  const responseCopySettings = useMemo(() => {
    if (!responseCopyRawSettings?.enabled || !responseCopyEmailFieldId || !formSchema) return undefined;
    const hasConfiguredEmailField = extractEmailFields(formSchema).some(
      (f) => f.id === responseCopyEmailFieldId
    );
    if (!hasConfiguredEmailField) return undefined;
    const { mode } = responseCopyRawSettings;
    // The schema types the mode as a String; a value the renderer doesn't know offers nothing.
    if (!isResponseCopyMode(mode)) return undefined;
    return { enabled: true as const, mode };
  }, [responseCopyRawSettings, responseCopyEmailFieldId, formSchema]);

  // Handle first form interaction to track start time
  const handleFirstFormInteraction = () => {
    if (!hasStartedForm) {
      setHasStartedForm(true);
      trackFormStartTime();
    }
  };

  const handleFormSubmit = async (
    formId: string,
    responses: Record<string, unknown>
  ) => {
    // Synchronous guard — prevents double-submit even before React re-renders
    if (!submit.begin()) return;
    // An autosave still on the wire could otherwise land after the submit
    // deletes the draft and recreate it.
    await responseDraft.settle();

    try {
      // Validate files client-side before uploading to give immediate feedback
      if (formSchema != null) {
        const fileError = validateFiles(responses, formSchema);
        if (fileError) {
          submit.fail(fileError);
          return;
        }
      }

      // A new response with no connection waits for it instead of failing.
      if (view !== 'edit') {
        pendingSubmitRef.current = { formId, responses };
        if (isBrowserOffline()) {
          submit.wait();
          return;
        }
      }

      // Editing an existing response needs no bot pass unless a new file is uploaded.
      const processedResponses =
        view === 'edit' && !hasPendingFiles(responses)
          ? responses
          : await uploadPendingFiles(responses, uploadResponseFile, fieldLabelOf);

      if (view === 'edit') {
        const result = await withSubmissionTimeout(
          editMyResponse({ variables: { input: { formId, data: processedResponses } } })
        );
        if (result.error) throw result.error;
        const edited = result.data?.editMyResponse;
        if (!edited) throw new Error('Your changes could not be saved. Please try again.');
        setMyResponseOverride(edited);
        setView('form');
        submit.succeed({ message: `<p>${myResponseLabels.changesSaved}</p>`, edited: true });
        return;
      }

      // Get analytics data for submission tracking
      const analyticsData = getSubmissionAnalyticsData();

      // Calculate completion time if we have form start time
      let completionTimeSeconds: number | null = null;
      if (analyticsData && draftStartedAtRef.current) {
        // Resumed from a draft: time from the first save, across sessions and devices.
        completionTimeSeconds = Math.round((Date.now() - Date.parse(draftStartedAtRef.current)) / 1000);
      } else if (analyticsData) {
        const startTimeKey = `form_start_time_${analyticsData.sessionId}_${formId}`;
        const startTimeStr = localStorage.getItem(startTimeKey);
        if (startTimeStr) {
          const startTime = new Date(startTimeStr);
          const endTime = new Date();
          completionTimeSeconds = Math.round(
            (endTime.getTime() - startTime.getTime()) / 1000
          );

          // Clean up the stored start time
          localStorage.removeItem(startTimeKey);
        }
      }

      // If the checkbox was checked but the recipient field ended up blank
      // (e.g. it's optional and the respondent skipped it), don't tell the
      // backend to send — it would silently skip anyway, but this keeps the
      // "we sent you a copy" thank-you message from showing when nothing was sent.
      const copyRecipientEmail = responseCopyEmailFieldId
        ? (processedResponses[responseCopyEmailFieldId] as string | undefined)?.trim()
        : undefined;
      const effectiveSendResponseCopy =
        sendResponseCopy && (!responseCopyEmailFieldId || Boolean(copyRecipientEmail));

      const trap = trapRef.current?.value;
      // One key per submit attempt, reused by every retry of it, also after a reload.
      const attemptKey = submissionKey.take(formId);
      // The timeout covers each network request, not the wait for a bot challenge.
      const result = await withBotPass(async (botPass) => {
          const response = await withSubmissionTimeout(submitResponse({
            variables: {
              input: {
                formId,
                data: processedResponses,
                sendResponseCopy: effectiveSendResponseCopy,
                submissionKey: attemptKey,
                ...(botPass && { botPass }),
                ...(trap && { trap }),
                ...(analyticsData && {
                  sessionId: analyticsData.sessionId,
                  userAgent: analyticsData.userAgent,
                  timezone: analyticsData.timezone,
                  language: analyticsData.language,
                  embedContext: analyticsData.embedContext,
                  embedHost: analyticsData.embedHost,
                  ...buildCompletionTimeInput(completionTimeSeconds),
                }),
              },
            },
          }));
          // Surface a rejected pass so withBotPass can fetch a new one and retry.
          if (response.error && graphQLErrorCode(response.error) === GRAPHQL_ERROR_CODES.BOT_CHECK_REQUIRED) {
            throw response.error;
          }
          return response;
      });

      if (result.error) throw result.error;
      const submitted = result.data?.submitResponse;
      if (!submitted) throw new Error('An error occurred while submitting the form. Please try again.');
      const { thankYouMessage, grade } = submitted;
      // Identity-gated forms: the respondent can view (or edit) what they sent.
      if (loadedForm?.respondentEmail) {
        setMyResponseOverride({
          id: submitted.id,
          data: submitted.data,
          submittedAt: submitted.submittedAt,
          canEdit: isRespondentEditEnabled(formSettings),
        });
      }

      submissionKey.clear(formId);
      pendingSubmitRef.current = null;
      // Product analytics (OpenPanel): ids only, never answers.
      trackEvent('form_submitted', { form_id: formId });
      clearPendingAnswers(formId);
      discardDeviceDraft();
      setDeviceRestoredAt(null);
      // The server deleted the draft along with storing the response.
      seedDraft(null);
      draftStartedAtRef.current = null;
      setRestoredAt(null);
      submit.succeed({
        message: thankYouMessage,
        // Optimistic client-side note only — the actual email send is async/
        // fire-and-forget server-side, so there's no real delivery confirmation here.
        copyEmail:
          effectiveSendResponseCopy || responseCopySettings?.mode === 'always'
            ? copyRecipientEmail
            : undefined,
        // Absent for every non-quiz form — `grade` is only populated when the
        // server graded this submission synchronously (epic #289, D3).
        grade: withoutNulls(grade ?? undefined),
      });
      // Ids only — the host page learns *that* a submission happened, never
      // what was submitted. Guarded separately: the response is already
      // stored, so a throwing notification must not fall into the catch below
      // and re-enable submit on a form that has already been submitted.
      try {
        onSubmitted?.();
      } catch (notifyError) {
        console.warn('onSubmitted callback failed:', notifyError);
      }
      // The submit guard stays closed after a success — the form is done.
    } catch (err: unknown) {
      console.error('Form submission error:', err);

      const errorCode = (CombinedGraphQLErrors.is(err) ? err.errors[0]?.extensions?.code : undefined) as string | undefined;

      // No answer from the server (offline, dropped connection, timeout):
      // the response may or may not be stored, so wait and retry with the
      // same submission key. Respondent edits keep the plain error below.
      if (view !== 'edit' && isUnansweredSubmit(err, errorCode)) {
        submit.wait();
        return;
      }
      // The server answered, so this attempt is over: the next submit is a new one.
      if (view !== 'edit') submissionKey.clear(formId);
      pendingSubmitRef.current = null;

      if (isAccessControlError(errorCode)) {
        // A real sign-out (not just clearing the local token) — better-auth
        // also sets a session cookie independent of the bearer plugin, and
        // that cookie alone would otherwise keep re-authenticating the
        // rejected identity on the next attempt. Fire-and-forget: the gate is
        // shown regardless, and a failed sign-out just means the respondent
        // re-authenticates over a still-live session.
        void signOut().catch(() => {});
        submit.reset();
        setNeedsReauth(true);
        return;
      }

      if (errorCode === GRAPHQL_ERROR_CODES.ALREADY_RESPONDED) {
        // Submitted from another tab or device: re-fetch so the
        // already-responded screen (with that response) takes over.
        submit.reset();
        setMyResponseOverride(undefined);
        await refetch();
        return;
      }

      const botError = isBotChallengeError(err) ? err : botErrorFromGraphQL(err);
      if (botError) {
        // The owner may have switched protection on after this page loaded.
        if (botError.kind === 'required' && !botProtected) void refetch();
        submit.fail(botError.message);
        return;
      }

      // Opens the guard again, so the respondent can retry.
      submit.fail(
        isNetworkFailure(err)
          ? NETWORK_FAILURE_MESSAGE
          : (err instanceof Error ? err.message : null) ||
              'An error occurred while submitting the form. Please try again.'
      );
    }
  };

  // Sends the waiting response again: on reconnect, after a backoff while
  // online, or from "Send now". The submit guard drops a retry that races another.
  const retryPendingSubmit = () => {
    const pending = pendingSubmitRef.current;
    if (pending) void handleFormSubmit(pending.formId, pending.responses);
  };
  const connection = useConnectionRetry(submissionState, retryPendingSubmit);

  if (loading) return <FormStatusScreen kind="loading" embedded={embedded} />;

  if (error) {
    const errorCode = (CombinedGraphQLErrors.is(error) ? error.errors[0]?.extensions?.code : undefined) as string | undefined;
    const limitError = isUnavailableError(errorCode);

    return (
      <FormStatusScreen
        kind="message"
        tone="error"
        title={limitError ? viewerShellLabels.unavailableTitle : viewerShellLabels.notFoundTitle}
        message={getFormErrorMessage(errorCode)}
        messageTestId="form-viewer-error-message"
        embedded={embedded}
      />
    );
  }

  if (!data?.formByShortUrl) {
    return (
      <FormStatusScreen
        kind="message"
        title={viewerShellLabels.notFoundTitle}
        message="The form you're looking for doesn't exist."
        embedded={embedded}
      />
    );
  }

  const form = data.formByShortUrl;
  const allowedDomains = formSettings?.accessControl?.allowedDomains;

  // Native Quiz (epic #289, Story 16/#320, D9): a persistent "check back
  // later" link only makes sense when the grade is deferred (not shown
  // instantly here) AND there's a respondent identity to key a later lookup
  // off (`myQuizResult` matches on `respondentUserId`, which is only ever
  // set for identity-gated forms — see accessControlEnforcement.ts).
  const quizSettings = formSettings?.quiz;
  const requiresIdentity =
    !!formSettings?.accessControl?.enabled || !!formSettings?.collectRespondentEmail;
  const resultLink =
    quizSettings?.enabled && quizSettings.gradeRelease !== 'immediate' && requiresIdentity
      ? {
          // Absolute URL — ThankYouScreen shows it verbatim in a copyable
          // field so the respondent can save it before leaving.
          href: `${window.location.origin}/f/${shortUrl}/result`,
          label: quizResultLinkLabel,
          description: quizResultLinkDescription,
          copyLabel: quizResultLinkCopyLabel,
          copiedLabel: quizResultLinkCopiedLabel,
          openLabel: quizResultLinkOpenLabel,
        }
      : undefined;

  // Access control is checked before the "form not ready" guard below —
  // `formSchemaPublic` is deliberately null while gated (see the backend
  // field resolver), so that guard must not fire for a legitimately-gated form.
  if (form.accessStatus === 'SIGN_IN_REQUIRED') {
    return (
      <SignInGate
        formTitle={form.title}
        allowedDomains={allowedDomains}
        onSignedIn={() => refetch()}
      />
    );
  }

  if (form.accessStatus === 'DOMAIN_REJECTED') {
    return (
      <AccessDeniedScreen
        signedInEmail={form.respondentEmail}
        allowedDomains={allowedDomains}
        onSwitchAccount={() => refetch()}
      />
    );
  }

  // Check if form schema exists
  if (!form.formSchemaPublic) {
    return (
      <FormStatusScreen
        kind="message"
        title="Form Not Ready"
        message="This form is not yet configured. Please try again later."
        embedded={embedded}
      />
    );
  }

  // Time-window gating is enforced server-side by formByShortUrl (see
  // apps/backend/src/lib/timeWindowEnforcement.ts) and surfaces here via the
  // `error` branch above (FORM_NOT_YET_OPEN / FORM_CLOSED) — a form outside
  // its window never reaches this point with data. No client-side
  // re-validation here, since duplicating that check drifted out of sync
  // with the server's dual-format (legacy date vs. precise datetime) parsing.

  const handleSubmitAnother = () => {
    // The next response is a new attempt (the last one's key went on success).
    submissionKey.clear(loadedForm?.id);
    resetToPrefill();
    setResumePageId(undefined);
    submit.reset();
    setHasStartedForm(false);
    // Require a fresh opt-in on the next response rather than carrying over
    // the previous one silently.
    setSendResponseCopy(false);
    // The new fill is a new view (fresh analytics session id).
    void startNewView();
  };

  // "Not you?" on the RespondentBadge. Awaits a real server-side sign-out
  // (throws on failure — the badge then keeps the current identity visible
  // and offers a retry, never a false "signed out" state), wipes the previous
  // respondent's in-progress answers, then re-fetches: the form now reports
  // SIGN_IN_REQUIRED and the SignInGate takes over.
  const handleSwitchAccount = async () => {
    await signOut();
    resetToPrefill();
    // The next account restores its own draft (if any) after the re-fetch.
    seedDraft(null);
    setRestoredSessionKey(null);
    setRestoredAt(null);
    // A submit still waiting for the connection belonged to the previous account.
    submissionKey.clear(loadedForm?.id);
    pendingSubmitRef.current = null;
    submit.reset();
    setHasStartedForm(false);
    setSendResponseCopy(false);
    setNeedsReauth(false);
    setView('form');
    setMyResponseOverride(undefined);
    await refetch();
  };

  // "Start over" on a restored draft: delete the server copy, then reopen
  // the form empty from its first screen.
  const handleStartOver = async () => {
    await responseDraft.discard(() => replaceAnswers(null));
    submissionKey.clear(loadedForm?.id);
    pendingSubmitRef.current = null;
    if (submissionState === 'waiting') submit.reset();
    setRestoredAt(null);
  };

  // "Start over" on answers restored from this browser: forget them and reopen the form as the link opens it.
  const handleDeviceStartOver = async () => {
    discardDeviceDraft();
    // Starting over is a new response: never resend the one that was waiting.
    submissionKey.clear(loadedForm?.id);
    pendingSubmitRef.current = null;
    if (submissionState === 'waiting') submit.reset();
    resetToPrefill();
    setResumePageId(undefined);
    setRendererKey((key) => key + 1);
    setDeviceRestoredAt(null);
  };

  // Respondent self-service (identity-gated forms): load the submitted
  // answers into the form and reopen it from its first page. A new response
  // in progress is saved as a draft first, and comes back on cancel.
  const handleStartEditing = async () => {
    if (!myResponse || !formSchema) return;
    // Never replace a new response in progress unless it is safely saved.
    if (draftSessionKey && !(await responseDraft.flush())) {
      submit.fail(myResponseLabels.saveBeforeEditFailed);
      return;
    }
    const store = useFormResponseStore.getState();
    store.clearAllResponses();
    for (const [pageId, responses] of Object.entries(
      buildPageResponses(formSchema, myResponse.data, { keepFiles: true })
    )) {
      store.setPageResponses(pageId, responses);
    }
    setResumePageId(undefined);
    setRendererKey((key) => key + 1);
    submit.reset();
    setView('edit');
  };

  const handleCancelEditing = async () => {
    if (draftSessionKey) {
      // Re-apply the freshly fetched draft (the restore layout effect runs again).
      await refetch();
      setRestoredSessionKey(null);
    } else {
      resetToPrefill();
    }
    setResumePageId(undefined);
    setRendererKey((key) => key + 1);
    submit.reset();
    setView('form');
  };

  const onePerRespondent = isOneResponsePerRespondent(formSettings);
  const onEditResponse = myResponse?.canEdit ? handleStartEditing : undefined;
  const isClosed = !!form.closedReason;
  const isAlreadyResponded =
    (onePerRespondent || isClosed) && !!myResponse && view === 'form' && submissionState !== 'success';
  const showDraftUi = tracksDraftPage;
  // Identity-gated forms record the account with the response; on other forms
  // a signed-in account is only used to save progress.
  const accountEmail = form.respondentEmail ?? form.signedInEmail;
  // Embedded frames can't count on third-party cookies or a sign-in popup, so
  // they never prompt (a respondent who is already signed in is still served).
  const showSaveProgressPrompt =
    !accountEmail &&
    !embedded &&
    !requiresIdentity &&
    !isClosed &&
    view === 'form' &&
    submissionState !== 'success' &&
    isSaveProgressEnabled(formSettings);

  // Mirrors the screen choice in the render below
  const showsFormRenderer = !(view === 'review' && myResponse) && !(isAlreadyResponded && myResponse);

  const renderResponseNotice = () => {
    if (!myResponse || view === 'review' || isAlreadyResponded) return null;
    if (view === 'edit') {
      return (
        <MyResponseNotice
          message={myResponseLabels.editingTitle}
          description={myResponseLabels.editingDescription}
          embedded={embedded}
          onCancel={handleCancelEditing}
        />
      );
    }
    const message =
      submissionState === 'success'
        ? thankYouData?.edited
          ? myResponseLabels.changesSaved
          : myResponseLabels.responseSaved
        : myResponseLabels.respondedOn(formatDate(myResponse.submittedAt));
    return (
      <MyResponseNotice
        message={message}
        embedded={embedded}
        onView={() => setView('review')}
        onEdit={onEditResponse}
      />
    );
  };

  // Re-auth after a token expired mid-fill. Re-fetch before resuming: the
  // same account keeps its answers, while a different one changes the draft
  // session key, which restores that account's own draft instead of letting
  // autosave file the previous account's answers under it.
  const handleReauthenticated = async () => {
    const { data: fresh } = await refetch();
    if (fresh?.formByShortUrl?.respondentEmail !== form.respondentEmail) {
      setMyResponseOverride(undefined);
      setView('form');
    }
    setNeedsReauth(false);
  };

  if (!isDraftReady || !isPrefillReady) return <FormStatusScreen kind="loading" embedded={embedded} />;

  // Render the form in fullscreen mode. After a successful submission, the
  // layout's thank-you screen is shown by forcing `screenOverride` — FormRenderer
  // stays mounted rather than being swapped for a separate component, so the
  // thank-you screen inherits the same layout's theme/spacing/background.
  return (
    // The page's main landmark, so screen-reader users can jump straight to the form.
    <main
      className={embedded ? 'w-full relative' : `${VIEWPORT_HEIGHT} w-full flex flex-col`}
      id="main-content"
      data-testid="form-viewer-renderer"
    >
      {/* The page's only h1: the layouts' headlines are rich text, so name the page for screen readers */}
      <h1 className="sr-only">{form.title}</h1>
      {/* A full-width banner (its own row above the form, not a floating chip)
          naming the signed-in account and offering a switch — so a shared or
          returning browser can't submit silently under a previous respondent.
          Forms that don't require sign-in instead invite the respondent to
          sign in to save their progress. */}
      {showSaveProgressPrompt && <SaveProgressPrompt
          formId={form.id}
          onSignedIn={() => {
            carryOverAnswersRef.current = true;
            void refetch();
          }}
        />}
      {accountEmail && (
        <RespondentBadge
          email={accountEmail}
          imageUrl={form.respondentEmail ? form.respondentImage : form.signedInImage}
          embedded={embedded}
          onSwitchAccount={handleSwitchAccount}
          note={form.respondentEmail ? undefined : saveProgressLabels.accountNote}
          trailing={
            showDraftUi ? (
              <DraftSaveStatusText status={responseDraft.status} lastSavedAt={responseDraft.lastSavedAt} />
            ) : undefined
          }
        />
      )}

      {renderResponseNotice()}

      {botProtected && (
        // Honeypot: invisible to people, tempting to form-filling bots.
        <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
          <input ref={trapRef} type="text" name="contact_pref" tabIndex={-1} autoComplete="off" defaultValue="" />
        </div>
      )}

      {showDraftUi && (
        <DraftNotice
          restoredAt={restoredAt}
          hasFileFields={hasFileFields}
          conflict={responseDraft.conflict}
          embedded={embedded}
          onStartOver={handleStartOver}
          onKeepMine={responseDraft.keepMine}
          onUseOther={responseDraft.acceptOther}
          onDismiss={() => setRestoredAt(null)}
        />
      )}

      {!showDraftUi && deviceDraftsActive && (
        <DraftNotice
          source="device"
          restoredAt={deviceRestoredAt}
          hasFileFields={hasFileFields}
          conflict={null}
          embedded={embedded}
          onStartOver={handleDeviceStartOver}
          onKeepMine={() => undefined}
          onUseOther={() => undefined}
          onDismiss={() => setDeviceRestoredAt(null)}
        />
      )}

      {/* Submission error message. While the form itself is on screen the
          error is shown right above its Submit button instead (submitError). */}
      {submissionState === 'error' && !showsFormRenderer && (
        <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-4 m-4">
          <div className="flex items-center">
            <div className="flex-shrink-0">
              <svg
                className="h-5 w-5 text-destructive"
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                  clipRule="evenodd"
                />
              </svg>
            </div>
            <div className="ml-3">
              <p className="text-sm text-destructive">{submissionMessage}</p>
            </div>
            <div className="ml-auto">
              <Button
                onClick={submit.reset}
                variant="ghost"
                className="text-destructive hover:text-destructive/80 h-11 w-11 p-0"
                aria-label="Dismiss"
              >
                <svg
                  className="h-4 w-4"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                    clipRule="evenodd"
                  />
                </svg>
              </Button>
            </div>
          </div>
        </div>
      )}

      {view === 'review' && myResponse ? (
        <MyResponseSummary
          formTitle={form.title}
          formSchema={formSchema!}
          response={myResponse}
          embedded={embedded}
          onBack={() => setView('form')}
          onEdit={onEditResponse}
        />
      ) : isAlreadyResponded && myResponse ? (
        <AlreadyRespondedScreen
          submittedAt={myResponse.submittedAt}
          closed={isClosed}
          embedded={embedded}
          onView={() => setView('review')}
          onEdit={onEditResponse}
        />
      ) : (
        <FormRenderer
          key={rendererKey}
          cdnEndpoint={cdnEndpoint}
          formSchema={rendererSchema!}
          mode={RendererMode.SUBMISSION}
          // `flex-1 min-h-0` (not `h-full`) so the layout fills the space left
          // under the RespondentBadge banner instead of overflowing past it.
          className={embedded ? 'w-full' : 'flex-1 min-h-0 w-full'}
          embedded={embedded}
          formId={form.id}
          onFormSubmit={handleFormSubmit}
          onResponseChange={view === 'edit' ? undefined : handleFirstFormInteraction}
          initialPageId={resumePageId}
          onPageChange={handlePageChange}
          responseCopySettings={view === 'edit' ? undefined : responseCopySettings}
          onResponseCopyConsentChange={setSendResponseCopy}
          screenOverride={submissionState === 'success' ? 'thankYou' : undefined}
          thankYouMessage={thankYouData?.message}
          onSubmitAnother={
            submissionState === 'success' && !onePerRespondent && !thankYouData?.edited
              ? handleSubmitAnother
              : undefined
          }
          responseCopyNotice={
            thankYouData?.copyEmail
              ? `We've sent a copy of your responses to ${thankYouData.copyEmail}.`
              : undefined
          }
          gradeResult={thankYouData?.grade}
          quizResultLabels={quizResultLabels}
          resultLink={resultLink}
          submitError={submissionState === 'error' ? submissionMessage : undefined}
          onUploadFile={uploadResponseFile}
          onDismissSubmitError={submit.reset}
        />
      )}

      {form.showBranding && <PoweredByBanner embedded={embedded} />}

      {/* Re-auth overlay — token expired/revoked mid-fill. Rendered on top of
          the still-mounted FormRenderer (not an early return) so in-progress
          answers in useFormResponseStore survive. */}
      {needsReauth && (
        <div className={`${embedded ? 'absolute' : 'fixed'} inset-0 bg-background z-50`}>
          <SignInGate
            formTitle={form.title}
            allowedDomains={allowedDomains}
            onSignedIn={handleReauthenticated}
            landmark={false}
          />
        </div>
      )}

      {/* Waiting for the connection: the form and its answers stay on screen. */}
      {submissionState === 'waiting' && (
        <OfflineSubmitNotice
          online={connection.online}
          autoRetryPending={connection.autoRetryPending}
          embedded={embedded}
          onSendNow={retryPendingSubmit}
        />
      )}

      {/* Loading overlay during submission */}
      {submissionState === 'submitting' && (
        <div className={`${embedded ? 'absolute' : 'fixed'} inset-0 bg-black/50 flex items-center justify-center z-50`}>
          <div className="bg-card rounded-lg p-6 max-w-sm mx-4">
            <div className="flex items-center gap-3">
              <LoadingSpinner fullScreen={false} size="sm" />
              <div>
                <p className="text-lg font-medium text-foreground" role="status">
                  {uploadActivity.count > 0
                    ? describeUploadWait(uploadActivity)
                    : view === 'edit'
                      ? myResponseLabels.submitting
                      : 'Submitting...'}
                </p>
                <p className="text-sm text-muted-foreground">
                  {uploadActivity.count > 0
                    ? 'Your response is sent as soon as they finish.'
                    : 'Please wait while we save your response.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};

export default FormViewer;
