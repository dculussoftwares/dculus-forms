import { gql } from '@apollo/client';
import type { TypedDocumentNode } from '@apollo/client';

export const GET_ACTIVE_ORGANIZATION : TypedDocumentNode<any, any> = gql`
  query GetActiveOrganization {
    activeOrganization {
      id
      name
      slug
    }
  }
`;

export const FORM_LIST_FIELDS : TypedDocumentNode<any, any> = gql`
  fragment FormListFields on Form {
    id
    title
    description
    shortUrl
    isPublished
    sharingScope
    defaultPermission
    userPermission
    category
    responseCount
    createdAt
    updatedAt
    organization {
      id
      name
      slug
    }
    createdBy {
      id
      name
      email
    }
    metadata {
      pageCount
      fieldCount
      backgroundImageKey
      backgroundImageUrl
      backgroundVideoKey
      backgroundVideoUrl
      backgroundDominantColor
      lastUpdated
    }
  }
`;

export const GET_FORMS : TypedDocumentNode<any, any> = gql`
  query GetForms(
    $organizationId: ID!
    $category: FormCategory!
    $page: Int = 1
    $limit: Int = 10
    $filters: FormsFilterInput
  ) {
    forms(
      organizationId: $organizationId
      category: $category
      page: $page
      limit: $limit
      filters: $filters
    ) {
      forms {
        ...FormListFields
      }
      totalCount
      page
      limit
      totalPages
      hasNextPage
      hasPreviousPage
    }
  }
  ${FORM_LIST_FIELDS}
`;

export const GET_FORM_BY_ID : TypedDocumentNode<any, any> = gql`
  query GetFormById($id: ID!) {
    form(id: $id) {
      id
      title
      description
      shortUrl
      isPublished
      formSchema
      responseCount
      sharingScope
      defaultPermission
      userPermission
      settings {
        submissionLimits {
          maxResponses {
            enabled
            limit
          }
          timeWindow {
            enabled
            startDate
            endDate
          }
        }
        responseCopy {
          enabled
          mode
          emailFieldId
          pdfTemplateId
          subject
        }
        accessControl {
          enabled
          requireSignIn
          allowedDomains
        }
        collectRespondentEmail
        saveProgress {
          enabled
        }
        botProtection {
          enabled
        }
        oneResponsePerRespondent
        allowRespondentEdit
        quiz {
          enabled
          passThresholdPercent
          gradeRelease
          releaseAt
          respondentVisibility {
            totalScore
            perQuestionCorrectness
            correctAnswers
            pointValues
            feedback
            passFailBadge
          }
          resultMessagePass
          resultMessageFail
        }
        # Form Embed v1 — must be selected everywhere the settings column is
        # read or written, because saves replace the whole JSON column: a
        # settings save that omits these fields would silently wipe the
        # owner's embed configuration.
        embed {
          enabled
          type
          width
          heightMode
          heightPx
          transparentBackground
          buttonLabel
          closeOnSubmit
          position
          buttonColor
          buttonEffect
        }
      }
      organization {
        id
        name
        slug
      }
      createdBy {
        id
        name
        email
      }
      createdAt
      updatedAt
      metadata {
        pageCount
        fieldCount
        backgroundImageKey
        backgroundImageUrl
        backgroundVideoKey
        backgroundVideoUrl
        backgroundDominantColor
        lastUpdated
      }
      dashboardStats {
        averageCompletionTime
        responseRate
        responsesToday
        responsesThisWeek
        responsesThisMonth
        trendResponsesToday
        trendThisWeek
        trendResponseRate
      }
    }
  }
`;

/** What an AI settings card merges its change into. Read with no-cache: it selects only part of `settings`. */
export const GET_FORM_SETTINGS_TO_MERGE: TypedDocumentNode<any, any> = gql`
  query GetFormSettingsToMerge($id: ID!) {
    form(id: $id) {
      id
      settings {
        submissionLimits {
          maxResponses {
            enabled
            limit
          }
          timeWindow {
            enabled
            startDate
            endDate
          }
        }
        accessControl {
          allowedDomains
        }
        quiz {
          enabled
          passThresholdPercent
          gradeRelease
          releaseAt
          respondentVisibility {
            totalScore
            perQuestionCorrectness
            correctAnswers
            pointValues
            feedback
            passFailBadge
          }
          resultMessagePass
          resultMessageFail
        }
      }
    }
  }
`;

