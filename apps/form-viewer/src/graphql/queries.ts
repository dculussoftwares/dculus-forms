import { gql } from '@apollo/client';
import type { TypedDocumentNode } from '@apollo/client';
import type {
  DiscardResponseDraftMutation,
  DiscardResponseDraftMutationVariables,
  EditMyResponseMutation,
  EditMyResponseMutationVariables,
  GetFormByShortUrlQuery,
  GetFormByShortUrlQueryVariables,
  MyQuizResultQuery,
  MyQuizResultQueryVariables,
  MyResponseFieldsFragment,
  PublicLiveResultsQuery,
  PublicLiveResultsQueryVariables,
  PublicLiveResultsUpdatedSubscription,
  PublicLiveResultsUpdatedSubscriptionVariables,
  ResponseDraftFieldsFragment,
  SaveResponseDraftMutation,
  SaveResponseDraftMutationVariables,
  SubmitResponseMutation,
  SubmitResponseMutationVariables,
  VerifyBotChallengeMutation,
  VerifyBotChallengeMutationVariables,
} from './types.generated';

// Result and variable types come from types.generated.ts (`pnpm codegen`),
// generated from the backend schema and these documents.

export type MyResponseData = MyResponseFieldsFragment;
/** The form as the viewer loads it; null when the short URL matches no form. */
export type ViewerForm = NonNullable<GetFormByShortUrlQuery['formByShortUrl']>;

const MY_RESPONSE_FIELDS = gql`
  fragment MyResponseFields on MyResponse {
    id
    data
    submittedAt
    canEdit
  }
`;

export const GET_FORM_BY_SHORT_URL: TypedDocumentNode<GetFormByShortUrlQuery, GetFormByShortUrlQueryVariables> = gql`
  query GetFormByShortUrl($shortUrl: String!) {
    formByShortUrl(shortUrl: $shortUrl) {
      id
      title
      description
      shortUrl
      formSchemaPublic
      accessStatus
      showBranding
      # The signed-in respondent's own verified email + avatar (null unless
      # this form captures respondent identity and the caller is
      # authenticated). Drives the account header so a shared browser can't
      # submit silently under a previous respondent.
      respondentEmail
      respondentImage
      signedInEmail
      signedInImage
      # Save-and-resume: the signed-in respondent's own draft, or null.
      myDraft {
        data
        currentPageId
        version
        startedAt
        updatedAt
      }
      # Respondent self-service: the signed-in respondent's own latest
      # response, or null.
      myResponse {
        ...MyResponseFields
      }
      # Set when the form no longer takes new responses but still opens for
      # this respondent's own answers (FORM_CLOSED, MAX_RESPONSES_REACHED).
      closedReason
      settings {
        submissionLimits {
          timeWindow {
            enabled
            startDate
            endDate
          }
          maxResponses {
            enabled
            limit
          }
        }
        responseCopy {
          enabled
          mode
          emailFieldId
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
        # Native Quiz (epic #289, Story 16/#320, D9): lets form-viewer decide
        # whether to offer a "check your result later" link on the post-submit
        # screen — only relevant when the quiz defers release AND the form
        # captures respondent identity (accessControl/collectRespondentEmail).
        quiz {
          enabled
          gradeRelease
        }
        # Form Embed v1: the /embed/:shortUrl route refuses to render when the
        # owner has turned embedding off. Absent settings mean "never
        # configured", which is embeddable — a closed default would break every
        # form that predates the feature.
        embed {
          enabled
        }
      }
      organization {
        id
        name
        slug
      }
      createdAt
      updatedAt
    }
  }
  ${MY_RESPONSE_FIELDS}
`;

export const SUBMIT_RESPONSE: TypedDocumentNode<SubmitResponseMutation, SubmitResponseMutationVariables> = gql`
  mutation SubmitResponse($input: SubmitResponseInput!) {
    submitResponse(input: $input) {
      id
      formId
      data
      submittedAt
      thankYouMessage
      grade {
        released
        score
        maxScore
        percentage
        passed
        message
        questions {
          fieldId
          label
          correct
          pointsAwarded
          pointValue
          yourAnswer
          correctAnswer
          feedback
        }
      }
    }
  }
`;

