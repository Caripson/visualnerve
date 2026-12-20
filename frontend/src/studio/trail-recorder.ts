import { isStudioDirectToStage, withStageLayerOverrides } from './direct-to-stage';
import { BoundedRing } from '../simulation/ring';
import type { StudioRunState } from '../simulation/protocol';
import type { StudioProjectV1 } from './document';
import { projectStudioKeyframes } from './keyframes';
import { projectStudioPropertyBindings } from './property-bindings';
import { projectStudioSpriteProperties } from './sprite-properties';
import { spriteCorners, spriteQuadBounds } from './sprite-quad';
import type { StudioTrailLayer, StudioTrailMark } from './sprite-trails';
import { projectStudioStage } from './stage-projection';
import { studioTransitionOpacity } from './score-transitions';
import { activeScoreEffects } from './score-effects';

type Stamp = Extract<StudioTrailMark, { sprite: unknown }>;
type Bounds = ReturnType<typeof spriteQuadBounds>;
type Sample = {
  score: StudioRunState['score'];
  model?: StudioRunState['model'];
  physics?: import('./physics-runtime').StudioPhysicsSnapshot;
  behaviors?: Pick<
    NonNullable<StudioRunState['behaviors']>,
    | 'puppetChannels'
    | 'spritePosition'
    | 'spriteColor'
    | 'spriteOpacity'
    | 'directToStage'
    | 'spriteDirectToStage'
  >;
};
type Entry = { spriteId: string; mark: StudioTrailMark };
export const studioTrailLimit = 4096;

function sameAppearance(a: Stamp, b: Stamp | undefined) {
  if (!b) return false;
  const x = a.sprite.transform,
    y = b.sprite.transform;
  // Orientation and the shape of the quad belong to the immutable run capture.
  return (
    a.sprite.castId === b.sprite.castId &&
    a.sprite.opacity === b.sprite.opacity &&
    a.sprite.color === b.sprite.color &&
    a.scale === b.scale &&
    a.filmFrame === b.filmFrame &&
    x.xPx === y.xPx &&
    x.yPx === y.yPx &&
    x.widthPx === y.widthPx &&
    x.heightPx === y.heightPx &&
    x.rotationRad === y.rotationRad
  );
}

