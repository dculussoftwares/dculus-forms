import type { ErrorLike } from '@apollo/client';
import { getErrorDetails } from '../utils/graphqlErrors';
import { useTranslation } from './useTranslation';

/** A translated sentence for a failed request, from its error code. */
export function useErrorText(): (error: unknown) => string {
  const { t } = useTranslation('graphqlErrors');
  return (error) => t(getErrorDetails(error as ErrorLike).messageKey);
}
