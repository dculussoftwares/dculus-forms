import React, { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, ChevronDown, ChevronRight, ChevronUp, Eye, EyeOff, Pencil, Plus } from 'lucide-react';
import { CARD_COLUMN_CLASS, CardStage, buttonTokenClass, useCardStage, useFormTheme } from '@dculus/ui';
import { type FormLayout, type FormPage, pageHasGrid, resolveCardOptions } from '@dculus/types';
import { cn } from '@dculus/utils';
import { useTranslation } from '../../../hooks/useTranslation';
import { useFormPermissions } from '../../../hooks/useFormPermissions';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { getCdnEndpoint } from '../../../lib/config';
import type { BuilderCard } from '../../../utils/builderCards';
import { getCardNumbers } from '../../../utils/cardNumbering';
import { FieldPickerPopover } from '../field-library/FieldPickerPopover';
import { GridBlock } from '../tabs/PageBuilderGridBlock';
import { CardFieldBlock } from './CardFieldBlock';
import { RecallInput } from '../recall/RecallInput';

export interface CardCanvasProps {
  card: BuilderCard;
  cardIndex: number;
  cardCount: number;
  page: FormPage;
  pages: FormPage[];
  layout: FormLayout;
  /** The mobile device toggle. */
  narrow: boolean;
  /** Renders the drop slot before the node at `index` (the canvas's own drag-and-drop indicator). */
  renderSlot: (index: number, beforeNodeId: string | null) => React.ReactNode;
  dropRef?: (element: HTMLElement | null) => void;
  recentlyDroppedFieldId?: string | null;
  isDelayingExpansion: boolean;
  isAnyDragActive: boolean;
  onGoTo: (index: number) => void;
  onIntro: () => void;
  onSelectPage: (pageId: string) => void;
}

const CHROME_BUTTON_CLASS =
  'inline-flex h-10 w-10 items-center justify-center rounded-md bg-white text-gray-700 shadow-md ring-1 ring-black/10 hover:bg-gray-100 disabled:opacity-40 disabled:pointer-events-none dark:bg-gray-800 dark:text-gray-100 dark:ring-white/20 dark:hover:bg-gray-700';