function union(a: Bounds | undefined, b: Bounds): Bounds {
  if (!a) return b;
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

function overlaps(a: Bounds, b: Bounds) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/** Record the last *departed* poses at simulation boundaries. UI refreshes can
 * skip ticks or repeat a paused frame, so neither React nor a frame export is
 * allowed to advance this history. A jump leaves no invented intermediate poses. */
export class StudioTrailRecorder {
  private scene?: string;
  private transition?: string;
  private previous = new Map<string, Stamp>();
  private entries = new BoundedRing<Entry>(studioTrailLimit);
  private regions = new Map<string, { bounds: Bounds; last: number }>();
  private serial = 0;
  private order: string[];
  private visible = new Set<string>();
  private readonly cast;
  private readonly channels;
  private readonly bodies;
  private readonly project: StudioProjectV1;
  readonly needsModel: boolean;
  constructor(project: StudioProjectV1) {
    this.project = activeScoreEffects(project);
    this.channels = new Map(project.spans.map((s) => [s.id, s.channelId]));
    this.needsModel = !!project.propertyBindings?.some(({ source }) => source.kind === 'work');
    this.order = project.sprites.map((s) => s.id);
    this.cast = new Map(project.cast.map((m) => [m.id, m.content]));
    this.bodies = new Map(project.bodies?.map((body) => [body.id, body]));
  }

  private addStamp(mark: Stamp) {
    const { sprite, scale } = mark;
    const region = this.regions.get(sprite.id);
    // A conservative box avoids replaying the entire history to decide if
    // an ordinary sprite can touch it. Never retain evicted artwork here.
    const active = region && this.serial - region.last < studioTrailLimit;
    this.entries.push({ spriteId: sprite.id, mark });
    this.regions.set(sprite.id, {
      bounds: union(active ? region.bounds : undefined, spriteQuadBounds(sprite.transform, scale)),
      last: ++this.serial,
    });
  }

  private erase(stamp: Stamp) {
    if (!this.regions.size) return;
    const { sprite, scale } = stamp;
    const box = spriteQuadBounds(sprite.transform, scale);
    const mark = { erase: spriteCorners(sprite.transform, scale) };
    for (const [spriteId, region] of this.regions) {
      if (this.serial - region.last >= studioTrailLimit) this.regions.delete(spriteId);
      else if (overlaps(box, region.bounds)) {
        this.entries.push({ spriteId, mark });
        this.serial++;
      }
    }
  }

  sample({ score, physics, model, behaviors }: Sample) {
    if (!score.started) return;
    const { position } = score;
    const project = this.project;
    // A Studio fade redraws the entire Stage. A direct jump to a later
    // frame does not execute transition points that were skipped.
    const transition = project.transitionPoints?.find(
      (p) =>
        p.sceneId === position.sceneId &&
        p.frame <= position.frame &&
        position.frame < p.frame + p.durationFrames,
    )?.id;
    const hidden = studioTransitionOpacity(project.transitionPoints, position) <= 0;
    if (
      this.scene !== position.sceneId ||
      (transition && this.transition !== transition) ||
      hidden
    ) {
      this.entries = new BoundedRing<Entry>(studioTrailLimit);
      this.serial = 0;
      this.regions.clear();
      this.previous.clear();
      this.order = project.sprites.map((s) => s.id);
    }
    this.scene = position.sceneId;
    this.transition = transition;
    if (hidden) return;
    const poses = projectStudioKeyframes(project, position, true, behaviors?.puppetChannels, true);
    const stage = withStageLayerOverrides(
      projectStudioStage(project, poses),
      undefined,
      behaviors?.spriteDirectToStage,
    );
    const current = new Map<string, Stamp>();
    const direct = new Map(
      behaviors?.directToStage?.map(({ castId, enabled }) => [castId, enabled]),
    );
    const bound = projectStudioPropertyBindings(project.propertyBindings, model, physics).sprites;
    const liveBodies = new Map(physics?.bodies.map((body) => [body.id, body.pose]));
    const positions = new Map(behaviors?.spritePosition?.map((p) => [p.spriteId, p]));
    const colors = new Map(behaviors?.spriteColor.map((p) => [p.spriteId, p]));
    const opacities = new Map(behaviors?.spriteOpacity.map((p) => [p.spriteId, p]));
    for (const sprite of stage.sprites) {
      const content = this.cast.get(sprite.castId);
      // A sprite moving above the composited plane cannot wipe trails on that plane.
      if (!content || (direct.get(sprite.castId) ?? isStudioDirectToStage(content, sprite)))
        continue;
      const pose = poses.get(sprite.id);
      const body = sprite.bodyId ? this.bodies.get(sprite.bodyId) : undefined;
      const rendered = projectStudioSpriteProperties(sprite, content, {
        animation: pose,
        binding: bound.get(sprite.id),
        body,
        physics: physics
          ? {
              bodyPose: body && liveBodies.get(body.id),
              pixelsPerMetre: project.physics?.pixelsPerMetre,
            }
          : undefined,
        positionOverride: positions.get(sprite.id),
        opacityOverride: opacities.get(sprite.id),
        colorOverride: colors.get(sprite.id),
      });
      if (!rendered || rendered.opacity <= 0 || rendered.scale === 0) continue;
      const { transform, scale, color, opacity } = rendered;
      const mark: Stamp = {
        sprite: { ...sprite, transform, opacity, color },
        scale,
        filmFrame: pose?.filmFrame,
        channelId: pose && this.channels.get(pose.spanId),
      };
      current.set(sprite.id, mark);
    }
    for (const [spriteId, mark] of this.previous) {
      if (!mark.sprite.trails || sameAppearance(mark, current.get(spriteId))) continue;
      this.addStamp(mark);
    }
    // A moving ordinary sprite repaints its old and new footprints. A still
    // background must never wipe the trail just because time advanced.
    if (this.regions.size) {
      for (const [id, old] of this.previous) {
        if (!old.sprite.trails && !sameAppearance(old, current.get(id))) this.erase(old);
      }
      for (const [id, now] of current) {
        if (!now.sprite.trails && !sameAppearance(now, this.previous.get(id))) this.erase(now);
      }
    }
    this.previous = current;
    // Preserve the last layer slot when a span ends, even in a Score gap.
    const ids = stage.sprites.map((s) => s.id);
    this.visible = new Set(ids);
    let next = 0;
    this.order = this.order.map((id) => (this.visible.has(id) ? ids[next++] : id));
  }

  layers(): readonly StudioTrailLayer[] {
    if (!this.entries.length) return [];
    const marks = new Map<string, StudioTrailMark[]>();
    for (const { spriteId, mark } of this.entries.values()) {
      const group = marks.get(spriteId);
      if (group) group.push(mark);
      else if ('sprite' in mark) marks.set(spriteId, [mark]);
    }
    const result: StudioTrailLayer[] = [];
    let beforeId: string | undefined;
    for (let i = this.order.length - 1; i >= 0; i--) {
      const spriteId = this.order[i];
      if (this.visible.has(spriteId)) beforeId = spriteId;
      const group = marks.get(spriteId);
      if (group) result.push({ spriteId, beforeId, marks: group });
    }
    return result.reverse();
  }

  replayProjection() {
    // Published layers already contain the complete paint history; include
    // the pending poses and cross-layer eviction order in the replay check.
    return {
      scene: this.scene,
      transition: this.transition,
      order: this.order,
      previous: [...this.previous],
      eviction: this.entries.values().map((e) => e.spriteId),
      serial: this.serial,
      regions: [...this.regions],
    };
  }
}
