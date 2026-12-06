import { useCallback } from 'react';
import { gql } from '@apollo/client';
import type { TypedDocumentNode } from '@apollo/client';
import { useMutation, useQuery } from '@apollo/client/react';
import { getFormViewerBaseUrl } from '../lib/config';

interface LiveResultsStateData {
  form: { id: string; liveResultsEnabled: boolean | null; liveResultsToken: string | null; liveResultsQuestions: string[] | null } | null;
}

export const FORM_LIVE_RESULTS_STATE: TypedDocumentNode<LiveResultsStateData, { id: string }> = gql`
  query FormLiveResultsState($id: ID!) {
    form(id: $id) {
      id
      liveResultsEnabled
      liveResultsToken
      liveResultsQuestions
    }
  }
`;

export const SET_FORM_LIVE_RESULTS: TypedDocumentNode<
  { setFormLiveResults: string | null },
  { formId: string; enabled: boolean }
> = gql`
  mutation SetFormLiveResults($formId: ID!, $enabled: Boolean!) {
    setFormLiveResults(formId: $formId, enabled: $enabled)
  }
`;

/** Public URL of the live-results page for a token (opens in the form viewer app). */
export function getLiveResultsUrl(token: string): string {
  return `${getFormViewerBaseUrl()}/live/${encodeURIComponent(token)}`;
}

/**
 * Live-results sharing state for one form: whether the public link is on, its
 * token, and enable / disable / regenerate actions. Only EDITOR+ users receive
 * the token from the backend; for anyone else `enabled` is false.
 */
export function useLiveResultsShare(formId: string, skip = false) {
  const { data, loading, error, refetch } = useQuery(FORM_LIVE_RESULTS_STATE, {
    variables: { id: formId },
    skip: skip || !formId,
    fetchPolicy: 'cache-and-network',
  });
  const [mutate, { loading: saving }] = useMutation(SET_FORM_LIVE_RESULTS);

  const token = data?.form?.liveResultsToken ?? null;
  const enabled = !!data?.form?.liveResultsEnabled && !!token;
  const questions = data?.form?.liveResultsQuestions ?? [];

  const setEnabled = useCallback(
    async (next: boolean): Promise<string | null> => {
      const result = await mutate({ variables: { formId, enabled: next } });
      if (result.error) throw result.error;
      await refetch();
      return result.data?.setFormLiveResults ?? null;
    },
    [mutate, refetch, formId]
  );

  /** Old links stop working: the link is turned off, then back on with a new token. */
  const regenerate = useCallback(async (): Promise<string | null> => {
    await setEnabled(false);
    return setEnabled(true);
  }, [setEnabled]);

  return {
    enabled,
    token,
    /** Titles of the questions the public page would show right now. */
    questions,
    url: enabled && token ? getLiveResultsUrl(token) : null,
    loading: loading && !data,
    saving,
    error,
    setEnabled,
    regenerate,
  };
}
