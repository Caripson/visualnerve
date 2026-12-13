import { getBehaviorLibrary } from '../behaviors/document';
import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import { studioBehaviorTargetsExploreControl, studioScopedPrograms } from './behavior-references';
import {
  emptyStudioProject,
  getStudioProject,
  StudioDocumentError,
  validateStudioExploreControl,
  type StudioExploreControl,
} from './document';

export { validateStudioExploreValue } from './document';

export type StudioExploreControlEdit =
  | { kind: 'save'; control: StudioExploreControl; original?: StudioExploreControl }
  | { kind: 'remove'; control: StudioExploreControl };

export function selectStudioExploreControls(
  controls: ReadonlyMap<string, StudioExploreControl>,
  ids: readonly string[],
): StudioExploreControl[] {
  const selected: StudioExploreControl[] = [];
  for (const id of ids) {
    const control = controls.get(id);
    if (control) selected.push(control);
  }
  return selected;
}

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

export function getStudioExploreControlRemovalIssue(
  graph: Graph,
  controlId: string,
  project = getStudioProject(graph),
): StudioDocumentError | undefined {
  if (!project?.exploreControls) return;
  const controlIndex = project.exploreControls.findIndex(({ id }) => id === controlId);
  if (controlIndex < 0) return;
  const references = new Set(
    (project.explainSteps ?? [])
      .filter(({ exploreControlIds }) => exploreControlIds?.includes(controlId))
      .map(({ title }) => `Explain step “${title}”`),
  );
  const { definitions } = getBehaviorLibrary(graph);
  for (const [scope, attachments] of [
    ['sprite', project.behaviorInstances],
    ['frame', project.frameBehaviors],
  ] as const) {
    if (!attachments?.length) continue;
    const programs = studioScopedPrograms(attachments, definitions, scope);
    for (const { definitionId, parameters } of attachments) {
      const program = programs.get(definitionId);
      if (program && studioBehaviorTargetsExploreControl(program, parameters, controlId)) {
        const definition = definitions.find(({ id }) => id === definitionId)!;
        references.add(`Behavior “${definition.name}”`);
      }
    }
  }
  if (references.size)
    return new StudioDocumentError(
      422,
      'STUDIO_EXPLORE_CONTROL_IN_USE',
      `diagram.settings.studio.exploreControls.${controlIndex}`,
      `Explore control “${project.exploreControls[controlIndex].label}” is used by ${[...references].join(', ')}. Retarget or remove those references first.`,
    );
}

export function removeStudioExploreControl(graph: Graph, controlId: string): Graph {
  const project = exploreProject(graph);
  const { exploreControls = [], ...otherContent } = project;
  if (!exploreControls.some(({ id }) => id === controlId)) return graph;
  const issue = getStudioExploreControlRemovalIssue(graph, controlId, project);
  if (issue) throw issue;

  const remaining = exploreControls.filter(({ id }) => id !== controlId);
  return withStudioProject(graph, {
    ...otherContent,
    ...(remaining.length ? { exploreControls: remaining } : {}),
  });
}

export function applyReviewedStudioExploreControl(
  graph: Graph,
  edit: StudioExploreControlEdit,
): Graph {
  const saved = exploreProject(graph).exploreControls?.find(({ id }) => id === edit.control.id);
  const revision = stableJson(saved);
  if (edit.kind === 'remove') {
    if (!saved) return graph;
    if (revision !== stableJson(edit.control))
      throw new StorageError(
        409,
        'The saved Explore control changed. Review it again before removing it.',
      );
    return removeStudioExploreControl(graph, saved.id);
  }
  if (revision === stableJson(edit.control)) return graph;
  if (revision !== stableJson(edit.original))
    throw new StorageError(
      409,
      'The saved Explore control changed. Cancel these edits to load it.',
    );
  return upsertStudioExploreControl(graph, edit.control);
}
