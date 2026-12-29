import React, { useRef, useState } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  Position,
  type EdgeProps,
} from '@xyflow/react';
import { Popover, PopoverContent, PopoverTrigger } from '@dculus/ui';
import { Plus } from 'lucide-react';
import { useTranslation } from '../../../../hooks/useTranslation';
import { useAutomationBuilderStore } from '../../../../store/useAutomationBuilderStore';
import { definitionForNode, nodeTitle } from '../../catalog';
import { canInsertOnEdge, isSplitCondition } from '../graphPath';
import { StepPicker, useInsertStep } from '../StepPicker';
import { useUnappliedEdits } from '../UnappliedEdits';

/**
 * Draws a smooth curve through `points` (source, any dagre-computed bend points, target)
 * by chaining getBezierPath calls segment-by-segment — matching the reference workflow
 * builder's curved connector language — so a branch edge that skips a rank (e.g. an empty
 * condition branch wired straight past its sibling's node) still reads as visually
 * consistent with the rest of the graph instead of cutting a single straight diagonal
 * across the skipped rank. Interior points are treated as pass-through stops (exiting
 * "Right", entering "Left"), mirroring the dummy chain node dagre itself inserts there.
 */
function buildCurvedPath(
  points: { x: number; y: number }[],
  sourcePosition: Position,
  targetPosition: Position
): { path: string; labelX: number; labelY: number } {
  const segments: string[] = [];
  let labelX = points[0].x;
  let labelY = points[0].y;
  const midSegmentIndex = Math.floor((points.length - 2) / 2);

  for (let i = 0; i < points.length - 1; i++) {
    const isLast = i === points.length - 2;
    const [segPath, segLabelX, segLabelY] = getBezierPath({
      sourceX: points[i].x,
      sourceY: points[i].y,
      sourcePosition: i === 0 ? sourcePosition : Position.Right,
      targetX: points[i + 1].x,
      targetY: points[i + 1].y,
      targetPosition: isLast ? targetPosition : Position.Left,
    });
    segments.push(segPath);
    if (i === midSegmentIndex) {
      labelX = segLabelX;
      labelY = segLabelY;
    }
  }

  return { path: segments.join(' '), labelX, labelY };
}

export const AddStepEdge: React.FC<EdgeProps> = ({
  id,
  source,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  sourceHandleId,
  markerEnd,
  data,
}) => {
  const { t } = useTranslation('automations');
  const [open, setOpen] = useState(false);
  const picked = useRef(false);
  const isReadOnly = useAutomationBuilderStore((s) => s.isReadOnly);
  const nodes = useAutomationBuilderStore((s) => s.nodes);
  const edges = useAutomationBuilderStore((s) => s.edges);
  const openSplitIds = useAutomationBuilderStore((s) => s.openSplitIds);
  const triggerType = useAutomationBuilderStore((s) => s.triggerType);
  const insertStep = useInsertStep();
  const { guard } = useUnappliedEdits();
  const edge = edges.find((e) => e.id === id);
  const sourceNode = nodes.find((n) => n.id === source);
  const sourceLabel = sourceNode
    ? nodeTitle(
        sourceNode,
        definitionForNode(sourceNode, triggerType, isSplitCondition(source, nodes, edges, openSplitIds)),
        t
      )
    : '';

  const bendPoints = (data?.bendPoints as { x: number; y: number }[] | undefined) ?? [];
  const pathPoints = [{ x: sourceX, y: sourceY }, ...bendPoints, { x: targetX, y: targetY }];
  const { path: edgePath, labelX, labelY } = buildCurvedPath(pathPoints, sourcePosition, targetPosition);

  const branchLabel =
    sourceHandleId === 'true'
      ? t('builder.nodes.condition.trueLabel')
      : sourceHandleId === 'false'
        ? t('builder.nodes.condition.falseLabel')
        : null;
  const branchColor = sourceHandleId === 'true' ? 'var(--tf-green)' : 'var(--tf-error)';

  return (
    <>
      <BaseEdge id={id} path={edgePath} markerEnd={markerEnd} style={{ stroke: 'var(--tf-light-muted)', strokeWidth: 1.5 }} />
      {branchLabel && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(0, -50%) translate(${sourceX + 10}px, ${sourceY}px)`,
              pointerEvents: 'none',
            }}
            className="nodrag nopan"
          >
            <span
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white"
              style={{ color: branchColor, border: `1px solid ${branchColor}` }}
              data-testid={`automation-branch-label-${sourceHandleId}`}
            >
              {branchLabel}
            </span>
          </div>
        </EdgeLabelRenderer>
      )}
      {!isReadOnly && edge && canInsertOnEdge(edge, nodes) && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'all',
            }}
            className="nodrag nopan"
          >
            <Popover open={open} onOpenChange={(next) => (next ? guard(() => setOpen(true)) : setOpen(false))}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  data-testid={`automation-add-after-${source}${sourceHandleId ? `-${sourceHandleId}` : ''}`}
                  aria-label={
                    sourceLabel
                      ? t('builder.addStep.buttonLabelAfter', { values: { step: sourceLabel } })
                      : t('builder.addStep.buttonLabel')
                  }
                  className="h-6 w-6 rounded-full flex items-center justify-center transition-colors bg-[var(--tf-dark)] hover:bg-[var(--tf-darkest)]"
                  style={{ boxShadow: 'var(--shadow-sm)' }}
                >
                  <Plus className="h-3.5 w-3.5" style={{ color: 'white' }} />
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="center"
                // A picked step opens its settings, which take the focus instead of this button.
                onCloseAutoFocus={(event) => {
                  if (picked.current) event.preventDefault();
                  picked.current = false;
                }}
                className="w-80 max-h-[min(28rem,var(--radix-popover-content-available-height))] overflow-y-auto p-3"
              >
                <StepPicker
                  edge={edge}
                  onClose={() => setOpen(false)}
                  onPick={(definition) => {
                    picked.current = true;
                    setOpen(false);
                    insertStep(id, definition);
                  }}
                />
              </PopoverContent>
            </Popover>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};
