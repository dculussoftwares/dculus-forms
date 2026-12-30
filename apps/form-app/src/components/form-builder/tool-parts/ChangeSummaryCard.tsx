import React, { useMemo } from 'react';
import { ArrowRight, Pencil, Plus, Trash2, Undo2 } from 'lucide-react';
import { cn } from '@dculus/utils';
import { resolveLabelForDisplay } from '@dculus/types';
import { useTranslation } from '../../../hooks/useTranslation';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { isToolFailed, isToolPart, type FormEditAgentUIMessage } from '../../../lib/aiAgentTypes';
import { summarizeOps, type ChangeRow, type ChangeTarget } from '../../../lib/aiOpSummary';

const ICONS = { add: Plus, edit: Pencil, remove: Trash2 };
const COLORS: Record<ChangeRow['kind'], string> = {
  add: 'text-green-600 dark:text-green-400',
  edit: 'text-blue-600 dark:text-blue-400',
  remove: 'text-red-600 dark:text-red-400',
};

interface Props {
  message: FormEditAgentUIMessage;
  /** Undoes this turn's form edits; absent when they can no longer be undone here. */
  onUndo?: () => void;
  undone: boolean;
  onShow: (target: ChangeTarget) => void;
}

/** What this turn changed in the form. Each row opens the place it changed. */
const ChangeSummaryCard: React.FC<Props> = ({ message, onUndo, undone, onShow }) => {
  const { t } = useTranslation('aiEditDrawer');
  const pages = useFormBuilderStore((state) => state.pages);
  const rows = useMemo(() => {
    const ops = message.parts
      .filter(isToolPart)
      .filter((part) => part.state === 'output-available' && !isToolFailed(part))
      .map((part) => part.output);
    return summarizeOps(ops, t, (label) => resolveLabelForDisplay(label, { pages }));
  }, [message.parts, pages, t]);

  if (rows.length === 0) return null;

  return (
    <div className="rounded-xl border border-border bg-card p-1.5 text-xs shadow-sm" data-testid="ai-change-summary">
      <ul className={cn(undone && 'opacity-50')}>
        {rows.map((row, index) => {
          const Icon = ICONS[row.kind];
          const { target } = row;
          return (
            <li key={index}>
              <button
                type="button"
                disabled={!target || undone}
                onClick={() => target && onShow(target)}
                className="group flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-foreground transition-colors enabled:hover:bg-accent"
              >
                <Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', COLORS[row.kind])} />
                <span className="min-w-0 flex-1 break-words">{row.label}</span>
                {target && !undone && <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />}
              </button>
            </li>
          );
        })}
      </ul>
      {undone ? (
        <p className="px-2 py-1 font-medium text-muted-foreground" role="status">{t('changeSummary.undone')}</p>
      ) : onUndo && (
        <button
          type="button"
          onClick={onUndo}
          data-testid="ai-undo"
          className="mt-0.5 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Undo2 className="h-3.5 w-3.5" />
          {t('changeSummary.undoThis')}
        </button>
      )}
    </div>
  );
};

export default ChangeSummaryCard;
