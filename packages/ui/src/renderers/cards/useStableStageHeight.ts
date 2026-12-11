import { useEffect, useState, type RefObject } from 'react';

/** Floor for the card stage in an auto-height embed (matches the embedded intro height). */
export const EMBED_STAGE_FLOOR_PX = 560;

/**
 * Minimum height for the card stage so an auto-height embed does not resize the host page
 * on every card (docs/card-forms-strategy.md §3.7).
 *
 * Returns the larger of the 560 px floor and the tallest height the stage has had so far.
 * It only ever grows while the stage is mounted. The document-height reporting in
 * `embedBridge` then sees a stable height without knowing about cards.
 *
 * Returns `undefined` when not embedded: no floor, nothing observed.
 *
 * Only the question stage uses this. The intro and thank-you screens are different
 * components that render instead of the stage, so they keep their own heights: stretching
 * a short thank-you message to the tallest question would look broken.
 */
export function useStableStageHeight(
  stageRef: RefObject<HTMLElement | null>,
  enabled: boolean
): number | undefined {
  const [height, setHeight] = useState(EMBED_STAGE_FLOOR_PX);

  useEffect(() => {
    const stage = stageRef.current;
    if (!enabled || !stage || typeof ResizeObserver === 'undefined') return undefined;
    // The stage's own min-height is part of what is observed, so this settles on
    // max(floor, natural heights) and cannot feed back into growth.
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      const observed = Math.ceil(entry?.contentRect?.height ?? stage.getBoundingClientRect().height);
      setHeight((current) => (observed > current ? observed : current));
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [stageRef, enabled]);

  return enabled ? height : undefined;
}
