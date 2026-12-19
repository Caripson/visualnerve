import type { CastMember, StudioFilmLoop, StudioProjectV1 } from './document';
import { projectStudioKeyframes } from './keyframes';
import { projectStudioSpriteProperties } from './sprite-properties';
import { projectStudioStage } from './stage-projection';
import { stageSpriteIntersectsFrame } from './stage-sprite-rendering';

/** Project local Score IDs in isolation. Only Cast lookups cross the boundary,
 * so a captured layer cannot inherit live overrides for an identically named sprite. */
export function projectStudioFilmLoop(
  loop: StudioFilmLoop,
  frame: number,
  width: number,
  height: number,
  cast: ReadonlyMap<string, CastMember>,
) {
  const { source, framing, bounds } = loop;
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
  const x = framing === 'center' ? (width - bounds.widthPx) / 2 : 0;
  const y = framing === 'center' ? (height - bounds.heightPx) / 2 : 0;
  const scaleX = framing === 'scale' ? width / bounds.widthPx : 1;
  const scaleY = framing === 'scale' ? height / bounds.heightPx : 1;
  const layers = sprites.flatMap((sprite) => {
    const member = cast.get(sprite.castId);
    if (!member || member.content.kind === 'filmLoop') return [];
    const rendered = projectStudioSpriteProperties(sprite, member.content, {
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
  return { x, y, scaleX, scaleY, layers };
}
