import { useEffect, useRef } from 'react';
import { useApolloClient, useQuery } from '@apollo/client/react';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql';
import { GET_FORM_BY_ID } from '../graphql/queries';
import { extractGraphQLErrorCode } from '../utils/graphqlErrors';

/** How often an open builder re-checks that its form still exists and is accessible. */
export const FORM_AVAILABILITY_POLL_MS = 30_000;

const isClosingError = (error: Parameters<typeof extractGraphQLErrorCode>[0]) => {
  const code = extractGraphQLErrorCode(error);
  return code === GRAPHQL_ERROR_CODES.FORM_NOT_FOUND || code === GRAPHQL_ERROR_CODES.NO_ACCESS;
};

/**
 * The form an open builder is editing, re-checked so a deleted or unshared form is noticed
 * (the collaboration socket keeps working after either).
 *
 * The re-check is a separate request that bypasses the cache. A failed request would otherwise
 * write `form: null` (or report `loading`) to everything reading this form, which swaps the
 * builder or an open panel for a loading or error screen and drops unsaved input. Only a
 * successful result is copied into the cache.
 */
export const useBuilderForm = (formId: string | undefined) => {
  const client = useApolloClient();
  const options = { variables: { id: formId }, skip: !formId, errorPolicy: 'all' } as const;

  const { data, loading, error } = useQuery(GET_FORM_BY_ID, options);
  const check = useQuery(GET_FORM_BY_ID, {
    ...options,
    fetchPolicy: 'no-cache',
    pollInterval: FORM_AVAILABILITY_POLL_MS,
    notifyOnNetworkStatusChange: false,
  });

  useEffect(() => {
    if (check.error || check.data?.form?.id !== formId || !formId) return;
    client.writeQuery({ query: GET_FORM_BY_ID, variables: { id: formId }, data: check.data });
  }, [client, formId, check.data, check.error]);

  // Latched: collaboration is disconnected once a form closes, so a later check that fails
  // for another reason must not bring the editor back.
  const closedFormId = useRef<string | undefined>(undefined);
  if (isClosingError(error) || isClosingError(check.error)) closedFormId.current = formId;

  return {
    formData: data,
    formLoading: loading,
    formError: error,
    isFormClosed: !!formId && closedFormId.current === formId,
  };
};
