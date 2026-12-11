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
    // Coalesce bursts (typing, re-renders) into one read per frame
    let frame: number | undefined;
    const schedule = () => {
      if (frame !== undefined) return;
      frame = window.requestAnimationFrame(() => {
        frame = undefined;
        measure();
      });
    };
    measure();
    window.addEventListener('resize', schedule);
    // A bar inserted above the stage (account bar, sign-in prompt) moves it without resizing the
    // window, and inside a fixed-height main it may not resize the body either: watch for
    // insertions and for size changes of the stage's own container
    const mutations = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(schedule);
    mutations?.observe(document.body, { childList: true, subtree: true });
    const sizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    sizes?.observe(document.body);
    if (element.parentElement) sizes?.observe(element.parentElement);
    return () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      mutations?.disconnect();
      sizes?.disconnect();
    };
  }, [ref, enabled]);

  return enabled && offset !== undefined ? `calc(100dvh - ${offset}px)` : undefined;
}
