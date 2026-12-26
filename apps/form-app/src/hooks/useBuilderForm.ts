import { useEffect, useState } from 'react';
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
 * The re-check bypasses the cache. A failed request would otherwise write `form: null` (or
 * report `loading`) to everything reading this form, which swaps the builder or an open panel
 * for a loading or error screen and drops unsaved input. Every successful result is copied
 * into the cache. It is not a polled `useQuery` because that skips a result equal to the
 * previous one, which would leave a cache that changed in between uncorrected.
 */
export const useBuilderForm = (formId: string | undefined) => {
  const client = useApolloClient();
  const { data, loading, error } = useQuery(GET_FORM_BY_ID, {
    variables: { id: formId },
    skip: !formId,
    errorPolicy: 'all',
  });

  // Latched: collaboration is disconnected once a form closes, so a later check that fails
  // for another reason must not bring the editor back.
  const [closedFormId, setClosedFormId] = useState<string>();
  const closedNow = isClosingError(error);
  useEffect(() => {
    if (closedNow) setClosedFormId(formId);
  }, [closedNow, formId]);

  useEffect(() => {
    if (!formId) return undefined;
    let stopped = false;
    const check = async () => {
      try {
        const result = await client.query({
          query: GET_FORM_BY_ID,
          variables: { id: formId },
          fetchPolicy: 'no-cache',
          errorPolicy: 'all',
        });
        if (stopped) return;
        if (isClosingError(result.error)) setClosedFormId(formId);
        else if (!result.error && result.data?.form?.id === formId) {
          client.writeQuery({ query: GET_FORM_BY_ID, variables: { id: formId }, data: result.data });
        }
      } catch {
        // A failed check says nothing about the form; the next one tries again.
      }
    };
    const timer = setInterval(check, FORM_AVAILABILITY_POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [client, formId]);

  return {
    formData: data,
    formLoading: loading,
    formError: error,
    isFormClosed: !!formId && (closedNow || closedFormId === formId),
  };
};
