import type { SpriteInstance, StudioFilmLoopSource } from './document';

type CastRemap = (id: string) => string;

/** Rebind all originals on a cloned sprite without mutating a shared Ink setting. */
export function remapSpriteCast(sprite: SpriteInstance, remap: CastRemap) {
  sprite.castId = remap(sprite.castId);
  if (sprite.ink?.kind === 'mask') sprite.ink = { ...sprite.ink, castId: remap(sprite.ink.castId) };
}

/** Film Loop Score ids are local. Only Cast references follow the outer project. */
export function remapFilmLoopCast(source: StudioFilmLoopSource, remap: CastRemap) {
  for (const sprite of source.sprites) remapSpriteCast(sprite, remap);
  for (const span of source.spans)
    for (const key of span.castFrames ?? []) key.castId = remap(key.castId);
  for (const clip of source.audioClips) clip.castId = remap(clip.castId);
}
