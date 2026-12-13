import type { GraphEdge } from '../../model/types';

type ChartFocus = { nodeIds: readonly string[]; edgeIds: readonly string[] };

export function studioPlayerChartHighlights(
  edges: ReadonlyMap<string, GraphEdge>,
  focus?: ChartFocus,
) {
  const nodeIds = new Set(focus?.nodeIds);
  const edgeIds = new Set(focus?.edgeIds);
  for (const id of edgeIds) {
    const edge = edges.get(id);
    if (!edge) continue;
    nodeIds.add(edge.sourceNodeId);
    nodeIds.add(edge.targetNodeId);
  }
  return { nodeIds, edgeIds };
}
