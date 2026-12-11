import { useEffect, type RefObject } from 'react';

const isTextEntry = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement &&
  (el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement ||
    el.isContentEditable);

/**
 * When the on-screen keyboard opens it shrinks `window.visualViewport`, not the layout
 * viewport, so the browser does not always scroll the focused control into view. Keep the
 * focused control of the active card visible, scrolling only if it is actually obscured.
 * No-op where `visualViewport` does not exist.
 */
export function useKeepFocusedVisible(rootRef: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;
    const viewport = window.visualViewport;
    if (!viewport) return undefined;

    // Only react when the viewport shrinks at the same zoom (the keyboard opening). Scrolls, pans and zooms are
    // the respondent moving the view on purpose and must not snap back to the control.
    // A pinch zoom also shrinks the visual viewport, but changes its scale; the keyboard does not.
    let lastHeight = viewport.height;
    let lastScale = viewport.scale ?? 1;
    const keepVisible = () => {
      const scale = viewport.scale ?? 1;
      const shrank = viewport.height < lastHeight && scale === lastScale;
      lastHeight = viewport.height;
      lastScale = scale;
      if (!shrank) return;
      const root = rootRef.current;
      const active = document.activeElement;
      if (!root || !isTextEntry(active) || !root.contains(active)) return;
      const rect = active.getBoundingClientRect();
      const top = viewport.offsetTop;
      const bottom = top + viewport.height;
      if (rect.top >= top && rect.bottom <= bottom) return;
      active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };

    viewport.addEventListener('resize', keepVisible);
    return () => {
      viewport.removeEventListener('resize', keepVisible);
    };
  }, [rootRef, enabled]);
}
