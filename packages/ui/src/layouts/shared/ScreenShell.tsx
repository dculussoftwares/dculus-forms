import React from 'react';
import { PageModeType, resolveCardOptions, resolvePageMode, type FormLayout } from '@dculus/types';
import { BackgroundLayers } from './surface';
import { BrandLogo } from './BrandLogo';
import { surfaceTokenClass, useFormTheme } from './tokens';

/**
 * True for a form in card mode that the owner set to the full-screen look
 * (`layout.cards.presentation`). Classic multipage forms never match.
 */
export function isFullscreenCards(layout?: FormLayout): boolean {
  return (
    resolvePageMode(layout) === PageModeType.CARDS &&
    resolveCardOptions(layout).presentation === 'fullscreen'
  );
}

/**
 * Full-bleed veil between the background and a full-screen card form. Without a card
 * panel the text sits straight on the background, so this keeps it readable: the brand
 * surface colour when set, a soft wash over an image/video, a dark base in dark mode.
 * A plain light background, or the owner's custom colour, gets no veil.
 */
export function fullscreenScrimClass(
  theme: ReturnType<typeof useFormTheme>,
  layout?: FormLayout
): string {
  const surface = surfaceTokenClass(theme);
  if (surface) return surface;
  if (layout?.isCustomBackgroundColorEnabled && layout?.customBackGroundColor) return '';
  if (layout?.backgroundImageKey || layout?.backgroundVideoKey) {
    return 'bg-white/80 dark:bg-gray-900/85 backdrop-blur-sm';
  }
  return 'dark:bg-gray-900';
}

/**
 * Shared wrapper for the `pages` and `thank-you` screens. Previously every
 * layout inlined its own copy of the background/video/blur stack plus the
 * padded pane; they now share this so the whole family gets the same
 * (desktop-only, gentle) background treatment and the same spacing hooks.
 */
export const LayoutScreenShell: React.FC<{
  layout?: FormLayout;
  cdnEndpoint?: string;
  hasVideoBackground: boolean;
  videoUrl: string;
  outerBackgroundStyle: React.CSSProperties;
  /** `shell.screen` */
  screenClass: string;
  /** `shell.screenPane` */
  paneClass: string;
  /** vertical padding from `spacingClasses()` */
  paddingY: string;
  /** center the child (thank-you screen) */
  center?: boolean;
  /** Ref onto the scrolling pane — see `useScrollReset`. */
  paneRef?: React.Ref<HTMLDivElement>;
  /**
   * Full-screen card form: a veil over the background and, for the question stage
   * (`flush`), a pane with no padding so the stage runs edge to edge.
   */
  fullscreen?: boolean;
  flush?: boolean;
  children: React.ReactNode;
}> = ({
  layout,
  cdnEndpoint,
  hasVideoBackground,
  videoUrl,
  outerBackgroundStyle,
  screenClass,
  paneClass,
  paddingY,
  center = false,
  paneRef,
  fullscreen = false,
  flush = false,
  children,
}) => {
  const theme = useFormTheme();
  const scrim = fullscreen ? fullscreenScrimClass(theme, layout) : '';
  const padding = flush ? '' : `px-3 sm:px-8 ${paddingY}`;
  return (
  <div className={`${screenClass} relative`} style={outerBackgroundStyle}>
    <BackgroundLayers
      layout={layout}
      cdnEndpoint={cdnEndpoint}
      hasVideoBackground={hasVideoBackground}
      videoUrl={videoUrl}
    />
    {scrim && <div aria-hidden="true" data-testid="fullscreen-scrim" className={`absolute inset-0 ${scrim}`} />}
    {/*
      `center` intentionally does NOT use `items-center`: centering a flex
      cross-axis clips the start when content overflows the container, and
      scrollTop can never go negative to reach it — a tall thank-you/quiz
      result (many review questions) would permanently hide its own top
      (score badge, first questions) with no way to scroll to it. `m-auto`
      on the child centers only while there's free space and degrades to
      top-aligned + fully scrollable once content overflows.
    */}
    <div
      ref={paneRef}
      className={`${paneClass} relative z-10 ${padding} ${center ? 'flex' : ''}`}
    >
      {center ? (
        <div className="m-auto w-full">
          <BrandLogo className="justify-center" />
          {children}
        </div>
      ) : (
        <>
          {/* Centred: card widths differ between layouts, so a left edge would rarely line up */}
          {/* Flush stage: the logo floats over its top padding instead of pushing the stage down */}
          <BrandLogo
            className={flush ? 'absolute top-3 inset-x-0 justify-center !mb-0 z-20 pointer-events-none' : 'justify-center'}
          />
          {children}
        </>
      )}
    </div>
  </div>
  );
};

/** Back-to-intro affordance shown at the top of the pages screen. */
export const BackToIntro: React.FC<{ onClick: () => void; label?: string }> = ({
  onClick,
  label = 'Back to Intro',
}) => (
  <button
    onClick={onClick}
    className="flex items-center gap-2 text-sm font-medium text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white mb-5 transition-colors"
  >
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
    </svg>
    {label}
  </button>
);
