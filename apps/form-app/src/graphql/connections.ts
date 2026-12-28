import { gql } from '@apollo/client';
import type { TypedDocumentNode } from '@apollo/client';

/** Connected Google / Microsoft accounts, and what spreadsheet steps did with them. */

export type ConnectionProvider = 'google' | 'microsoft';

export interface Connection {
  id: string;
  provider: ConnectionProvider;
  /** Empty when the viewer may neither use nor manage the account. */
  accountEmail: string;
  shared: boolean;
  status: 'ACTIVE' | 'NEEDS_RECONNECT';
  connectedBy: { id: string; name: string } | null;
  isMine: boolean;
  canManage: boolean;
  canShare: boolean;
  needsReplacing: boolean;
}

export interface ConnectionUsage {
  automationId: string;
  automationName: string;
  formId: string;
  formTitle: string;
}

export interface StepState {
  nodeId: string;
  fileUrl: string | null;
  fileName: string | null;
  pendingResponses: number;
}

export interface BackfillJob {
  id: string;
  status: 'running' | 'completed' | 'cancelled' | 'failed';
  totalCount: number;
  processedCount: number;
  succeededCount: number;
  errorMessage: string | null;
}

const CONNECTION_FIELDS = `
  id
  provider
  accountEmail
  shared
  status
  connectedBy {
    id
    name
  }
  isMine
  canManage
  canShare
  needsReplacing
`;

const BACKFILL_JOB_FIELDS = `
  id
  status
  totalCount
  processedCount
  succeededCount
  errorMessage
`;

export const GET_CONNECTIONS: TypedDocumentNode<
  { connections: Connection[] },
  { organizationId: string; provider?: ConnectionProvider }
> = gql`
  query GetConnections($organizationId: ID!, $provider: String) {
    connections(organizationId: $organizationId, provider: $provider) {
      ${CONNECTION_FIELDS}
    }
  }
`;

export const GET_STEP_CONNECTION: TypedDocumentNode<
  { automationStepConnection: Connection | null },
  { automationId: string; nodeId: string }
> = gql`
  query GetAutomationStepConnection($automationId: ID!, $nodeId: ID!) {
    automationStepConnection(automationId: $automationId, nodeId: $nodeId) {
      ${CONNECTION_FIELDS}
    }
  }
`;

export const GET_CONNECTION_USAGE: TypedDocumentNode<{ connectionUsage: ConnectionUsage[] }, { id: string }> = gql`
  query GetConnectionUsage($id: ID!) {
    connectionUsage(id: $id) {
      automationId
      automationName
      formId
      formTitle
    }
  }
`;

/** Always fetch with `no-cache`: the token must not outlive the click that needed it. */
export const GET_CONNECTION_PICKER_TOKEN: TypedDocumentNode<{ connectionPickerToken: string }, { id: string }> = gql`
  query GetConnectionPickerToken($id: ID!) {
    connectionPickerToken(id: $id)
  }
`;

export const START_CONNECTION: TypedDocumentNode<
  { startConnection: string },
  { organizationId: string; provider: ConnectionProvider; returnTo: string }
> = gql`
  mutation StartConnection($organizationId: ID!, $provider: String!, $returnTo: String!) {
    startConnection(organizationId: $organizationId, provider: $provider, returnTo: $returnTo)
  }
`;

export const SET_CONNECTION_SHARED: TypedDocumentNode<
  { setConnectionShared: Connection },
  { id: string; shared: boolean }
> = gql`
  mutation SetConnectionShared($id: ID!, $shared: Boolean!) {
    setConnectionShared(id: $id, shared: $shared) {
      ${CONNECTION_FIELDS}
    }
  }
`;

export const DELETE_CONNECTION: TypedDocumentNode<{ deleteConnection: boolean }, { id: string }> = gql`
  mutation DeleteConnection($id: ID!) {
    deleteConnection(id: $id)
  }
`;

/** Also reads the status, so a panel follows the automation being turned on or off. */
export const GET_STEP_STATES: TypedDocumentNode<
  { automation: { id: string; status: string } | null; automationStepStates: StepState[] },
  { automationId: string }
> = gql`
  query GetAutomationStepStates($automationId: ID!) {
    automation(id: $automationId) {
      id
      status
    }
    automationStepStates(automationId: $automationId) {
      nodeId
      fileUrl
      fileName
      pendingResponses
    }
  }
`;

export const GET_BACKFILL_JOB: TypedDocumentNode<
  { automationBackfillJob: BackfillJob | null },
  { automationId: string; nodeId: string }
> = gql`
  query GetAutomationBackfillJob($automationId: ID!, $nodeId: ID!) {
    automationBackfillJob(automationId: $automationId, nodeId: $nodeId) {
      ${BACKFILL_JOB_FIELDS}
    }
  }
`;

export const START_BACKFILL: TypedDocumentNode<
  { startAutomationBackfill: BackfillJob },
  { automationId: string; nodeId: string }
> = gql`
  mutation StartAutomationBackfill($automationId: ID!, $nodeId: ID!) {
    startAutomationBackfill(automationId: $automationId, nodeId: $nodeId) {
      ${BACKFILL_JOB_FIELDS}
    }
  }
`;

export const CANCEL_BACKFILL: TypedDocumentNode<{ cancelAutomationBackfill: BackfillJob }, { jobId: string }> = gql`
  mutation CancelAutomationBackfill($jobId: ID!) {
    cancelAutomationBackfill(jobId: $jobId) {
      ${BACKFILL_JOB_FIELDS}
    }
  }
`;
