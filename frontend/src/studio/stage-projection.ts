import type { Graph } from '../model/types';
import type { StudioProjectV1 } from './document';
import type { StudioSpriteKeyframeProjection } from './keyframes';

export interface StudioStageChart {
  diagramName: string;
  nodeTitles: ReadonlyMap<string, string>;
}

export function captureStudioStageChart(graph: Graph, project: StudioProjectV1): StudioStageChart {
  const linkedNodes = new Set(project.sprites.flatMap(({ nodeId }) => (nodeId ? [nodeId] : [])));
  const nodeTitles = new Map<string, string>();
  for (const { id, title } of graph.nodes) if (linkedNodes.has(id)) nodeTitles.set(id, title);
  return { diagramName: graph.diagram.name, nodeTitles };
}

export interface StudioChannelVisibility {
  hiddenChannelIds: ReadonlySet<string>;
  soloChannelId?: string;
}

export function projectStudioStage(
  project: StudioProjectV1,
  pose: ReadonlyMap<string, StudioSpriteKeyframeProjection> | undefined,
  visibility?: StudioChannelVisibility & { sceneId: string },
): StudioProjectV1 {
  if (!pose && !visibility) return project;

  const sceneChannels = new Set(
    visibility
      ? project.channels.filter(({ sceneId }) => sceneId === visibility.sceneId).map(({ id }) => id)
      : [],
  );
  const solo = visibility?.soloChannelId;
  const soloChannel = solo && sceneChannels.has(solo) ? solo : undefined;
  const scheduled = new Set<string>();
  const shown = new Map<string, boolean>();

  for (const { id, spriteId, channelId } of project.spans) {
    if (pose) scheduled.add(spriteId);
    if (!sceneChannels.has(channelId) || (pose && pose.get(spriteId)?.spanId !== id)) continue;
    const visible = soloChannel
      ? channelId === soloChannel
      : !visibility?.hiddenChannelIds.has(channelId);
    // At rest a sprite may be scheduled on more than one channel in this scene.
    shown.set(spriteId, visible || shown.get(spriteId) === true);
  }

  const sprites = project.sprites.filter(({ id }) => {
    if (pose && scheduled.has(id) && !pose.has(id)) return false;
    return soloChannel ? shown.get(id) === true : shown.get(id) !== false;
  });
  return sprites.length === project.sprites.length ? project : { ...project, sprites };
}
