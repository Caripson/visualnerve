import type { StudioProjectV1 } from './document';
import type { StudioSpriteKeyframeProjection } from './keyframes';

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
