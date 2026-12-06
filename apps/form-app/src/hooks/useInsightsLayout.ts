import { useCallback } from 'react';
import { gql } from '@apollo/client';
import type { TypedDocumentNode } from '@apollo/client';
import { useMutation, useQuery } from '@apollo/client/react';
import { validateLayout, type InsightsLayout } from '../components/Analytics/FieldAnalytics/insights/layoutModel';

export const GET_FORM_INSIGHTS_LAYOUT: TypedDocumentNode<{ formInsightsLayout: unknown }, { formId: string }> = gql`
  query FormInsightsLayout($formId: ID!) {
    formInsightsLayout(formId: $formId)
  }
`;

export const SAVE_FORM_INSIGHTS_LAYOUT: TypedDocumentNode<
  { saveFormInsightsLayout: unknown },
  { formId: string; layout: InsightsLayout }
> = gql`
  mutation SaveFormInsightsLayout($formId: ID!, $layout: JSON!) {
    saveFormInsightsLayout(formId: $formId, layout: $layout)
  }
`;

/**
 * Persisted Insights board layout for a form.
 *
 * `savedLayout` is null when nothing is saved, the query failed, or the stored JSON is not a valid
 * v1 layout; callers then fall back to the default layout. `error` is exposed so the UI can say
 * the saved layout could not be loaded.
 */
export const useInsightsLayout = (formId: string) => {
  const { data, loading, error, refetch } = useQuery(GET_FORM_INSIGHTS_LAYOUT, {
    variables: { formId },
    skip: !formId,
    fetchPolicy: 'cache-and-network',
  });
  const [saveMutation, { loading: saving, error: saveError }] = useMutation(SAVE_FORM_INSIGHTS_LAYOUT);

  const savedLayout = validateLayout(data?.formInsightsLayout ?? null);

  /** Resolves with the stored layout, or throws (so the caller can toast and keep the draft). */
  const saveLayout = useCallback(
    async (layout: InsightsLayout): Promise<InsightsLayout> => {
      const res = await saveMutation({
        variables: { formId, layout },
        update: (cache, result) => {
          cache.writeQuery({
            query: GET_FORM_INSIGHTS_LAYOUT,
            variables: { formId },
            data: { formInsightsLayout: result.data?.saveFormInsightsLayout ?? layout },
          });
        },
      });
      return validateLayout(res.data?.saveFormInsightsLayout) ?? layout;
    },
    [saveMutation, formId]
  );

  /** True only while nothing (not even a cached layout) is available yet. */
  const initialLoading = loading && data === undefined;

  return { savedLayout, loading, initialLoading, error, saveLayout, saving, saveError, refetch };
};
