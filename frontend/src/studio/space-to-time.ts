import { stableJson } from '../history/codec';
import { getBehaviorLibrary } from '../behaviors/document';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import { studioEventComparisonRemovalMessage } from './behavior-event-usage';
import { studioMessageRecipientSource } from './behavior-references';
import {
  getStudioProject,
  isStudioCastFrameContent,
  studioCastFrameLimit,
  StudioDocumentError,
  type CastMember,
  type ScoreChannel,
  type ScoreSpan,
  type SpriteInstance,
  type StudioKeyframeValue,
  type StudioTrack,
} from './document';

export interface StudioSpaceToTimeInput {
  sceneId: string;
  spanIds: readonly string[];
  separation: number;
  /** Omit to retain the length of each selected placement. */
  exposure?: number;
}

export interface StudioSpaceToTimeStep {
  span: ScoreSpan;
  channel: ScoreChannel;
  sprite: SpriteInstance;
  member: CastMember;
  firstFrame: number;
  endFrame: number;
}

function sequenceTracks(steps: StudioSpaceToTimeStep[], proportional: boolean, colors: string[]) {
  const first = steps[0];
  const base = first.sprite.transform;
  const tracks: StudioTrack[] = [];
  function add(property: StudioTrack['property'], values: StudioKeyframeValue[]) {
    if (
      property !== 'position' &&
      property !== 'color' &&
      values.every((value) => value === values[0])
    )
      return;
    tracks.push({
      id: crypto.randomUUID(),
      spanId: first.span.id,
      property,
      keyframes: steps.flatMap(({ firstFrame, endFrame }, index) => {
        // Hold the pose through its exposure. Only the gap is inbetweened.
        const offsets =
          endFrame > firstFrame + 1 && index < steps.length - 1
            ? [firstFrame, endFrame - 1]
            : [firstFrame];
        return offsets.map((frame) => ({
          id: crypto.randomUUID(),
          frame: frame - first.firstFrame,
          value: values[index],
        }));
      }),
    });
  }
  // Score keys refer to the unscaled placement. Keep its center on the
  // source center even when a Cast change also changes the box dimensions.
  add(
    'position',
    steps.map(({ sprite: { transform } }) => ({
      xPx: transform.xPx + (transform.widthPx - base.widthPx) / 2,
      yPx: transform.yPx + (transform.heightPx - base.heightPx) / 2,
    })),
  );
  if (proportional)
    add(
      'scale',
      steps.map(({ sprite }) => sprite.transform.widthPx / base.widthPx),
    );
  add(
    'rotation',
    steps.map(({ sprite }) => sprite.transform.rotationRad),
  );
  add(
    'opacity',
    steps.map(({ sprite }) => sprite.opacity),
  );
  if (colors.length) add('color', colors);
  return tracks;
}

