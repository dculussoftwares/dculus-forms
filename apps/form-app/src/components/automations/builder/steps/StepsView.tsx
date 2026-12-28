import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button } from '@dculus/ui';
import { AlertTriangle, ChevronDown, Plus } from 'lucide-react';
import { useTranslation } from '../../../../hooks/useTranslation';
import { useAutomationBuilderStore } from '../../../../store/useAutomationBuilderStore';
import { definitionForNode, nodeTitle, stepName } from '../../catalog';
import { useStepContext } from '../../catalog/useStepContext';
import { canInsertOnEdge, walkMainPath } from '../graphPath';
import type { AutomationEdge, AutomationNode } from '../layout';
import { StepIcon } from '../StepIcon';
import { StepPicker, useInsertStep } from '../StepPicker';
import { StepSettings } from '../StepSettings';
import { issueText } from '../validation';
import { useUnappliedEdits } from '../UnappliedEdits';

/** The automation as a vertical list. Only for graphs without a split (see useAutomationView). */
export const StepsView: React.FC<{ form?: any }> = ({ form }) => {
  const { t } = useTranslation('automations');
  const nodes = useAutomationBuilderStore((s) => s.nodes);
  const edges = useAutomationBuilderStore((s) => s.edges);
  const triggerType = useAutomationBuilderStore((s) => s.triggerType);
  const isReadOnly = useAutomationBuilderStore((s) => s.isReadOnly);
  const selectedNodeId = useAutomationBuilderStore((s) => s.selectedNodeId);
  const setSelectedNodeId = useAutomationBuilderStore((s) => s.setSelectedNodeId);
  const errorsByNode = useAutomationBuilderStore((s) => s.validationErrorsByNode);
  const ctx = useStepContext();
  const insertStep = useInsertStep();
  const { guard } = useUnappliedEdits();

  const [addingOnEdge, setAddingOnEdge] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const headers = useRef(new Map<string, HTMLButtonElement>());
  const addButtons = useRef(new Map<string, HTMLButtonElement>());
  const focusNext = useRef<string | null>(null);

  const { steps } = useMemo(() => walkMainPath(nodes, edges), [nodes, edges]);

  useEffect(() => {
    if (!selectedNodeId) return;
    headers.current.get(selectedNodeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedNodeId]);

  useEffect(() => {
    const target = focusNext.current && headers.current.get(focusNext.current);
    if (!target) return;
    focusNext.current = null;
    target.focus();
  });

  const closePicker = (edgeId: string) => {
    setAddingOnEdge(null);
    addButtons.current.get(edgeId)?.focus();
  };

  const renderAdd = (edge: AutomationEdge, node: AutomationNode, title: string, isLast: boolean) => {
    if (addingOnEdge === edge.id) {
      return (
        <div
          className="my-2 rounded-xl bg-white p-4 dark:bg-card"
          style={{ border: '1.5px solid var(--tf-dark)' }}
          role="region"
          aria-label={t('builder.addStep.buttonLabelAfter', { values: { step: title } })}
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--tf-dark)' }}>
              {t('builder.addStep.buttonLabel')}
            </h3>
            <Button type="button" variant="ghost" size="sm" onClick={() => closePicker(edge.id)}>
              {t('builder.addStep.cancel')}
            </Button>
          </div>
          <StepPicker
            edge={edge}
            onClose={() => closePicker(edge.id)}
            onPick={(definition) => {
              setAddingOnEdge(null);
              focusNext.current = insertStep(edge.id, definition);
              setAnnouncement(t('builder.addStep.added', { values: { step: stepName(definition, t) } }));
            }}
          />
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center">
        <span aria-hidden="true" className="h-2.5 w-0.5" style={{ backgroundColor: 'var(--tf-light-muted)' }} />
        <button
          type="button"
          ref={(el) => {
            if (el) addButtons.current.set(edge.id, el);
            else addButtons.current.delete(edge.id);
          }}
          aria-label={t('builder.addStep.buttonLabelAfter', { values: { step: title } })}
          data-testid={`automation-add-after-${node.id}`}
          onClick={() =>
            guard(() => {
              setSelectedNodeId(null);
              setAddingOnEdge(edge.id);
            })
          }
          className="flex h-10 w-10 items-center justify-center rounded-full bg-white transition-colors hover:bg-[var(--tf-faint)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-card"
          style={{ border: '1px solid var(--tf-light-muted)', color: 'var(--tf-dark)' }}
        >
          <Plus className="h-4 w-4" />
        </button>
        {!isLast && (
          <span aria-hidden="true" className="h-2.5 w-0.5" style={{ backgroundColor: 'var(--tf-light-muted)' }} />
        )}
      </div>
    );
  };

  return (
    <section
      aria-label={t('builder.view.steps')}
      className="h-full overflow-y-auto px-3 pt-6 pb-28 sm:px-6"
      style={{ backgroundColor: 'var(--tf-faint)' }}
      data-testid="automation-steps"
    >
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <ol className="mx-auto w-full max-w-2xl">
        {steps.map(({ node, nextEdge }, index) => {
          const definition = definitionForNode(node, triggerType);
          const title = nodeTitle(node, definition, t);
          const isOpen = node.id === selectedNodeId;
          const isLast = index === steps.length - 1;
          const needsSetup = definition.needsSetup(node.data ?? {}, ctx);
          // The setup badge already says why an unfinished step can't be published.
          const errors = needsSetup ? [] : (errorsByNode[node.id] ?? []);
          const previousId = steps[index - 1]?.node.id;

          return (
            <li key={node.id}>
              <div
                className="rounded-xl bg-white dark:bg-card"
                style={{
                  border: errors.length
                    ? '1px solid var(--tf-error)'
                    : isOpen
                      ? '1.5px solid var(--tf-dark)'
                      : '1px solid var(--tf-border-strong)',
                }}
                data-testid="automation-step"
                data-step-type={definition.id}
              >
                <h3>
                  <button
                    type="button"
                    ref={(el) => {
                      if (el) headers.current.set(node.id, el);
                      else headers.current.delete(node.id);
                    }}
                    aria-expanded={isOpen}
                    aria-controls={isOpen ? `step-settings-${node.id}` : undefined}
                    id={`step-header-${node.id}`}
                    onClick={() =>
                      guard(() => {
                        setAddingOnEdge(null);
                        setSelectedNodeId(isOpen ? null : node.id);
                      })
                    }
                    className="flex w-full items-center gap-3 rounded-xl p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-4"
                  >
                    <StepIcon definition={definition} size="lg" />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-semibold" style={{ color: 'var(--tf-dark)' }}>
                        {title}
                      </span>
                      <span className="block break-words text-xs font-normal" style={{ color: 'var(--tf-muted)' }}>
                        {definition.summary(node.data ?? {}, ctx)}
                      </span>
                      {needsSetup && (
                        <Badge
                          variant="outline"
                          className="mt-1.5 text-[10px] border-[var(--tf-error-bg-md)]"
                          style={{ backgroundColor: 'var(--tf-error-bg)', color: 'var(--tf-error)' }}
                        >
                          {t('builder.nodes.action.setupRequired')}
                        </Badge>
                      )}
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={`h-4 w-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                      style={{ color: 'var(--tf-muted)' }}
                    />
                  </button>
                </h3>
                {errors.length > 0 && (
                  <ul className="space-y-1 px-4 pb-4 text-xs" style={{ color: 'var(--tf-error)' }}>
                    {errors.map((error, i) => (
                      <li key={`${error.code}-${i}`} className="flex gap-1.5">
                        <AlertTriangle aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />
                        {issueText(error, t)}
                      </li>
                    ))}
                  </ul>
                )}
                {isOpen && (
                  <div
                    id={`step-settings-${node.id}`}
                    role="region"
                    aria-labelledby={`step-header-${node.id}`}
                    className="px-4 pb-4 pt-1 sm:px-5 sm:pb-5"
                    data-testid="automation-step-settings"
                  >
                    <StepSettings
                      key={node.id}
                      node={node}
                      form={form}
                      onClose={() => {
                        focusNext.current = node.id;
                        setSelectedNodeId(null);
                      }}
                      onRemoved={() => {
                        focusNext.current = previousId ?? null;
                        setAnnouncement(t('builder.addStep.removed', { values: { step: title } }));
                      }}
                    />
                  </div>
                )}
              </div>
              {!isReadOnly && nextEdge && canInsertOnEdge(nextEdge, nodes)
                ? renderAdd(nextEdge, node, title, isLast)
                : !isLast && (
                    <span
                      aria-hidden="true"
                      className="mx-auto block h-6 w-0.5"
                      style={{ backgroundColor: 'var(--tf-light-muted)' }}
                    />
                  )}
            </li>
          );
        })}
      </ol>
    </section>
  );
};
