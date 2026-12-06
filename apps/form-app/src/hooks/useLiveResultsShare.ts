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

export const REGENERATE_FORM_LIVE_RESULTS: TypedDocumentNode<
  { regenerateFormLiveResults: string | null },
  { formId: string }
> = gql`
  mutation RegenerateFormLiveResults($formId: ID!) {
    regenerateFormLiveResults(formId: $formId)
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
  const [mutate, { loading: setting }] = useMutation(SET_FORM_LIVE_RESULTS);
  const [mutateRegenerate, { loading: regenerating }] = useMutation(REGENERATE_FORM_LIVE_RESULTS);
  const saving = setting || regenerating;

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

  /** Old links stop working: the server swaps in a new token in a single update. */
  const regenerate = useCallback(async (): Promise<string | null> => {
    const result = await mutateRegenerate({ variables: { formId } });
    if (result.error) throw result.error;
    await refetch();
    return result.data?.regenerateFormLiveResults ?? null;
  }, [mutateRegenerate, refetch, formId]);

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
