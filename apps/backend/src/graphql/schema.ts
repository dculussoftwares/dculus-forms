import { gql } from 'graphql-tag';

export const typeDefs = gql`
  # Custom Scalars
  scalar JSON

  # Authentication Types
  type User {
    id: ID!
    name: String!
    email: String!
    emailVerified: Boolean!
    image: String
    createdAt: String!
    updatedAt: String!
    organizations: [Organization!]!
  }

  type Organization {
    id: ID!
    name: String!
    slug: String!
    logo: String
    createdAt: String!
    updatedAt: String!
    members: [Member!]!
    subscription: PlanSubscription
  }

  type Member {
    id: ID!
    user: User!
    organization: Organization!
    role: String!
    createdAt: String!
    updatedAt: String!
  }

  # Subscription Types
  type PlanSubscription {
    id: ID!
    organizationId: ID!
    chargebeeCustomerId: String!
    chargebeeSubscriptionId: String
    planId: String!
    status: SubscriptionStatus!
    viewsUsed: Int!
    submissionsUsed: Int!
    emailsUsed: Int!
    viewsLimit: Int
    submissionsLimit: Int
    emailsLimit: Int
    currentPeriodStart: String!
    currentPeriodEnd: String!
    createdAt: String!
    updatedAt: String!
    organization: Organization!
    usage: SubscriptionUsage!
    # True only while a PAID enterprise deal is set but the customer has never
    # completed Chargebee checkout — status is 'past_due' and the org is
    # blocked. The form-app pricing/subscription UI uses this (rather than just
    # status === past_due, which is ambiguous with ordinary dunning on an
    # already-active enterprise org) to decide whether to show a "complete
    # payment" checkout link or the normal billing-portal "manage billing" flow.
    enterprisePendingActivation: Boolean!
  }

  type SubscriptionUsage {
    views: UsageInfo!
    submissions: UsageInfo!
    emails: UsageInfo!
  }

  type UsageInfo {
    used: Int!
    limit: Int
    unlimited: Boolean!
    percentage: Float
    exceeded: Boolean!
  }

  enum SubscriptionStatus {
    active
    cancelled
    expired
    past_due
  }

  # Invitation Types
  type Invitation {
    id: ID!
    email: String!
    role: String!
    status: String!
    expiresAt: String!
    createdAt: String!
    organization: Organization
    inviter: User
  }

  # Form Settings Types
  type MaxResponsesSettings {
    enabled: Boolean!
    limit: Int!
  }

  type TimeWindowSettings {
    enabled: Boolean!
    startDate: String
    endDate: String
  }

  type SubmissionLimitsSettings {
    maxResponses: MaxResponsesSettings
    timeWindow: TimeWindowSettings
  }

  type ResponseCopySettings {
    enabled: Boolean!
    mode: String!
    emailFieldId: String
    pdfTemplateId: String
    subject: String
  }

  type AccessControlSettings {
    enabled: Boolean!
    requireSignIn: Boolean!
    allowedDomains: [String!]
  }

  type QuizRespondentVisibility {
    totalScore: Boolean!
    perQuestionCorrectness: Boolean!
    correctAnswers: Boolean!
    pointValues: Boolean!
    feedback: Boolean!
    passFailBadge: Boolean!
  }

  type QuizSettings {
    enabled: Boolean!
    passThresholdPercent: Float
    gradeRelease: String!
    releaseAt: String
    respondentVisibility: QuizRespondentVisibility!
    resultMessagePass: String
    resultMessageFail: String
  }

  # Form Embed v1 — how the owner last configured this form's embed snippet.
  # Absent for every form that has never opened the Embed tab.
  type EmbedSettings {
    enabled: Boolean
    type: String
    width: String
    heightMode: String
    heightPx: Int
    transparentBackground: Boolean
    buttonLabel: String
    closeOnSubmit: Boolean
    position: String
    buttonColor: String
    buttonEffect: String
  }

  type FormSettings {
    submissionLimits: SubmissionLimitsSettings
    responseCopy: ResponseCopySettings
    accessControl: AccessControlSettings
    collectRespondentEmail: Boolean
    saveProgress: SaveProgressSettings
    # Cloudflare Turnstile on the public form; absent = off.
    botProtection: BotProtectionSettings
    # Identity-gated forms only: each signed-in respondent may submit once.
    oneResponsePerRespondent: Boolean
    # Identity-gated, non-quiz forms only: respondents may edit their latest response.
    allowRespondentEdit: Boolean
    quiz: QuizSettings
    embed: EmbedSettings
  }

  # Save-and-resume for signed-in respondents. Absent = enabled whenever the
  # form captures respondent identity (sign-in or verified email).
  type SaveProgressSettings {
    enabled: Boolean!
  }

  # A signed-in respondent's own in-progress answers for one form.
  type ResponseDraft {
    data: JSON!
    currentPageId: String
    # Optimistic-concurrency token: pass it back as baseVersion on the next save.
    version: Int!
    startedAt: String!
    updatedAt: String!
  }

  # A signed-in respondent's own latest submission to an identity-gated form.
  type MyResponse {
    id: ID!
    data: JSON!
    submittedAt: String!
    # The form currently lets the respondent edit this response.
    canEdit: Boolean!
  }

  type SaveResponseDraftResult {
    # Null only on a conflict where the draft was submitted or discarded elsewhere.
    draft: ResponseDraft
    # True when another tab or device saved, submitted or discarded first;
    # nothing was written, so the client can offer to keep either copy.
    conflict: Boolean!
  }

  # Whether the current requester can see the form's real content.
  # OPEN: no access control, or access control satisfied.
  # SIGN_IN_REQUIRED: access control enabled and the requester isn't signed in.
  # DOMAIN_REJECTED: signed in, but the verified email's domain isn't allowed.
  enum FormAccessStatus {
    OPEN
    SIGN_IN_REQUIRED
    DOMAIN_REJECTED
  }

  # Form Types
  type Form {
    id: ID!
    title: String!
    description: String
    shortUrl: String!
    formSchema: JSON
    formSchemaPublic: JSON
    settings: FormSettings
    accessStatus: FormAccessStatus!
    # True when the public viewer should show the "Powered by Dculus" banner
    # (free-plan organizations on the cloud edition). Carries no plan details.
    showBranding: Boolean!
    # The signed-in respondent's OWN verified email, or null. Only ever
    # derived from the caller's validated session — never a DB lookup of
    # another user — and only surfaced for forms that capture respondent
    # identity (accessControl / collectRespondentEmail). Lets the public
    # viewer show a "Responding as … · Switch account" control so a shared
    # device can't silently submit under a previous respondent's identity.
    respondentEmail: String
    # The signed-in respondent's OWN profile image URL (from their session,
    # e.g. their Google avatar), or null. Same scoping as respondentEmail —
    # purely cosmetic for the account chip.
    respondentImage: String
    # The caller's OWN signed-in account when this form saves progress to it,
    # or null. Unlike respondentEmail it is also set on forms that don't
    # require sign-in, where the account is only used to save and resume
    # answers and is never recorded with the response. Session-only, like
    # respondentEmail.
    signedInEmail: String
    signedInImage: String
    # The signed-in respondent's OWN saved draft, or null. Only resolved when
    # the caller could submit this form right now and save-and-resume is on.
    myDraft: ResponseDraft
    # The signed-in respondent's OWN latest response, or null. Same scoping
    # as myDraft; always null on forms that don't capture respondent identity.
    myResponse: MyResponse
    # Set only on a form that no longer accepts new responses (an error code
    # such as FORM_CLOSED or MAX_RESPONSES_REACHED) but still opens for a
    # signed-in respondent who already responded, so they can see their answers.
    closedReason: String
    isPublished: Boolean!
    organization: Organization!
    createdBy: User!
    responseCount: Int!
    sharingScope: SharingScope!
    defaultPermission: PermissionLevel!
    permissions: [FormPermission!]!
    userPermission: PermissionLevel
    category: FormCategory
    createdAt: String!
    updatedAt: String!
    metadata: FormMetadata
    dashboardStats: FormDashboardStats
    # Public live-results link state. Both are null unless the caller has
    # EDITOR+ access; the token is also null while live results are off.
    liveResultsEnabled: Boolean
    liveResultsToken: String
    liveResultsQuestions: [String!]
  }

  type FormMetadata {
    pageCount: Int!
    fieldCount: Int!
    backgroundImageKey: String
    backgroundImageUrl: String
    backgroundVideoKey: String
    backgroundVideoUrl: String
    backgroundDominantColor: String
    lastUpdated: String!
  }

  type FormDashboardStats {
    averageCompletionTime: Float # Average completion time in seconds
    responseRate: Float # Response rate as percentage (0-100)
    responsesToday: Int!
    responsesThisWeek: Int!
    responsesThisMonth: Int!
    trendResponsesToday: Float # % change today vs yesterday; null = no data
    trendThisWeek: Float # % change this week vs last week; null = no data
    trendResponseRate: Float # pp delta (rateThisWeek - rateLastWeek); unlike the other trend fields this is percentage POINTS not percent change; null = <10 views in either window
  }

  # Form Sharing Types
  enum SharingScope {
    PRIVATE
    SPECIFIC_MEMBERS
    ALL_ORG_MEMBERS
  }

  enum PermissionLevel {
    OWNER
    EDITOR
    VIEWER
    NO_ACCESS
  }

  enum FormCategory {
    OWNER
    SHARED
    ALL
  }

  type FormPermission {
    id: ID!
    formId: ID!
    userId: ID!
    user: User!
    permission: PermissionLevel!
    grantedBy: User!
    grantedAt: String!
    updatedAt: String!
  }

  type FormSharingSettings {
    sharingScope: SharingScope!
    defaultPermission: PermissionLevel!
    permissions: [FormPermission!]!
  }

  type OrganizationBrandKit {
    id: ID!
    organizationId: ID!
    name: String!
    isDefault: Boolean!
    tokens: JSON!
    thankYouContent: String
    emailSenderName: String
    sourceUrl: String
    logoUrl: String
    logoDarkUrl: String
    markUrl: String
    linkedFormCount: Int!
    updatedAt: String!
    updatedById: ID
  }

  type OrganizationBrandSettings {
    organizationId: ID!
    locked: Boolean!
    kits: [OrganizationBrandKit!]!
  }

  type BrandKitForm {
    id: ID!
    title: String!
    brandKitId: ID
    isPublished: Boolean!
    updatedAt: String!
  }

  type ImportedBrandColor {
    hex: String!
    source: String!
  }

  type WebsiteBrandImport {
    sourceUrl: String!
    siteName: String
    colors: [ImportedBrandColor!]!
    suggestedPrimary: String
    headingFont: String
    bodyFont: String
    logoCandidates: [String!]!
  }

  type ImportedBrandLogo {
    key: String!
    url: String!
    colors: [String!]!
    suggestedPrimary: String
  }

  type BrandLogoPalette {
    colors: [String!]!
    suggestedPrimary: String
  }

  input BrandKitInput {
    name: String
    tokens: JSON
    thankYouContent: String
    emailSenderName: String
    sourceUrl: String
  }

  type ResponseTag {
    id: ID!
    formId: ID!
    name: String!
    color: String!
    createdAt: String!
  }

  type FormResponse {
    id: ID!
    formId: ID!
    data: JSON!
    metadata: JSON
    respondentEmail: String
    submittedAt: String!
    thankYouMessage: String!
    hasBeenEdited: Boolean!
    totalEdits: Int!
    lastEditedAt: String
    lastEditedBy: User
    editHistory: [ResponseEditHistory!]!
    tags: [ResponseTag!]!
    # Native Quiz (epic #289, D3): populated only when submitResponse graded
    # this response synchronously — absent for every non-quiz form/response,
    # and for queries other than submitResponse, which never compute it.
    grade: ResponseGradeView
    # Native Quiz (epic #289, Story 11): the full builder-side grade record
    # for the responses table + grade detail drawer — unlike grade above,
    # this is NOT filtered by the form's respondent-visibility/release
    # policy (the builder should always see everything it authored) and
    # detail can contain correct answers. Guarded by form-permission
    # checks in the resolver, never by quiz release policy — must never be
    # reachable without VIEWER+ access to the form.
    responseGrade: ResponseGradeRecord
  }

  # Native Quiz (epic #289) — mirrors RespondentGradeView
  # (packages/types/src/quiz.ts). This IS the release/visibility boundary
  # (D5-adjacent): when released is false, every other field is genuinely
  # absent, never zeroed or null-but-present. Built only via
  # gradingService.toRespondentView — never hand-roll this projection.
  type ResponseGradeView {
    released: Boolean!
    score: Float
    maxScore: Float
    percentage: Float
    passed: Boolean
    message: String
    questions: [ResponseGradeQuestionView!]
  }

  type ResponseGradeQuestionView {
    fieldId: ID!
    label: String!
    correct: Boolean
    pointsAwarded: Float
    pointValue: Float
    yourAnswer: JSON
    correctAnswer: [String!]
    feedback: String
  }

  # Native Quiz (epic #289, Story 11) — the raw ResponseGrade row, unfiltered
  # by quiz release/visibility policy. Builder-only; see FormResponse.responseGrade.
  type ResponseGradeRecord {
    score: Float!
    maxScore: Float!
    percentage: Float!
    passed: Boolean!
    status: String!
    gradedAt: String!
    releasedAt: String
    detail: [ResponseGradeQuestionDetail!]!
  }

  type ResponseGradeQuestionDetail {
    fieldId: ID!
    fieldLabel: String!
    fieldType: String!
    mode: String!
    submittedValue: JSON
    acceptedAnswers: [String!]!
    correct: Boolean
    pointsAwarded: Float!
    pointValue: Float!
    autoPointsAwarded: Float!
    overriddenBy: String
    graderComment: String
    feedbackShown: String
  }

  # Response Edit Tracking Types

  type ResponseEditHistory {
    id: ID!
    responseId: ID!
    editedBy: User!
    editedAt: String!
    editType: EditType!
    editReason: String
    ipAddress: String
    userAgent: String
    totalChanges: Int!
    changesSummary: String
    fieldChanges: [ResponseFieldChange!]!
  }

  type ResponseFieldChange {
    id: ID!
    fieldId: ID!
    fieldLabel: String!
    fieldType: String!
    previousValue: JSON
    newValue: JSON
    changeType: ChangeType!
    valueChangeSize: Int
  }

  enum EditType {
    MANUAL
    SYSTEM
    BULK
    RESPONDENT
  }

  enum ChangeType {
    ADD
    UPDATE
    DELETE
  }

  # Template Types
  type FormTemplate {
    id: ID!
    name: String!
    description: String
    category: String
    formSchema: JSON!
    isActive: Boolean!
    "URL slug of the public template page (dculus.com/forms/templates/<slug>)"
    slug: String
    "Listed on the public template gallery"
    isPublic: Boolean!
    seoDescription: String
    thumbnailKey: String
    thumbnailUrl: String
    thumbnailAlt: String
    seoTitle: String
    keywords: [String!]!
    tags: [String!]!
    content: JSON
    imageCredit: JSON
    featured: Boolean!
    sortOrder: Int!
    createdAt: String!
    updatedAt: String!
  }

  "A template as shown on the public gallery — safe fields only, no auth needed."
  type PublicTemplate {
    id: ID!
    slug: String!
    name: String!
    description: String
    seoDescription: String
    category: String
    formSchema: JSON!
    "Uploaded thumbnail, or the generated 1200×800 card"
    thumbnailUrl: String!
    thumbnailAlt: String
    "Generated 1200×630 share image"
    ogImageUrl: String!
    seoTitle: String
    keywords: [String!]!
    tags: [String!]!
    "{ intro, audience, useCases[], tips[], faq[{question, answer}] }"
    content: JSON
    "{ source, photographer, photographerUrl, sourceUrl }"
    imageCredit: JSON
    featured: Boolean!
    sortOrder: Int!
    updatedAt: String!
  }

  type PublicTemplateCatalog {
    "Public CDN base URL; resolve layout background keys against it"
    cdnEndpoint: String!
    templates: [PublicTemplate!]!
  }

  type TemplatesByCategory {
    category: String!
    templates: [FormTemplate!]!
  }

  type PaginatedResponses {
    data: [FormResponse!]!
    total: Int!
    page: Int!
    limit: Int!
    totalPages: Int!
  }

  # Export Types
  enum ExportFormat {
    EXCEL
    CSV
  }

  type ExportResult {
    downloadUrl: String!
    expiresAt: String!
    filename: String!
    format: ExportFormat!
  }

  # Input Types
  input CreateOrganizationInput {
    name: String!
    slug: String!
  }

  input CreateFormInput {
    templateId: ID
    formSchema: JSON
    """With templateId: the form style to start with ("multipage" or "cards"), over the template's own."""
    pageMode: String
    title: String!
    description: String
    organizationId: ID!
    settings: FormSettingsInput
  }

  input MaxResponsesSettingsInput {
    enabled: Boolean!
    limit: Int!
  }

  input TimeWindowSettingsInput {
    enabled: Boolean!
    startDate: String
    endDate: String
  }

  input SubmissionLimitsSettingsInput {
    maxResponses: MaxResponsesSettingsInput
    timeWindow: TimeWindowSettingsInput
  }

  input ResponseCopySettingsInput {
    enabled: Boolean!
    mode: String!
    emailFieldId: String
    pdfTemplateId: String
    subject: String
  }

  input AccessControlSettingsInput {
    enabled: Boolean!
    requireSignIn: Boolean!
    allowedDomains: [String!]
  }

  input QuizRespondentVisibilityInput {
    totalScore: Boolean!
    perQuestionCorrectness: Boolean!
    correctAnswers: Boolean!
    pointValues: Boolean!
    feedback: Boolean!
    passFailBadge: Boolean!
  }

  input QuizSettingsInput {
    enabled: Boolean!
    passThresholdPercent: Float
    gradeRelease: String!
    releaseAt: String
    respondentVisibility: QuizRespondentVisibilityInput!
    resultMessagePass: String
    resultMessageFail: String
  }

  input EmbedSettingsInput {
    enabled: Boolean
    type: String
    width: String
    heightMode: String
    heightPx: Int
    transparentBackground: Boolean
    buttonLabel: String
    closeOnSubmit: Boolean
    position: String
    buttonColor: String
    buttonEffect: String
  }

  input FormSettingsInput {
    submissionLimits: SubmissionLimitsSettingsInput
    responseCopy: ResponseCopySettingsInput
    accessControl: AccessControlSettingsInput
    collectRespondentEmail: Boolean
    saveProgress: SaveProgressSettingsInput
    botProtection: BotProtectionSettingsInput
    oneResponsePerRespondent: Boolean
    allowRespondentEdit: Boolean
    quiz: QuizSettingsInput
    embed: EmbedSettingsInput
  }

  type BotProtectionSettings {
    enabled: Boolean!
  }

  input BotProtectionSettingsInput {
    enabled: Boolean!
  }

  type BotChallengeResult {
    # Null when the form has no bot protection
    botPass: String
    expiresAt: String
  }

  input SaveProgressSettingsInput {
    enabled: Boolean!
  }

  input EditMyResponseInput {
    formId: ID!
    data: JSON!
  }

  input SaveResponseDraftInput {
    formId: ID!
    data: JSON!
    currentPageId: String
    # The version this client last saw; null on its first save.
    baseVersion: Int
  }

  input UpdateFormInput {
    title: String
    description: String
    settings: FormSettingsInput
    isPublished: Boolean
  }

  # Form Sharing Input Types
  input ShareFormInput {
    formId: ID!
    sharingScope: SharingScope!
    defaultPermission: PermissionLevel
    userPermissions: [UserPermissionInput!]
  }

  input UserPermissionInput {
    userId: ID!
    permission: PermissionLevel!
  }

  input UpdateFormPermissionInput {
    formId: ID!
    userId: ID!
    permission: PermissionLevel!
  }

  input SubmitResponseInput {
    formId: ID!
    data: JSON!
    # Analytics tracking data (optional for backward compatibility)
    sessionId: String
    userAgent: String
    timezone: String
    language: String
    completionTimeSeconds: Int # Time taken to complete form in seconds
    isPreview: Boolean
    # Pass from verifyBotChallenge; required when the form has bot protection
    botPass: String
    # Honeypot: real respondents never fill this in
    trap: String
    sendResponseCopy: Boolean # Respondent opted in to receive a copy of their answers by email
    # Form Embed v1 — where this submission was filled in. Sanitised server-side.
    embedContext: String
    embedHost: String
    # Idempotency key the client generates once per submit attempt and reuses
    # on every retry of it. A key already stored for this form returns that
    # response instead of creating a second one.
    submissionKey: String
  }

  input UpdateResponseInput {
    responseId: ID!
    data: JSON!
    editReason: String
  }

  # Native Quiz — manual grading review/release (completes the
  # gradeRelease: 'afterReview' flow: overrideResponseGradeQuestion scores a
  # question, releaseResponseGrade(s) then makes the grade visible to the
  # respondent).
  input OverrideResponseGradeQuestionInput {
    responseId: ID!
    fieldId: ID!
    correct: Boolean!
    pointsAwarded: Float!
    graderComment: String
  }

  type ReleaseResponseGradesResult {
    releasedCount: Int!
    skippedCount: Int!
    skippedResponseIds: [ID!]!
  }

  # Builder-facing quiz summary. averagePercentage and passRate (both 0-100) are null until a response is graded.
  type QuizStats {
    responseCount: Int!
    gradedCount: Int!
    averagePercentage: Float
    passRate: Float
  }

  type RegradeResponsesResult {
    regradedCount: Int!
    failedCount: Int!
  }

  # Response Edit Tracking Input Types

  # Template Input Types
  input CreateTemplateInput {
    name: String!
    description: String
    category: String
    formSchema: JSON!
    slug: String
    isPublic: Boolean
    seoDescription: String
    thumbnailKey: String
    thumbnailAlt: String
    seoTitle: String
    "Search phrases the public page targets, most important first"
    keywords: [String!]
    "Short use-case labels shown on gallery cards"
    tags: [String!]
    "Public page copy: { intro, audience, useCases[], tips[], faq[{question, answer}] }"
    content: JSON
    "Background photo attribution: { source: pexels|pixabay|other, photographer, photographerUrl, sourceUrl }"
    imageCredit: JSON
    featured: Boolean
    sortOrder: Int
  }

  input UpdateTemplateInput {
    name: String
    description: String
    category: String
    formSchema: JSON
    isActive: Boolean
    slug: String
    isPublic: Boolean
    seoDescription: String
    thumbnailKey: String
    thumbnailAlt: String
    seoTitle: String
    "Search phrases the public page targets, most important first"
    keywords: [String!]
    "Short use-case labels shown on gallery cards"
    tags: [String!]
    "Public page copy: { intro, audience, useCases[], tips[], faq[{question, answer}] }"
    content: JSON
    "Background photo attribution: { source: pexels|pixabay|other, photographer, photographerUrl, sourceUrl }"
    imageCredit: JSON
    featured: Boolean
    sortOrder: Int
  }

  input CreateTemplateFromFormInput {
    name: String!
    description: String
    category: String
    slug: String
    isPublic: Boolean
    seoDescription: String
    thumbnailKey: String
    thumbnailAlt: String
    seoTitle: String
    "Search phrases the public page targets, most important first"
    keywords: [String!]
    "Short use-case labels shown on gallery cards"
    tags: [String!]
    "Public page copy: { intro, audience, useCases[], tips[], faq[{question, answer}] }"
    content: JSON
    "Background photo attribution: { source: pexels|pixabay|other, photographer, photographerUrl, sourceUrl }"
    imageCredit: JSON
    featured: Boolean
    sortOrder: Int
  }

  # File Upload Types
  type FileUploadResponse {
    key: String!
    type: String!
    url: String!
    originalName: String!
    size: Int!
    mimeType: String!
  }

  input UploadFileInput {
    file: Upload!
    type: String!
    formId: ID
    organizationId: ID
  }

  # Form File Types
  type FormFile {
    id: ID!
    key: String!
    type: String!
    formId: ID!
    originalName: String!
    url: String!
    size: Int!
    mimeType: String!
    createdAt: String!
    updatedAt: String!
  }

  # Admin Types
  type AdminOrganization {
    id: ID!
    name: String!
    slug: String!
    logo: String
    createdAt: String!
    updatedAt: String!
    memberCount: Int!
    formCount: Int!
    members: [Member!]!
    forms: [Form!]!
    planId: String
    subscriptionStatus: String
    submissionsUsed: Int
    submissionsLimit: Int
  }

  type AdminOrganizationsResult {
    organizations: [AdminOrganization!]!
    total: Int!
    hasMore: Boolean!
  }

  type AdminStats {
    organizationCount: Int!
    userCount: Int!
    formCount: Int!
    responseCount: Int!
    storageUsed: String!
    fileCount: Int!
    postgresDbSize: String!
    postgresTableCount: Int!
    freePlanCount: Int! @deprecated(reason: "Use planBreakdown")
    starterPlanCount: Int! @deprecated(reason: "Use planBreakdown")
    advancedPlanCount: Int! @deprecated(reason: "Use planBreakdown")
    # Subscriber count for every plan id actually in use (plans are created
    # dynamically in Chargebee) — prefer this over the fixed *PlanCount fields.
    planBreakdown: [PlanSubscriberCount!]!
    orgsNearLimit: [OrgNearLimit!]!
  }

  type AdminRecentForm {
    id: ID!
    title: String!
    shortUrl: String!
    isPublished: Boolean!
    createdAt: String!
    organizationId: ID!
    organizationName: String!
    createdByName: String
    createdByEmail: String
    responseCount: Int!
  }

  type PlanSubscriberCount {
    planId: String!
    count: Int!
  }

  type OrgNearLimit {
    orgId: String!
    orgName: String!
    submissionsUsed: Int!
    submissionsLimit: Int!
    usagePercent: Int!
  }

  # Admin Users Types
  type AdminUsersResponse {
    users: [AdminUserDetail!]!
    totalCount: Int!
    currentPage: Int!
    totalPages: Int!
  }

  type AdminUserDeletionCheck {
    ownedFormCount: Int!
    refusal: String
    forceDeletedFormCount: Int!
    forceDeletedOrganizations: [String!]!
  }

  type AdminClearUserDeletionBlockersResult {
    formCount: Int!
    organizationCount: Int!
    failedSubscriptionIds: [String!]!
  }

  type AdminUserDetail {
    id: ID!
    name: String!
    email: String!
    emailVerified: Boolean!
    image: String
    createdAt: String!
    updatedAt: String!
    organizations: [UserOrganizationMembership!]!
  }

  type UserOrganizationMembership {
    organizationId: ID!
    organizationName: String!
    organizationSlug: String
    role: String!
    createdAt: String!
  }

  type AdminOrganizationDetail {
    id: ID!
    name: String!
    slug: String
    logo: String
    createdAt: String!
    members: [OrganizationMember!]!
    stats: OrganizationStats!
    subscription: OrgSubscription
  }

  type OrganizationMember {
    userId: ID!
    userName: String!
    userEmail: String!
    userImage: String
    role: String!
    createdAt: String!
  }

  type OrganizationStats {
    totalForms: Int!
    totalResponses: Int!
  }

  type OrgSubscription {
    planId: String!
    status: String!
    viewsUsed: Int!
    submissionsUsed: Int!
    emailsUsed: Int!
    aiCreditsUsed: Float!
    viewsLimit: Int
    submissionsLimit: Int
    emailsLimit: Int
    aiCreditsLimit: Int
    currentPeriodStart: String!
    currentPeriodEnd: String!
    chargebeeCustomerId: String!
    chargebeeSubscriptionId: String
  }

  type SystemHealthItem {
    label: String!
    status: String!
    latencyMs: Int
    detail: String
  }

  # Analytics Types
  type FormAnalytics {
    totalViews: Int!
    uniqueSessions: Int!
    topCountries: [CountryStats!]!
    topRegions: [RegionStats!]!
    topCities: [CityStats!]!
    topOperatingSystems: [OSStats!]!
    topBrowsers: [BrowserStats!]!
    # Form Embed v1 — where these views came from.
    trafficSources: [TrafficSourceStats!]!
    topEmbedHosts: [EmbedHostStats!]!
    viewsOverTime: [ViewsOverTimeData!]!
  }

  type TrafficSourceStats {
    # 'direct' | 'inline' | 'lightbox' | 'iframe'
    context: String!
    count: Int!
    percentage: Float!
  }

  type EmbedHostStats {
    # Hostname only, never a full URL.
    host: String!
    count: Int!
    percentage: Float!
  }

  type ViewsOverTimeData {
    date: String!
    views: Int!
    sessions: Int!
  }

  type FormSubmissionAnalytics {
    totalSubmissions: Int!
    uniqueSessions: Int!
    averageCompletionTime: Float # Average completion time in seconds
    completionTimePercentiles: CompletionTimePercentiles
    topCountries: [CountryStats!]!
    topRegions: [RegionStats!]!
    topCities: [CityStats!]!
    topOperatingSystems: [OSStats!]!
    topBrowsers: [BrowserStats!]!
    submissionsOverTime: [SubmissionsOverTimeData!]!
    completionTimeDistribution: [CompletionTimeRange!]!
  }

  type SubmissionsOverTimeData {
    date: String!
    submissions: Int!
    sessions: Int!
  }

  type CompletionTimePercentiles {
    p50: Float # Median completion time in seconds
    p75: Float # 75th percentile in seconds
    p90: Float # 90th percentile in seconds
    p95: Float # 95th percentile in seconds
  }

  type CompletionTimeRange {
    label: String! # e.g., "0-30 seconds", "1-2 minutes"
    minSeconds: Int!
    maxSeconds: Int
    count: Int!
    percentage: Float!
  }

  type OrgDailyUsageDay {
    date: String!
    views: Int!
    submissions: Int!
  }

  type CountryStats {
    code: String
    name: String!
    count: Int!
    percentage: Float!
  }

  type RegionStats {
    name: String!
    code: String
    countryCode: String
    count: Int!
    percentage: Float!
  }

  type CityStats {
    name: String!
    region: String
    countryCode: String
    count: Int!
    percentage: Float!
  }

  # Field Analytics Types
  type FieldAnalytics {
    fieldId: ID!
    fieldType: String!
    fieldLabel: String!
    totalResponses: Int!
    responseRate: Float!
    # Submissions whose conditional logic hid this question (excluded from responseRate)
    hiddenByLogic: Int
    lastUpdated: String!

    # Text field analytics
    textAnalytics: TextFieldAnalytics

    # Number field analytics
    numberAnalytics: NumberFieldAnalytics

    # Rating field analytics (stars / number scale, NPS for 0-10)
    ratingAnalytics: RatingFieldAnalytics
    matrixAnalytics: MatrixFieldAnalytics

    # Ranking field analytics (average rank per option)
    rankingAnalytics: RankingFieldAnalytics

    # Selection field analytics (Select/Radio)
    selectionAnalytics: SelectionFieldAnalytics

    # Checkbox field analytics
    checkboxAnalytics: CheckboxFieldAnalytics

    # Date field analytics
    dateAnalytics: DateFieldAnalytics

    # Email field analytics
    emailAnalytics: EmailFieldAnalytics

    # File upload field analytics
    fileUploadAnalytics: FileUploadFieldAnalytics
  }

  type TextFieldAnalytics {
    averageLength: Float!
    minLength: Int!
    maxLength: Int!
    wordCloud: [WordCloudEntry!]!
    lengthDistribution: [LengthDistribution!]!
    commonPhrases: [PhraseEntry!]!
    recentResponses: [TextResponse!]!
  }

  type WordCloudEntry {
    word: String!
    count: Int!
    weight: Float!
  }

  type LengthDistribution {
    range: String!
    count: Int!
  }

  type PhraseEntry {
    phrase: String!
    count: Int!
  }

  type TextResponse {
    value: String!
    submittedAt: String!
    responseId: ID!
  }

  type NumberFieldAnalytics {
    min: Float!
    max: Float!
    average: Float!
    median: Float!
    standardDeviation: Float!
    distribution: [NumberDistribution!]!
    trend: [NumberTrend!]!
    percentiles: NumberPercentiles!
  }

  type RatingFieldAnalytics {
    ratingStyle: String!
    minValue: Int!
    maxValue: Int!
    average: Float!
    distribution: [RatingDistributionEntry!]!
    isNps: Boolean!
    nps: RatingNpsBreakdown
  }

  type MatrixFieldAnalytics {
    columns: [MatrixAnalyticsColumn!]!
    rows: [MatrixAnalyticsRow!]!
  }

  type MatrixAnalyticsColumn {
    id: String!
    label: String!
  }

  type MatrixAnalyticsRow {
    rowId: String!
    label: String!
    answered: Int!
    average: Float
    distribution: [MatrixDistributionEntry!]!
  }

  type MatrixDistributionEntry {
    columnId: String!
    label: String!
    count: Int!
    percentage: Float!
  }

  type RankingFieldAnalytics {
    positions: Int!
    options: [RankingOptionStats!]!
    topOption: String!
  }

  type RankingOptionStats {
    option: String!
    averageRank: Float!
    firstPlaceCount: Int!
    firstPlacePercentage: Float!
    positionCounts: [Int!]!
  }

  type RatingDistributionEntry {
    value: Int!
    count: Int!
    percentage: Float!
  }

  type RatingNpsBreakdown {
    promoters: Int!
    passives: Int!
    detractors: Int!
    promoterPercentage: Float!
    passivePercentage: Float!
    detractorPercentage: Float!
    score: Float!
  }

  type NumberDistribution {
    range: String!
    count: Int!
    percentage: Float!
  }

  type NumberTrend {
    date: String!
    average: Float!
    count: Int!
  }

  type NumberPercentiles {
    p25: Float!
    p50: Float!
    p75: Float!
    p90: Float!
    p95: Float!
  }

  type SelectionFieldAnalytics {
    options: [OptionStats!]!
    trend: [SelectionTrend!]!
    topOption: String!
    responseDistribution: String!
  }

  type OptionStats {
    option: String!
    count: Int!
    percentage: Float!
    # Stored answer value when it differs from the displayed label (Yes/No custom labels)
    value: String
  }

  type SelectionTrend {
    date: String!
    options: [OptionCount!]!
  }

  type OptionCount {
    option: String!
    count: Int!
  }

  type CheckboxFieldAnalytics {
    individualOptions: [OptionStats!]!
    combinations: [CombinationStats!]!
    averageSelections: Float!
    selectionDistribution: [SelectionCountDistribution!]!
    correlations: [OptionCorrelation!]!
  }

  type CombinationStats {
    combination: [String!]!
    count: Int!
    percentage: Float!
  }

  type SelectionCountDistribution {
    selectionCount: Int!
    responseCount: Int!
    percentage: Float!
  }

  type OptionCorrelation {
    option1: String!
    option2: String!
    correlation: Float!
  }

  type DateFieldAnalytics {
    earliestDate: String!
    latestDate: String!
    mostCommonDate: String!
    dateDistribution: [DateDistribution!]!
    weekdayDistribution: [WeekdayDistribution!]!
    monthlyDistribution: [MonthlyDistribution!]!
    seasonalPatterns: [SeasonalPattern!]!
  }

  type DateDistribution {
    date: String!
    count: Int!
  }

  type WeekdayDistribution {
    weekday: String!
    count: Int!
    percentage: Float!
  }

  type MonthlyDistribution {
    month: String!
    count: Int!
    percentage: Float!
  }

  type SeasonalPattern {
    season: String!
    count: Int!
    percentage: Float!
  }

  type EmailFieldAnalytics {
    validEmails: Int!
    invalidEmails: Int!
    validationRate: Float!
    domains: [DomainStats!]!
    topLevelDomains: [TLDStats!]!
    corporateVsPersonal: CorporatePersonalBreakdown!
    popularProviders: [ProviderStats!]!
  }

  type DomainStats {
    domain: String!
    count: Int!
    percentage: Float!
  }

  type TLDStats {
    tld: String!
    count: Int!
    percentage: Float!
  }

  type CorporatePersonalBreakdown {
    corporate: Int!
    personal: Int!
    unknown: Int!
  }

  type ProviderStats {
    provider: String!
    count: Int!
    percentage: Float!
  }

  type FileUploadFieldAnalytics {
    totalFilesUploaded: Int!
    averageFilesPerResponse: Float!
    extensionDistribution: [FileExtensionStats!]!
    responsesWithFiles: Int!
    responsesWithoutFiles: Int!
    totalBytes: Float!
    averageFileSize: Float!
    filesWithKnownSize: Int!
    largestFile: UploadedFileSummary
    sizeDistribution: [FileSizeBucketStats!]!
    categoryDistribution: [FileCategoryStats!]!
    filesPerResponseDistribution: [FilesPerResponseStats!]!
    uploadTrend: [FileUploadTrendPoint!]!
    recentFiles: [UploadedFileSummary!]!
    limits: FileUploadLimitsInsight!
  }

  type UploadedFileSummary {
    key: String!
    responseId: ID!
    submittedAt: String!
    originalName: String!
    size: Float
    mimeType: String
  }

  type FileSizeBucketStats {
    bucket: String!
    count: Int!
    percentage: Float!
  }

  type FileCategoryStats {
    category: String!
    count: Int!
    bytes: Float!
    percentage: Float!
  }

  type FilesPerResponseStats {
    fileCount: Int!
    responseCount: Int!
    percentage: Float!
  }

  type FileUploadTrendPoint {
    date: String!
    files: Int!
    bytes: Float!
  }

  type FileUploadLimitsInsight {
    maxFileSizeMb: Float!
    maxFiles: Int!
    allowedMimeTypes: [String!]!
    maxFilesInSingleResponse: Int!
    filesNearSizeLimit: Int!
    responsesAtFileLimit: Int!
    filesOutsideAllowedTypes: Int!
  }

  type FileExtensionStats {
    extension: String!
    count: Int!
    percentage: Float!
  }

  type AllFieldsAnalytics {
    formId: ID!
    # Responses matching every filter and the date range
    totalResponses: Int!
    # All responses regardless of filters and range
    overallResponses: Int!
    fields: [FieldAnalytics!]!
  }

  type OSStats {
    name: String!
    count: Int!
    percentage: Float!
  }

  type BrowserStats {
    name: String!
    count: Int!
    percentage: Float!
  }

  # PDF Template Types (issue #87)
  type PdfTemplate {
    id: ID!
    formId: ID!
    name: String!
    template: JSON!
    fileKey: String
    fileName: String
    pageCount: Int!
    basePdfUrl: String
    createdAt: String!
    updatedAt: String!
  }

  type GeneratedPdfResult {
    downloadUrl: String!
    expiresAt: String!
    filename: String!
  }

  # Respondent-uploaded files, browsable and downloadable as a ZIP
  enum ResponseFileGrouping {
    QUESTION
    RESPONSE
  }

  type ResponseFile {
    key: String!
    responseId: ID!
    submittedAt: String!
    respondentEmail: String
    fieldId: ID!
    fieldLabel: String!
    originalName: String!
    size: Float
    mimeType: String
  }

  type ResponseFileQuestion {
    fieldId: ID!
    label: String!
    fileCount: Int!
  }

  type ResponseFileCatalog {
    questions: [ResponseFileQuestion!]!
    files: [ResponseFile!]!
    totalCount: Int!
    totalBytes: Float!
    # True when more files matched than the catalog returns
    truncated: Boolean!
  }

  type ResponseFileExport {
    id: ID!
    formId: ID!
    status: String!
    grouping: ResponseFileGrouping!
    totalCount: Int!
    processedCount: Int!
    totalBytes: Float!
    filename: String
    errorMessage: String
    expired: Boolean!
    createdAt: String!
    completedAt: String
  }

  type ResponseFileExportDownload {
    downloadUrl: String!
    filename: String!
    expiresAt: String!
  }

  input CreatePdfTemplateInput {
    formId: ID!
    name: String!
    template: JSON!
    fileKey: String
    fileName: String
  }

  input UpdatePdfTemplateInput {
    name: String
    template: JSON
  }

  # PDF Generator Types — saved template+filter combos for bulk/repeatable
  # PDF generation from responses (existing and future), run in the background.
  type PdfGenerator {
    id: ID!
    formId: ID!
    templateId: ID!
    name: String!
    columnName: String
    filenameFieldId: String
    filters: JSON!
    filterLogic: FilterLogic!
    autoRunOnSubmit: Boolean!
    enabled: Boolean!
    createdAt: String!
    updatedAt: String!
    template: PdfTemplate
    latestRun: PdfGenerationRun
    matchingResponseCount: Int!
  }

  type PdfGenerationRun {
    id: ID!
    generatorId: ID!
    trigger: String!
    status: String!
    totalCount: Int!
    processedCount: Int!
    succeededCount: Int!
    failedCount: Int!
    errorMessage: String
    startedAt: String!
    completedAt: String
  }

  type PdfGenerationResult {
    id: ID!
    generatorId: ID!
    responseId: ID!
    status: String!
    filename: String
    errorMessage: String
    generatedAt: String!
    downloadUrl: String
  }

  input CreatePdfGeneratorInput {
    formId: ID!
    templateId: ID!
    name: String!
    columnName: String
    filenameFieldId: String
    filters: [ResponseFilterInput!]!
    filterLogic: FilterLogic = AND
    autoRunOnSubmit: Boolean = false
  }

  input UpdatePdfGeneratorInput {
    templateId: ID
    name: String
    columnName: String
    filenameFieldId: String
    filters: [ResponseFilterInput!]
    filterLogic: FilterLogic
    autoRunOnSubmit: Boolean
    enabled: Boolean
  }

  # Plugin System Types
  type FormPlugin {
    id: ID!
    formId: ID!
    type: String!
    name: String!
    enabled: Boolean!
    config: JSON!
    events: [String!]!
    createdAt: String!
    updatedAt: String!
  }

  type PluginDelivery {
    id: ID!
    pluginId: ID!
    eventType: String!
    status: String!
    payload: JSON!
    response: JSON
    errorMessage: String
    deliveredAt: String!
  }

  type PluginBackfillJob {
    id: ID!
    pluginId: ID!
    formId: ID!
    status: String!
    totalCount: Int!
    processedCount: Int!
    succeededCount: Int!
    failedCount: Int!
    errorMessage: String
    startedAt: String!
    completedAt: String
  }

  type PluginMutationResponse {
    success: Boolean!
    message: String!
  }

  # Automation System Types
  type Automation {
    id: ID!
    formId: ID!
    organizationId: ID!
    name: String!
    status: String!
    triggerType: String!
    triggerConfig: JSON
    graph: JSON!
    version: Int!
    createdBy: String!
    createdAt: String!
    updatedAt: String!
    """
    Digest watermark for schedule automations: responses submitted after this point are what the
    next scheduled run will pick up. Seeded at activation, null before that (and on automations
    whose digest node opted into covering the form's existing responses).
    """
    lastDigestedAt: String
    """Outcome of the most recent run — lets the list badge a broken automation without loading its history."""
    lastRunStatus: String
    lastRunAt: String
    """Failed runs since the last clean one. Reaching 5 auto-pauses the automation."""
    consecutiveFailureCount: Int!
    """
    Autosaved working copy of the graph. Runs never read it — only the published graph above runs.
    Null when there are no unpublished changes, and always null for viewers (who see what runs).
    """
    draftGraph: JSON
    draftTriggerConfig: JSON
    """Optimistic-concurrency token: send it back as baseRevision when saving or publishing."""
    draftRevision: Int!
    draftUpdatedAt: String
    draftUpdatedBy: AutomationEditor
    """Validation issues in the draft as of its last save."""
    draftIssueCount: Int!
    hasUnpublishedChanges: Boolean!
    publishedAt: String
    publishedBy: AutomationEditor
  }

  type AutomationEditor {
    id: ID!
    name: String!
  }

  type AutomationDraftSaveResult {
    automation: Automation!
    """Issues that would currently block publishing. Informational — the draft is saved regardless."""
    validationErrors: [AutomationValidationError!]!
  }

  type AutomationStepRun {
    id: ID!
    nodeId: String!
    nodeType: String!
    status: String!
    output: JSON
    errorMessage: String
    attempt: Int!
    startedAt: String!
    finishedAt: String
  }

  type AutomationRun {
    id: ID!
    automationId: ID!
    responseId: ID
    automationVersion: Int!
    status: String!
    currentNodeId: String
    context: JSON!
    startedAt: String!
    completedAt: String
    stepRuns: [AutomationStepRun!]!
  }

  """A Google or Microsoft account an organization's automations can deliver to. Tokens are never exposed."""
  type Connection {
    id: ID!
    provider: String!
    """Empty when the caller may neither use nor manage the account (automationStepConnection only)."""
    accountEmail: String!
    shared: Boolean!
    """ACTIVE or NEEDS_RECONNECT"""
    status: String!
    connectedBy: AutomationEditor
    isMine: Boolean!
    """May see its usage, stop sharing it and delete it when unused: the connector and organization owners."""
    canManage: Boolean!
    """May start sharing it: only the person who connected it, while a member."""
    canShare: Boolean!
    """The person who connected it left the organization. Automations using it keep running."""
    needsReplacing: Boolean!
    createdAt: String!
  }

  type ConnectionUsage {
    automationId: ID!
    automationName: String!
    formId: ID!
    formTitle: String!
  }

  type AutomationStepState {
    nodeId: ID!
    fileUrl: String
    fileName: String
    """Responses that would reach this step but are not in its file yet."""
    pendingResponses: Int!
  }

  type AutomationBackfillJob {
    id: ID!
    automationId: ID!
    nodeId: ID!
    """running, completed, cancelled or failed"""
    status: String!
    totalCount: Int!
    processedCount: Int!
    succeededCount: Int!
    failedCount: Int!
    errorMessage: String
    startedAt: String!
    completedAt: String
  }

  type AutomationValidationError {
    nodeId: String
    code: String!
    message: String!
  }

  type TrackFormViewResponse {
    success: Boolean!
  }

  # Analytics Input Types
  input TrackFormViewInput {
    formId: ID!
    sessionId: String!
    userAgent: String!
    timezone: String
    language: String
    # Form Embed v1 — 'direct' (or absent) for the hosted page; otherwise the
    # embed mode. embedHost is a bare hostname, sanitised server-side.
    embedContext: String
    embedHost: String
  }

  input UpdateFormStartTimeInput {
    formId: ID!
    sessionId: String!
    startedAt: String! # ISO 8601 timestamp when user started interacting with form
  }

  input TrackFormStepInput {
    formId: ID!
    sessionId: String!
    stepKey: String!
    stepIndex: Int!
    stepCount: Int!
  }

  type CardDropoffStep {
    stepKey: String!
    label: String!
    index: Int!
    reached: Int!
  }

  type CardDropoff {
    isCardMode: Boolean!
    steps: [CardDropoffStep!]!
    sessions: Int!
    completions: Int!
  }

  input TrackFormSubmissionInput {
    formId: ID!
    responseId: ID!
    sessionId: String!
    userAgent: String!
    timezone: String
    language: String
    completionTimeSeconds: Int # Time taken to complete form in seconds
    embedContext: String
    embedHost: String
  }

  input TimeRangeInput {
    start: String!
    end: String!
  }

  # Response Filter Types
  enum FilterOperator {
    EQUALS
    NOT_EQUALS
    CONTAINS
    NOT_CONTAINS
    CONTAINS_ALL
    STARTS_WITH
    ENDS_WITH
    IS_EMPTY
    IS_NOT_EMPTY
    GREATER_THAN
    GREATER_THAN_OR_EQUAL
    LESS_THAN
    LESS_THAN_OR_EQUAL
    BETWEEN
    IN
    NOT_IN
    DATE_EQUALS
    DATE_BETWEEN
    DATE_BEFORE
    DATE_AFTER
    DATE_TODAY
    DATE_LAST_N_DAYS
    TIME_BEFORE
    TIME_AFTER
    MATRIX_IS
    MATRIX_IS_NOT
    RANKED_FIRST
  }

  input DateRangeInput {
    from: String
    to: String
  }

  input NumberRangeInput {
    min: Float
    max: Float
  }

  enum FilterLogic {
    AND
    OR
  }

  input ResponseFilterInput {
    fieldId: String!
    operator: FilterOperator!
    value: String
    values: [String!]
    dateRange: DateRangeInput
    numberRange: NumberRangeInput
  }

  # Pagination Input Types
  input FormsFilterInput {
    search: String
  }

  # Paginated Forms Response
  type PaginatedForms {
    forms: [Form!]!
    totalCount: Int!
    page: Int!
    limit: Int!
    totalPages: Int!
    hasNextPage: Boolean!
    hasPreviousPage: Boolean!
  }

  # Plugin System Input Types
  input CreateFormPluginInput {
    formId: ID!
    type: String!
    name: String!
    config: JSON!
    events: [String!]!
    enabled: Boolean
  }

  input UpdateFormPluginInput {
    name: String
    config: JSON
    events: [String!]
    enabled: Boolean
  }

  # How this instance is deployed. Public: the sign-up page reads it before sign-in.
  type InstanceConfig {
    # 'cloud' (dculus.com) or 'selfhosted'
    edition: String!
    billingEnabled: Boolean!
    # False on a self-hosted instance once its single organization exists.
    canCreateOrganization: Boolean!
  }

  type Query {
    instanceConfig: InstanceConfig!
    # Auth Queries
    me: User
    activeOrganization: Organization

    # Public Queries (no auth required)
    getInvitationPublic(id: ID!): Invitation

    # Form Queries
    form(id: ID!): Form
    formByShortUrl(shortUrl: String!): Form
    responses(
      organizationId: ID!
      page: Int = 1
      limit: Int = 10
      sortBy: String = "submittedAt"
      sortOrder: String = "desc"
    ): PaginatedResponses!
    response(id: ID!): FormResponse
    responsesByForm(
      formId: ID!
      page: Int = 1
      limit: Int = 10
      sortBy: String = "submittedAt"
      sortOrder: String = "desc"
      filters: [ResponseFilterInput!]
      filterLogic: FilterLogic = AND
    ): PaginatedResponses!

    # Distinct values actually present for a response meta-filter field (e.g. __browser,
    # __operatingSystem, __country, __lastEditedByEmail, __respondentEmail), for the
    # filter UI's dropdown-plus-free-text value input. Returns [] for any fieldId that
    # doesn't support suggestions (form fields, or a meta field with no natural value set).
    distinctResponseFieldValues(formId: ID!, fieldId: String!, search: String, limit: Int = 20): [String!]!

    # The subset of fieldIds that at least one live response answered (not null, "" or []).
    # The responses table uses it to hide deleted-field columns nobody ever answered.
    answeredFieldIds(formId: ID!, fieldIds: [ID!]!): [ID!]!

    # Native Quiz (epic #289, Story 16/#320, D9): lets a signed-in respondent
    # retrieve their OWN deferred-release quiz grade later. Auth-only —
    # deliberately no form-permission check; see resolver for why.
    myQuizResult(formId: ID!): ResponseGradeView

    # Response count plus average score and pass rate of a quiz form's graded responses.
    quizStats(formId: ID!): QuizStats!

    # Response Edit Tracking Queries
    responseEditHistory(responseId: ID!): [ResponseEditHistory!]!

    # Organization Brand Kit Queries
    organizationBrandKit(organizationId: ID!): OrganizationBrandKit
    organizationBrandSettings(organizationId: ID!): OrganizationBrandSettings!
    brandKitForms(organizationId: ID!): [BrandKitForm!]!
    brandLogoPalette(organizationId: ID!, key: String!): BrandLogoPalette!

    # Response Tag Queries
    formTags(formId: ID!): [ResponseTag!]!

    # Form Sharing Queries
    formPermissions(formId: ID!): [FormPermission!]!
    forms(
      organizationId: ID!
      category: FormCategory!
      page: Int = 1
      limit: Int = 10
      filters: FormsFilterInput
    ): PaginatedForms!
    organizationMembers(organizationId: ID!): [User!]!

    # Template Queries
    templates(category: String): [FormTemplate!]!
    template(id: ID!): FormTemplate
    templatesByCategory: [TemplatesByCategory!]!
    templateCategories: [String!]!
    "Public template gallery. No auth required."
    publicTemplateCatalog: PublicTemplateCatalog!
    "One public template by slug. No auth required."
    publicTemplate(slug: String!): PublicTemplate

    # Form File Queries
    getFormFiles(formId: ID!, type: String): [FormFile!]!

    # Response File Download (pre-signed URL for private bucket objects).
    # preview: open images/PDFs inline instead of downloading.
    getResponseFileDownloadUrl(key: String!, preview: Boolean = false): String!
    responseFiles(
      formId: ID!
      filters: [ResponseFilterInput!]
      filterLogic: FilterLogic = AND
      responseIds: [ID!]
    ): ResponseFileCatalog!
    responseFileExport(id: ID!): ResponseFileExport!

    # Admin Queries
    adminOrganizations(limit: Int, offset: Int, search: String): AdminOrganizationsResult!
    adminOrganization(id: ID!): AdminOrganization!
    adminStats: AdminStats!
    # Most recently created forms, platform-wide or for one organization (default 10, max 50).
    adminRecentForms(limit: Int, organizationId: ID): [AdminRecentForm!]!
    adminUsers(page: Int, limit: Int, search: String): AdminUsersResponse!
    adminUserById(id: String!): AdminUserDetail!
    adminUserDeletionCheck(userId: String!): AdminUserDeletionCheck!
    adminOrganizationById(id: String!): AdminOrganizationDetail!
    adminSystemHealth: [SystemHealthItem!]!
    adminPlans: [AdminPlan!]!
    adminAddons: [AdminAddon!]!

    # Analytics Queries
    formAnalytics(formId: ID!, timeRange: TimeRangeInput): FormAnalytics!
    formSubmissionAnalytics(
      formId: ID!
      timeRange: TimeRangeInput
    ): FormSubmissionAnalytics!
    cardDropoff(formId: ID!, timeRange: TimeRangeInput): CardDropoff!
    orgDailyUsage(organizationId: ID!, periodStart: String!, periodEnd: String!): [OrgDailyUsageDay!]!

    # Field Analytics Queries
    # Optional cross-filters (ANDed across questions; a question ignores its own filters) and a
    # submission date range (inclusive). Omit both for the unscoped numbers.
    fieldAnalytics(formId: ID!, fieldId: ID!, filters: [ResponseFilterInput!], dateRange: DateRangeInput): FieldAnalytics!
    allFieldsAnalytics(formId: ID!, filters: [ResponseFilterInput!], dateRange: DateRangeInput): AllFieldsAnalytics!
    # Responses matching ALL filters and the date range (previous-period comparison)
    analyticsResponseCount(formId: ID!, filters: [ResponseFilterInput!], dateRange: DateRangeInput): Int!

    # Plugin Queries
    formPlugins(formId: ID!): [FormPlugin!]!
    formPlugin(id: ID!): FormPlugin
    pluginDeliveries(pluginId: ID!, limit: Int): [PluginDelivery!]!
    pluginBackfillStatus(pluginId: ID!): PluginBackfillJob

    # Automation Queries
    formAutomations(formId: ID!): [Automation!]!
    automation(id: ID!): Automation
    automationRuns(automationId: ID!, limit: Int, offset: Int): [AutomationRun!]!
    automationRun(id: ID!): AutomationRun

    # Connected accounts
    """Accounts the caller may use (their own and shared ones). Organization owners also get those that need replacing."""
    connections(organizationId: ID!, provider: String): [Connection!]!
    connectionUsage(id: ID!): [ConnectionUsage!]!
    """Short-lived access token for the provider's folder picker. Only for the person who connected the account."""
    connectionPickerToken(id: ID!): String!
    """The account a step uses: in the draft for editors, in the live version for viewers."""
    automationStepConnection(automationId: ID!, nodeId: ID!): Connection
    """One entry per spreadsheet step of the live version."""
    automationStepStates(automationId: ID!): [AutomationStepState!]!
    """The latest job of a step, whatever its status."""
    automationBackfillJob(automationId: ID!, nodeId: ID!): AutomationBackfillJob

    # PDF Template Queries
    pdfTemplates(formId: ID!): [PdfTemplate!]!
    pdfTemplate(id: ID!): PdfTemplate

    # PDF Generator Queries
    pdfGenerators(formId: ID!): [PdfGenerator!]!
    pdfGenerator(id: ID!): PdfGenerator
    pdfGenerationRunStatus(generatorId: ID!): PdfGenerationRun
    pdfGenerationResult(generatorId: ID!, responseId: ID!): PdfGenerationResult
    pdfGenerationResults(generatorId: ID!): [PdfGenerationResult!]!
    previewPdfGeneratorMatchCount(formId: ID!, filters: [ResponseFilterInput!], filterLogic: FilterLogic = AND): Int!

    # Subscription Queries
    availablePlans: [AvailablePlan!]!
    availableAddons: [AvailableAddon!]!

    # AI Queries
    aiTokenUsage(organizationId: ID!): AITokenUsage!
    listAIChatConversations(formId: ID!, organizationId: ID!): [AIChatConversation!]!
    getAIChatConversation(id: ID!, organizationId: ID!): AIChatConversation!
  }

  # Subscription Mutation Response Types
  type CheckoutSessionResponse {
    url: String!
    hostedPageId: String!
  }

  type PortalSessionResponse {
    url: String!
  }

  type SubscriptionInitResult {
    success: Boolean!
    subscription: PlanSubscription
    message: String
  }

  # Result of the post-checkout fallback sync (see syncCheckoutSession).
  # synced=true means the hosted page had already succeeded and Postgres was
  # updated immediately; synced=false means checkout hasn't completed yet
  # (still 'created'/'requested') or was cancelled — callers should keep
  # relying on webhook-driven polling in that case.
  type SyncCheckoutSessionResult {
    synced: Boolean!
    subscription: PlanSubscription
  }

  type PlanPrice {
    id: String!
    currency: String!
    amount: Int!
    period: String!
  }

  type PlanFeatures {
    views: Int
    submissions: Int
    emails: Int
    aiCredits: Int
  }

  # Capacity add-on customers can buy on top of a paid plan. Grants are PER UNIT
  # (purchased quantity multiplies them); null = does not grant that meter.
  type AvailableAddon {
    id: String!
    name: String!
    description: String
    prices: [PlanPrice!]!
    # The price that applies to the caller's current subscription (matching currency
    # and billing period); null when it has no subscription or no matching price.
    unitPrice: PlanPrice
    grants: PlanFeatures!
  }

  type AvailablePlan {
    id: String!
    name: String!
    description: String
    prices: [PlanPrice!]!
    features: PlanFeatures!
  }

  # Admin plan catalog types — full Chargebee catalog view (includes hidden,
  # archived, and enterprise plans). Prices are in the smallest currency unit
  # (cents/paise); null limits mean unlimited.
  type AdminPlanPrice {
    id: String!
    currency: String!
    period: String!
    priceInSmallestUnit: Int!
    status: String!
  }

  type AdminPlanLimits {
    views: Int
    submissions: Int
    emails: Int
    aiCredits: Int
  }

  type AdminPlan {
    id: String!
    name: String!
    description: String
    status: String!
    visibleOnPricingPage: Boolean!
    prices: [AdminPlanPrice!]!
    limits: AdminPlanLimits!
    subscriberCount: Int!
  }

  input AdminPlanPriceInput {
    currency: String!
    period: String!
    priceInSmallestUnit: Int!
  }

  input AdminPlanLimitsInput {
    views: Int
    submissions: Int
    emails: Int
    aiCredits: Int
  }

  # Add-ons stack extra capacity on top of a plan. Grants are PER UNIT (the
  # subscription's add-on quantity multiplies them); null = does not grant that meter.
  type AdminAddon {
    id: String!
    name: String!
    description: String
    status: String!
    prices: [AdminPlanPrice!]!
    grants: AdminPlanLimits!
  }

  input AdminCreateAddonInput {
    id: String!
    name: String!
    description: String
    prices: [AdminPlanPriceInput!]!
    grants: AdminPlanLimitsInput!
  }

  input AdminUpdateAddonInput {
    id: String!
    name: String
    description: String
    prices: [AdminPlanPriceInput!]
    grants: AdminPlanLimitsInput
  }

  input AdminCreatePlanInput {
    id: String!
    name: String!
    description: String
    prices: [AdminPlanPriceInput!]!
    limits: AdminPlanLimitsInput!
    visibleOnPricingPage: Boolean
  }

  input AdminUpdatePlanInput {
    id: String!
    name: String
    description: String
    prices: [AdminPlanPriceInput!]
    limits: AdminPlanLimitsInput
    visibleOnPricingPage: Boolean
  }

  # Result of setting an enterprise deal. Paid deals return a Chargebee checkout
  # URL and leave the org disabled (past_due) until the customer pays; $0 deals
  # activate immediately with no checkout.
  type EnterprisePlanResult {
    requiresPayment: Boolean!
    checkoutUrl: String
  }

  type Mutation {
    # Auth Mutations
    createOrganization(name: String!): Organization
    setActiveOrganization(organizationId: ID!): Organization
    setAccountPassword(password: String!): Boolean!

    # Subscription Mutations
    createCheckoutSession(itemPriceId: String!): CheckoutSessionResponse!
    createAddonCheckoutSession(addonId: String!, quantity: Int!): CheckoutSessionResponse!
    createPortalSession: PortalSessionResponse!
    initializeOrganizationSubscription(
      organizationId: ID!
    ): SubscriptionInitResult!
    # Regenerates a fresh Chargebee checkout hosted page for the active org's
    # pending (unpaid) Enterprise deal — lets the org owner complete payment
    # themselves instead of relying solely on the admin-shared/emailed link.
    # Only valid while Subscription.enterprisePendingActivation is true.
    completeEnterprisePayment: CheckoutSessionResponse!
    # Fallback sync called from /subscription/success on redirect. Chargebee
    # appends ?id=<hostedPageId>&state=... to redirect_url — this retrieves
    # that hosted page and, if it succeeded, syncs Postgres immediately
    # instead of waiting on webhook delivery (which can be delayed, or in
    # local dev, unreachable entirely).
    syncCheckoutSession(hostedPageId: String!): SyncCheckoutSessionResult!

    # Form Mutations
    createForm(input: CreateFormInput!): Form!
    updateForm(id: ID!, input: UpdateFormInput!): Form!
    deleteForm(id: ID!): Boolean!
    regenerateShortUrl(id: ID!): Form!
    duplicateForm(id: ID!): Form!
    submitResponse(input: SubmitResponseInput!): FormResponse!
    verifyBotChallenge(formId: ID!, token: String!): BotChallengeResult!
    saveResponseDraft(input: SaveResponseDraftInput!): SaveResponseDraftResult!
    discardResponseDraft(formId: ID!): Boolean!
    editMyResponse(input: EditMyResponseInput!): MyResponse!
    updateResponse(input: UpdateResponseInput!): FormResponse!
    deleteResponse(id: ID!): Boolean!
    deleteResponses(formId: ID!, ids: [ID!]!): Boolean!
    deletePreviewResponses(formId: ID!): Int!

    # Native Quiz — manual grading review/release
    overrideResponseGradeQuestion(input: OverrideResponseGradeQuestionInput!): ResponseGradeRecord!
    releaseResponseGrade(responseId: ID!): ResponseGradeRecord!
    releaseResponseGrades(formId: ID!, ids: [ID!]!): ReleaseResponseGradesResult!
    # Recompute every response's grade from the form's current answer keys, points and pass threshold
    regradeResponses(formId: ID!): RegradeResponsesResult!
    generateFakeResponses(formId: ID!, count: Int!): Int!
    deleteAiGeneratedResponses(formId: ID!): Int!

    # Organization Brand Kit Mutations
    createOrganizationBrandKit(organizationId: ID!, input: BrandKitInput!, makeDefault: Boolean): OrganizationBrandKit!
    updateOrganizationBrandKit(id: ID!, input: BrandKitInput!): OrganizationBrandKit!
    deleteOrganizationBrandKit(id: ID!): Boolean!
    setDefaultBrandKit(id: ID!): OrganizationBrandKit!
    setOrganizationBrandLock(organizationId: ID!, locked: Boolean!): Boolean!
    setFormBrandKit(formId: ID!, kitId: ID): Boolean!
    applyBrandKitToForms(id: ID!, formIds: [ID!]!): Int!
    importBrandFromWebsite(organizationId: ID!, url: String!): WebsiteBrandImport!
    importBrandLogo(organizationId: ID!, url: String!): ImportedBrandLogo!

    # Response Tag Mutations
    createTag(formId: ID!, name: String!, color: String): ResponseTag!
    deleteTag(id: ID!, formId: ID!): Boolean!
    addTagToResponse(responseId: ID!, tagId: ID!): Boolean!
    removeTagFromResponse(responseId: ID!, tagId: ID!): Boolean!

    # Form Sharing Mutations
    shareForm(input: ShareFormInput!): FormSharingSettings!
    updateFormPermission(input: UpdateFormPermissionInput!): FormPermission!
    removeFormAccess(formId: ID!, userId: ID!): Boolean!

    # Template Mutations
    createTemplate(input: CreateTemplateInput!): FormTemplate!
    updateTemplate(id: ID!, input: UpdateTemplateInput!): FormTemplate!
    deleteTemplate(id: ID!): Boolean!
    "Save a form's current content as a new template (system admins only)."
    createTemplateFromForm(formId: ID!, input: CreateTemplateFromFormInput!): FormTemplate!
    createFormFromTemplate(
      templateId: ID!
      organizationId: ID!
      title: String!
    ): Form!

    # File Upload Mutations
    uploadFile(input: UploadFileInput!): FileUploadResponse!
    deleteFile(key: String!): Boolean!

    # Export Mutations
    generateFormResponseReport(
      formId: ID!
      format: ExportFormat!
      filters: [ResponseFilterInput!]
      filterLogic: FilterLogic = AND
      ids: [ID!]
      # Native Quiz (epic #289): emit one export column per graded question,
      # headed by the question label. Ignored for non-quiz forms.
      includeQuizQuestionColumns: Boolean = false
    ): ExportResult!

    # Respondent files as a ZIP (background job, then a short-lived link)
    startResponseFileExport(
      formId: ID!
      grouping: ResponseFileGrouping = QUESTION
      filters: [ResponseFilterInput!]
      filterLogic: FilterLogic = AND
      responseIds: [ID!]
      fileKeys: [String!]
    ): ResponseFileExport!
    responseFileExportDownloadUrl(id: ID!): ResponseFileExportDownload!

    # Analytics Mutations
    trackFormView(input: TrackFormViewInput!): TrackFormViewResponse!
    updateFormStartTime(
      input: UpdateFormStartTimeInput!
    ): TrackFormViewResponse!
    trackFormStep(input: TrackFormStepInput!): TrackFormViewResponse!
    trackFormSubmission(
      input: TrackFormSubmissionInput!
    ): TrackFormViewResponse!

    # Plugin Mutations
    createFormPlugin(input: CreateFormPluginInput!): FormPlugin!
    updateFormPlugin(id: ID!, input: UpdateFormPluginInput!): FormPlugin!
    deleteFormPlugin(id: ID!): PluginMutationResponse!
    testFormPlugin(id: ID!): PluginMutationResponse!
    startPluginBackfill(pluginId: ID!): PluginBackfillJob!
    cancelPluginBackfill(jobId: ID!): PluginBackfillJob!

    # Automation Mutations
    """The template arg selects a starter graph and pins its own triggerType (see automation/templates.ts)."""
    createAutomation(formId: ID!, name: String!, triggerType: String!, template: String): Automation!
    """Copies an automation within its form as a DRAFT, with integration bindings stripped."""
    duplicateAutomation(id: ID!): Automation!
    """graph and triggerConfig are deprecated: the builder autosaves via saveAutomationDraft and goes live via publishAutomation."""
    updateAutomation(id: ID!, name: String, graph: JSON, triggerConfig: JSON): Automation!
    """Autosave. Writes only the draft, never the live graph, and never rejects an incomplete graph. Rejects with AUTOMATION_DRAFT_CONFLICT when baseRevision is stale (unless force)."""
    saveAutomationDraft(id: ID!, graph: JSON, triggerConfig: JSON, baseRevision: Int!, force: Boolean): AutomationDraftSaveResult!
    """Validates the draft and makes it the live automation (bumping version), optionally activating in the same step."""
    publishAutomation(id: ID!, baseRevision: Int!, activate: Boolean): Automation!
    """Throws away unpublished changes and returns the builder to the live version."""
    discardAutomationDraft(id: ID!): Automation!
    setAutomationStatus(id: ID!, status: String!): Automation!
    deleteAutomation(id: ID!): Boolean!
    testAutomation(id: ID!, responseId: ID): AutomationRun! @deprecated(reason: "The Test button was removed from the UI.")
    cancelAutomationRun(runId: ID!): AutomationRun!
    """
    Resumes a FAILED run from the step it died on, refreshing that step's config from the
    automation's live graph first so a fix takes effect. Steps that already succeeded are not
    re-run.
    """
    retryAutomationRun(runId: ID!): AutomationRun!

    """
    Returns the path to open on the backend's own origin (it starts with /api). Signed for the
    caller, valid for 5 minutes. The browser comes back to returnTo with #connection=<id> or
    #connection_error=<code>.
    """
    startConnection(organizationId: ID!, provider: String!, returnTo: String!): String!
    """Turning sharing on needs canShare; turning it off needs canManage."""
    setConnectionShared(id: ID!, shared: Boolean!): Connection!
    """Fails with CONNECTION_IN_USE (the automations are in extensions.automations) while any uses it."""
    deleteConnection(id: ID!): Boolean!
    """Adds earlier responses to a spreadsheet step's file. Runs only that step."""
    startAutomationBackfill(automationId: ID!, nodeId: ID!): AutomationBackfillJob!
    cancelAutomationBackfill(jobId: ID!): AutomationBackfillJob!

    # PDF Template Mutations
    createPdfTemplate(input: CreatePdfTemplateInput!): PdfTemplate!
    updatePdfTemplate(id: ID!, input: UpdatePdfTemplateInput!): PdfTemplate!
    deletePdfTemplate(id: ID!): Boolean!
    generatePdfFromResponse(templateId: ID!, responseId: ID!): GeneratedPdfResult!
    previewPdfTemplate(templateId: ID!, template: JSON, responseId: ID, aiSampleData: Boolean = false): GeneratedPdfResult!

    # PDF Generator Mutations
    createPdfGenerator(input: CreatePdfGeneratorInput!): PdfGenerator!
    updatePdfGenerator(id: ID!, input: UpdatePdfGeneratorInput!): PdfGenerator!
    deletePdfGenerator(id: ID!): Boolean!
    startPdfGenerationRun(generatorId: ID!): PdfGenerationRun!
    cancelPdfGenerationRun(runId: ID!): PdfGenerationRun!
    generatePdfFromGenerator(generatorId: ID!, responseId: ID!): GeneratedPdfResult!
    downloadPdfGenerationResultsZip(generatorId: ID!): GeneratedPdfResult!

    # AI Mutations
    generateFormWithAI(
      prompt: String!
      organizationId: ID!
      mode: AIFormMode = standard
      quiz: Boolean = false
    ): AIGeneratedForm!
    createAIChatConversation(formId: ID!, organizationId: ID!): AIChatConversation!
    deleteAIChatConversation(id: ID!, organizationId: ID!): Boolean!
    renameAIChatConversation(id: ID!, organizationId: ID!, title: String!): AIChatConversation!

    # Admin Mutations
    adminCreatePlan(input: AdminCreatePlanInput!): AdminPlan!
    adminUpdatePlan(input: AdminUpdatePlanInput!): AdminPlan!
    adminArchivePlan(planId: String!): Boolean!
    adminUnarchivePlan(planId: String!): Boolean!
    adminCreateAddon(input: AdminCreateAddonInput!): AdminAddon!
    adminUpdateAddon(input: AdminUpdateAddonInput!): AdminAddon!
    adminArchiveAddon(addonId: String!): Boolean!
    adminUnarchiveAddon(addonId: String!): Boolean!
    adminAssignPlan(orgId: ID!, planId: String!): Boolean!
    adminSetEnterprisePlan(
      orgId: ID!
      currency: String!
      period: String!
      priceInSmallestUnit: Int!
      viewsLimit: Int
      submissionsLimit: Int
      emailsLimit: Int
      aiCreditsLimit: Int
    ): EnterprisePlanResult!
    adminResetUsage(orgId: ID!): Boolean!
    adminCancelSubscription(orgId: ID!): Boolean!
    adminReactivateSubscription(orgId: ID!): Boolean!
    adminClearUserDeletionBlockers(userId: String!): AdminClearUserDeletionBlockersResult!
  }

  # AI Types
  enum AIFormMode {
    quick
    standard
    professional
  }

  type AIFieldOption {
    value: String!
    label: String!
  }

  type AIGeneratedField {
    type: String!
    label: String!
    placeholder: String
    required: Boolean!
    options: [AIFieldOption!]
    "QUIZ ONLY: verbatim label(s) of the correct option(s); null for non-quiz / non-graded fields"
    correctAnswers: [String!]
    section: String!
    "Type-specific setup (rating, slider, matrix, yesNo, imageChoice, hidden); null when the defaults fit"
    settings: AIGeneratedFieldSettings
  }

  type AIGeneratedFieldSettings {
    "rating: stars | scale"
    ratingStyle: String
    "rating scale: 0 or 1; slider: lowest value"
    minValue: Float
    "rating: 3-10; slider: highest value"
    maxValue: Float
    "slider step"
    step: Float
    lowLabel: String
    highLabel: String
    "matrix scale points"
    columns: [String!]
    yesLabel: String
    noLabel: String
    "image choice: several picks allowed"
    multiple: Boolean
    "hidden: URL parameter that fills the field"
    paramName: String
  }

  type AIGeneratedLayout {
    content: String!
    customCTAButtonName: String!
  }

  type AIGeneratedForm {
    suggestedTitle: String!
    fields: [AIGeneratedField!]!
    tokensUsed: Int!
    layout: AIGeneratedLayout
  }

  type AITokenUsage {
    used: Int!
    limit: Int!
    resetAt: String!
    creditsUsed: Float!
    creditsLimit: Int!
  }


  # AI Chat Types
  type AIChatConversation {
    id: ID!
    formId: ID!
    title: String!
    messageCount: Int!
    createdAt: String!
    updatedAt: String!
    messages: [AIChatMessage!]!
  }

  type AIChatMessage {
    id: ID!
    conversationId: ID!
    role: String!
    content: String!
    data: JSON!
    tokensUsed: Int!
    createdAt: String!
  }


  # Field Insights: saved dashboard layout, live updates, public live results
  type FieldAnalyticsUpdate {
    formId: ID!
    totalResponses: Int!
    responseId: ID
  }

  type PublicLiveUpdate {
    totalResponses: Int!
  }

  type PublicLiveOption {
    label: String!
    count: Int!
    percent: Float!
  }

  type PublicLiveRow {
    label: String!
    options: [PublicLiveOption!]!
  }

  type PublicLiveQuestion {
    fieldId: ID!
    label: String!
    type: String!
    options: [PublicLiveOption!]!
    rows: [PublicLiveRow!]
  }

  type PublicLiveResults {
    formTitle: String!
    totalResponses: Int!
    questions: [PublicLiveQuestion!]!
  }

  extend type Query {
    formInsightsLayout(formId: ID!): JSON
    publicLiveResults(token: String!): PublicLiveResults
  }

  extend type Mutation {
    saveFormInsightsLayout(formId: ID!, layout: JSON!): JSON
    setFormLiveResults(formId: ID!, enabled: Boolean!): String
    regenerateFormLiveResults(formId: ID!): String
  }

  type Subscription {
    fieldAnalyticsUpdated(formId: ID!): FieldAnalyticsUpdate!
    publicLiveResultsUpdated(token: String!): PublicLiveUpdate!
  }

  scalar Upload
`;
