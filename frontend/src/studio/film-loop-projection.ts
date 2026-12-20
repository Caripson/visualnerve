import type { StudioPaletteMap } from './score-palettes';
import type { CastMember, StudioFilmLoop, StudioProjectV1 } from './document';
import { projectStudioKeyframes } from './keyframes';
import { projectStudioSpriteProperties } from './sprite-properties';
import { projectStudioStage } from './stage-projection';
import { stageSpriteIntersectsFrame } from './stage-sprite-rendering';

export function filmLoopLayout({ framing, bounds }: StudioFilmLoop, width: number, height: number) {
  const x = framing === 'center' ? (width - bounds.widthPx) / 2 : 0;
  const y = framing === 'center' ? (height - bounds.heightPx) / 2 : 0;
  const scaleX = framing === 'scale' ? width / bounds.widthPx : 1;
  const scaleY = framing === 'scale' ? height / bounds.heightPx : 1;
  return { x, y, scaleX, scaleY };
}

/** Project local Score IDs in isolation. Only Cast lookups cross the boundary,
 * so a captured layer cannot inherit live overrides for an identically named sprite. */
export function projectStudioFilmLoop(
  loop: StudioFilmLoop,
  frame: number,
  width: number,
  height: number,
  cast: ReadonlyMap<string, CastMember>,
  palette?: StudioPaletteMap,
) {
  const { source, bounds } = loop;
  const local: StudioProjectV1 = {
    schemaVersion: 1,
    assets: [],
    cast: [],
    scenes: [source.scene],
    channels: source.channels,
    spans: source.spans,
    sprites: source.sprites,
    tracks: source.tracks,
    stageLayerOrder: source.stageLayerOrder,
  };
  const pose = projectStudioKeyframes(local, { sceneId: source.scene.id, frame });
  const { sprites } = projectStudioStage(local, pose);
  const layers = sprites.flatMap((sprite) => {
    const member = cast.get(sprite.castId);
    if (!member || member.content.kind === 'filmLoop') return [];
    const rendered = projectStudioSpriteProperties(sprite, member.content, {
      palette,
      animation: pose.get(sprite.id),
    });
    if (!rendered || rendered.opacity <= 0) return [];
    const { transform } = rendered;
    const relative = {
      ...transform,
      xPx: transform.xPx - bounds.xPx,
      yPx: transform.yPx - bounds.yPx,
    };
    if (!stageSpriteIntersectsFrame(bounds, relative, rendered.scale)) return [];
    return [{ sprite, member, rendered: { ...rendered, transform: relative } }];
  });
  // Direct placements cover the other captured layers inside this Film Loop.
  if (layers.some(({ sprite }) => sprite.directToStage))
    layers.sort((a, b) => Number(!!a.sprite.directToStage) - Number(!!b.sprite.directToStage));
  return { ...filmLoopLayout(loop, width, height), layers };
}
