import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import {
  emptyStudioProject,
  getStudioProject,
  StudioDocumentError,
  validateStudioExploreControl,
  type StudioExploreControl,
} from './document';

export { validateStudioExploreValue } from './document';

export function formatStudioExploreValue(control: StudioExploreControl, value: boolean | number) {
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  const numeric = control.unit ? `${value} ${control.unit}` : String(value);
  const choice =
    control.input.kind === 'choice' && control.input.options.find((item) => item.value === value);
  return choice ? `${choice.label} (${numeric})` : numeric;
}

function exploreProject(graph: Graph) {
  const project = Object.hasOwn(graph.diagram.settings, 'studio')
    ? getStudioProject(graph)
    : emptyStudioProject();
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  return project;
}

export function getStudioExploreTargetIssue(
  graph: Graph,
  control: StudioExploreControl,
): string | undefined {
  const model = graph.simulation;
  const { target, label } = control;
  if (target.kind === 'edge-enabled') {
    if (!model?.edges.some(({ id }) => id === target.edgeId))
      return `Explore control “${label}” needs a simulation connection. Retarget or remove the control.`;
    return;
  }
  const node = model?.nodes.find(({ id }) => id === target.nodeId);
  const type = target.kind === 'source-rate' ? 'source' : 'work';
  if (node?.type !== type)
    return `Explore control “${label}” needs a simulation ${type === 'source' ? 'Source' : 'Work card'}. Retarget or remove the control.`;
}

export function upsertStudioExploreControl(graph: Graph, control: StudioExploreControl): Graph {
  const path = 'diagram.settings.studio.exploreControls';
  validateStudioExploreControl(control, path);
  const project = exploreProject(graph);
  const issue = getStudioExploreTargetIssue(graph, control);
  if (issue)
    throw new StudioDocumentError(
      422,
      'STUDIO_EXPLORE_TARGET_UNAVAILABLE',
      `${path}.target`,
      issue,
    );
  const controls = project.exploreControls ?? [];
  const index = controls.findIndex(({ id }) => id === control.id);
  if (index >= 0 && JSON.stringify(controls[index]) === JSON.stringify(control)) return graph;
  const exploreControls = [...controls];
  exploreControls[index < 0 ? controls.length : index] = structuredClone(control);
  return withStudioProject(graph, { ...project, exploreControls });
}

export function removeStudioExploreControl(graph: Graph, controlId: string): Graph {
  const { exploreControls = [], ...project } = exploreProject(graph);
  const remaining = exploreControls.filter(({ id }) => id !== controlId);
  if (remaining.length === exploreControls.length) return graph;
  return withStudioProject(graph, {
    ...project,
    ...(remaining.length ? { exploreControls: remaining } : {}),
  });
}
