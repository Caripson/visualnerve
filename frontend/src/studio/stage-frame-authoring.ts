import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import {
  emptyStudioProject,
  getStudioProject,
  studioStageFrameFields,
  type StudioStageFrame,
} from './document';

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
