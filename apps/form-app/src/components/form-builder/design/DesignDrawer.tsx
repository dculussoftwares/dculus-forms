import React, { useEffect, useRef } from 'react';
import {
  FormLayout,
  LayoutCode,
  PageModeType,
  resolvePageMode,
  resolveCardOptions,
  type CardOptions,
  type CardPresentation,
  type CardProgressStyle,
} from '@dculus/types';
import { trackEvent } from '@dculus/utils';
import { Sheet, SheetContent, SheetHeader, SheetTitle, Label, ScrollArea } from '@dculus/ui';
import { useTranslation } from '../../../hooks/useTranslation';
import { isCardFormsEnabled } from '../../../lib/config';
import { LayoutThumbnails } from '../tabs/layout/LayoutThumbnails';
import { BackgroundControls } from '../shared/BackgroundControls';
import { BrandStyleControls } from './BrandStyleControls';
import { OrgBrandKitCard } from './OrgBrandKitCard';

interface DesignDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  layout: FormLayout;
  formId: string;
  canEditLayout: boolean;
  onLayoutSelect: (layoutCode: LayoutCode) => void;
  onLayoutUpdate: (updates: Partial<FormLayout>) => void;
  onTokensReset: () => void;
  /** When set, the drawer scrolls that section into view on open. */
  focusSection?: 'brand' | 'themes' | null;
  /** Increments on each "more themes" request; expands the theme gallery when focusSection is 'themes'. */
  themesRequest?: number;
}

/** Tiny decorative sketch: stacked questions (classic) vs one large centred card. */
const FormStyleIllustration: React.FC<{ cards: boolean }> = ({ cards }) => (
  <div
    aria-hidden="true"
    className="flex h-14 w-full items-center justify-center rounded-md bg-muted/60 p-1.5"
  >
    {cards ? (
      <div className="flex h-full w-3/4 flex-col justify-center gap-1 rounded bg-white p-1.5 shadow-sm dark:bg-gray-800">
        <div className="h-1.5 w-2/3 rounded-sm bg-gray-400" />
        <div className="h-2.5 w-full rounded-sm border border-gray-300" />
      </div>
    ) : (
      <div className="flex h-full w-3/4 flex-col justify-between">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col gap-0.5">
            <div className="h-1 w-1/2 rounded-sm bg-gray-400" />
            <div className="h-1.5 w-full rounded-sm border border-gray-300 bg-white dark:bg-gray-800" />
          </div>
        ))}
      </div>
    )}
  </div>
);

/**
 * DesignDrawer — the 🎨 Design tool: a Sheet sliding over the right panel
 * with the *global* look controls that used to live in the Design tab's
 * LayoutSidebar (layout family, background). Screen-specific controls
 * (CTA text, per-screen background) stay in the Intro/Ending panels.
 * See docs/form-builder-redesign.md §2.4, epic #226 ticket #231.
 */