export const GET_FORM_RESPONSES : TypedDocumentNode<any, any> = gql`
  query GetFormResponses($formId: ID!, $page: Int = 1, $limit: Int = 10, $sortBy: String = "submittedAt", $sortOrder: String = "desc", $filters: [ResponseFilterInput!], $filterLogic: FilterLogic, $quizEnabled: Boolean = false) {
    responsesByForm(formId: $formId, page: $page, limit: $limit, sortBy: $sortBy, sortOrder: $sortOrder, filters: $filters, filterLogic: $filterLogic) {
      data {
        id
        formId
        data
        metadata
        respondentEmail
        submittedAt
        hasBeenEdited
        totalEdits
        lastEditedAt
        lastEditedBy {
          id
          name
          email
        }
        tags {
          id
          name
          color
        }
        # Native Quiz (epic #289, Story 11): only requested for quiz-enabled
        # forms — @include(if: false) means the field is never sent to the
        # server, so a non-quiz form's query fires no extra work at all.
        responseGrade @include(if: $quizEnabled) {
          score
          maxScore
          percentage
          passed
          status
          gradedAt
        }
      }
      total
      page
      limit
      totalPages
    }
  }
`;

// Distinct-value suggestions for a response meta-filter's dropdown-plus-free-text value
// input (FilterRow's AsyncValueCombobox) — e.g. browsers/OSes/countries actually seen,
// or editor/respondent emails actually on file. Returns [] for a fieldId with no
// suggestion support, so callers don't need to check first.
export const GET_DISTINCT_RESPONSE_FIELD_VALUES : TypedDocumentNode<any, any> = gql`
  query GetDistinctResponseFieldValues($formId: ID!, $fieldId: String!, $search: String, $limit: Int) {
    distinctResponseFieldValues(formId: $formId, fieldId: $fieldId, search: $search, limit: $limit)
  }
`;

// Subset of the given field ids that at least one response answered — the
// responses table uses it to hide deleted-field columns nobody ever answered.
export const GET_ANSWERED_FIELD_IDS : TypedDocumentNode<any, any> = gql`
  query GetAnsweredFieldIds($formId: ID!, $fieldIds: [ID!]!) {
    answeredFieldIds(formId: $formId, fieldIds: $fieldIds)
  }
`;

// Native Quiz (epic #289, Story 11): full per-question breakdown for the grade
// detail drawer — kept out of GET_FORM_RESPONSES so the main table query
// doesn't pull every response's full answer-key JSON on every page load.
export const GET_RESPONSE_GRADE_DETAIL : TypedDocumentNode<any, any> = gql`
  query GetResponseGradeDetail($id: ID!) {
    response(id: $id) {
      id
      submittedAt
      responseGrade {
        score
        maxScore
        percentage
        passed
        status
        gradedAt
        detail {
          fieldId
          fieldLabel
          fieldType
          mode
          submittedValue
          acceptedAnswers
          correct
          pointsAwarded
          pointValue
          autoPointsAwarded
          overriddenBy
          graderComment
          feedbackShown
        }
      }
    }
  }
`;

export const GET_FORM_TAGS : TypedDocumentNode<any, any> = gql`
  query GetFormTags($formId: ID!) {
    formTags(formId: $formId) {
      id
      name
      color
    }
  }
`;

export const GENERATE_FORM_RESPONSE_REPORT : TypedDocumentNode<any, any> = gql`
  mutation GenerateFormResponseReport($formId: ID!, $format: ExportFormat!, $filters: [ResponseFilterInput!], $filterLogic: FilterLogic, $ids: [ID!]) {
    generateFormResponseReport(formId: $formId, format: $format, filters: $filters, filterLogic: $filterLogic, ids: $ids) {
      downloadUrl
      expiresAt
      filename
      format
    }
  }
`;

export const GET_RESPONSE_BY_ID : TypedDocumentNode<any, any> = gql`
  query GetResponseById($id: ID!) {
    response(id: $id) {
      id
      formId
      data
      metadata
      submittedAt
    }
  }
`;

export const UPDATE_RESPONSE : TypedDocumentNode<any, any> = gql`
  mutation UpdateResponse($input: UpdateResponseInput!) {
    updateResponse(input: $input) {
      id
      formId
      data
      submittedAt
    }
  }
`;

