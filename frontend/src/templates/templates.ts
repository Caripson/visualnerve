export { templates } from './catalog';
import { base, blankGraph, type Graph } from '../model/types';
import { blankAnalytics } from '../analytics/validation';
import { remapAnalytics } from '../analytics/remap';
import { remapAnalysisReferences } from '../analysis/views';
import { createSimulationGraph } from '../simulation/document';
import { remapSimulationModel } from '../simulation/copy';
import { remapBehaviorLibrary } from '../behaviors/document';
import { createEmptySimulationModel } from '../simulation/starter';
import { DeliveryNetworkExample } from '../simulation/delivery-example';
import { infrastructureExample } from '../simulation/infrastructure/examples';
import { DatacenterCapacityExample } from '../simulation/datacenter-example';
import { createNotationGraph } from '../notation/templates';
import { remapNotationGraph } from '../notation/remap';
import { createIbmFlowchartGraph } from '../flowchart/template';
import { remapGraphCollaboration } from '../collaboration/model/remap';
import { remapBuildSpecification } from '../export/build-specification-draft';
import { remapPresentation } from '../presentation/definition';
import { remapStoryboard } from '../presentation/storyboard';
import { danglingStudioChartReferences, remapStudioGraph } from '../studio/graph-remap';
const files = import.meta.glob<Graph>('./*.json', { eager: true, import: 'default' });
export function instantiate(key: string, name: string, source?: Graph): Graph {
  if (!source && key === 'datacenter-capacity') return new DatacenterCapacityExample().graph(name);
  if (!source) {
    const example = infrastructureExample(key);
    if (example) return example.graph(name);
  }
  if (key === 'time-series-analysis' && !source) {
    const graph = blankGraph(name, 'freeform');
    graph.diagram.analytics = blankAnalytics();
    return graph;
  }
  if (key === 'process-simulator' && !source) return createSimulationGraph(name);
  if (key === 'process-simulator-blank' && !source)
    return createSimulationGraph(name, createEmptySimulationModel());
  if (key === 'delivery-network-simulator' && !source)
    return new DeliveryNetworkExample().graph(name);
  if (key === 'ibm-flowcharting' && !source) return createIbmFlowchartGraph(name);
  if (!source) {
    const notation = createNotationGraph(key, name);
    if (notation) return notation;
  }
  const graph = structuredClone(source ?? files[`./${key}.json`]);
  if (!graph) throw new Error('Unknown template.');
  graph.diagram = { ...graph.diagram, ...base(), name };
  const ids = new Map(
    [...graph.nodes, ...graph.edges, ...graph.owners].map((e) => [e.id, crypto.randomUUID()]),
  );
  const studioIds =
    graph.diagram.settings.studio !== undefined
      ? {
          nodes: new Map(graph.nodes.map(({ id }) => [id, ids.get(id)!])),
          edges: new Map(graph.edges.map(({ id }) => [id, ids.get(id)!])),
        }
      : undefined;
  if (studioIds) {
    const dangling = danglingStudioChartReferences(graph);
    for (const id of dangling?.nodes ?? []) studioIds.nodes.set(id, crypto.randomUUID());
    for (const id of dangling?.edges ?? []) studioIds.edges.set(id, crypto.randomUUID());
  }
  graph.owners = graph.owners.map((o) => ({ ...o, ...base(), id: ids.get(o.id)! }));
  graph.nodes = graph.nodes.map((n) => ({
    ...n,
    ...base(),
    id: ids.get(n.id)!,
    diagramId: graph.diagram.id,
    parentId: n.parentId ? ids.get(n.parentId) : undefined,
    ownerId: n.ownerId ? ids.get(n.ownerId) : undefined,
    ownerIds: n.ownerIds.map((id) => ids.get(id)!),
  }));
  graph.edges = graph.edges.map((e) => ({
    ...e,
    ...base(),
    id: ids.get(e.id)!,
    diagramId: graph.diagram.id,
    sourceNodeId: ids.get(e.sourceNodeId)!,
    targetNodeId: ids.get(e.targetNodeId)!,
  }));
  Object.assign(graph, remapNotationGraph(graph, ids));
  Object.assign(graph, remapBehaviorLibrary(graph, ids));
  Object.assign(graph, remapPresentation(graph, ids));
  Object.assign(graph, remapStoryboard(graph, ids, ids));
  Object.assign(graph, remapAnalysisReferences(graph, ids));
  Object.assign(graph, remapBuildSpecification(graph, ids, ids, new Map()));
  if (studioIds)
    Object.assign(
      graph,
      remapStudioGraph(graph, studioIds.nodes, { clone: true, edgeIds: studioIds.edges }),
    );
  if (graph.simulation) graph.simulation = remapSimulationModel(graph.simulation, ids, ids);
  if (graph.diagram.analytics)
    graph.diagram.analytics = remapAnalytics(graph.diagram.analytics, ids);
  if (graph.diagram.collaboration)
    Object.assign(graph, remapGraphCollaboration(graph, { nodeIds: ids, edgeIds: ids }));
  if (graph.diagram.type === 'mindmap' && graph.nodes[0]) graph.nodes[0].title = name;
  if (graph.diagram.type === 'timeline') {
    const origin = Date.parse(graph.nodes[0].startDate!);
    const today = Date.parse(new Date().toISOString().slice(0, 10));
    graph.nodes = graph.nodes.map((n) => ({
      ...n,
      startDate: new Date(Date.parse(n.startDate!) + today - origin).toISOString().slice(0, 10),
      endDate: new Date(Date.parse(n.endDate!) + today - origin).toISOString().slice(0, 10),
    }));
  }
  return graph;
}
