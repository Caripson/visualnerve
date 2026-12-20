import type { BehaviorRunOptions } from '../behaviors/language';
import type { studioBehaviorMediaCatalog } from './behavior-media';
import type { StudioProjectV1 } from './document';
import { resolveRuntimeMember } from './runtime-sprites';

export interface StudioDirectToStage {
  castId: string;
  enabled: boolean;
}

export interface StudioSpriteDirectToStage {
  spriteId: string;
  enabled: boolean;
}

/** Entry samples include the source of a runtime channel. Repositioning the
 * same vector keeps its identity. Replacing it starts a new placement. */
export interface StudioVectorStageSample extends StudioSpriteDirectToStage {
  channel?: number;
  member?: string;
  vector?: string;
}

type ChannelMode = Omit<StudioVectorStageSample, 'spriteId'> & { spriteId?: string };

/** Apply only this handler's pending edits to a private view. No new sprite IDs
 * are allocated until the host accepts the placement. In particular a stale
 * event.spriteId must never follow a channel into a replacement occupant. */
export function vectorStageReader(
  project: Pick<StudioProjectV1, 'cast'>,
  sample: (target: string | number) => StudioVectorStageSample | undefined,
): NonNullable<BehaviorRunOptions['spriteDirectToStage']> {
  const entries = new Map<string | number, StudioVectorStageSample | undefined>();
  const vectors = new Map<string, boolean>();
  return (target, pending) => {
    if (!entries.has(target)) {
      const entry = sample(target);
      entries.set(target, entry);
      if (entry?.channel !== undefined) {
        entries.set(entry.channel, entry);
        entries.set(entry.spriteId, entry);
      }
    }
    const entry = entries.get(target);
    const channel = typeof target === 'number' ? target : entry?.channel;
    let mode: ChannelMode | undefined = entry;
    for (const action of pending) {
      if (action.kind === 'setSpriteDirectToStage' && mode?.spriteId === action.spriteId) {
        mode = { ...mode, enabled: action.enabled };
        continue;
      }
      if (!('channel' in action) || action.channel !== channel) continue;
      switch (action.kind) {
        case 'removeSprite':
        case 'placeBitmap':
          mode = undefined;
          break;
        case 'placeVector':
          if (mode?.vector !== action.vector) mode = { vector: action.vector, enabled: false };
          break;
        case 'placeSprite': {
          const { member } = action;
          if (mode?.member === member) break;
          if (!vectors.has(member))
            vectors.set(member, resolveRuntimeMember(project, member).content.kind === 'vector');
          mode = vectors.get(member) ? { member, enabled: false } : undefined;
          break;
        }
        case 'setChannelDirectToStage':
          if (mode) mode = { ...mode, enabled: action.enabled };
          break;
      }
    }
    if (!mode || (typeof target === 'string' && mode.spriteId !== target))
      throw new Error(
        typeof target === 'number'
          ? `Place a vector sprite in runtime channel ${target} first.`
          : 'Choose an active vector sprite.',
      );
    return mode.enabled;
  };
}

/** Resolve the authored value by exact name against the captured Cast. A member can
 * be addressed even while it has no active placements in the current scene. */
export function authoredDirectToStage(
  catalog: ReturnType<typeof studioBehaviorMediaCatalog> | undefined,
  name: string,
): StudioDirectToStage {
  const member = catalog?.directMembers.get(name);
  if (!member || (member.content.kind !== 'media' && member.content.kind !== 'animatedGif'))
    throw new Error(`Choose a video or animated GIF Cast member uniquely named “${name}”.`);
  return { castId: member.id, enabled: member.content.directToStage ?? false };
}