/** The question side of the stage: the current card, laid out like the live form's. */
const CardQuestion: React.FC<CardCanvasProps> = ({
  card,
  cardIndex,
  cardCount,
  page,
  pages,
  layout,
  renderSlot,
  dropRef,
  recentlyDroppedFieldId,
  isDelayingExpansion,
  isAnyDragActive,
  onGoTo,
  onIntro,
  onSelectPage,
}) => {
  const { t } = useTranslation('pageBuilderTab');
  const canEdit = useFormPermissions().canEditFields();
  const updatePageShowName = useFormBuilderStore((state) => state.updatePageShowName);
  const updatePageTitle = useFormBuilderStore((state) => state.updatePageTitle);
  const nameHidden = page.showPageName === false;
  const [isEditingTitle, setIsEditingTitle] = React.useState(false);
  const [titleDraft, setTitleDraft] = React.useState('');
  const startTitleEdit = () => {
    if (!canEdit) return;
    setTitleDraft(page.title ?? '');
    setIsEditingTitle(true);
  };
  const saveTitleEdit = () => {
    if (!isEditingTitle) return;
    setIsEditingTitle(false);
    const next = titleDraft.trim();
    if (next !== (page.title ?? '')) updatePageTitle(page.id, next);
  };
  // Moving to another page's card saves the edit rather than dropping it
  const pendingTitle = React.useRef<{ id: string; draft: string; original: string } | null>(null);
  pendingTitle.current = isEditingTitle
    ? { id: page.id, draft: titleDraft.trim(), original: page.title ?? '' }
    : null;
  useEffect(
    () => () => {
      const pending = pendingTitle.current;
      if (pending && pending.draft !== pending.original) updatePageTitle(pending.id, pending.draft);
    },
    [page.id, updatePageTitle]
  );
  const stage = useCardStage();
  const theme = useFormTheme();
  const options = resolveCardOptions(layout);
  const numbers = getCardNumbers(pages, layout);
  const indexById = useMemo(() => new Map(page.fields.map((f, i) => [f.id, i])), [page.fields]);
  const hasGrid = pageHasGrid(page.fields);
  const anchor = (id: string | null) => (hasGrid ? id : null);
  const isLast = cardIndex === cardCount - 1;
  const percent = Math.round(((cardIndex + 1) / cardCount) * 100);

  const scrollToTop = stage?.scrollToTop;
  useEffect(() => {
    scrollToTop?.();
  }, [card.key, scrollToTop]);

  // Raised above the floating "Ask AI" pill at the bottom of the canvas
  const chrome = (
    <div className="pointer-events-none absolute inset-0 flex items-end justify-end p-3 pb-16">
      {options.progressStyle === 'bar' && (
        <div className="absolute inset-x-0 top-0 h-[5px] overflow-hidden bg-gray-500/20" aria-hidden="true">
          <div
            className={cn('h-full bg-primary', theme.hasPrimary && 'bg-[var(--df-primary)]')}
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
      <nav
        aria-label={t('cardCanvas.navLabel')}
        data-testid="builder-card-nav"
        className="pointer-events-auto flex flex-wrap items-center justify-end gap-2"
      >
        {canEdit && card.kind !== 'empty' && (
          <FieldPickerPopover pageId={page.id} insertIndex={card.end} idPrefix="card-add-" align="end" side="top">
            <button
              type="button"
              data-testid="builder-card-add-after"
              className={cn(CHROME_BUTTON_CLASS, 'w-auto gap-1.5 px-3 text-xs font-medium')}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span className={stage?.narrow ? 'sr-only' : undefined}>{t('cardCanvas.addAfter')}</span>
            </button>
          </FieldPickerPopover>
        )}
        <span
          data-testid="builder-card-position"
          className="inline-flex h-10 items-center rounded-md bg-white px-3 text-xs tabular-nums text-gray-600 shadow-md ring-1 ring-black/10 dark:bg-gray-800 dark:text-gray-300 dark:ring-white/20"
        >
          {t('cardCanvas.position', { values: { current: cardIndex + 1, total: cardCount } })}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onGoTo(cardIndex - 1)}
            disabled={cardIndex === 0}
            aria-label={t('cardCanvas.previous')}
            title={t('cardCanvas.previous')}
            data-testid="builder-card-prev"
            className={CHROME_BUTTON_CLASS}
          >
            <ChevronUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onGoTo(cardIndex + 1)}
            disabled={isLast}
            aria-label={t('cardCanvas.next')}
            title={t('cardCanvas.next')}
            data-testid="builder-card-next"
            className={CHROME_BUTTON_CLASS}
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        </div>
      </nav>
    </div>
  );

  return (
    <div
      ref={dropRef}
      data-testid="droppable-page"
      className={cn(CARD_COLUMN_CLASS, 'flex flex-1 flex-col justify-center pb-28 pt-10', stage?.narrow && '!px-5')}
    >
      <div data-testid="builder-card-canvas" data-card-key={card.key} data-card-kind={card.kind}>
        {cardIndex === 0 && (
          <button
            type="button"
            onClick={onIntro}
            data-testid="page-back-to-intro"
            data-df-muted=""
            className="mb-4 flex items-center gap-2 text-sm font-medium text-gray-500 hover:underline dark:text-gray-300"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t('pageNavigator.backToIntro')}
          </button>
        )}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {isEditingTitle ? (
            <div className="min-w-[12rem] flex-1">
              <RecallInput
                location={{ kind: 'page', pageId: page.id }}
                value={titleDraft}
                onChange={setTitleDraft}
                onBlur={saveTitleEdit}
                onEnter={saveTitleEdit}
                onEscape={() => setIsEditingTitle(false)}
                placeholder={t('formArea.untitledPage')}
                ariaLabel={t('formArea.editPageTitle')}
                className="text-sm font-semibold"
                autoFocus
                compactInsert
                data-testid="builder-card-section-editor"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onSelectPage(page.id)}
              onDoubleClick={startTitleEdit}
              title={t('cardCanvas.sectionHint')}
              data-testid="builder-card-section"
              data-df-muted=""
              className="rounded text-xs font-semibold uppercase tracking-wide text-gray-500 hover:underline dark:text-gray-400"
            >
              {page.title || t('formArea.untitledPage')}
            </button>
          )}
          {canEdit && !isEditingTitle && (
            <button
              type="button"
              onClick={startTitleEdit}
              aria-label={t('formArea.editPageTitle')}
              title={t('formArea.editPageTitle')}
              data-testid="builder-card-section-edit"
              data-df-muted=""
              className="rounded p-0.5 text-gray-500 hover:bg-black/5 dark:text-gray-400 dark:hover:bg-white/10"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => updatePageShowName(page.id, nameHidden)}
              aria-label={t(nameHidden ? 'formArea.showPageName' : 'formArea.hidePageName')}
              title={t(nameHidden ? 'formArea.showPageName' : 'formArea.hidePageName')}
              data-testid="builder-card-section-visibility"
              data-df-muted=""
              className="rounded p-0.5 text-gray-500 hover:bg-black/5 dark:text-gray-400 dark:hover:bg-white/10"
            >
              {nameHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          )}
          {nameHidden && (
            <span
              data-testid="builder-card-section-hidden-tag"
              className="inline-flex items-center rounded-full border border-gray-300 px-2 py-0.5 text-[10px] font-semibold text-gray-600 dark:border-white/30 dark:text-gray-300"
            >
              {t('formArea.pageNameHiddenTag')}
            </span>
          )}
          {card.kind === 'hidden' && (
            <span
              data-testid="builder-card-hidden-tag"
              className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-2 py-0.5 text-[10px] font-semibold text-gray-600 dark:border-white/30 dark:text-gray-300"
            >
              <EyeOff className="h-3 w-3" aria-hidden="true" />
              {t('cardCanvas.hiddenTag')}
            </span>
          )}
        </div>

        {/* Keyed so each card enters with a short rise, like the respondent's transition */}
        <div key={card.key} className="animate-in fade-in-0 slide-in-from-bottom-2 duration-200 motion-reduce:animate-none">
          {card.kind === 'empty' ? (
            <div className="rounded-xl border-2 border-dashed border-gray-300 bg-white/60 px-4 py-10 text-center dark:border-white/30 dark:bg-white/5">
              {renderSlot(0, null)}
              <p className="text-lg font-semibold text-gray-900 dark:text-white">{t('formArea.emptyTitle')}</p>
              <p data-df-muted="" className="mt-1 text-sm text-gray-600 dark:text-gray-300">
                {t('cardCanvas.emptySubtitle')}
              </p>
              {canEdit && (
                <FieldPickerPopover pageId={page.id} idPrefix="empty-state-">
                  <button
                    type="button"
                    data-testid="empty-add-first-field-button"
                    className={cn(
                      'mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground',
                      buttonTokenClass(theme)
                    )}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    {t('formArea.addContent')}
                  </button>
                </FieldPickerPopover>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {card.nodes.map(({ node, start }) => {
                const id = node.kind === 'field' ? node.field.id : node.grid.id;
                return (
                  <div key={id}>
                    {renderSlot(start, anchor(id))}
                    {node.kind === 'field' ? (
                      <CardFieldBlock
                        field={node.field}
                        pageId={page.id}
                        index={indexById.get(node.field.id) ?? start}
                        totalFields={page.fields.length}
                        isAnchor={id === card.anchorId}
                        number={options.showQuestionNumbers && id === card.anchorId ? numbers.get(id) : undefined}
                      />
                    ) : (
                      <GridBlock
                        grid={node.grid}
                        columns={node.columns}
                        pageId={page.id}
                        pageFields={page.fields}
                        recentlyDroppedFieldId={recentlyDroppedFieldId}
                        isDelayingExpansion={isDelayingExpansion}
                        isAnyDragActive={isAnyDragActive}
                        stacked={stage?.narrow}
                        renderField={({ field, index, columnMoves }) => (
                          <CardFieldBlock
                            field={field}
                            pageId={page.id}
                            index={index}
                            totalFields={page.fields.length}
                            isAnchor={false}
                            columnMoves={columnMoves}
                          />
                        )}
                      />
                    )}
                  </div>
                );
              })}
              {renderSlot(card.end, anchor(card.nextNodeId))}
            </div>
          )}
        </div>

        {/* The respondent's action button, shown for fidelity; the builder never submits */}
        {card.kind !== 'empty' && card.kind !== 'hidden' && (
          <div className="mt-6 flex items-center gap-3" aria-hidden="true">
            <span
              className={cn(
                'inline-flex items-center gap-2 rounded-lg bg-primary px-6 py-3 text-base font-semibold text-primary-foreground shadow-md',
                buttonTokenClass(theme)
              )}
            >
              {isLast ? t('pageNavigator.submit') : t('cardCanvas.ok')}
              {isLast ? <Check className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </span>
            {!stage?.narrow && (
              <span data-df-muted="" className="text-xs text-gray-500 dark:text-gray-300">
                {t('cardCanvas.okHint')}
              </span>
            )}
          </div>
        )}
      </div>

      {/* On the stage the progress bar and arrows sit outside the scrolling side, like the live form */}
      {stage ? stage.chromeHost && createPortal(chrome, stage.chromeHost) : chrome}
    </div>
  );
};

/**
 * The card-mode canvas: the live form's stage (layout, picture, theme, fonts) with the current
 * card on its question side, edited in place. Only `layout.pageMode` separates it from the page
 * canvas, so switching styles never touches the data.
 */
export const CardCanvas: React.FC<CardCanvasProps> = (props) => (
  <div className="relative h-full min-h-0 flex-1 bg-[var(--tf-faint)] dark:bg-background" data-testid="page-card">
    <div className={cn('absolute overflow-hidden', props.narrow ? 'inset-0' : 'inset-4 rounded-xl shadow-lg ring-1 ring-black/10')}>
      <CardStage layout={props.layout} cdnEndpoint={getCdnEndpoint()} narrow={props.narrow || undefined}>
        {/* Keyed by page: a page change unmounts the title editor, whose cleanup saves the draft
            to the page it was opened on (not the newly selected one). */}
        <CardQuestion key={props.page.id} {...props} />
      </CardStage>
    </div>
  </div>
);
