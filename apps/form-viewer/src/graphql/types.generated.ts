/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
export type EditMyResponseInput = {
  data: Record<string, unknown>;
  formId: string | number;
};

export type FormAccessStatus =
  | 'DOMAIN_REJECTED'
  | 'OPEN'
  | 'SIGN_IN_REQUIRED';

export type SaveResponseDraftInput = {
  baseVersion?: number | null | undefined;
  currentPageId?: string | null | undefined;
  data: Record<string, unknown>;
  formId: string | number;
};

export type SubmitResponseInput = {
  botPass?: string | null | undefined;
  completionTimeSeconds?: number | null | undefined;
  data: Record<string, unknown>;
  embedContext?: string | null | undefined;
  embedHost?: string | null | undefined;
  formId: string | number;
  isPreview?: boolean | null | undefined;
  language?: string | null | undefined;
  sendResponseCopy?: boolean | null | undefined;
  sessionId?: string | null | undefined;
  submissionKey?: string | null | undefined;
  timezone?: string | null | undefined;
  trap?: string | null | undefined;
  userAgent?: string | null | undefined;
};

export type TrackFormStepInput = {
  formId: string | number;
  sessionId: string;
  stepCount: number;
  stepIndex: number;
  stepKey: string;
};

export type TrackFormViewInput = {
  embedContext?: string | null | undefined;
  embedHost?: string | null | undefined;
  formId: string | number;
  language?: string | null | undefined;
  sessionId: string;
  timezone?: string | null | undefined;
  userAgent: string;
};

export type UpdateFormStartTimeInput = {
  formId: string | number;
  sessionId: string;
  startedAt: string;
};

export type MyResponseFieldsFragment = { id: string, data: Record<string, unknown>, submittedAt: string, canEdit: boolean };

export type GetFormByShortUrlQueryVariables = Exact<{
  shortUrl: string;
}>;


export type GetFormByShortUrlQuery = { formByShortUrl: { id: string, title: string, description: string | null, shortUrl: string, formSchemaPublic: Record<string, unknown> | null, accessStatus: FormAccessStatus, showBranding: boolean, respondentEmail: string | null, respondentImage: string | null, signedInEmail: string | null, signedInImage: string | null, closedReason: string | null, createdAt: string, updatedAt: string, myDraft: { data: Record<string, unknown>, currentPageId: string | null, version: number, startedAt: string, updatedAt: string } | null, myResponse: { id: string, data: Record<string, unknown>, submittedAt: string, canEdit: boolean } | null, settings: { collectRespondentEmail: boolean | null, oneResponsePerRespondent: boolean | null, allowRespondentEdit: boolean | null, submissionLimits: { timeWindow: { enabled: boolean, startDate: string | null, endDate: string | null } | null, maxResponses: { enabled: boolean, limit: number } | null } | null, responseCopy: { enabled: boolean, mode: string, emailFieldId: string | null } | null, accessControl: { enabled: boolean, requireSignIn: boolean, allowedDomains: Array<string> | null } | null, saveProgress: { enabled: boolean } | null, botProtection: { enabled: boolean } | null, quiz: { enabled: boolean, gradeRelease: string } | null, embed: { enabled: boolean | null } | null } | null, organization: { id: string, name: string, slug: string } } | null };

export type SubmitResponseMutationVariables = Exact<{
  input: SubmitResponseInput;
}>;


export type SubmitResponseMutation = { submitResponse: { id: string, formId: string, data: Record<string, unknown>, submittedAt: string, thankYouMessage: string, grade: { released: boolean, score: number | null, maxScore: number | null, percentage: number | null, passed: boolean | null, message: string | null, questions: Array<{ fieldId: string, label: string, correct: boolean | null, pointsAwarded: number | null, pointValue: number | null, yourAnswer: Record<string, unknown> | null, correctAnswer: Array<string> | null, feedback: string | null }> | null } | null } };

export type MyQuizResultQueryVariables = Exact<{
  formId: string | number;
}>;


export type MyQuizResultQuery = { myQuizResult: { released: boolean, score: number | null, maxScore: number | null, percentage: number | null, passed: boolean | null, message: string | null, questions: Array<{ fieldId: string, label: string, correct: boolean | null, pointsAwarded: number | null, pointValue: number | null, yourAnswer: Record<string, unknown> | null, correctAnswer: Array<string> | null, feedback: string | null }> | null } | null };

export type ResponseDraftFieldsFragment = { data: Record<string, unknown>, currentPageId: string | null, version: number, startedAt: string, updatedAt: string };

export type SaveResponseDraftMutationVariables = Exact<{
  input: SaveResponseDraftInput;
}>;


export type SaveResponseDraftMutation = { saveResponseDraft: { conflict: boolean, draft: { data: Record<string, unknown>, currentPageId: string | null, version: number, startedAt: string, updatedAt: string } | null } };

export type DiscardResponseDraftMutationVariables = Exact<{
  formId: string | number;
}>;


export type DiscardResponseDraftMutation = { discardResponseDraft: boolean };

export type EditMyResponseMutationVariables = Exact<{
  input: EditMyResponseInput;
}>;


export type EditMyResponseMutation = { editMyResponse: { id: string, data: Record<string, unknown>, submittedAt: string, canEdit: boolean } };

export type VerifyBotChallengeMutationVariables = Exact<{
  formId: string | number;
  token: string;
}>;


export type VerifyBotChallengeMutation = { verifyBotChallenge: { botPass: string | null, expiresAt: string | null } };

export type PublicLiveResultsQueryVariables = Exact<{
  token: string;
}>;


export type PublicLiveResultsQuery = { publicLiveResults: { formTitle: string, totalResponses: number, questions: Array<{ fieldId: string, label: string, type: string, options: Array<{ label: string, count: number, percent: number }>, rows: Array<{ label: string, options: Array<{ label: string, count: number, percent: number }> }> | null }> } | null };

export type PublicLiveResultsUpdatedSubscriptionVariables = Exact<{
  token: string;
}>;


export type PublicLiveResultsUpdatedSubscription = { publicLiveResultsUpdated: { totalResponses: number } };

export type TrackFormViewMutationVariables = Exact<{
  input: TrackFormViewInput;
}>;


export type TrackFormViewMutation = { trackFormView: { success: boolean } };

export type UpdateFormStartTimeMutationVariables = Exact<{
  input: UpdateFormStartTimeInput;
}>;


export type UpdateFormStartTimeMutation = { updateFormStartTime: { success: boolean } };

export type TrackFormStepMutationVariables = Exact<{
  input: TrackFormStepInput;
}>;


export type TrackFormStepMutation = { trackFormStep: { success: boolean } };
