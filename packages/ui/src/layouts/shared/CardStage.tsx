import React, { useCallback, useMemo, useRef, useState } from 'react';
import type { FormLayout, LayoutCode } from '@dculus/types';
import { cn, contrastRatio, getImageUrl } from '@dculus/utils';
import { useBackgroundVideo } from '../../hooks/useBackgroundVideo';
import { BackgroundLayers, HeroMedia, buildOuterBackgroundStyle } from './surface';
import { textColorStyle, useResolvedColorScheme } from './theme';
import {
  FormThemeContext,
  brandLogoKey,
  surfaceTokenClass,
  useFormFonts,
  useResolvedFormTheme,
} from './tokens';
import { useContainerBreakpoint } from './useContainerBreakpoint';

/**
 * Where a layout puts its picture in a card form. The same composition is used by the
 * welcome, question and thank-you screens, so the picture stays put while only the
 * other side changes.
 */
export type CardComposition =
  | 'overlap' // L1: image left, panel overlapping it
  | 'imageRight' // L2: question left 45%, image right 55%
  | 'panel' // L3: full-bleed image, centred panel
  | 'rail' // L4: narrow image rail left
  | 'half' // L5: half and half
  | 'banner' // L6: image banner on top
  | 'plain' // L7, L9: no image, centred column on a soft background
  | 'fullBleed'; // L8: full-bleed image under a dark tint

const COMPOSITIONS: Record<LayoutCode, CardComposition> = {
  L1: 'overlap',
  L2: 'imageRight',
  L3: 'panel',
  L4: 'rail',
  L5: 'half',
  L6: 'banner',
  L7: 'plain',
  L8: 'fullBleed',
  L9: 'plain',
};

export const cardComposition = (code: string | undefined): CardComposition =>
  COMPOSITIONS[(code ?? 'L9') as LayoutCode] ?? COMPOSITIONS.L1;

/** The centred reading column every card screen puts its content in. */
export const CARD_COLUMN_CLASS = 'w-full max-w-[660px] mx-auto px-5 sm:px-10';

/** The question's size and weight: 23px on a phone, 30px otherwise. */
export const cardTitleClass = (narrow: boolean) =>
  cn('font-semibold leading-tight', narrow ? 'text-[23px]' : 'text-[30px]');

export interface CardStageContextValue {
  /** The stage is narrower than 560px: phone composition. */
  narrow: boolean;
  /** Layer over the whole stage that does not scroll, for the progress bar and arrows. */
  chromeHost: HTMLDivElement | null;
  /** Padding that keeps the corner buttons fully inside a floating panel (L1, L3). */
  chromeClass: string;
  /** Scrolls the question side back to its top. */
  scrollToTop: () => void;
  /** The respondent opened this screen with a click, so its first control may take focus. */
  autoFocus: boolean;
}

const CardStageContext = React.createContext<CardStageContextValue | null>(null);

/** Null outside a `CardStage`. */
export const useCardStage = (): CardStageContextValue | null => React.useContext(CardStageContext);

export interface CardStageProps {
  /** The form's layout: code, theme, text colour, background and design tokens are read from it. */
  layout?: FormLayout;
  cdnEndpoint?: string;
  /** Forces the phone or desktop composition. By default the stage measures itself (< 560px = phone). */
  narrow?: boolean;
  /** Auto-height host (embed): at least 560px, grows with its content, never scrolls inside. */
  embedded?: boolean;
  /** Lets the question screen focus its first control when it mounts (after a Start click). */
  autoFocus?: boolean;
  /** The scrolling question side. */
  paneRef?: React.MutableRefObject<HTMLDivElement | null>;
  className?: string;
  /** The question side. */
  children: React.ReactNode;
}

/**
 * A dark question side has to restate every default colour itself: text without a colour of its
 * own inherits the light page's body colour, rich text hard-codes near-black, and the theme's
 * grey, error and required-mark colours are too faint over a tinted picture (4.5:1 minimum).
 */
export const DARK_STAGE_CLASS = cn(
  'text-foreground [--foreground:0_0%_98%] [--muted-foreground:0_0%_80%]',
  '[&_.editor-heading-h1]:!text-white [&_.editor-heading-h2]:!text-white [&_.editor-heading-h3]:!text-white',
  '[&_.editor-paragraph]:!text-gray-100 [&_li]:!text-gray-100 [&_.editor-quote]:!text-gray-200',
  '[&_.editor-link]:!text-blue-200 [&_.editor-text-code]:!bg-white/15',
  '[&_p[role=alert]]:!text-red-200 [&_.text-red-500]:!text-red-300',
  // The dropdown trigger fixes its own grey, and a near-white hover background
  '[&_[role=combobox]]:!text-gray-100 [&_[role=combobox][data-placeholder]]:!text-gray-300',
  '[&_[role=combobox]:hover]:!bg-white/10'
);

const isDarkColor = (hex: string) =>
  /^#[0-9a-f]{6}$/i.test(hex) && contrastRatio(hex, '#ffffff') > contrastRatio(hex, '#000000');

