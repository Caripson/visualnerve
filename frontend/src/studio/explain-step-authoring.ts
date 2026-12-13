import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import {
  emptyStudioProject,
  getStudioProject,
  validateStudioExplainStep,
  type StudioExplainStep,
} from './document';

export type StudioExplainEdit =
  | { kind: 'save'; step: StudioExplainStep; original?: StudioExplainStep }
  | { kind: 'move'; stepId: string; neighborId: string; direction: -1 | 1 }
  | { kind: 'remove'; step: StudioExplainStep };

function explainProject(graph: Graph) {
  const project = Object.hasOwn(graph.diagram.settings, 'studio')
    ? getStudioProject(graph)
    : emptyStudioProject();
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  return project;
}

export function getStudioExplainStepMissingReferences(graph: Graph, step: StudioExplainStep) {
  const nodeIds = new Set(graph.nodes.map(({ id }) => id));
  const edgeIds = new Set(graph.edges.map(({ id }) => id));
  return {
    nodeIds: step.nodeIds.filter((id) => !nodeIds.has(id)),
    edgeIds: step.edgeIds.filter((id) => !edgeIds.has(id)),
  };
}

export function upsertStudioExplainStep(graph: Graph, step: StudioExplainStep): Graph {
  validateStudioExplainStep(step, 'diagram.settings.studio.explainSteps');
  const project = explainProject(graph);
  const steps = project.explainSteps ?? [];
  const index = steps.findIndex(({ id }) => id === step.id);
  if (index >= 0 && JSON.stringify(steps[index]) === JSON.stringify(step)) return graph;
  const explainSteps = [...steps];
  explainSteps[index < 0 ? steps.length : index] = structuredClone(step);
  return withStudioProject(graph, { ...project, explainSteps });
}

export function moveStudioExplainStep(graph: Graph, stepId: string, index: number): Graph {
  const project = explainProject(graph);
  const explainSteps = [...(project.explainSteps ?? [])];
  const from = explainSteps.findIndex(({ id }) => id === stepId);
  if (from < 0) throw new StorageError(422, 'Choose an Explain step in this project.');
  if (!Number.isInteger(index) || index < 0 || index >= explainSteps.length)
    throw new StorageError(422, 'Choose a position within the Explain sequence.');
  if (from === index) return graph;
  const [step] = explainSteps.splice(from, 1);
  explainSteps.splice(index, 0, step);
  return withStudioProject(graph, { ...project, explainSteps });
}

export function removeStudioExplainStep(graph: Graph, stepId: string): Graph {
  const { explainSteps = [], ...project } = explainProject(graph);
  const remaining = explainSteps.filter(({ id }) => id !== stepId);
  if (remaining.length === explainSteps.length) return graph;
  return withStudioProject(graph, {
    ...project,
    ...(remaining.length ? { explainSteps: remaining } : {}),
  });
}

export function applyReviewedStudioExplainEdit(graph: Graph, edit: StudioExplainEdit): Graph {
  const steps = explainProject(graph).explainSteps ?? [];
  if (edit.kind === 'move') {
    const from = steps.findIndex(({ id }) => id === edit.stepId);
    if (from >= 0 && steps[from - edit.direction]?.id === edit.neighborId) return graph;
    const to = from + edit.direction;
    if (from < 0 || steps[to]?.id !== edit.neighborId)
      throw new StorageError(
        409,
        'The Explain step order changed. Discard this move and choose it again.',
      );
    return moveStudioExplainStep(graph, edit.stepId, to);
  }
  const saved = steps.find(({ id }) => id === edit.step.id);
  const revision = stableJson(saved);
  if (edit.kind === 'remove') {
    if (!saved) return graph;
    if (revision !== stableJson(edit.step))
      throw new StorageError(
        409,
        'The saved Explain step changed. Review it again before removing it.',
      );
    return removeStudioExplainStep(graph, saved.id);
  }
  if (revision === stableJson(edit.step)) return graph;
  if (revision !== stableJson(edit.original))
    throw new StorageError(409, 'The saved Explain step changed. Reload it before editing again.');
  return upsertStudioExplainStep(graph, edit.step);
}
