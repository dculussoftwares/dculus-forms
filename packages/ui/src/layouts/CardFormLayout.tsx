import React, { useState } from 'react';
import { DEFAULT_THANK_YOU_CONTENT, buildFlowSteps, type LayoutCode } from '@dculus/types';
import { RendererMode, cn } from '@dculus/utils';
import { PageRenderer, type LayoutStyles } from '../renderers/PageRenderer';
import { useFormResponseContext } from '../renderers/FormResponseContext';
import { DEFAULT_LAYOUT_STYLES } from '../constants/formStyles';
import { extractMentionFields } from '../utils/mentionFields';
import type { LayoutProps, LayoutScreen } from '../types';
import { CARD_COLUMN_CLASS, CardStage, cardComposition } from './shared/CardStage';
import { BrandLogo } from './shared/BrandLogo';
import { IntroCta, IntroEditToolbar, IntroEditor, useIntroContentEditing } from './shared/introContent';
import { BackToIntro } from './shared/ScreenShell';
import { ThankYouScreen } from './shared/ThankYouScreen';
import { useScrollReset } from './shared/useScrollReset';
import { withSpacing } from './shared/theme';
import { useFormTheme, withTokens } from './shared/tokens';

/** Welcome headline and button text per layout, the same defaults the classic layouts use. */
const DEFAULTS: Record<LayoutCode, { content: string; cta: string }> = {
  L1: { content: '<h1>Employee satisfaction survey</h1>', cta: 'Get Started' },
  L2: { content: '<h1>Modern Design Survey</h1>', cta: 'Start Survey' },
  L3: { content: '<h1>Elegant Survey</h1>', cta: 'Start' },
  L4: { content: '<h1>Minimal Survey</h1>', cta: 'Start' },
  L5: { content: '<h1>Split Layout Survey</h1>', cta: 'Start' },
  L6: { content: '', cta: 'Start' },
  L7: { content: '<h1>Single Page Survey</h1>', cta: 'Start' },
  L8: { content: '<h1>Image Layout Survey</h1>', cta: 'Start' },
  L9: { content: '', cta: 'Start' },
};

/** Rough time to answer one question, for the welcome screen. */
const SECONDS_PER_QUESTION = 20;

/** Whether intro HTML shows any text. Tags are stripped until none remain, so nested fragments cannot survive. */
const hasVisibleText = (html: string | undefined): boolean => {
  let text = html ?? '';
  let previous: string;
  do {
    previous = text;
    text = text.replace(/<[^>]*>/g, '');
  } while (text !== previous);
  return !!text.replace(/&nbsp;/g, '').trim();
};

/** "N questions · about M min", or nothing when logic makes the count unreliable. */
const WelcomeInfo: React.FC<{ pages: LayoutProps['pages'] }> = ({ pages }) => {
  const { formSchema } = useFormResponseContext();
  if (formSchema?.conditions?.some((rule) => rule.enabled)) return null;
  const count = buildFlowSteps(pages, 'cards').filter((step) => step.kind !== 'statement').length;
  if (count === 0) return null;
  const minutes = Math.ceil((count * SECONDS_PER_QUESTION) / 60);
  return (
    <p data-testid="card-welcome-info" className="mt-4 text-sm text-gray-600 dark:text-gray-300">
      {count} {count === 1 ? 'question' : 'questions'} · about {minutes} min
    </p>
  );
};

const QuestionScreen: React.FC<LayoutProps & { onBack?: () => void }> = ({
  pages,
  layout,
  mode,
  initialPageId,
  onBack,
}) => {
  // Inside CardStage, so these are the stage's own tokens (dark on a tinted image)
  const theme = useFormTheme();
  const layoutStyles: LayoutStyles = withTokens(
    withSpacing({ ...DEFAULT_LAYOUT_STYLES, field: { ...DEFAULT_LAYOUT_STYLES.field, container: 'mb-6' } }, layout?.spacing),
    theme
  );
  return (
    <>
      {onBack && (
        <div data-df-muted="" className={cn(CARD_COLUMN_CLASS, 'pt-5 [&>button]:mb-0 [&>button]:!text-inherit text-gray-500 dark:text-gray-300')}>
          <BackToIntro onClick={onBack} />
        </div>
      )}
      <BrandLogo className="justify-center pt-4 !mb-0" />
      <PageRenderer pages={pages} layoutStyles={layoutStyles} mode={mode} initialPageId={initialPageId} />
    </>
  );
};