export const DesignDrawer: React.FC<DesignDrawerProps> = ({
  isOpen,
  onClose,
  layout,
  formId,
  canEditLayout,
  onLayoutSelect,
  onLayoutUpdate,
  onTokensReset,
  focusSection = null,
  themesRequest = 0,
}) => {
  const { t } = useTranslation('designDrawer');
  const currentLayoutCode = layout?.code || 'L1';
  const brandSectionRef = useRef<HTMLDivElement>(null);
  const showFormStyle = isCardFormsEnabled();
  const currentPageMode = resolvePageMode(layout);

  const selectPageMode = (pageMode: PageModeType) => {
    if (!canEditLayout || pageMode === currentPageMode) return;
    onLayoutUpdate({ pageMode });
    trackEvent('form_presentation_changed', { form_id: formId, page_mode: pageMode });
  };

  const cardOptions = resolveCardOptions(layout);
  // Other keys of the stored object are kept; only the changed key is written
  const setCardOption = <K extends keyof CardOptions>(key: K, value: NonNullable<CardOptions[K]>) => {
    if (!canEditLayout || cardOptions[key] === value) return;
    onLayoutUpdate({ cards: { ...(layout.cards ?? {}), [key]: value } });
    trackEvent('form_presentation_changed', {
      form_id: formId,
      page_mode: currentPageMode,
      card_option: key,
      card_value: String(value),
    });
  };

  const cardSwitches = [
    { key: 'autoAdvance', testId: 'card-option-auto-advance' },
    { key: 'showQuestionNumbers', testId: 'card-option-question-numbers' },
    { key: 'showQuestionList', testId: 'card-option-question-list' },
  ] as const;
  const progressStyles: CardProgressStyle[] = ['bar', 'fraction', 'none'];
  const presentations: CardPresentation[] = ['card', 'fullscreen'];

  // Roving radio group: arrows move + select, like native radios.
  const onPresentationKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    if (!forward && !back) return;
    event.preventDefault();
    const index = presentations.indexOf(cardOptions.presentation);
    const next = presentations[(index + (forward ? 1 : -1) + presentations.length) % presentations.length];
    setCardOption('presentation', next);
    (event.currentTarget.querySelector(`[data-testid="card-option-presentation-${next}"]`) as HTMLElement | null)?.focus();
  };

  const formStyleOptions = [
    { mode: PageModeType.MULTIPAGE, key: 'classic', testId: 'form-style-classic' },
    { mode: PageModeType.CARDS, key: 'cards', testId: 'form-style-cards' },
  ] as const;

  // Roving radio group: arrows move + select, like native radios.
  const onFormStyleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    if (!forward && !back) return;
    event.preventDefault();
    const index = formStyleOptions.findIndex((o) => o.mode === currentPageMode);
    const next = formStyleOptions[(index + (forward ? 1 : -1) + formStyleOptions.length) % formStyleOptions.length];
    selectPageMode(next.mode);
    (event.currentTarget.querySelector(`[data-testid="${next.testId}"]`) as HTMLElement | null)?.focus();
  };

  useEffect(() => {
    if (!isOpen || focusSection !== 'brand') return;
    // Wait a frame so the Sheet content has mounted before scrolling.
    const id = requestAnimationFrame(() =>
      brandSectionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    );
    return () => cancelAnimationFrame(id);
  }, [isOpen, focusSection]);

  return (
    // Non-modal with no dimming overlay: the canvas stays visible and live-themed
    // while tokens change. Escape and the close button still dismiss it.
    <Sheet modal={false} open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        hideOverlay
        className="w-full sm:max-w-sm p-0 flex flex-col gap-0 shadow-2xl"
        data-testid="design-drawer"
        onInteractOutside={(event) => event.preventDefault()}
      >
        <SheetHeader className="p-4 space-y-1" style={{ borderBottom: '1px solid var(--tf-border-medium)' }}>
          <SheetTitle>{t('header.title')}</SheetTitle>
          <p className="text-xs text-muted-foreground dark:text-gray-400">
            {canEditLayout ? t('header.editableDescription') : t('header.viewOnlyDescription')}
          </p>
        </SheetHeader>

        <ScrollArea className="min-h-0 flex-1">
          <div className="p-4 space-y-6">
            {/* Form style (classic pages vs one question at a time) */}
            {showFormStyle && (
              <div className="pb-6 border-b border-[var(--tf-border-medium)] dark:border-gray-700">
                <Label id="form-style-label" className="block text-sm font-medium text-foreground dark:text-gray-300 mb-2">
                  {t('formStyle.label')}
                </Label>
                <div
                  role="radiogroup"
                  aria-labelledby="form-style-label"
                  aria-disabled={!canEditLayout}
                  className="grid grid-cols-2 gap-2"
                  onKeyDown={onFormStyleKeyDown}
                >
                  {formStyleOptions.map(({ mode, key, testId }) => {
                    const selected = currentPageMode === mode;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        tabIndex={selected ? 0 : -1}
                        disabled={!canEditLayout}
                        data-testid={testId}
                        onClick={() => selectPageMode(mode)}
                        className={`rounded-lg border p-2.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 ${
                          selected
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950'
                            : 'border-[var(--tf-border-medium)] hover:bg-muted'
                        }`}
                      >
                        <FormStyleIllustration cards={mode === PageModeType.CARDS} />
                        <span className="mt-2 block text-sm font-medium text-foreground dark:text-gray-200">
                          {t(`formStyle.${key}.title`)}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground dark:text-gray-400">
                          {t(`formStyle.${key}.description`)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {currentPageMode === PageModeType.CARDS && (
                  <div className="mt-4 space-y-3" data-testid="card-options">
                    {cardSwitches.map(({ key, testId }) => (
                      <div key={key} className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Label id={`${testId}-label`} className="block text-sm text-foreground dark:text-gray-200">
                            {t(`cardOptions.${key}.label`)}
                          </Label>
                          <p className="text-xs text-muted-foreground dark:text-gray-400">
                            {t(`cardOptions.${key}.description`)}
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={cardOptions[key]}
                          aria-labelledby={`${testId}-label`}
                          disabled={!canEditLayout}
                          data-testid={testId}
                          onClick={() => setCardOption(key, !cardOptions[key])}
                          className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 ${
                            cardOptions[key] ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${
                              cardOptions[key] ? 'translate-x-4' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                      </div>
                    ))}

                    <div>
                      <Label id="card-option-progress-label" className="block text-sm text-foreground dark:text-gray-200 mb-1.5">
                        {t('cardOptions.progressStyle.label')}
                      </Label>
                      <div role="radiogroup" aria-labelledby="card-option-progress-label" className="grid grid-cols-3 gap-1.5">
                        {progressStyles.map((style) => {
                          const selected = cardOptions.progressStyle === style;
                          return (
                            <button
                              key={style}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              disabled={!canEditLayout}
                              data-testid={`card-option-progress-${style}`}
                              onClick={() => setCardOption('progressStyle', style)}
                              className={`rounded-md border px-2 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 ${
                                selected
                                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                                  : 'border-[var(--tf-border-medium)] text-foreground hover:bg-muted dark:text-gray-200'
                              }`}
                            >
                              {t(`cardOptions.progressStyle.${style}`)}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <Label id="card-option-presentation-label" className="block text-sm text-foreground dark:text-gray-200 mb-1.5">
                        {t('cardOptions.presentation.label')}
                      </Label>
                      <div
                        role="radiogroup"
                        aria-labelledby="card-option-presentation-label"
                        aria-disabled={!canEditLayout}
                        className="grid grid-cols-2 gap-1.5"
                        onKeyDown={onPresentationKeyDown}
                      >
                        {presentations.map((presentation) => {
                          const selected = cardOptions.presentation === presentation;
                          return (
                            <button
                              key={presentation}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              tabIndex={selected ? 0 : -1}
                              disabled={!canEditLayout}
                              data-testid={`card-option-presentation-${presentation}`}
                              onClick={() => setCardOption('presentation', presentation)}
                              className={`rounded-md border px-2 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 ${
                                selected
                                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                                  : 'border-[var(--tf-border-medium)] text-foreground hover:bg-muted dark:text-gray-200'
                              }`}
                            >
                              {t(`cardOptions.presentation.${presentation}`)}
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-1.5 text-xs text-muted-foreground dark:text-gray-400">
                        {t('cardOptions.presentation.description')}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Layout family */}
            <div className="pb-6 border-b border-[var(--tf-border-medium)] dark:border-gray-700">
              <Label className="block text-sm font-medium text-foreground dark:text-gray-300 mb-2">
                {t('layoutFamily.label')}
              </Label>
              <LayoutThumbnails
                currentLayoutCode={currentLayoutCode}
                onLayoutSelect={onLayoutSelect}
                disabled={!canEditLayout}
                scrollAreaClassName="h-auto"
              />
            </div>

            {/* Brand & style (design tokens) */}
            <div
              ref={brandSectionRef}
              data-testid="design-drawer-brand-section"
              className="pb-6 border-b border-[var(--tf-border-medium)] dark:border-gray-700 scroll-mt-4"
            >
              <Label className="block text-sm font-medium text-foreground dark:text-gray-300 mb-3">
                {t('brandStyle.label')}
              </Label>
              <OrgBrandKitCard formId={formId} tokens={layout.tokens} canEditLayout={canEditLayout} t={t} />
              <div className="mt-5">
                <BrandStyleControls
                  layout={layout}
                  canEditLayout={canEditLayout}
                  onLayoutUpdate={onLayoutUpdate}
                  onReset={onTokensReset}
                  expandThemesSignal={focusSection === 'themes' ? themesRequest : 0}
                  t={t}
                />
              </div>
            </div>

            {/* Global background */}
            <div>
              <Label className="block text-sm font-medium text-foreground dark:text-gray-300 mb-2">
                {t('globalBackground.label')}
              </Label>
              <div className="space-y-6">
                <BackgroundControls
                  layout={layout}
                  formId={formId}
                  canEditLayout={canEditLayout}
                  onLayoutUpdate={onLayoutUpdate}
                  t={t}
                />
              </div>
            </div>
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
};

export default DesignDrawer;
