import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import {
  emptyStudioProject,
  getStudioProject,
  validateStudioExplainStep,
  type StudioExplainStep,
} from './document';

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
