/**
 * Widget frame: header (drag handle in edit mode, title, options menu) + body slot.
 * In view mode a question's title is a real button, stretched over the card, that opens the per-question page; inner controls sit above it.
 */
import React, { useEffect, useRef, useState } from 'react';
import { GripVertical, MoreVertical, EyeOff, Presentation } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
} from '@dculus/ui';
import { cn } from '@dculus/utils';
import { useTranslation } from '../../../../hooks/useTranslation';
import {
  SIZE_CLASSES,
  type ChartType,
  type Direction,
  type InsightWidget as WidgetModel,
  type SizeClass,
} from './layoutModel';

export interface WidgetActions {
  onRename: (id: string, title: string) => void;
  onToggleHidden: (id: string) => void;
  onSize: (id: string, size: SizeClass) => void;
  onChartType: (id: string, chartType: ChartType | undefined) => void;
  onNudge: (id: string, dir: Direction, mode: 'move' | 'resize') => void;
}

interface Props {
  widget: WidgetModel;
  title: string;
  icon?: React.ReactNode;
  sizeClass: SizeClass;
  editing: boolean;
  /** Show the drag handle (edit mode on a wide screen). */
  draggable: boolean;
  chartTypes: ChartType[];
  actions: WidgetActions;
  /** Present only in view mode on question widgets. */
  onOpen?: () => void;
  openLabel?: string;
  /** Present only on question widgets: open the presenter on this question. */
  onPresent?: () => void;
  testId?: string;
  dataLabel?: string;
  children: React.ReactNode;
}

const ARROWS: Record<string, Direction> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

export const InsightWidgetFrame: React.FC<Props> = ({
  widget, title, icon, sizeClass, editing, draggable, chartTypes, actions, onOpen, openLabel, onPresent, testId, dataLabel, children,
}) => {
  const { t } = useTranslation('insights');
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (renaming) inputRef.current?.select();
  }, [renaming]);

  const commitRename = () => {
    setRenaming(false);
    // An empty title resets to the default name
    if (draft.trim() !== title) actions.onRename(widget.id, draft.trim());
  };

  const openable = !editing && !!onOpen;
  const helpId = `insight-help-${widget.id}`;

  return (
    <div
      data-testid={testId ?? 'insight-widget'}
      data-widget-id={widget.id}
      data-field-label={dataLabel}
      data-size={sizeClass}
      role="group"
      aria-label={title}
      // Mouse convenience only: keyboard and assistive tech use the real button on the title
      onClick={
        openable
          ? (e) => {
              if ((e.target as HTMLElement).closest('button, a, input, [role="menuitem"]')) return;
              onOpen?.();
            }
          : undefined
      }
      className={cn(
        'relative h-full flex flex-col rounded-xl border border-[var(--tf-border-medium)] bg-card overflow-hidden',
        openable && 'cursor-pointer transition-shadow hover:shadow-md focus-within:ring-2 focus-within:ring-primary/40',
        editing && 'border-dashed border-primary/40',
        widget.hidden && 'border-dashed bg-[var(--tf-faint)]'
      )}
    >
      <div className="flex items-center gap-1.5 px-3 pt-3 pb-2 min-w-0">
        {editing && draggable ? (
          <button
            type="button"
            className="insight-drag-handle -ml-1 flex-shrink-0 cursor-grab rounded p-1 text-muted-foreground hover:bg-[var(--tf-faint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary active:cursor-grabbing"
            aria-label={t('handle.label', { values: { title } })}
            aria-describedby={helpId}
            onKeyDown={(e) => {
              const dir = ARROWS[e.key];
              if (!dir) return;
              e.preventDefault();
              actions.onNudge(widget.id, dir, e.shiftKey ? 'resize' : 'move');
            }}
          >
            <GripVertical className="h-4 w-4" aria-hidden="true" />
            <span id={helpId} className="sr-only">{t('handle.help')}</span>
          </button>
        ) : null}
        {icon ? <span className="flex-shrink-0" aria-hidden="true">{icon}</span> : null}
        {renaming ? (
          <Input
            ref={inputRef}
            value={draft}
            maxLength={80}
            aria-label={t('menu.renameLabel')}
            className="h-7 text-sm"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename();
              if (e.key === 'Escape') {
                setDraft(title);
                setRenaming(false);
              }
            }}
          />
        ) : (
          <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-primary" title={title}>
            {openable ? (
              <button
                type="button"
                aria-label={openLabel}
                onClick={onOpen}
                className="max-w-full truncate rounded-sm text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
              >
                {title}
              </button>
            ) : (
              title
            )}
          </h3>
        )}
        {widget.hidden ? (
          <span className="flex flex-shrink-0 items-center gap-1 rounded-full bg-[var(--tf-faint)] px-2 py-0.5 text-[11px] text-muted-foreground">
            <EyeOff className="h-3 w-3" aria-hidden="true" />{t('widgets.hiddenBadge')}
          </span>
        ) : null}
        {!editing && onPresent ? (
          <Button
            variant="ghost"
            size="sm"
            className="relative z-10 h-7 w-7 flex-shrink-0 p-0"
            aria-label={t('present.widgetActionLabel', { values: { title } })}
            onClick={(e) => { e.stopPropagation(); onPresent(); }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <Presentation className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : null}
        {editing ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 w-7 flex-shrink-0 p-0" aria-label={t('menu.open', { values: { title } })}>
                <MoreVertical className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onSelect={() => { setDraft(title); setRenaming(true); }}>{t('menu.rename')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => actions.onToggleHidden(widget.id)}>
                {widget.hidden ? t('menu.show') : t('menu.hide')}
              </DropdownMenuItem>
              {onPresent ? <DropdownMenuItem onSelect={onPresent}>{t('present.widgetAction')}</DropdownMenuItem> : null}
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{t('menu.size')}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={sizeClass} onValueChange={(v) => actions.onSize(widget.id, v as SizeClass)}>
                {SIZE_CLASSES.map((c) => (
                  <DropdownMenuRadioItem key={c} value={c}>{t(`menu.sizes.${c}`)}</DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              {chartTypes.length > 0 ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>{t('menu.chartType')}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={widget.chartType ?? 'default'}
                    onValueChange={(v) => actions.onChartType(widget.id, v === 'default' ? undefined : (v as ChartType))}
                  >
                    {(['default', ...chartTypes] as const).map((c) => (
                      <DropdownMenuRadioItem key={c} value={c}>{t(`menu.chartTypes.${c}`)}</DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      <div className="flex-1 min-h-0 px-3 pb-3">{children}</div>
    </div>
  );
};
