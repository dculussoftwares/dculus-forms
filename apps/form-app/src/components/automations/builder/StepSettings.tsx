import React, { Suspense, useEffect, useRef } from 'react';
import { Button, LoadingSpinner } from '@dculus/ui';
import { Trash2 } from 'lucide-react';
import { useTranslation } from '../../../hooks/useTranslation';
import { useAutomationBuilderStore } from '../../../store/useAutomationBuilderStore';
import { definitionForNode } from '../catalog';
import { isSplitCondition } from './graphPath';
import type { AutomationNode } from './layout';
import { useUnappliedEdits } from './UnappliedEdits';

interface StepSettingsProps {
  node: AutomationNode;
  form?: any;
  onClose: () => void;
  onRemoved?: () => void;
}

const OAUTH_RETURN_HASH = /oauth_token=/;

/** The settings of one step, used inline by Steps and in the side panel by Canvas. Key it by node id. */
export const StepSettings: React.FC<StepSettingsProps> = ({ node, form, onClose, onRemoved }) => {
  const { t } = useTranslation('automations');
  const triggerType = useAutomationBuilderStore((s) => s.triggerType);
  const isReadOnly = useAutomationBuilderStore((s) => s.isReadOnly);
  const removeNode = useAutomationBuilderStore((s) => s.removeNode);
  const isSplit = useAutomationBuilderStore((s) => isSplitCondition(node.id, s.nodes, s.edges, s.openSplitIds));
  const { guard, markEdited, markClean, takePending, editorRef } = useUnappliedEdits();

  const definition = definitionForNode(node, triggerType, isSplit);
  // Only app editors hold edits back; every other one writes straight to the draft.
  const holdsEdits = definition.kind === 'action' && !isReadOnly;

  // Radix controls fire untrusted change events when a value loads in the background, so those only
  // count once the user has touched the editor.
  const interacted = useRef(false);
  const returnedFromConnect = useRef(OAUTH_RETURN_HASH.test(window.location.hash));

  useEffect(() => {
    // A newly connected account is an edit too: it is lost unless applied.
    if (holdsEdits && returnedFromConnect.current) markEdited();
    return markClean;
  }, [holdsEdits, markEdited, markClean]);

  const noteInteraction = () => {
    interacted.current = true;
  };
  const noteChange = (event: React.SyntheticEvent) => {
    if (holdsEdits && (interacted.current || event.nativeEvent.isTrusted)) markEdited();
  };
  // Buttons that change the form without a change event (add a header, disconnect, formatting).
  const noteClick = (event: React.MouseEvent) => {
    const button = (event.target as HTMLElement).closest('button, [role="option"]');
    if (!holdsEdits || !button || button.getAttribute('type') === 'submit') return;
    if (button.hasAttribute('aria-haspopup') || button.hasAttribute('aria-expanded')) return;
    markEdited();
  };

  const canRemove = !isReadOnly && node.type !== 'trigger' && node.type !== 'end';

  return (
    <div>
      <div
        ref={editorRef}
        onPointerDownCapture={noteInteraction}
        onKeyDownCapture={noteInteraction}
        onInputCapture={noteChange}
        onChangeCapture={noteChange}
        onPasteCapture={noteChange}
        onClick={noteClick}
      >
        <Suspense
          fallback={
            <div className="flex justify-center py-8">
              <LoadingSpinner fullScreen={false} />
            </div>
          }
        >
          <definition.Settings
            nodeId={node.id}
            data={node.data ?? {}}
            form={form}
            readOnly={isReadOnly}
            onApplied={() => (takePending() ?? onClose)()}
            onCancel={() => guard(onClose)}
          />
        </Suspense>
      </div>
      {canRemove && (
        <div className="mt-5 pt-4" style={{ borderTop: '1px solid var(--tf-border-light)' }}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5 -ml-2 text-muted-foreground hover:text-destructive"
            data-testid="automation-remove-step"
            onClick={() => {
              markClean();
              removeNode(node.id);
              onRemoved?.();
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t(isSplit ? 'builder.nodes.removeSplit' : 'builder.nodes.removeStep')}
          </Button>
        </div>
      )}
    </div>
  );
};
