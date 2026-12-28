import type { ErrorLike } from '@apollo/client';
import { CombinedGraphQLErrors } from '@apollo/client';
import type { ValidationErrorEntry } from './types';

/**
 * Pulls the per-node `extensions.validationErrors` array (set by setAutomationStatus in
 * apps/backend/src/graphql/resolvers/automations.ts on AUTOMATION_INVALID_GRAPH) off an
 * Apollo error, for mapping onto node outlines/tooltips.
 */
export function extractValidationErrors(error?: ErrorLike | null): ValidationErrorEntry[] | undefined {
  if (!error) return undefined;
  if (CombinedGraphQLErrors.is(error)) {
    for (const gqlError of error.errors) {
      const errors = (gqlError.extensions as Record<string, unknown> | undefined)?.validationErrors;
      if (Array.isArray(errors)) return errors as ValidationErrorEntry[];
    }
  }
  return undefined;
}
