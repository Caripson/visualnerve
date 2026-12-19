import type { CastMember, SpriteInstance } from './document';

/** Scripts can enable editing on a whole member, so reserve all of its text placements. */
export function studioFieldCastIds({
  cast,
  sprites,
}: {
  cast: Iterable<CastMember>;
  sprites: Iterable<SpriteInstance>;
}): Set<string> {
  const overrides = new Set<string>();
  for (const sprite of sprites) if (sprite.editable !== undefined) overrides.add(sprite.castId);
  const ids = new Set<string>();
  for (const { id, content } of cast)
    if (content.kind === 'text' && (content.editable !== undefined || overrides.has(id)))
      ids.add(id);
  return ids;
}

/** Only these sprite properties are discarded when the Cast editing setting changes. */
export function studioFieldOverrides(sprites: readonly SpriteInstance[], castId: string) {
  const overrides: Record<string, boolean> = {};
  for (const sprite of sprites) {
    if (sprite.castId === castId && sprite.editable !== undefined)
      overrides[sprite.id] = sprite.editable;
  }
  return overrides;
}
