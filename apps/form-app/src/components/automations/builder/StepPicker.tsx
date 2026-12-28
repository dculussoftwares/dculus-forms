import React, { useId, useMemo, useState } from 'react';
import { Input } from '@dculus/ui';
import { useTranslation } from '../../../hooks/useTranslation';
import { useAutomationBuilderStore } from '../../../store/useAutomationBuilderStore';
import { groupSteps, searchSteps, stepName, stepsForEdge, type StepDefinition } from '../catalog';
import type { AutomationEdge } from './layout';
import { StepIcon } from './StepIcon';

/** Adds a catalog block on an edge and opens it. Returns the new node's id. */
export function useInsertStep() {
  const insertStepOnEdge = useAutomationBuilderStore((s) => s.insertStepOnEdge);
  return (edgeId: string, definition: StepDefinition): string | null =>
    insertStepOnEdge(edgeId, definition.nodeType, definition.defaultData(), { asSplit: definition.id === 'split' });
}

interface StepPickerProps {
  edge: AutomationEdge;
  onPick: (definition: StepDefinition) => void;
  onClose: () => void;
}

/** Searchable, grouped list of the steps that can go on `edge`. */
export const StepPicker: React.FC<StepPickerProps> = ({ edge, onPick, onClose }) => {
  const { t } = useTranslation('automations');
  const nodes = useAutomationBuilderStore((s) => s.nodes);
  const triggerType = useAutomationBuilderStore((s) => s.triggerType);
  const [query, setQuery] = useState('');
  const id = useId();

  const matches = useMemo(
    () => searchSteps(stepsForEdge(edge, nodes, triggerType), query, t),
    [edge, nodes, triggerType, query, t]
  );
  const groups = groupSteps(matches);

  return (
    <div
      className="space-y-3"
      data-testid="automation-step-picker"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <Input
        autoFocus
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && query.trim() && groups.length > 0) {
            e.preventDefault();
            onPick(groups[0].items[0]);
          }
        }}
        placeholder={t('builder.addStep.searchPlaceholder')}
        aria-label={t('builder.addStep.searchPlaceholder')}
      />
      {groups.map(({ group, items }) => (
        <div key={group} role="group" aria-labelledby={`${id}-${group}`}>
          <p id={`${id}-${group}`} className="mb-1 px-1 text-xs" style={{ color: 'var(--tf-muted)' }}>
            {t(`steps.groups.${group}`)}
          </p>
          {items.map((definition) => (
            <button
              key={definition.id}
              type="button"
              onClick={() => onPick(definition)}
              aria-label={stepName(definition, t)}
              aria-describedby={`${id}-${definition.id}`}
              data-testid={`automation-pick-${definition.id}`}
              className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-[var(--tf-tab-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <StepIcon definition={definition} size="sm" />
              <span className="min-w-0">
                <span className="block text-sm font-medium" style={{ color: 'var(--tf-dark)' }}>
                  {stepName(definition, t)}
                </span>
                <span id={`${id}-${definition.id}`} className="block text-xs" style={{ color: 'var(--tf-muted)' }}>
                  {t(`steps.${definition.i18nKey}.description`)}
                </span>
              </span>
            </button>
          ))}
        </div>
      ))}
      <p role="status" className={groups.length > 0 ? 'sr-only' : 'px-1 text-sm text-muted-foreground'}>
        {groups.length === 0 ? t('builder.addStep.noMatch') : ''}
      </p>
    </div>
  );
};
