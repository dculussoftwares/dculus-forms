import React, { useEffect, useMemo, useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { useDndContext, useDroppable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { FormPage, buildPageTree, pageHasGrid, type PageNode } from '@dculus/types';
import { Button, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@dculus/ui';
import { cn } from '@dculus/utils';
import { GripVertical, Copy, Trash2, ChevronDown } from 'lucide-react';
import { useFormPermissions } from '../../../hooks/useFormPermissions';
import { useTranslation } from '../../../hooks/useTranslation';
import { useReadableRecallText } from '../../../hooks/useReadableRecallText';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { ConfirmationDialog } from '../ConfirmationDialog';
import { getPageDeleteImpact, pageDeleteMessage } from '../../../lib/pageDeleteImpact';
import { RailFieldChip } from './RailFieldChip';
import { RecallInput } from '../recall/RecallInput';

interface RailPageGroupProps {
  page: FormPage;
  index: number;
  startNumber: number;
  isSelected: boolean;
  isConnected: boolean;
}

/**
 * A `field-insert` drop zone between chips (or at the start/end of an empty page),
 * reusing the exact { type: 'field-insert', pageId, insertIndex } shape that
 * PageBuilderTab.handleDragEnd already knows how to interpret for reorder and
 * cross-page moves — see the insert-slot math documented there. On grid pages the
 * zones sit between top-level nodes and also carry `beforeNodeId` (§8.4, §8.8).
 */
const RailFieldInsertZone: React.FC<{
  pageId: string;
  insertIndex: number;
  beforeNodeId?: string | null;
}> = ({ pageId, insertIndex, beforeNodeId }) => {
  const permissions = useFormPermissions();
  const { setNodeRef, isOver } = useDroppable({
    id: `rail-drop-${pageId}-${insertIndex}`,
    data: {
      type: 'field-insert',
      pageId,
      insertIndex,
      ...(beforeNodeId !== undefined && { beforeNodeId }),
    },
    disabled: !permissions.canEditFields(),
  });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'mx-1 rounded transition-all',
        isOver ? 'h-2 bg-[var(--tf-dark)]/20' : 'h-1'
      )}
    />
  );
};

const nodeId = (node: PageNode): string => (node.kind === 'field' ? node.field.id : node.grid.id);

/**
 * Chips for a page holding a grid (§8.8): each grid is a collapsible parent chip with its questions
 * indented under it, and question numbers skip the grid itself. Insert zones sit between top-level nodes.
 */
const RailTreeFields: React.FC<{
  page: FormPage;
  startNumber: number;
  selectedFieldId: string | null;
}> = ({ page, startNumber, selectedFieldId }) => {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const nodes = useMemo(() => buildPageTree(page.fields), [page.fields]);
  const indexById = useMemo(() => new Map(page.fields.map((f, i) => [f.id, i])), [page.fields]);

  const toggle = (gridId: string) =>
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (!next.delete(gridId)) next.add(gridId);
      return next;
    });

  let number = startNumber;
  let visualIndex = 0;
  const chip = (field: FormPage['fields'][number], extra: Partial<React.ComponentProps<typeof RailFieldChip>>) => (
    <RailFieldChip
      key={field.id}
      field={field}
      index={indexById.get(field.id) ?? 0}
      pageId={page.id}
      isSelected={selectedFieldId === field.id}
      {...extra}
    />
  );

  const items: React.ReactNode[] = [
    <RailFieldInsertZone key="start" pageId={page.id} insertIndex={0} beforeNodeId={nodes[0] ? nodeId(nodes[0]) : null} />,
  ];
  nodes.forEach((node, n) => {
    if (node.kind === 'field') {
      items.push(chip(node.field, { number: number++ }));
      visualIndex += 1;
    } else {
      const children = node.columns.flatMap((column) => column.fields);
      // A selected question never hides inside a collapsed grid
      const expanded =
        !collapsed.has(node.grid.id) || children.some((child) => child.id === selectedFieldId);
      items.push(chip(node.grid, { collapse: { expanded, onToggle: () => toggle(node.grid.id) } }));
      if (expanded) {
        children.forEach((child) => items.push(chip(child, { number: number++, nested: true })));
      } else {
        number += children.length;
      }
      visualIndex += 1 + children.length;
    }
    const next = nodes[n + 1];
    items.push(
      <RailFieldInsertZone
        key={`after-${nodeId(node)}`}
        pageId={page.id}
        insertIndex={visualIndex}
        beforeNodeId={next ? nodeId(next) : null}
      />
    );
  });

  return <>{items}</>;
};

