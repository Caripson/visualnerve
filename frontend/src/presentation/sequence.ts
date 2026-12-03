import type { Graph } from '../model/types';
import { getStudioProject, type StudioExplainStep } from '../studio/document';
import { getPresentation } from './definition';
import { getStoryboard, type PresentationSource, type StoryboardView } from './storyboard';
export interface PresentationStep {
  id: string;
  name: string;
  nodeIds: string[];
  edgeIds: string[];
  narration: string;
  seconds: number;
  transitionMs: number;
  view?: StoryboardView;
  explain?: StudioExplainStep;
  missingObjectCount?: number;
}

export function explainSteps(graph: Graph): readonly StudioExplainStep[] {
  const studio = graph.diagram.settings.studio;
  if (!studio || typeof studio !== 'object' || !Object.hasOwn(studio, 'explainSteps')) return [];
  return getStudioProject(graph)?.explainSteps ?? [];
}

export function presentationSteps(graph: Graph, source: PresentationSource): PresentationStep[] {
  if (source === 'storyboard') return getStoryboard(graph).scenes;
  if (source === 'explain') {
    const nodes = new Set(graph.nodes.map(({ id }) => id));
    const edges = new Set(graph.edges.map(({ id }) => id));
    const { transitionMs } = getPresentation(graph);
    return explainSteps(graph).map((step) => {
      const nodeIds = step.nodeIds.filter((id) => nodes.has(id));
      const edgeIds = step.edgeIds.filter((id) => edges.has(id));
      return {
        id: step.id,
        name: step.title,
        nodeIds,
        edgeIds,
        narration: '',
        seconds: 0,
        transitionMs,
        view: step.view,
        explain: step,
        missingObjectCount:
          step.nodeIds.length + step.edgeIds.length - nodeIds.length - edgeIds.length,
      };
    });
  }
  const definition = getPresentation(graph),
    byId = new Map(graph.nodes.map((node) => [node.id, node]));
  return definition.nodeIds.map((id) => {
    const node = byId.get(id);
    return {
      id,
      name: node?.title ?? 'Missing node',
      nodeIds: [id],
      edgeIds: [],
      narration: node?.description ?? '',
      seconds: definition.secondsPerNode,
      transitionMs: definition.transitionMs,
    };
  });
}
