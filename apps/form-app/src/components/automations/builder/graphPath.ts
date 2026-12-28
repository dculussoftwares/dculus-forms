/**
 * Reads the shape of an automation graph.
 *
 * A condition whose "false" edge goes straight to End is "Only continue if". When that edge leads
 * anywhere else it is a two-way split, which only the canvas can draw. The saved graph has no other
 * marker, so a split that was just added and has an empty "No" path is tracked by the builder store
 * (`openSplitIds`) until its first step makes it one for real.
 */

export interface GraphNode {
  id: string;
  type?: string;
  data?: any;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
}

export interface PathStep<N extends GraphNode, E extends GraphEdge> {
  node: N;
  /** Edge to the next step; where "+" below this step inserts. */
  nextEdge: E | null;
}

export function isSplitCondition(
  nodeId: string,
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  openSplitIds: readonly string[] = []
): boolean {
  if (nodes.find((n) => n.id === nodeId)?.type !== 'condition') return false;
  if (openSplitIds.includes(nodeId)) return true;
  const falseEdge = edges.find((e) => e.source === nodeId && e.sourceHandle === 'false');
  return !!falseEdge && nodes.find((n) => n.id === falseEdge.target)?.type !== 'end';
}

/**
 * Follows the main path from the start, stopping at End, at a split (included), or where the graph
 * stops being a simple chain. `complete` is true when that path is the whole automation.
 */
export function walkMainPath<N extends GraphNode, E extends GraphEdge>(
  nodes: readonly N[],
  edges: readonly E[],
  openSplitIds: readonly string[] = []
): { steps: PathStep<N, E>[]; complete: boolean } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const steps: PathStep<N, E>[] = [];
  const seen = new Set<string>();
  let node = nodes.find((n) => n.type === 'trigger');

  while (node && node.type !== 'end') {
    if (seen.has(node.id)) return { steps, complete: false };
    seen.add(node.id);

    const currentId = node.id;
    const outgoing = edges.filter((e) => e.source === currentId);
    const isCondition = node.type === 'condition';
    if (isCondition && isSplitCondition(currentId, nodes, edges, openSplitIds)) {
      steps.push({ node, nextEdge: null });
      return { steps, complete: false };
    }
    if (!isCondition && outgoing.length > 1) {
      steps.push({ node, nextEdge: null });
      return { steps, complete: false };
    }

    const nextEdge = (isCondition ? outgoing.find((e) => e.sourceHandle === 'true') : outgoing[0]) ?? null;
    steps.push({ node, nextEdge });
    node = nextEdge ? byId.get(nextEdge.target) : undefined;
  }

  return { steps, complete: steps.length === nodes.filter((n) => n.type !== 'end').length };
}

/** A digest has to stay directly after the schedule, so nothing may go on the edge leading to it. */
export const canInsertOnEdge = (edge: GraphEdge, nodes: readonly GraphNode[]): boolean =>
  nodes.find((n) => n.id === edge.target)?.type !== 'digest';