export const RailPageGroup: React.FC<RailPageGroupProps> = ({
  page,
  index,
  startNumber,
  isSelected,
  isConnected,
}) => {
  const { t } = useTranslation('journeyRail');
  const { t: tPage } = useTranslation('draggablePageItem');
  const permissions = useFormPermissions();
  const setSelection = useFormBuilderStore((state) => state.setSelection);
  const removePage = useFormBuilderStore((state) => state.removePage);
  const duplicatePage = useFormBuilderStore((state) => state.duplicatePage);
  const updatePageTitle = useFormBuilderStore((state) => state.updatePageTitle);
  const selectedFieldId = useFormBuilderStore((state) => state.selectedFieldId);
  const conditions = useFormBuilderStore((state) => state.conditions);
  const pageCount = useFormBuilderStore((state) => state.pages.length);
  const isLastPage = pageCount <= 1;
  const deleteImpact = useMemo(() => getPageDeleteImpact(page, conditions), [page, conditions]);

  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editedTitle, setEditedTitle] = useState(page.title);
  const readableTitle = useReadableRecallText(page.title);

  useEffect(() => {
    setEditedTitle(page.title);
  }, [page.title]);

  const canEditTitle = permissions.canEditFields() && isConnected;

  const handleSaveTitle = () => {
    const trimmed = editedTitle.trim();
    if (!trimmed) {
      setEditedTitle(page.title);
      setIsEditingTitle(false);
      return;
    }
    if (trimmed !== page.title) {
      updatePageTitle(page.id, trimmed);
    }
    setIsEditingTitle(false);
  };

  const handleCancelEdit = () => {
    setEditedTitle(page.title);
    setIsEditingTitle(false);
  };

  const {
    attributes,
    listeners,
    setNodeRef: setSortableRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: page.id,
    data: { type: 'page-item', page },
    disabled: !permissions.canReorderPages(),
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  // Collapse every page's field list while reordering pages so the rows stay small
  const { active } = useDndContext();
  const isReorderingPages = active?.data.current?.type === 'page-item';

  return (
    <div
      ref={setSortableRef}
      style={style}
      data-testid={`rail-page-${index}`}
      data-page-id={page.id}
      aria-selected={isSelected}
      className={cn(
        'group min-w-0 overflow-hidden rounded-xl border bg-white dark:bg-card transition-all',
        isDragging && 'opacity-50 z-10',
        isSelected
          ? 'border-[var(--tf-border-strong)] shadow-sm'
          : 'border-[var(--tf-border-medium)] hover:border-[var(--tf-border-strong)]'
      )}
    >
      {/*
        The whole row selects the page on click — matching DraggablePageItem's
        Card-is-the-select-target convention. Only the title text itself carves
        out a narrower rename-click zone (via stopPropagation): a <button> wrapping
        just the title would have the title filling its entire clickable area,
        leaving editors no way to click-to-select without also stopping propagation
        for rename.
      */}
      <div
        role="button"
        tabIndex={0}
        data-testid={`rail-page-header-${index}`}
        onClick={() => setSelection({ kind: 'page', pageId: page.id })}
        onKeyDown={(e) => {
          // Keys typed in the rename input bubble here; don't swallow them (e.g. Space)
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setSelection({ kind: 'page', pageId: page.id });
          }
        }}
        className={cn(
          'flex min-w-0 items-center gap-1.5 rounded-t-xl px-2 py-1.5 cursor-pointer',
          isSelected && 'bg-[var(--tf-faint)]'
        )}
      >
        {permissions.canReorderPages() ? (
          <div
            {...attributes}
            {...listeners}
            data-testid={`rail-page-drag-handle-${index}`}
            aria-label={t('actions.reorderPage')}
            className="shrink-0 cursor-grab text-[var(--tf-light-muted)] hover:text-[var(--tf-dark)] active:cursor-grabbing"
            onClick={(e) => e.stopPropagation()}
          >
            <GripVertical className="h-3.5 w-3.5" />
          </div>
        ) : (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--tf-light-muted)]" />
        )}

        <div className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
          {isEditingTitle ? (
            // A page title can quote earlier answers; the editor shows them as pills, never raw ids
            <div className="min-w-0 flex-1" onClick={(e) => e.stopPropagation()}>
              <RecallInput
                location={{ kind: 'page', pageId: page.id }}
                value={editedTitle}
                onChange={setEditedTitle}
                onBlur={handleSaveTitle}
                onEnter={handleSaveTitle}
                onEscape={handleCancelEdit}
                autoFocus
                compactInsert
                className="select-text text-xs font-semibold"
                data-testid={`rail-page-title-input-${index}`}
              />
            </div>
          ) : (
            <TooltipProvider delayDuration={300}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    onClick={(e) => {
                      if (canEditTitle) {
                        e.stopPropagation();
                        setIsEditingTitle(true);
                      }
                    }}
                    className={cn(
                      'truncate text-xs font-semibold text-[var(--tf-dark)]',
                      canEditTitle && 'cursor-text hover:underline'
                    )}
                    data-testid={`rail-page-title-${index}`}
                  >
                    {readableTitle || t('untitledPage')}
                  </span>
                </TooltipTrigger>
                <TooltipContent side="right" className="max-w-xs break-words text-xs">
                  {readableTitle || t('untitledPage')}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
        </div>

        {!permissions.isReadOnly && (
          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 hover:opacity-100">
            {permissions.canAddPages() && (
              <Button
                variant="ghost"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  duplicatePage(page.id);
                }}
                disabled={!isConnected}
                title={t('actions.duplicatePage')}
                className="h-5 w-5 p-0 text-[var(--tf-muted)] hover:text-[var(--tf-dark)]"
              >
                <Copy className="h-3 w-3" />
              </Button>
            )}
            {permissions.canDeletePages() && (
              <Button
                variant="ghost"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowDeleteDialog(true);
                }}
                disabled={!isConnected || isLastPage}
                title={isLastPage ? tPage('deleteDialog.lastPage') : t('actions.deletePage')}
                className="h-5 w-5 p-0 text-[var(--tf-muted)] hover:text-destructive"
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            )}
          </div>
        )}
      </div>

      {!isReorderingPages && (
      <div className="flex min-w-0 flex-col gap-0 px-1 pb-1.5">
        {pageHasGrid(page.fields) ? (
          <RailTreeFields page={page} startNumber={startNumber} selectedFieldId={selectedFieldId} />
        ) : (
          <>
            <RailFieldInsertZone pageId={page.id} insertIndex={0} />
            {page.fields.map((field, fieldIndex) => (
              <React.Fragment key={field.id}>
                <RailFieldChip
                  field={field}
                  index={fieldIndex}
                  pageId={page.id}
                  number={startNumber + fieldIndex}
                  isSelected={selectedFieldId === field.id}
                />
                <RailFieldInsertZone pageId={page.id} insertIndex={fieldIndex + 1} />
              </React.Fragment>
            ))}
          </>
        )}
        {page.fields.length === 0 && (
          <button
            type="button"
            data-testid={`rail-page-empty-${index}`}
            onClick={() => setSelection({ kind: 'page', pageId: page.id })}
            className="w-full cursor-pointer rounded px-2 py-1 text-left text-[11px] text-[var(--tf-light-muted)] hover:bg-[var(--tf-faint)] hover:text-[var(--tf-dark)]"
          >
            {t('emptyPage')}
          </button>
        )}
      </div>
      )}

      <ConfirmationDialog
        isOpen={showDeleteDialog}
        title={tPage('deleteDialog.title')}
        message={pageDeleteMessage(tPage, readableTitle, deleteImpact)}
        confirmLabel={tPage('deleteDialog.confirmLabel')}
        cancelLabel={tPage('deleteDialog.cancelLabel')}
        variant="destructive"
        onConfirm={() => {
          removePage(page.id);
          setShowDeleteDialog(false);
        }}
        onCancel={() => setShowDeleteDialog(false)}
      />
    </div>
  );
};

export default RailPageGroup;
