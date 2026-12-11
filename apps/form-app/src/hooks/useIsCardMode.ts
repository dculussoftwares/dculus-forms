import { PageModeType, resolvePageMode } from '@dculus/types';
import { useFormBuilderStore } from '../store/useFormBuilderStore';

/**
 * Whether the open form is a card form. Decided by the form itself: the card-forms flag only gates
 * the choice between the two styles, so an existing card form is always edited as cards.
 */
export function useIsCardMode(): boolean {
  const layout = useFormBuilderStore((state) => state.layout);
  return resolvePageMode(layout) === PageModeType.CARDS;
}