/**
 * One layout's composition for a card form: background, picture and scrim around a
 * question side that scrolls on its own. Self-contained (resolves theme, design tokens,
 * fonts and logo from `layout`), so the builder canvas can use it to match the live form.
 * Give it a parent with a definite height unless `embedded`.
 */
export const CardStage: React.FC<CardStageProps> = ({
  layout,
  cdnEndpoint,
  narrow: forcedNarrow,
  embedded = false,
  autoFocus = false,
  paneRef,
  className = '',
  children,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const localPaneRef = useRef<HTMLDivElement | null>(null);
  const measuredNarrow = useContainerBreakpoint(rootRef);
  const narrow = forcedNarrow ?? measuredNarrow;
  const [chromeHost, setChromeHost] = useState<HTMLDivElement | null>(null);
  const code = layout?.code ?? 'L9';
  const composition = cardComposition(code);
  const { hasVideoBackground, videoUrl } = useBackgroundVideo(layout, cdnEndpoint);

  const scheme = useResolvedColorScheme(layout?.theme);
  // The owner's own colours win over the layout's: brand surface first, then custom background
  const customColor =
    layout?.isCustomBackgroundColorEnabled && layout.customBackGroundColor
      ? layout.customBackGroundColor
      : undefined;
  // A brand surface colour only applies in the light scheme
  const ownColor = (scheme === 'light' ? layout?.tokens?.surfaceColor : undefined) ?? customColor;
  const tinted = composition === 'fullBleed' && !ownColor;
  const darkStage = tinted || (!!ownColor && isDarkColor(ownColor));
  const dark = scheme === 'dark' || darkStage;
  // Outline and soft brand buttons take their contrast from the card behind them, which a
  // picture or a dark owner colour is not. A solid button carries its own background.
  const tokens = useMemo(
    () => (darkStage && layout?.tokens?.buttonStyle ? { ...layout.tokens, buttonStyle: 'solid' as const } : layout?.tokens),
    [darkStage, layout?.tokens]
  );
  const lightTheme = useResolvedFormTheme(tokens, scheme);
  const darkTheme = useResolvedFormTheme(tokens, 'dark');
  const baseTheme = dark && !lightTheme.hasSurface ? darkTheme : lightTheme;
  const logoKey = brandLogoKey(layout?.tokens, dark ? 'dark' : 'light');
  const theme = useMemo(
    () => (logoKey && cdnEndpoint ? { ...baseTheme, logoUrl: getImageUrl(logoKey, cdnEndpoint) } : baseTheme),
    [baseTheme, logoKey, cdnEndpoint]
  );
  useFormFonts(layout?.tokens);

  const scrollToTop = useCallback(() => {
    const pane = paneRef?.current ?? localPaneRef.current;
    if (pane) pane.scrollTop = 0;
  }, [paneRef]);
  // The panel floats 12px (phone) or 32px inside the stage; L3's is also centred, 720px at most
  let chromeClass = '';
  if (composition === 'panel') chromeClass = narrow ? 'pr-6 pb-6' : 'pr-[max(2.75rem,calc(50%-348px))] pb-11';
  else if (composition === 'overlap' && !narrow) chromeClass = 'pr-11 pb-11';
  const context = useMemo<CardStageContextValue>(
    () => ({ narrow, chromeHost, chromeClass, scrollToTop, autoFocus }),
    [narrow, chromeHost, chromeClass, scrollToTop, autoFocus]
  );

  const setPane = useCallback(
    (node: HTMLDivElement | null) => {
      localPaneRef.current = node;
      if (paneRef) paneRef.current = node;
    },
    [paneRef]
  );

  const surface = surfaceTokenClass(theme);
  /** Background of the question side where it is its own area. */
  const sideClass = surface || (composition === 'half' ? 'bg-gray-50 dark:bg-gray-900' : 'bg-white dark:bg-gray-900');
  const sideStyle: React.CSSProperties | undefined = !surface && customColor ? { backgroundColor: customColor } : undefined;
  const textStyle = textColorStyle(layout?.textColor, dark ? 'dark' : 'light');

  // Veil behind a form that sits straight on the stage background
  let scrim = '';
  if (composition === 'plain') {
    if (surface) scrim = surface;
    else if (!customColor) {
      scrim = layout?.backgroundImageKey || layout?.backgroundVideoKey
        ? 'bg-white/80 dark:bg-gray-900/85 backdrop-blur-sm'
        : 'dark:bg-gray-900';
    }
  } else if (composition === 'fullBleed') {
    scrim = tinted ? 'bg-black/70' : surface;
  } else if (composition === 'overlap') {
    scrim = 'dark:bg-gray-900/90';
  }

  const media = (mediaClass: string) => (
    <div aria-hidden="true" data-testid="card-media" className={cn('overflow-hidden', mediaClass)}>
      <HeroMedia
        layout={layout}
        cdnEndpoint={cdnEndpoint}
        hasVideoBackground={hasVideoBackground}
        videoUrl={videoUrl}
        layoutCode={code}
      />
    </div>
  );

  // Without a picture or video there is nothing to show beside (or above) the questions:
  // L2 gives its picture side to the questions and the phone drops its empty gradient band.
  const hasMedia = hasVideoBackground || !!(layout?.backgroundImageKey && cdnEndpoint);
  const showsImageRight = composition === 'imageRight' && hasMedia;
  const behind = composition === 'panel' || tinted;
  const sideBySide = !narrow && (showsImageRight || composition === 'half' || composition === 'rail');
  const stacked = composition === 'banner' || (narrow && composition !== 'panel');
  const column = 'relative z-10 flex flex-col min-w-0 min-h-0';
  let columnClass = cn(column, 'flex-1');
  let columnHasSide = false;
  if (composition === 'panel') {
    columnClass = cn(column, 'flex-1 max-w-[720px] overflow-hidden rounded-2xl shadow-2xl ring-1 ring-black/5', narrow ? 'm-3' : 'm-8');
    columnHasSide = true;
  } else if (composition === 'overlap' && !narrow) {
    columnClass = cn(column, 'flex-1 my-8 mr-8 ml-[40%] overflow-hidden rounded-2xl shadow-2xl ring-1 ring-black/5');
    columnHasSide = true;
  } else if (showsImageRight && !narrow) {
    columnClass = cn(column, 'w-[45%] shrink-0');
    columnHasSide = true;
  } else if (composition === 'half' && !narrow) {
    columnClass = cn(column, 'w-1/2 shrink-0');
    columnHasSide = true;
  } else if (composition !== 'plain' && composition !== 'fullBleed') {
    columnHasSide = true;
  }

  const band = narrow && hasMedia && !behind && composition !== 'plain' && composition !== 'fullBleed';

  return (
    <FormThemeContext.Provider value={theme}>
      <CardStageContext.Provider value={context}>
        <div
          ref={rootRef}
          data-testid="card-stage"
          data-card-layout={code}
          data-composition={composition}
          data-narrow={narrow ? '' : undefined}
          className={cn(
            'relative w-full flex overflow-hidden',
            embedded
              ? 'min-h-[560px]'
              : 'h-full min-h-0 [@media(max-height:500px)_and_(orientation:landscape)]:h-auto [@media(max-height:500px)_and_(orientation:landscape)]:min-h-[560px]',
            sideBySide || !stacked ? 'flex-row' : 'flex-col',
            composition === 'panel' && 'justify-center',
            dark && 'dark',
            theme.className,
            className
          )}
          style={{
            ...theme.cssVars,
            ...(layout?.tokens?.bodyFont ? { fontFamily: 'var(--df-font-body)' } : null),
            ...buildOuterBackgroundStyle({ layout, cdnEndpoint, hasVideoBackground, layoutCode: code }),
            ...(composition === 'fullBleed' && customColor && !surface ? { backgroundImage: 'none', backgroundColor: customColor } : null),
          }}
        >
          {composition === 'plain' && (
            <BackgroundLayers
              layout={layout}
              cdnEndpoint={cdnEndpoint}
              hasVideoBackground={hasVideoBackground}
              videoUrl={videoUrl}
            />
          )}
          {behind && media('absolute inset-0')}
          {scrim && <div aria-hidden="true" data-testid="card-scrim" className={`absolute inset-0 ${scrim}`} />}
          {!narrow && composition === 'overlap' && media('absolute inset-y-0 left-0 w-[46%]')}
          {!narrow && composition === 'rail' && media('relative w-[28%] shrink-0')}
          {!narrow && hasMedia && composition === 'banner' && media('relative w-full h-[clamp(120px,24vh,220px)] shrink-0')}

          <div
            className={cn(
              columnClass,
              columnHasSide && sideClass,
              dark && DARK_STAGE_CLASS,
              // Over a tinted picture the usual greys are too faint
              tinted && '[&_[data-df-muted]]:!text-gray-200 [&_input]:placeholder:!text-white/75 [&_textarea]:placeholder:!text-white/75'
            )}
            style={{ ...(columnHasSide ? sideStyle : null), ...textStyle }}
          >
            <div
              ref={setPane}
              data-testid="card-pane"
              className={cn(
                'flex flex-col',
                embedded
                  ? 'flex-1'
                  : 'h-full min-h-0 overflow-y-auto [@media(max-height:500px)_and_(orientation:landscape)]:h-auto [@media(max-height:500px)_and_(orientation:landscape)]:overflow-visible'
              )}
            >
              {band && media('relative w-full h-36 shrink-0')}
              <div className="flex flex-col grow shrink-0">{children}</div>
            </div>
          </div>

          {!narrow && showsImageRight && media('relative flex-1')}
          {!narrow && composition === 'half' && media('relative flex-1 border-l-2 border-black/10 dark:border-white/15')}

          <div ref={setChromeHost} className="absolute inset-0 z-30 pointer-events-none" />
        </div>
      </CardStageContext.Provider>
    </FormThemeContext.Provider>
  );
};
