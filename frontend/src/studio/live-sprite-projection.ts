import type { SimulationState } from '../simulation/types';
import type { StudioProjectV1 } from './document';
import { projectStudioKeyframes } from './keyframes';
import type { StudioPhysicsSnapshot } from './physics-runtime';
import { projectStudioPropertyBindings } from './property-bindings';
import { resolveStudioSpriteProperties } from './sprite-properties';

/** Resolve the same authored, animated, model and physics transforms that Stage
 * displays. The Behavior host layers its own position writes on top. */
export function liveSpriteProjection(
  project: StudioProjectV1,
  clock: () => number,
  model: () => SimulationState,
  physics: () => StudioPhysicsSnapshot | undefined,
) {
  const sprites = new Map(project.sprites.map((sprite) => [sprite.id, sprite]));
  const cast = new Map(project.cast.map((member) => [member.id, member.content]));
  const bodies = new Map(project.bodies?.map((body) => [body.id, body]));
  const channels = new Map(project.channels.map((channel) => [channel.id, channel.sceneId]));
  const scenes = new Map(project.spans.map((span) => [span.id, channels.get(span.channelId)]));
  const bindings = project.propertyBindings?.filter(
    ({ target }) =>
      target.kind === 'position' || target.kind === 'scale' || target.kind === 'rotation',
  );
  const bound = new Set(bindings?.map(({ spriteId }) => spriteId));
  const needsModel = bindings?.some(({ source }) => source.kind === 'work');

  // Several sprites may share a boundary. Only sample a model if a script
  // actually reads a bound sprite. Keyframes can change scene within one tick.
  let animation: ReturnType<typeof projectStudioKeyframes> | undefined;
  let scene: string | undefined;
  let frame: number | undefined;
  let sampledAt: number | undefined;
  let snapshot: StudioPhysicsSnapshot | undefined;
  let values: ReturnType<typeof projectStudioPropertyBindings> | undefined;
  return (spriteId: string, spanId: string, atFrame: number) => {
    const sprite = sprites.get(spriteId);
    if (!sprite) return;
    if (spanId) {
      const sceneId = scenes.get(spanId);
      if (!sceneId) return;
      if (scene !== sceneId || frame !== atFrame) {
        animation = projectStudioKeyframes(project, { sceneId, frame: atFrame });
        scene = sceneId;
        frame = atFrame;
      }
    }
    const pose = spanId ? animation?.get(sprite.id) : undefined;
    if (spanId && pose?.spanId !== spanId) return;
    const content = cast.get(pose?.castId ?? sprite.castId);
    if (!content) return;
    const body = sprite.bodyId ? bodies.get(sprite.bodyId) : undefined;
    const hasBinding = bound.has(spriteId);
    if (body || hasBinding) {
      const tick = clock();
      if (sampledAt !== tick) {
        sampledAt = tick;
        snapshot = physics();
        values = undefined;
      }
      if (hasBinding)
        values ??= projectStudioPropertyBindings(
          bindings,
          needsModel ? model() : undefined,
          snapshot,
        );
    }
    return resolveStudioSpriteProperties(sprite, content, {
      animation: pose,
      binding: hasBinding ? values?.sprites.get(spriteId) : undefined,
      body,
      physics: body
        ? {
            bodyPose: snapshot?.bodies.find((item) => item.id === body.id)?.pose,
            pixelsPerMetre: project.physics?.pixelsPerMetre,
          }
        : undefined,
    });
  };
}
