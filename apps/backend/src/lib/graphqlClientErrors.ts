import { randomUUID } from 'node:crypto';
import type { GraphQLFormattedError } from 'graphql';
import { unwrapResolverError } from '@apollo/server/errors';
import { deriveGraphQLErrorCode, sanitizeFormattedError } from './graphqlErrors.js';
import { logger } from './logger.js';

/**
 * Apollo `formatError` for the public GraphQL endpoint: logs the full error server-side and
 * sends the client a sanitised one (no stack, internals masked, stable error code).
 * Validation and parse failures keep their GRAPHQL_VALIDATION_FAILED / GRAPHQL_PARSE_FAILED codes.
 */
export const formatGraphQLClientError = (
  formattedError: GraphQLFormattedError,
  error: unknown
): GraphQLFormattedError => {
  const code = deriveGraphQLErrorCode(formattedError);
  const requestId = randomUUID();

  logger.error('GraphQL Error:', {
    message: formattedError.message,
    path: formattedError.path,
    code,
    requestId,
    originalError: error,
  });

  return sanitizeFormattedError(
    {
      ...formattedError,
      extensions: { ...formattedError.extensions, code },
    },
    unwrapResolverError(error),
    requestId
  );
};
