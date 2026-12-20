import type { studioBehaviorMediaCatalog } from './behavior-media';

export interface StudioDirectToStage {
  castId: string;
  enabled: boolean;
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
