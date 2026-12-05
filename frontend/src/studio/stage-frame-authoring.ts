import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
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
