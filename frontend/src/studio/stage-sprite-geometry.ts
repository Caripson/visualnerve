import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { offsetSpriteCorner } from './sprite-quad';
import { getStudioProject, validStudioQuad, type SpriteInstance } from './document';
import { projectStudioKeyframes } from './keyframes';
import { studioSpriteResizeKeepsSquare, updateStudioSpriteWithBody } from './physics-authoring';
import type { StudioScorePosition } from './score-runtime';
import { studioTransitionOpacity } from './score-transitions';
import {
  isSpriteEdgeOn,
  spriteRegistration,
  spriteOrientation,
  type SpriteRegistration,
} from './sprite-registration';
import { projectStudioSpriteProperties } from './sprite-properties';
import { projectStudioStage, type StudioChannelVisibility } from './stage-projection';
import { resizeStageSpriteTransform, type StageSpriteResizeHandle } from './stage-sprite-resize';

type Transform = SpriteInstance['transform'];

export type StageSpriteGeometryChange =
  | { kind: 'move'; xPx: number; yPx: number }
  | {
      kind: 'corner';
      index: number;
      delta: { x: number; y: number };
      rotationRad: number;
      scale: number;
      widthPx: number;
      heightPx: number;
      registration?: SpriteRegistration;
    }
  | ({ kind: 'resize'; amount: number } & StageSpriteResizeHandle);

export type StageSpriteGeometryReview = {
  spriteId: string;
  source: Pick<SpriteInstance, 'castId' | 'bodyId' | 'transform'>;
  change: StageSpriteGeometryChange;
  position?: StudioScorePosition;
  spanId?: string;
  animationsEnabled: boolean;
  visibility?: StudioChannelVisibility & { sceneId: string };
};

export function applyReviewedStageSpriteGeometry(
  graph: Graph,
  {
    spriteId,
    source,
    change,
    position,
    spanId,
    animationsEnabled,
    visibility,
  }: StageSpriteGeometryReview,
): { graph: Graph; result: Transform } {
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
    !studioTransitionOpacity(project.transitionPoints, position)
  )
    throw new StorageError(409, 'Choose a visible stopped Score frame and edit the sprite again.');

  const pose = position && projectStudioKeyframes(project, position, animationsEnabled);
  const animation = pose?.get(spriteId);
  const sprite = projectStudioStage(project, pose, visibility).sprites.find(
    ({ id }) => id === spriteId,
  );
  if (!sprite || animation?.spanId !== spanId)
    throw new StorageError(
      409,
      'The sprite is no longer visible on that span. Edit its geometry again.',
    );
  if (sprite.locked || (change.kind !== 'corner' && animation?.drivers.position))
    throw new StorageError(422, `“${sprite.name}” needs an unlocked, editable position on Stage.`);
  if (
    sprite.castId !== source.castId ||
    sprite.bodyId !== source.bodyId ||
    stableJson(sprite.transform) !== stableJson(source.transform)
  )
    throw new StorageError(
      409,
      `The saved geometry of “${sprite.name}” changed. Start a new edit.`,
    );

  let transform: Transform | undefined;
  if (change.kind === 'move') {
    transform = {
      ...sprite.transform,
      xPx: sprite.transform.xPx + change.xPx,
      yPx: sprite.transform.yPx + change.yPx,
    };
  } else {
    const savedSprite = project.sprites.find(({ id }) => id === spriteId);
    const content = project.cast.find(({ id }) => id === sprite.castId)?.content;
    const body = project.bodies?.find(({ id }) => id === sprite.bodyId);
    const displayed =
      content && projectStudioSpriteProperties(sprite, content, { animation, body });
    if (change.kind === 'corner') {
      if (
        !savedSprite ||
        !displayed ||
        displayed.transform.rotationRad !== change.rotationRad ||
        displayed.scale !== change.scale ||
        displayed.scale <= 0 ||
        isSpriteEdgeOn(displayed.transform) ||
        displayed.transform.widthPx !== change.widthPx ||
        displayed.transform.heightPx !== change.heightPx ||
        stableJson(spriteRegistration(sprite, content) ?? null) !==
          stableJson(change.registration ?? null)
      )
        throw new StorageError(409, 'The displayed corners changed. Select the sprite again.');
      const quad = offsetSpriteCorner(
        displayed.transform,
        displayed.scale,
        change.index,
        change.delta,
      );
      if (!quad || !validStudioQuad(quad))
        throw new StorageError(422, 'Keep the four corners apart and the edges facing out.');
      transform = { ...sprite.transform, quad };
    } else {
      if (
        !savedSprite ||
        !displayed ||
        displayed.transform.rotationRad !== change.rotationRad ||
        stableJson(spriteOrientation(displayed.transform)) !==
          stableJson(spriteOrientation(change)) ||
        displayed.scale !== change.scale ||
        (animation?.widthScale ?? 1) !== (change.widthScale ?? 1) ||
        (animation?.heightScale ?? 1) !== (change.heightScale ?? 1) ||
        stableJson(spriteRegistration(sprite, content) ?? null) !==
          stableJson(change.registration ?? null) ||
        studioSpriteResizeKeepsSquare(project, savedSprite) !== change.keepSquare
      )
        throw new StorageError(
          409,
          `The displayed geometry of “${sprite.name}” changed. Start a new resize.`,
        );
      transform = resizeStageSpriteTransform(
        sprite.transform,
        change.edge,
        change.amount,
        change,
        change.keepSquare,
      );
    }
  }
  if (!transform || !Number.isFinite(transform.xPx) || !Number.isFinite(transform.yPx))
    throw new StorageError(422, 'The sprite must fit within finite Stage coordinates.');
  if (stableJson(transform) === stableJson(sprite.transform))
    return { graph, result: sprite.transform };

  const saved = updateStudioSpriteWithBody(graph, spriteId, { transform });
  const result = getStudioProject(saved)?.sprites.find(({ id }) => id === spriteId)?.transform;
  return { graph: saved, result: result ?? transform };
}