export const GET_FORM_ANALYTICS : TypedDocumentNode<any, any> = gql`
  query GetFormAnalytics($formId: ID!, $timeRange: TimeRangeInput) {
    formAnalytics(formId: $formId, timeRange: $timeRange) {
      totalViews
      uniqueSessions
      topCountries {
        code
        name
        count
        percentage
      }
      topRegions {
        name
        code
        countryCode
        count
        percentage
      }
      topCities {
        name
        region
        countryCode
        count
        percentage
      }
      topOperatingSystems {
        name
        count
        percentage
      }
      topBrowsers {
        name
        count
        percentage
      }
      trafficSources {
        context
        count
        percentage
      }
      topEmbedHosts {
        host
        count
        percentage
      }
      viewsOverTime {
        date
        views
        sessions
      }
    }
  }
`;

export const GET_FORM_SUBMISSION_ANALYTICS : TypedDocumentNode<any, any> = gql`
  query GetFormSubmissionAnalytics($formId: ID!, $timeRange: TimeRangeInput) {
    formSubmissionAnalytics(formId: $formId, timeRange: $timeRange) {
      totalSubmissions
      uniqueSessions
      averageCompletionTime
      completionTimePercentiles {
        p50
        p75
        p90
        p95
      }
      topCountries {
        code
        name
        count
        percentage
      }
      topRegions {
        name
        code
        countryCode
        count
        percentage
      }
      topCities {
        name
        region
        countryCode
        count
        percentage
      }
      topOperatingSystems {
        name
        count
        percentage
      }
      topBrowsers {
        name
        count
        percentage
      }
      submissionsOverTime {
        date
        submissions
        sessions
      }
      completionTimeDistribution {
        label
        minSeconds
        maxSeconds
        count
        percentage
      }
    }
  }
`;

export const GET_INVITATION_PUBLIC : TypedDocumentNode<any, any> = gql`
  query GetInvitationPublic($id: ID!) {
    getInvitationPublic(id: $id) {
      id
      email
      role
      status
      expiresAt
      createdAt
      organization {
        id
        name
        slug
      }
      inviter {
        id
        name
        email
      }
    }
  }
`;

export const GET_USER_ORGANIZATIONS : TypedDocumentNode<any, any> = gql`
  query GetUserOrganizations {
    me {
      id
      organizations {
        id
        name
        slug
        logo
        members {
          id
          role
          user {
            id
            name
            email
          }
        }
      }
    }
  }
`;

// Response Edit History Queries
export const GET_RESPONSE_EDIT_HISTORY : TypedDocumentNode<any, any> = gql`
  query GetResponseEditHistory($responseId: ID!) {
    responseEditHistory(responseId: $responseId) {
      id
      responseId
      editedBy {
        id
        name
        email
        image
      }
      editedAt
      editType
      editReason
      ipAddress
      userAgent
      totalChanges
      changesSummary
      fieldChanges {
        id
        fieldId
        fieldLabel
        fieldType
        previousValue
        newValue
        changeType
        valueChangeSize
      }
    }
  }
`;

// Response Edit History Mutations
export const UPDATE_RESPONSE_WITH_TRACKING : TypedDocumentNode<any, any> = gql`
  mutation UpdateResponseWithTracking($input: UpdateResponseInput!) {
    updateResponse(input: $input) {
      id
      formId
      data
      submittedAt
      hasBeenEdited
      lastEditedAt
      totalEdits
    }
  }
`;

// Enhanced response query with edit tracking fields
export const GET_RESPONSE_WITH_EDIT_INFO : TypedDocumentNode<any, any> = gql`
  query GetResponseWithEditInfo($id: ID!) {
    response(id: $id) {
      id
      formId
      data
      submittedAt
      editHistory {
        id
        editedBy {
          id
          name
          email
          image
        }
        editedAt
        editType
        changesSummary
        totalChanges
      }
    }
  }
`;


export const GET_CARD_DROPOFF : TypedDocumentNode<any, any> = gql`
  query GetCardDropoff($formId: ID!, $timeRange: TimeRangeInput) {
    cardDropoff(formId: $formId, timeRange: $timeRange) {
      isCardMode
      sessions
      completions
      steps {
        stepKey
        label
        index
        reached
      }
    }
  }
`;

export const GET_QUIZ_STATS : TypedDocumentNode<any, any> = gql`
  query GetQuizStats($formId: ID!) {
    quizStats(formId: $formId) {
      responseCount
      gradedCount
      averagePercentage
      passRate
    }
  }
`;