/**
 * The card form's screens for every layout code. One `CardStage` stays mounted across
 * welcome, questions and thank-you, so the picture never reloads or moves.
 */
export const CardFormLayout: React.FC<LayoutProps & { layoutCode: LayoutCode }> = (props) => {
  const {
    layoutCode,
    pages,
    layout,
    className = '',
    onLayoutChange,
    cdnEndpoint,
    mode = RendererMode.PREVIEW,
    initialPageId,
    screenOverride,
    thankYouMessage,
    onSubmitAnother,
    responseCopyNotice,
    gradeResult,
    quizResultLabels,
    resultLink,
    embedded,
  } = props;
  const defaults = DEFAULTS[layoutCode] ?? DEFAULTS.L1;
  // L9 opens on the first question; L6 has a welcome only when the owner wrote one
  const hasWelcome = layoutCode !== 'L9' && (layoutCode !== 'L6' || hasVisibleText(layout?.content));
  const openingScreen: LayoutScreen = screenOverride ?? (initialPageId || !hasWelcome ? 'pages' : 'intro');
  const [screen, setScreen] = useState<LayoutScreen>(openingScreen);
  const [started, setStarted] = useState(false);
  React.useEffect(() => {
    setScreen(openingScreen);
    setStarted(false);
  }, [screenOverride, initialPageId, hasWelcome]);

  const start = React.useCallback(() => {
    setStarted(true);
    setScreen('pages');
  }, []);

  // The welcome screen says "press Enter": it starts the form from anywhere that is not a control
  // with its own Enter behaviour (the button itself, links, text boxes)
  React.useEffect(() => {
    if (screen !== 'intro' || mode === RendererMode.BUILDER) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing) return;
      if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest('button, a, input, textarea, select, [role="button"], [role="dialog"]'))
      ) {
        return;
      }
      event.preventDefault();
      start();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [screen, mode, start]);

  const paneRef = useScrollReset<HTMLDivElement>(screen);
  const editing = useIntroContentEditing(layout, onLayoutChange, defaults.content, pages);
  const composition = cardComposition(layoutCode);
  const centred = composition === 'plain' || composition === 'panel' || composition === 'rail';

  return (
    <div className={`w-full ${embedded ? '' : 'h-full'} flex flex-col ${className}`}>
      <CardStage
        layout={layout ? { ...layout, code: layoutCode } : undefined}
        cdnEndpoint={cdnEndpoint}
        embedded={embedded}
        autoFocus={started}
        paneRef={paneRef}
      >
        {screen === 'intro' ? (
          <div
            data-testid="card-welcome"
            className={cn(CARD_COLUMN_CLASS, 'my-auto py-10 flex flex-col', centred ? 'items-center text-center' : 'items-start')}
          >
            <IntroEditToolbar editing={editing} mode={mode} />
            <div className="w-full min-w-0 [&_.editor-input]:px-0">
              <IntroEditor editing={editing} mode={mode} centered={centred} onDark={composition === 'fullBleed'} />
            </div>
            <div className="pt-8">
              <IntroCta
                label={layout?.customCTAButtonName || defaults.cta}
                onClick={start}
              />
            </div>
            <WelcomeInfo pages={pages} />
          </div>
        ) : screen === 'pages' ? (
          <QuestionScreen
            {...props}
            mode={mode}
            onBack={
              hasWelcome
                ? () => {
                    setStarted(false);
                    setScreen('intro');
                  }
                : undefined
            }
          />
        ) : (
          <div className="m-auto w-full max-w-2xl px-3 py-8">
            <BrandLogo className="justify-center" />
            <ThankYouScreen
              content={thankYouMessage || layout?.thankYouContent || DEFAULT_THANK_YOU_CONTENT}
              mode={mode}
              onSave={(content) => onLayoutChange?.({ thankYouContent: content })}
              mentionFields={extractMentionFields(pages)}
              onSubmitAnother={onSubmitAnother}
              responseCopyNotice={responseCopyNotice}
              gradeResult={gradeResult}
              quizResultLabels={quizResultLabels}
              resultLink={resultLink}
            />
          </div>
        )}
      </CardStage>
    </div>
  );
};
