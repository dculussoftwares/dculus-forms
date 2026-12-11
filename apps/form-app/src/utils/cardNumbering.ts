import { buildFlowSteps, parseStepKey, resolvePageMode, PageModeType } from '@dculus/types';
import type { FormLayout, FormPage } from '@dculus/types';

/**
 * Card numbers shown on the builder canvas in card mode (docs/card-forms-strategy.md §4).
 *
 * Same numbering a respondent sees: question cards are numbered in order across pages, statements
 * (rich text shown on its own) are not, and a grid is one card. No logic visibility is applied:
 * this is the authoring view. The result maps the anchor field id (the question, or the grid) to
 * its number; classic forms yield an empty map.
 */
export function computeCardNumbers(
  pages: FormPage[],
  layout: Pick<FormLayout, 'pageMode'> | null | undefined
): Map<string, number> {
  const numbers = new Map<string, number>();
  if (resolvePageMode(layout) !== PageModeType.CARDS) return numbers;
  let next = 1;
  for (const step of buildFlowSteps(pages, 'cards')) {
    if (step.kind !== 'question' && step.kind !== 'grid') continue;
    const { anchorId } = parseStepKey(step.key);
    if (anchorId !== undefined) numbers.set(anchorId, next++);
  }
  return numbers;
}

/** One computation per (pages, layout) pair, shared by every card on the canvas. */
const cache = new WeakMap<object, WeakMap<object, Map<string, number>>>();
const EMPTY_LAYOUT = {};

export function getCardNumbers(
  pages: FormPage[],
  layout: Pick<FormLayout, 'pageMode'> | null | undefined
): Map<string, number> {
  const layoutKey = layout ?? EMPTY_LAYOUT;
  let byLayout = cache.get(pages);
  if (!byLayout) {
    byLayout = new WeakMap();
    cache.set(pages, byLayout);
  }
  let result = byLayout.get(layoutKey);
  if (!result) {
    result = computeCardNumbers(pages, layout);
    byLayout.set(layoutKey, result);
  }
  return result;
}