/** Fold spatial poses into a single editable Score span, in scene channel order. */
export function spaceToTimeStudioSpans(
  graph: Graph,
  { sceneId, spanIds, separation, exposure }: StudioSpaceToTimeInput,
  path = 'spaceToTime',
) {
  function invalid(message: string, field = 'spanIds'): never {
    throw new StudioDocumentError(422, 'STUDIO_INVALID_INPUT', `${path}.${field}`, message);
  }
  const studio = getStudioProject(graph);
  if (!studio?.scenes.some((scene) => scene.id === sceneId))
    invalid('Choose a saved Score scene.', 'sceneId');
  if (
    !Array.isArray(spanIds) ||
    spanIds.length < 2 ||
    spanIds.length > studioCastFrameLimit ||
    new Set(spanIds).size !== spanIds.length
  )
    invalid(`Choose 2–${studioCastFrameLimit} distinct Score spans.`);
  if (!Number.isSafeInteger(separation) || separation < 0)
    invalid('Enter a nonnegative whole number of frames between steps.', 'separation');
  if (exposure !== undefined && (!Number.isSafeInteger(exposure) || exposure < 1))
    invalid('Enter a positive whole number of frames per step.', 'exposure');

  const channels = studio.channels.filter((channel) => channel.sceneId === sceneId);
  const channelIndex = new Map(channels.map(({ id }, index) => [id, index]));
  const selected = new Set(spanIds);
  const spans = studio.spans.filter((span) => selected.has(span.id));
  if (spans.length !== selected.size || spans.some((span) => !channelIndex.has(span.channelId)))
    invalid('Choose Score spans from this scene.');
  spans.sort((a, b) => channelIndex.get(a.channelId)! - channelIndex.get(b.channelId)!);
  const first = spans[0];
  const firstChannel = channelIndex.get(first.channelId)!;
  const spriteIds = new Set(spans.map((span) => span.spriteId));
  const others = studio.spans.filter((span) => !selected.has(span.id));
  if (spans.some((span, i) => span.channelId !== channels[firstChannel + i]?.id))
    invalid('Select one sprite on each of two or more adjacent channels.');
  if (spans.some((span) => span.firstFrame !== first.firstFrame))
    invalid('Align the selected spans to start on the same frame.');
  if (spriteIds.size !== spans.length || others.some((span) => spriteIds.has(span.spriteId)))
    invalid('Choose separate sprites with only one Score span each.');
  if (
    spans.some((span) => span.castFrames?.length) ||
    studio.tracks?.some((track) => selected.has(track.spanId))
  )
    invalid('Choose still poses without animation tracks or Cast changes.');
  if (studio.propertyBindings?.some((binding) => spriteIds.has(binding.spriteId)))
    invalid('Remove property bindings from the selected sprites first.');

  const sprites = new Map(studio.sprites.map((sprite) => [sprite.id, sprite]));
  const cast = new Map(studio.cast.map((member) => [member.id, member]));
  const base = sprites.get(first.spriteId)!;
  // Check all disappearing recipients together so each script is compiled only once.
  const removed = new Set(spriteIds);
  removed.delete(base.id);
  const binding = studio.behaviorInstances?.find((binding) => removed.has(binding.spriteId));
  if (binding)
    invalid(
      `Move the sprite or span Behaviors on “${sprites.get(binding.spriteId)!.name}” to the first placement before combining.`,
    );
  const reference = studioMessageRecipientSource(
    studio,
    getBehaviorLibrary(graph).definitions,
    removed,
  );
  if (reference)
    invalid(
      `“${reference.name}” references a sprite that would be removed. Choose a different target first.`,
    );
  let endFrame = first.firstFrame;
  const steps: StudioSpaceToTimeStep[] = spans.map((span, i) => {
    const sprite = sprites.get(span.spriteId)!;
    const member = cast.get(sprite.castId)!;
    if (!isStudioCastFrameContent(member.content)) invalid('Choose bitmap or shape sprites.');
    if (sprite.locked || sprite.bodyId) invalid('Choose unlocked sprites without physics bodies.');
    if (
      !!sprite.transform.flipH !== !!base.transform.flipH ||
      !!sprite.transform.flipV !== !!base.transform.flipV ||
      (sprite.transform.skewDeg ?? 0) !== (base.transform.skewDeg ?? 0)
    )
      invalid('Match the horizontal flip, vertical flip and skew across all poses.');
    if (stableJson(sprite.transform.quad ?? null) !== stableJson(base.transform.quad ?? null))
      invalid('Match the four sprite corners across all poses.');
    if (stableJson(sprite.ink ?? null) !== stableJson(base.ink ?? null))
      invalid('Match the Ink settings and mask across all poses.');
    if (!!sprite.trails !== !!base.trails) invalid('Match the Trails setting across all poses.');
    if (
      sprite.nodeId !== base.nodeId ||
      !!sprite.matte !== !!base.matte ||
      sprite.pivot?.x !== base.pivot?.x ||
      sprite.pivot?.y !== base.pivot?.y ||
      !!span.moveable !== !!first.moveable
    )
      invalid('Match the chart link, matte, pivot and moveable settings across all poses.');
    const firstFrame = endFrame + (i ? separation : 0);
    endFrame = firstFrame + (exposure ?? span.endFrame - span.firstFrame);
    if (!Number.isSafeInteger(endFrame))
      invalid('The sequence is too long. Reduce the exposure or separation.', 'separation');
    return { span, channel: channels[firstChannel + i], sprite, member, firstFrame, endFrame };
  });
  if (
    others.some(
      (span) =>
        span.channelId === first.channelId &&
        span.firstFrame < endFrame &&
        span.endFrame > first.firstFrame,
    )
  )
    invalid(
      'Another span occupies the first channel. Shorten the sequence or move that span first.',
    );

  const colors: string[] = [];
  if (steps.some(({ sprite }) => sprite.color !== base.color)) {
    for (const { sprite, member } of steps) {
      const color = sprite.color ?? (member.content.kind === 'shape' && member.content.style?.fill);
      if (!color || color === 'transparent')
        invalid('Clear sprite tints or choose a solid color for each step.');
      colors.push(color);
    }
  }
  const { widthPx, heightPx } = base.transform;
  const proportional =
    !base.pivot &&
    steps.every(({ sprite, member }) => {
      // The two products from a proportional drag can round independently.
      const x = sprite.transform.widthPx / widthPx;
      const y = sprite.transform.heightPx / heightPx;
      return (
        Math.abs(x - y) <= 4 * Number.EPSILON * Math.max(x, y) &&
        !(member.content.kind === 'shape' && member.content.style?.stroke)
      );
    });
  const castFrames = steps.map(({ sprite, firstFrame }) => ({
    frame: firstFrame - first.firstFrame,
    castId: sprite.castId,
    ...(!proportional && sprite.transform.widthPx !== widthPx
      ? { widthScale: sprite.transform.widthPx / widthPx }
      : {}),
    ...(!proportional && sprite.transform.heightPx !== heightPx
      ? { heightScale: sprite.transform.heightPx / heightPx }
      : {}),
  }));
  const combined = { ...first, endFrame, castFrames };
  const next = {
    ...studio,
    scenes: studio.scenes.map((scene) =>
      scene.id === sceneId && scene.frameCount < endFrame
        ? { ...scene, frameCount: endFrame }
        : scene,
    ),
    sprites: studio.sprites.filter((sprite) => !removed.has(sprite.id)),
    spans: studio.spans
      .filter((span) => span.id === first.id || !selected.has(span.id))
      .map((span) => (span.id === first.id ? combined : span)),
    tracks: [...(studio.tracks ?? []), ...sequenceTracks(steps, proportional, colors)],
  };
  const blocker = studioEventComparisonRemovalMessage(graph, studio, next);
  if (blocker) invalid(blocker);
  return {
    graph: withStudioProject(graph, next),
    spanId: first.id,
    spriteId: first.spriteId,
    channelId: first.channelId,
    firstFrame: first.firstFrame,
    endFrame,
    steps,
  };
}
