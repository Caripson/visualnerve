import { newEdge, newNode, type Graph, type GraphEdge, type GraphNode } from '../model/types';
import { defaultNotationConnection } from '../notation/connections';
import { notationConnectionPorts } from '../notation/ports';

export function createEditorNode(graph: Graph, fields?: Partial<GraphNode>): GraphNode {
  return newNode(graph.diagram.id, {
    x: (graph.nodes.length % 5) * 250,
    y: Math.floor(graph.nodes.length / 5) * 140,
    nodeType: ['flowchart', 'process', 'responsibility'].includes(graph.diagram.type)
      ? 'process'
      : 'generic',
    ...(graph.diagram.type === 'mindmap' ? { title: 'Central idea', width: 220, height: 112 } : {}),
    ...fields,
  });
}

export function createEditorConnection(
  graph: Graph,
  source: string,
  target: string,
  sourceHandle?: string | null,
  targetHandle?: string | null,
): GraphEdge {
  return newEdge(
    graph.diagram.id,
    source,
    target,
    notationConnectionPorts(
      { ...defaultNotationConnection(graph, source, target), metadata: {} },
      sourceHandle,
      targetHandle,
    ),
  );
}

export function hasEditorConnection(graph: Graph, edge: GraphEdge): boolean {
  return graph.edges.some(
    (previous) =>
      previous.sourceNodeId === edge.sourceNodeId &&
      previous.targetNodeId === edge.targetNodeId &&
      previous.edgeType === edge.edgeType &&
      previous.direction === edge.direction &&
      (previous.metadata.sourceHandle ?? 'out') === (edge.metadata.sourceHandle ?? 'out') &&
      (previous.metadata.targetHandle ?? 'in') === (edge.metadata.targetHandle ?? 'in'),
  );
}