// Native Quiz (epic #289, Story 16/#320, D9): lets a signed-in respondent
// retrieve their OWN deferred-release grade later — the only other read path
// (`FormResponse.responseGrade`) requires form VIEWER+ permission, which a
// respondent never has. Returns null when the caller never submitted this
// form, or the form isn't a quiz — QuizResultPage treats both the same way
// (nothing to show yet).
export const MY_QUIZ_RESULT: TypedDocumentNode<MyQuizResultQuery, MyQuizResultQueryVariables> = gql`
  query MyQuizResult($formId: ID!) {
    myQuizResult(formId: $formId) {
      released
      score
      maxScore
      percentage
      passed
      message
      questions {
        fieldId
        label
        correct
        pointsAwarded
        pointValue
        yourAnswer
        correctAnswer
        feedback
      }
    }
  }
`;


const RESPONSE_DRAFT_FIELDS = gql`
  fragment ResponseDraftFields on ResponseDraft {
    data
    currentPageId
    version
    startedAt
    updatedAt
  }
`;

export type ResponseDraftData = ResponseDraftFieldsFragment;
export type SaveResponseDraftResult = SaveResponseDraftMutation;
export type SaveResponseDraftVariables = SaveResponseDraftMutationVariables;

export const SAVE_RESPONSE_DRAFT: TypedDocumentNode<SaveResponseDraftResult, SaveResponseDraftVariables> = gql`
  mutation SaveResponseDraft($input: SaveResponseDraftInput!) {
    saveResponseDraft(input: $input) {
      conflict
      draft {
        ...ResponseDraftFields
      }
    }
  }
  ${RESPONSE_DRAFT_FIELDS}
`;

export const DISCARD_RESPONSE_DRAFT: TypedDocumentNode<
  DiscardResponseDraftMutation,
  DiscardResponseDraftMutationVariables
> = gql`
  mutation DiscardResponseDraft($formId: ID!) {
    discardResponseDraft(formId: $formId)
  }
`;

export const EDIT_MY_RESPONSE: TypedDocumentNode<EditMyResponseMutation, EditMyResponseMutationVariables> = gql`
  mutation EditMyResponse($input: EditMyResponseInput!) {
    editMyResponse(input: $input) {
      ...MyResponseFields
    }
  }
  ${MY_RESPONSE_FIELDS}
`;

export const VERIFY_BOT_CHALLENGE: TypedDocumentNode<
  VerifyBotChallengeMutation,
  VerifyBotChallengeMutationVariables
> = gql`
  mutation VerifyBotChallenge($formId: ID!, $token: String!) {
    verifyBotChallenge(formId: $formId, token: $token) {
      botPass
      expiresAt
    }
  }
`;

/** Choice-field tallies for the public live-results page; null for an unknown or disabled token. */
export const PUBLIC_LIVE_RESULTS: TypedDocumentNode<PublicLiveResultsQuery, PublicLiveResultsQueryVariables> = gql`
  query PublicLiveResults($token: String!) {
    publicLiveResults(token: $token) {
      formTitle
      totalResponses
      questions {
        fieldId
        label
        type
        options {
          label
          count
          percent
        }
        rows {
          label
          options {
            label
            count
            percent
          }
        }
      }
    }
  }
`;

/** Nudge (throttled server-side to 1/sec) that new responses arrived; carries no answer data. */
export const PUBLIC_LIVE_RESULTS_UPDATED: TypedDocumentNode<
  PublicLiveResultsUpdatedSubscription,
  PublicLiveResultsUpdatedSubscriptionVariables
> = gql`
  subscription PublicLiveResultsUpdated($token: String!) {
    publicLiveResultsUpdated(token: $token) {
      formId
      totalResponses
    }
  }
`;
