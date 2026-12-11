import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * Min-height that makes an element reach the bottom of the viewport from where it starts.
 *
 * The full-screen card stage cannot simply be `100dvh`: the viewer may show a bar above the form
 * (the signed-in account bar, or the "sign in to save your progress" prompt), which would push the
 * stage's footer below the fold. Measured from the element's document offset, re-measured when the
 * window or the content above it resizes. Returns undefined when disabled (e.g. embedded, where
 * `useStableStageHeight` owns the height) or before the first measurement.
 */
export function useFillViewport(ref: RefObject<HTMLElement | null>, enabled: boolean): string | undefined {
  const [offset, setOffset] = useState<number | undefined>(undefined);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!enabled || !element || typeof window === 'undefined') {
      setOffset(undefined);
      return;
    }
    const measure = () => {
      const top = Math.max(0, Math.round(element.getBoundingClientRect().top + window.scrollY));
      setOffset((previous) => (previous === top ? previous : top));
    };
    measure();
    window.addEventListener('resize', measure);
    // Content above the stage (a bar that appears after sign-in loads) moves it without a resize
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    observer?.observe(document.body);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [ref, enabled]);

  return enabled && offset !== undefined ? `calc(100dvh - ${offset}px)` : undefined;
}
