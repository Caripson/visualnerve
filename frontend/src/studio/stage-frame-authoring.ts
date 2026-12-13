import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import {
  reorderStudioSprite,
  reviewStudioSpriteLayerRange,
  withStudioProject,
  type StudioSpriteOrder,
} from './authoring';
import {
  emptyStudioProject,
  getStudioProject,
  getStudioStageLayerOrder,
  isStudioStageLayerOrder,
  studioStageFrameFields,
  type StudioStageFrame,
  type StudioStageLayerOrder,
} from './document';

export const defaultStudioStageFrame = {
  widthPx: 1280,
  heightPx: 720,
  background: 'transparent',
} as const satisfies StudioStageFrame;

export type StudioStageLayerChange =
  | { kind: 'mode'; previous: StudioStageLayerOrder; order: StudioStageLayerOrder }
  | {
      kind: 'sprite';
      spriteId: string;
      mode: StudioStageLayerOrder;
      order: StudioSpriteOrder;
      layers: readonly string[];
    };

export function applyReviewedStageLayerChange(graph: Graph, change: StudioStageLayerChange): Graph {
  const project = getStudioProject(graph);
  if (!project && graph.diagram.settings.studio !== undefined)
    throw new StorageError(422, 'Open a supported Studio project first.');
  const mode = project ? getStudioStageLayerOrder(project) : 'score';
  if (change.kind === 'mode') {
    if (mode === change.order) return graph;
    if (mode !== change.previous)
      throw new StorageError(409, 'The saved Stage layer mode changed. Choose it again.');
    return setStudioStageLayerOrder(graph, change.order);
  }

  const sprite = project?.sprites.find(({ id }) => id === change.spriteId);
  if (!project || !sprite)
    throw new StorageError(409, 'The saved Stage sprite was removed. Select another sprite.');
  if (
    mode !== change.mode ||
    (mode === 'score' && project.spans.some(({ spriteId }) => spriteId === sprite.id))
  )
    throw new StorageError(
      409,
      'The saved control of this sprite’s depth changed. Select it again.',
    );
  const layers = reviewStudioSpriteLayerRange(project, sprite.id, change.order);
  if (stableJson(layers) !== stableJson(change.layers))
    throw new StorageError(
      409,
      `The saved layers around “${sprite.name}” changed. Choose the layer move again.`,
    );
  return reorderStudioSprite(graph, sprite.id, change.order);
}

export function setStudioStageLayerOrder(graph: Graph, order: StudioStageLayerOrder): Graph {
  if (!isStudioStageLayerOrder(order))
    throw new StorageError(422, 'Choose sprite or score layer order.');
  const hasStudio = Object.hasOwn(graph.diagram.settings, 'studio');
  const project = hasStudio ? getStudioProject(graph) : emptyStudioProject();
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  if (hasStudio && getStudioStageLayerOrder(project) === order) return graph;
  return withStudioProject(graph, { ...project, stageLayerOrder: order });
}

export function setStudioStageFrame(graph: Graph, frame: StudioStageFrame | undefined): Graph {
  const hasStudio = Object.hasOwn(graph.diagram.settings, 'studio');
  if (!hasStudio && frame === undefined) return graph;
  const project = hasStudio ? getStudioProject(graph) : emptyStudioProject();
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  const { stageFrame, ...rest } = project;
  if (frame === undefined) return stageFrame ? withStudioProject(graph, rest) : graph;
  if (
    !frame ||
    typeof frame !== 'object' ||
    Reflect.ownKeys(frame).some((key) => !studioStageFrameFields.some((field) => field === key))
  )
    throw new StorageError(422, 'Set only the width, height and background of the Stage frame.');
  if (
    stageFrame?.widthPx === frame.widthPx &&
    stageFrame.heightPx === frame.heightPx &&
    stageFrame.background === frame.background
  )
    return graph;
  return withStudioProject(graph, { ...rest, stageFrame: { ...frame } });
}
