/**
 * Height classes that switch a layout between its two shells.
 *
 * **Viewport shell** (the default, everywhere today): the layout fills its
 * container with `h-full`, and one `flex-1 overflow-y-auto` scroller inside it
 * takes the overflow. Every screen is exactly the height of the window.
 *
 * **Embedded shell** (`/embed/:shortUrl`): there is no window to fill — the
 * iframe is sized *from* the content by the host page, via the ResizeObserver
 * in `embedBridge.ts`. So every `h-full` has to go: a `height:100%` chain that
 * bottoms out in an auto-height ancestor collapses to zero, and every
 * `overflow-y-auto` has to go too, or the frame gets an inner scrollbar the
 * host can never size away.
 *
 * ## Why the intro screen keeps a definite height
 *
 * The intro screens are full-bleed heroes: a background image showcase with an
 * *absolutely positioned* white paper card over it (L1/L2/L4/L5/L7 use
 * `inset`/percentage offsets, L8 has no in-flow content at all — just an image
 * and an absolutely positioned CTA). Their height is not a function of their
 * content, so "fit content" has no meaning for them; asking for it collapses
 * the hero to nothing.
 *
 * So embedded intros get a definite-height box, and the whole
 * absolute/percentage arrangement inside works unchanged. The pages and
 * thank-you screens — the parts that actually have content — get true content
 * height. The host frame simply animates from the intro height to the content
 * height when the respondent taps the CTA, which the resize protocol already
 * handles.
 *
 * @see docs/form-embed-v1-spec.md §11 ("content-height variant of the shell")
 */

/**
 * Height of an embedded intro/hero screen: tall enough to read as a hero at a
 * typical embed width, short enough not to dominate a host page above the fold.
 *
 * Held as a literal class rather than a number, because Tailwind's scanner
 * reads source text — an interpolated `h-[${n}px]` never reaches the
 * stylesheet, so a number here would need a second, hand-kept copy of the same
 * value and the two would drift.
 */
const EMBED_INTRO_HEIGHT_CLASS = 'h-[560px]';
/** Growable variant of {@link EMBED_INTRO_HEIGHT_CLASS} — held literally so Tailwind's scanner sees it. */
const EMBED_INTRO_MIN_HEIGHT_CLASS = 'min-h-[560px]';

export interface LayoutShellClasses {
  /** Layout root. */
  root: string;
  /** The single scroll container directly under the root. */
  scroll: string;
  /** A screen shell whose height follows its content when embedded (pages, thank-you). */
  screen: string;
  /** The padded, scrolling pane inside such a screen. */
  screenPane: string;
  /** The intro/hero screen shell — definite height in both shells (see above). */
  introScreen: string;
  /**
   * Growable intro shell: at least a screenful, but free to grow when the
   * mobile content sheet is taller than the viewport (the redesigned
   * `IntroHero` mobile composition scrolls the whole page rather than a nested
   * card). Desktop still fills exactly.
   */
  introScreenGrow: string;
  /** `min-h-full` on an inner column (L6) — meaningless without a definite parent. */
  minHFull: string;
}

/**
 * A landscape phone (about 390px tall) cannot spare a window-height shell: the question card
 * shrinks to a small inner scroller and Submit ends up below the fold. There the shell takes
 * its content's height and the page itself scrolls. Intro heroes keep a definite height (see
 * above). Literal strings so Tailwind's scanner sees them; the viewer's own wrapper
 * (`VIEWPORT_HEIGHT` in form-viewer) switches at the same condition.
 */
// Written out in full (no interpolation): Tailwind's scanner reads source text.
// Variant: [@media(max-height:500px)_and_(orientation:landscape)]
const VIEWPORT_SHELL: LayoutShellClasses = {
  root: 'h-full [@media(max-height:500px)_and_(orientation:landscape)]:h-auto',
  scroll: 'flex-1 overflow-y-auto [@media(max-height:500px)_and_(orientation:landscape)]:overflow-visible',
  screen: 'h-full [@media(max-height:500px)_and_(orientation:landscape)]:h-auto',
  screenPane:
    'h-full overflow-y-auto [@media(max-height:500px)_and_(orientation:landscape)]:h-auto [@media(max-height:500px)_and_(orientation:landscape)]:overflow-visible',
  introScreen: 'h-full [@media(max-height:500px)_and_(orientation:landscape)]:h-[560px]',
  introScreenGrow: 'min-h-full [@media(max-height:500px)_and_(orientation:landscape)]:min-h-[560px]',
  minHFull: 'min-h-full',
};

const EMBEDDED_SHELL: LayoutShellClasses = {
  root: '',
  scroll: '',
  screen: '',
  screenPane: '',
  introScreen: EMBED_INTRO_HEIGHT_CLASS,
  introScreenGrow: EMBED_INTRO_MIN_HEIGHT_CLASS,
  minHFull: '',
};

export function layoutShell(embedded?: boolean): LayoutShellClasses {
  return embedded ? EMBEDDED_SHELL : VIEWPORT_SHELL;
}
