import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import {
  getStudioProject,
  type StudioChartBinding,
  type StudioMarker,
  type StudioProjectV1,
} from './document';

export interface StudioChartInteractionEdit {
  original?: StudioChartBinding;
  marker?: StudioMarker;
}

export function studioChartInteractionConflict(
  project: StudioProjectV1 | undefined,
  nodeId: string,
  { original, marker }: StudioChartInteractionEdit,
) {
  const saved = project?.chartBindings?.find((binding) => binding.nodeId === nodeId);
  if (saved?.action.markerId === marker?.id) return;
  if (stableJson(saved) !== stableJson(original))
    return 'This Chart click action changed. Discard the pending edit and choose a marker again.';
  if (
    marker &&
    stableJson(project?.markers?.find(({ id }) => id === marker.id)) !== stableJson(marker)
  )
    return 'The Score marker changed. Discard the pending edit and review the marker again.';
}

export function applyReviewedStudioChartInteraction(
  graph: Graph,
  nodeId: string,
  edit: StudioChartInteractionEdit,
): Graph {
  const project = getStudioProject(graph);
  if (!project || !graph.nodes.some(({ id }) => id === nodeId))
    throw new StorageError(409, 'Choose a saved Chart node in this diagram.');
  const conflict = studioChartInteractionConflict(project, nodeId, edit);
  if (conflict) throw new StorageError(409, conflict);
  return edit.marker
    ? setStudioChartBinding(graph, nodeId, edit.marker.id)
    : removeStudioChartBinding(graph, nodeId);
}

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
