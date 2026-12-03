import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import { getStudioProject, type StudioChartBinding } from './document';

export function setStudioChartBinding(graph: Graph, nodeId: string, markerId: string): Graph {
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  const bindings = project.chartBindings ?? [];
  const previous = bindings.find((binding) => binding.nodeId === nodeId);
  if (previous?.action.markerId === markerId) return graph;
  const binding: StudioChartBinding = {
    id: previous?.id ?? crypto.randomUUID(),
    nodeId,
    trigger: 'activate',
    action: { kind: 'goto', markerId },
  };
  return withStudioProject(graph, {
    ...project,
    chartBindings: previous
      ? bindings.map((current) => (current === previous ? binding : current))
      : [...bindings, binding],
  });
}

export function removeStudioChartBinding(graph: Graph, nodeId: string): Graph {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return graph;
  const studio = getStudioProject(graph);
  if (!studio) throw new StorageError(422, 'Open a supported Studio project first.');
  const { chartBindings = [], ...project } = studio;
  const remaining = chartBindings.filter((binding) => binding.nodeId !== nodeId);
  if (remaining.length === chartBindings.length) return graph;
  return withStudioProject(graph, {
    ...project,
    ...(remaining.length ? { chartBindings: remaining } : {}),
  });
}
