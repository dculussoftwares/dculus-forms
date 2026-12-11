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

    const keepVisible = () => {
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
    viewport.addEventListener('scroll', keepVisible);
    return () => {
      viewport.removeEventListener('resize', keepVisible);
      viewport.removeEventListener('scroll', keepVisible);
    };
  }, [rootRef, enabled]);
}
