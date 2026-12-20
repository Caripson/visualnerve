import { spriteQuadBounds } from './sprite-quad';
import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import {
  getStudioProject,
  type SpriteInstance,
  type StudioCastFrame,
  type StudioProjectV1,
} from './document';
import {
  projectStudioKeyframes,
  studioSpanCastFrameAt,
  type StudioSpriteKeyframeProjection,
} from './keyframes';
import { translateStudioSpritesWithBodies } from './physics-authoring';
import type { StudioScorePosition } from './score-runtime';
import { studioTransitionOpacity } from './score-transitions';
import {
  registeredTransform,
  spriteRegistration,
  spriteMatrix,
  isSpriteEdgeOn,
} from './sprite-registration';
import { projectStudioSpriteProperties, studioCastFrameTransform } from './sprite-properties';
import { projectStudioStage, type StudioChannelVisibility } from './stage-projection';

export type StageSpriteArrangement = 'align-middle' | 'distribute-centers';

export const studioStageArrangementLimit = 256;

export type StageSpriteArrangementTarget = {
  spriteId: string;
  spanId?: string;
  transform: SpriteInstance['transform'];
  scale: number;
};

export type StageSpriteArrangementReview = {
  operation: StageSpriteArrangement;
  targets: readonly StageSpriteArrangementTarget[];
  position?: StudioScorePosition;
  previewing: boolean;
  animationsEnabled: boolean;
  visibility?: StudioChannelVisibility & { sceneId: string };
};

/** Use the stopped Stage geometry and retain the active span even without animation display. */
export function stageSpriteArrangementTarget(
  project: StudioProjectV1,
  spriteId: string,
  activePose?: ReadonlyMap<string, StudioSpriteKeyframeProjection>,
  displayedPose?: ReadonlyMap<string, StudioSpriteKeyframeProjection>,
): StageSpriteArrangementTarget | undefined {
  const sprite = project.sprites.find(({ id }) => id === spriteId);
  if (!sprite) return;
  const spanId = activePose?.get(spriteId)?.spanId;
  if (spanId === undefined && project.spans.some((span) => span.spriteId === spriteId)) return;
  const castId = displayedPose?.get(spriteId)?.castId ?? sprite.castId;
  const content = project.cast.find(({ id }) => id === castId)?.content;
  if (!content) return;
  const properties = projectStudioSpriteProperties(sprite, content, {
    animation: displayedPose?.get(spriteId),
    body: project.bodies?.find(({ id }) => id === sprite.bodyId),
  });
  if (
    !properties ||
    properties.opacity <= 0 ||
    properties.scale <= 0 ||
    isSpriteEdgeOn(properties.transform)
  )
    return;
  return { spriteId, spanId, transform: properties.transform, scale: properties.scale };
}

export function applyReviewedStageArrangement(
  graph: Graph,
  {
    operation,
    targets,
    position,
    previewing,
    animationsEnabled,
    visibility,
  }: StageSpriteArrangementReview,
): Graph {
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  if (
    (position &&
      !project.scenes.some(
        ({ id, frameCount }) =>
          id === position.sceneId &&
          Number.isSafeInteger(position.frame) &&
          position.frame >= 0 &&
          position.frame < frameCount,
      )) ||
    !studioTransitionOpacity(project.transitionPoints, previewing ? position : undefined)
  )
    throw new StorageError(
      409,
      'Choose a visible stopped Score frame and arrange the sprites again.',
    );

  const pose =
    position && projectStudioKeyframes(project, position, previewing && animationsEnabled);
  const displayedPose = previewing ? pose : undefined;
  const stage = projectStudioStage(project, displayedPose, visibility, position);
  for (const reviewed of targets) {
    const current = stageSpriteArrangementTarget(stage, reviewed.spriteId, pose, displayedPose);
    if (!current || current.spanId !== reviewed.spanId)
      throw new StorageError(
        409,
        'A selected sprite is no longer visible on that span. Select the sprites again.',
      );
    if (
      current.scale !== reviewed.scale ||
      stableJson(current.transform) !== stableJson(reviewed.transform)
    ) {
      const name =
        stage.sprites.find(({ id }) => id === reviewed.spriteId)?.name ?? 'Selected sprite';
      throw new StorageError(
        409,
        `The displayed geometry of “${name}” changed. Select the sprites again.`,
      );
    }
  }
  return arrangeStudioStageSprites(graph, operation, targets, position, previewing);
}

function unchangedCoordinate(before: number, after: number) {
  const rounding = Number.EPSILON * Math.max(1, Math.abs(before), Math.abs(after));
  return Math.abs(before - after) <= rounding;
}

