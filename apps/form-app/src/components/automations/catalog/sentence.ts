import { isSplitCondition, walkMainPath, type GraphEdge, type GraphNode } from '../builder/graphPath';
import { definitionForNode, type StepContext } from './index';

/**
 * One plain sentence for a whole automation, e.g. "When someone submits, if Attendance equals
 * In person, add a row to Google Sheets". A split ends the sentence: its two paths need the canvas.
 */
export function describeAutomation(
  graph: { nodes?: GraphNode[]; edges?: GraphEdge[] } | null | undefined,
  triggerType: string,
  ctx: StepContext
): string {
  const nodes = graph?.nodes ?? [];
  const edges = graph?.edges ?? [];
  const { steps } = walkMainPath(nodes, edges);
  const start = definitionForNode({ id: '', type: 'trigger' }, triggerType).sentence({}, ctx) ?? '';

  const parts: string[] = [];
  // A check with nothing after it has no effect, so it is left out.
  let meaningful = 0;
  let followsWork = false;
  for (const { node } of steps) {
    if (node.type === 'trigger') continue;
    const isCondition = node.type === 'condition';
    const isSplit = isSplitCondition(node.id, nodes, edges);
    const definition = definitionForNode(node, triggerType, isSplit);
    const part = definition.sentence(node.data ?? {}, ctx);
    if (!part) continue;
    parts.push(followsWork && !isCondition ? ctx.t('sentence.then', { values: { step: part } }) : part);
    followsWork = !isCondition;
    if (!isCondition || isSplit) meaningful = parts.length;
  }
  parts.length = meaningful;

  return [start, ...(parts.length > 0 ? parts : [ctx.t('sentence.nothing')])].join(', ');
}
