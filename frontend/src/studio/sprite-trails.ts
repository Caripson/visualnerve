import type { SpriteInstance, SpriteQuad } from './document';
import type { StudioChannelVisibility } from './stage-projection';

/** A stamp uses the final Stage transform, after registration and animation.
 * It carries no asset bytes. Resolve the saved exposure against the run's Cast. */
export type StudioTrailMark =
  | { erase: SpriteQuad }
  | { sprite: SpriteInstance; scale: number; filmFrame?: number; channelId?: string };

export interface StudioTrailLayer {
  spriteId: string;
  /** First visible placement in front of this history, if any. */
  beforeId?: string;
  marks: readonly StudioTrailMark[];
}

export function trailLayerId(spriteId: string) {
  return 'trail:' + spriteId;
}

// Runtime placements are appended above all authored artwork. Even a trail
// with no surviving anchor in the Score stays behind the first runtime sprite.
export function studioTrailSlots(
  sprites: readonly SpriteInstance[],
  trails?: readonly StudioTrailLayer[],
) {
  const slots = new Map<string | undefined, StudioTrailLayer[]>();
  if (!trails?.length) return slots;
  const front = sprites.find((s) => 'runtimeChannel' in s)?.id;
  for (const trail of trails) {
    const id = trail.beforeId ?? front;
    const bucket = slots.get(id);
    if (bucket) bucket.push(trail);
    else slots.set(id, [trail]);
  }
  return slots;
}

// A placement can change channels during a scene. Filter individual stamps
// by the channel at exposure time, retaining erasures of the original run.
export function visibleStudioTrails(
  trails: readonly StudioTrailLayer[],
  view: StudioChannelVisibility,
  all: readonly SpriteInstance[],
  visible: readonly SpriteInstance[],
): StudioTrailLayer[] {
  const ids = new Set(visible.map((s) => s.id));
  const anchors = new Map<string, string | undefined>();
  let next: string | undefined;
  for (let i = all.length - 1; i >= 0; i--) {
    const id = all[i].id;
    if (ids.has(id)) next = id;
    anchors.set(id, next);
  }
  const result: StudioTrailLayer[] = [];
  for (const layer of trails) {
    const marks = layer.marks.filter(
      (m) =>
        'erase' in m ||
        (view.soloChannelId
          ? view.soloChannelId === m.channelId
          : !m.channelId || !view.hiddenChannelIds.has(m.channelId)),
    );
    if (marks.some((m) => 'sprite' in m))
      result.push({ ...layer, marks, beforeId: layer.beforeId && anchors.get(layer.beforeId) });
  }
  return result;
}