/** Arrange authored positions using the caller's stopped Stage projection. */
export function arrangeStudioStageSprites(
  graph: Graph,
  operation: StageSpriteArrangement,
  targets: readonly StageSpriteArrangementTarget[],
  position?: StudioScorePosition,
  previewing = true,
): Graph {
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  const minimum = operation === 'align-middle' ? 2 : 3;
  if (targets.length < minimum)
    throw new StorageError(422, `Select at least ${minimum} visible sprites on Stage.`);
  if (targets.length > studioStageArrangementLimit)
    throw new StorageError(422, `Select at most ${studioStageArrangementLimit} sprites on Stage.`);
  if (new Set(targets.map(({ spriteId }) => spriteId)).size !== targets.length)
    throw new StorageError(422, 'Select each Stage sprite once.');

  const sprites = new Map(project.sprites.map((sprite, rank) => [sprite.id, { sprite, rank }]));
  const spans = new Map(project.spans.map((span) => [span.id, span]));
  const channels = new Map(project.channels.map((channel) => [channel.id, channel]));
  const timedSprites = new Set(project.spans.map(({ spriteId }) => spriteId));
  const animatedPositions = new Set(
    project.tracks?.filter(({ property }) => property === 'position').map(({ spanId }) => spanId),
  );
  const boundPositions = new Set(
    project.propertyBindings
      ?.filter(({ target }) => target.kind === 'position')
      .map(({ spriteId }) => spriteId),
  );
  const members = new Map(project.cast.map((member) => [member.id, member.content]));
  const entries = targets.map(({ spriteId, spanId, transform, scale }) => {
    const saved = sprites.get(spriteId);
    if (!saved) throw new StorageError(409, 'Select the Stage sprites again.');
    const { sprite, rank } = saved;
    let change: StudioCastFrame | undefined;
    if (sprite.locked)
      throw new StorageError(422, `Unlock “${sprite.name}” before arranging sprites.`);
    if (spanId === undefined) {
      if (timedSprites.has(spriteId))
        throw new StorageError(409, `Show “${sprite.name}” at its active Score span first.`);
    } else {
      const span = spans.get(spanId);
      if (
        !span ||
        span.spriteId !== spriteId ||
        !position ||
        channels.get(span.channelId)?.sceneId !== position.sceneId ||
        !Number.isSafeInteger(position.frame) ||
        position.frame < span.firstFrame ||
        position.frame >= span.endFrame
      )
        throw new StorageError(409, `Show “${sprite.name}” at its active Score span first.`);
      // Showing static geometry during authoring does not remove a saved animation track.
      if (animatedPositions.has(spanId))
        throw new StorageError(422, `“${sprite.name}” has position keyframes in its active span.`);
      if (previewing) change = studioSpanCastFrameAt(span, position.frame - span.firstFrame);
    }
    if (boundPositions.has(spriteId))
      throw new StorageError(422, `“${sprite.name}” has a saved position binding.`);

    const { xPx, yPx, widthPx, heightPx, rotationRad } = transform;
    const expected = registeredTransform(
      studioCastFrameTransform({ ...sprite.transform, rotationRad }, change),
      scale,
      spriteRegistration(sprite, members.get(change?.castId ?? sprite.castId)),
    );
    const quad = transform.quad && spriteQuadBounds(transform, scale);
    const centerX = quad ? (quad.left + quad.right) / 2 : xPx + widthPx / 2;
    const centerY = quad ? (quad.top + quad.bottom) / 2 : yPx + heightPx / 2;
    const { b, d } = spriteMatrix(transform);
    const halfHeight = quad
      ? (quad.bottom - quad.top) / 2
      : Math.abs(b) * ((widthPx / 2) * scale) + Math.abs(d) * ((heightPx / 2) * scale);
    if (
      ![centerX, centerY, centerY - halfHeight, centerY + halfHeight].every(Number.isFinite) ||
      scale <= 0 ||
      xPx !== expected.xPx ||
      yPx !== expected.yPx ||
      widthPx !== expected.widthPx ||
      heightPx !== expected.heightPx ||
      stableJson(transform.quad ?? null) !== stableJson(expected.quad ?? null)
    )
      throw new StorageError(
        409,
        `The displayed geometry of “${sprite.name}” changed. Select it again.`,
      );
    return { sprite, rank, centerX, centerY, halfHeight };
  });

  const moves = (() => {
    if (operation === 'align-middle') {
      const top = entries.reduce(
        (min, item) => Math.min(min, item.centerY - item.halfHeight),
        Infinity,
      );
      const bottom = entries.reduce(
        (max, item) => Math.max(max, item.centerY + item.halfHeight),
        -Infinity,
      );
      const middle = top / 2 + bottom / 2;
      return entries.map(({ sprite, centerY }) => ({
        sprite,
        xPx: sprite.transform.xPx,
        yPx: sprite.transform.yPx + (middle - centerY),
      }));
    }
    entries.sort((a, b) => a.centerX - b.centerX || a.rank - b.rank);
    const first = entries[0].centerX;
    const last = entries[entries.length - 1].centerX;
    return entries.slice(1, -1).map(({ sprite, centerX }, index) => {
      const fraction = (index + 1) / (entries.length - 1);
      const target = first * (1 - fraction) + last * fraction;
      return { sprite, xPx: sprite.transform.xPx + (target - centerX), yPx: sprite.transform.yPx };
    });
  })();
  if (moves.some(({ xPx, yPx }) => !Number.isFinite(xPx) || !Number.isFinite(yPx)))
    throw new StorageError(422, 'The arranged sprites must fit within finite Stage coordinates.');

  const positions = new Map<string, { xPx: number; yPx: number }>();
  for (const { sprite, xPx, yPx } of moves) {
    if (
      unchangedCoordinate(sprite.transform.xPx, xPx) &&
      unchangedCoordinate(sprite.transform.yPx, yPx)
    )
      continue;
    positions.set(sprite.id, { xPx, yPx });
  }
  return translateStudioSpritesWithBodies(graph, positions);
}
