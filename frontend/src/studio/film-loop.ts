import { stableJson } from '../history/codec';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import {
  getStudioProject,
  getStudioStageLayerOrder,
  StudioDocumentError,
  studioFilmLoopCastIds,
  studioFilmLoopLimits,
  validateStudioCastContent,
  validateStudioFilmLoopBounds,
  validateStudioFilmLoopSource,
  validateStudioSpriteFilmLoop,
  type CastMember,
  type ScoreSpan,
  type SpriteInstance,
  type StudioFilmLoop,
  type StudioFilmLoopSource,
  type StudioKeyframe,
  type StudioProjectV1,
  type StudioTrack,
} from './document';
import {
  studioSpanCastFrameAt,
  studioTrackSampler,
  type StudioSpriteKeyframeProjection,
} from './keyframes';
import { projectStudioSpriteProperties } from './sprite-properties';
import { spriteQuadBounds } from './sprite-quad';
import { isSpriteEdgeOn, spriteMatrix } from './sprite-registration';

export interface StudioFilmLoopCapture {
  name: string;
  sceneId: string;
  spanIds: readonly string[];
  firstFrame: number;
  endFrame: number;
  audioClipIds?: readonly string[];
  loop?: boolean;
  audio?: boolean;
  framing?: StudioFilmLoop['framing'];
}

export type StudioFilmLoopPatch = Partial<
  Pick<StudioFilmLoop, 'loop' | 'audio' | 'framing' | 'source' | 'bounds'>
> & { name?: string };

function invalid(path: string, message: string): never {
  throw new StudioDocumentError(422, 'STUDIO_INVALID_INPUT', path, message);
}

function editable(graph: Graph, path: string) {
  return getStudioProject(graph) ?? invalid(path, 'Open a Studio project first.');
}

function castLoop(project: StudioProjectV1, castId: string, path: string) {
  const member = project.cast.find((member) => member.id === castId);
  if (!member || member.content.kind !== 'filmLoop')
    invalid(path + '.castId', 'Choose a Film Loop from this Cast.');
  return { member, film: member.content };
}

function loopName(name: string, path: string) {
  if (typeof name !== 'string' || !name.trim()) invalid(path + '.name', 'Enter a Film Loop name.');
  return name.trim();
}

function selectedIds(ids: readonly string[], min: number, max: number, path: string) {
  if (
    !Array.isArray(ids) ||
    ids.length < min ||
    ids.length > max ||
    new Set(ids).size !== ids.length
  )
    invalid(path, 'Choose ' + min + '–' + max + ' distinct items.');
  return new Set(ids);
}

/** Sample only the occupied frames. A prepared sampler per property avoids
 * sorting or scanning dense animation keys for every frame of the loop. */
export function studioFilmLoopBounds(
  source: StudioFilmLoopSource,
  cast: readonly CastMember[],
  path = 'filmLoop.source',
): StudioFilmLoop['bounds'] {
  validateStudioFilmLoopSource(source, path);
  const members = new Map(cast.map((member) => [member.id, member.content]));
  const sprites = new Map(source.sprites.map((sprite) => [sprite.id, sprite]));
  const samplers = new Map<
    string,
    Map<StudioTrack['property'], ReturnType<typeof studioTrackSampler>>
  >();
  for (const track of source.tracks) {
    if (track.property === 'color') continue;
    const tracks = samplers.get(track.spanId) ?? new Map();
    tracks.set(track.property, studioTrackSampler(track));
    samplers.set(track.spanId, tracks);
  }
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const span of source.spans) {
    const sprite = sprites.get(span.spriteId)!;
    const tracks = samplers.get(span.id);
    for (let frame = 0; frame < span.endFrame - span.firstFrame; frame++) {
      const change = studioSpanCastFrameAt(span, frame);
      const content = members.get(change?.castId ?? sprite.castId);
      if (!content) invalid(path, 'A Film Loop references a missing Cast member.');
      const position = tracks?.get('position')?.(frame);
      const rotation = tracks?.get('rotation')?.(frame);
      const scale = tracks?.get('scale')?.(frame);
      const opacity = tracks?.get('opacity')?.(frame);
      const animation: StudioSpriteKeyframeProjection = {
        spanId: span.id,
        spriteId: sprite.id,
        position: typeof position === 'object' ? position : sprite.transform,
        rotationRad: typeof rotation === 'number' ? rotation : sprite.transform.rotationRad,
        scale: typeof scale === 'number' ? scale : 1,
        opacity: typeof opacity === 'number' ? opacity : sprite.opacity,
        widthScale: change?.widthScale,
        heightScale: change?.heightScale,
        drivers: {},
      };
      if (!animation.opacity) continue;
      const rendered = projectStudioSpriteProperties(sprite, content, { animation })!;
      if (isSpriteEdgeOn(rendered.transform)) continue;
      if (rendered.transform.quad) {
        const bounds = spriteQuadBounds(rendered.transform, rendered.scale);
        left = Math.min(left, bounds.left);
        top = Math.min(top, bounds.top);
        right = Math.max(right, bounds.right);
        bottom = Math.max(bottom, bounds.bottom);
        continue;
      }
      const { xPx, yPx, widthPx, heightPx } = rendered.transform;
      const { a, b, c, d } = spriteMatrix(rendered.transform);
      const hw = ((Math.abs(a) * widthPx + Math.abs(c) * heightPx) * rendered.scale) / 2;
      const hh = ((Math.abs(b) * widthPx + Math.abs(d) * heightPx) * rendered.scale) / 2;
      const x = xPx + widthPx / 2,
        y = yPx + heightPx / 2;
      left = Math.min(left, x - hw);
      top = Math.min(top, y - hh);
      right = Math.max(right, x + hw);
      bottom = Math.max(bottom, y + hh);
    }
  }
  if (left === Infinity) invalid(path, 'Choose a range with visible artwork.');
  const bounds = { xPx: left, yPx: top, widthPx: right - left, heightPx: bottom - top };
  validateStudioFilmLoopBounds(bounds, path + '.bounds');
  return bounds;
}

interface Cut {
  start: number;
  length: number;
}

/** Keep editable curves when all their keys survive. Otherwise sample the
 * source at integer Score frames, including a reversed track's leading hold.
 * Frames with no authored value still use the sprite's static property. */
function cutTrack(track: StudioTrack, { start, length }: Cut): StudioTrack {
  const end = start + length;
  if (track.keyframes.every((k) => k.frame >= start && k.frame < end))
    return start === 0
      ? track
      : { ...track, keyframes: track.keyframes.map((k) => ({ ...k, frame: k.frame - start })) };
  const existing = new Map(track.keyframes.map((key) => [key.frame, key]));
  const sample = studioTrackSampler(track);
  const keyframes: StudioKeyframe[] = [];
  // An authored value holds indefinitely after the last key (or before
  // the first in reverse). A cut wholly inside a hold needs just one key.
  let first = Infinity,
    last = -Infinity;
  for (const key of track.keyframes) {
    first = Math.min(first, key.frame);
    last = Math.max(last, key.frame);
  }
  const lo = track.reversedSampling ? Math.min(first, end - 1) : first;
  const hi = track.reversedSampling ? last : Math.max(last, start);
  for (let at = Math.max(start, lo); at < end && at <= hi; at++) {
    const value = sample(at);
    if (value === undefined) continue;
    const frame = at - start;
    const key = existing.get(at);
    keyframes.push(key ? { ...key, frame } : { id: crypto.randomUUID(), frame, value });
  }
  return { ...track, keyframes };
}

function cutSpan(span: ScoreSpan, first: number, end: number, cut: Cut): ScoreSpan {
  const firstFrame = Math.max(span.firstFrame - first, 0),
    endFrame = Math.min(end, span.endFrame) - first;
  const result = { ...span, firstFrame, endFrame };
  if (span.castFrames?.length) {
    const active = studioSpanCastFrameAt(span, cut.start);
    result.castFrames = span.castFrames
      .filter((change) => change.frame > cut.start && change.frame < cut.start + cut.length)
      .map((change) => ({ ...change, frame: change.frame - cut.start }));
    if (active) result.castFrames.unshift({ ...active, frame: 0 });
  }
  return result;
}

export function captureStudioFilmLoop(
  graph: Graph,
  input: StudioFilmLoopCapture,
  path = 'filmLoop',
) {
  const project = editable(graph, path);
  const { sceneId, firstFrame, endFrame, loop = true, audio = true, framing = 'scale' } = input;
  const name = loopName(input.name, path);
  const scene = project.scenes.find((s) => s.id === sceneId);
  if (!scene) invalid(path + '.sceneId', 'Choose a saved Score scene.');
  if (!Number.isSafeInteger(firstFrame) || firstFrame < 0 || firstFrame >= scene.frameCount)
    invalid(path + '.firstFrame', 'Choose a start frame in the scene.');
  const frameCount = endFrame - firstFrame;
  if (
    !Number.isSafeInteger(endFrame) ||
    endFrame > scene.frameCount ||
    frameCount <= 0 ||
    frameCount > studioFilmLoopLimits.frames
  )
    invalid(path + '.endFrame', 'Choose 1–3600 frames within this scene.');
  const ids = selectedIds(input.spanIds, 1, studioFilmLoopLimits.spans, path + '.spanIds');
  const audioIds = selectedIds(
    input.audioClipIds ?? [],
    0,
    studioFilmLoopLimits.audioClips,
    path + '.audioClipIds',
  );
  const selected = project.spans.filter((span) => ids.has(span.id));
  const channels = new Set(selected.map((span) => span.channelId));
  const sprites = new Set(selected.map((span) => span.spriteId));
  const rows = project.channels.filter((c) => c.sceneId === sceneId && channels.has(c.id));
  if (selected.length !== ids.size || rows.length !== channels.size)
    invalid(path + '.spanIds', 'Choose Score spans from this scene.');
  const cuts = new Map<string, Cut>();
  let total = 0;
  const spans = selected.map((span) => {
    const start = Math.max(firstFrame - span.firstFrame, 0);
    const length = Math.min(endFrame, span.endFrame) - Math.max(firstFrame, span.firstFrame);
    if (length <= 0)
      invalid(path + '.spanIds', 'Every selected span must overlap the capture range.');
    total += length;
    if (total > studioFilmLoopLimits.samples)
      invalid(path + '.spanIds', 'Choose at most 20000 active sprite frames.');
    const cut = { start, length };
    cuts.set(span.id, cut);
    return cutSpan(span, firstFrame, endFrame, cut);
  });
  const audioClips = (project.audioClips ?? [])
    .filter((clip) => audioIds.has(clip.id))
    .map((clip) => {
      if (clip.sceneId !== sceneId || clip.firstFrame >= endFrame || clip.endFrame <= firstFrame)
        invalid(
          path + '.audioClipIds',
          'Choose audio clips that overlap this capture in the same scene.',
        );
      const offsetFrames = (clip.offsetFrames ?? 0) + Math.max(0, firstFrame - clip.firstFrame);
      return {
        ...clip,
        firstFrame: Math.max(0, clip.firstFrame - firstFrame),
        endFrame: Math.min(endFrame, clip.endFrame) - firstFrame,
        ...(offsetFrames && { offsetFrames }),
      };
    });
  if (audioClips.length !== audioIds.size)
    invalid(path + '.audioClipIds', 'Choose saved Score audio clips.');
  if (
    project.propertyBindings?.some((b) => sprites.has(b.spriteId)) ||
    project.behaviorInstances?.some(
      (b) => sprites.has(b.spriteId) && (!b.spanId || ids.has(b.spanId)),
    )
  )
    invalid(path + '.spanIds', 'Choose artwork without model bindings or sprite scripts.');
  const source: StudioFilmLoopSource = {
    scene: { ...scene, frameCount },
    channels: rows,
    sprites: project.sprites.filter((s) => sprites.has(s.id)),
    spans,
    tracks: (project.tracks ?? [])
      .filter((t) => ids.has(t.spanId))
      .map((t) => cutTrack(t, cuts.get(t.spanId)!)),
    audioClips,
    stageLayerOrder: getStudioStageLayerOrder(project),
  };
  const references = studioFilmLoopCastIds(source);
  if (project.castBehaviors?.some((b) => references.has(b.castId)))
    invalid(path + '.spanIds', 'Choose artwork without Cast scripts.');
  const bounds = studioFilmLoopBounds(source, project.cast, path + '.source');
  const castId = crypto.randomUUID();
  const content: StudioFilmLoop = {
    kind: 'filmLoop',
    loop,
    audio,
    framing,
    bounds,
    source: structuredClone(source),
  };
  return {
    graph: withStudioProject(graph, {
      ...project,
      cast: [...project.cast, { id: castId, name, content }],
    }),
    castId,
  };
}

export function restoreStudioFilmLoop(
  graph: Graph,
  castId: string,
  sceneId: string,
  firstFrame: number,
  path = 'filmLoop',
) {
  const project = editable(graph, path);
  const {
    film: { source },
  } = castLoop(project, castId, path);
  const scene = project.scenes.find((item) => item.id === sceneId);
  if (!scene) invalid(path + '.sceneId', 'Choose a saved destination scene.');
  const endFrame = firstFrame + source.scene.frameCount;
  if (!Number.isSafeInteger(firstFrame) || firstFrame < 0 || !Number.isSafeInteger(endFrame))
    invalid(path + '.firstFrame', 'Choose a valid destination frame.');
  const saved = structuredClone(source);
  const ids = (rows: readonly { id: string }[]) =>
    new Map(rows.map(({ id }) => [id, crypto.randomUUID()]));
  const spriteIds = ids(saved.sprites),
    channelIds = ids(saved.channels),
    spanIds = ids(saved.spans);
  const channels = saved.channels.map((c) => ({ ...c, id: channelIds.get(c.id)!, sceneId }));
  const sprites = saved.sprites.map((s) => ({ ...s, id: spriteIds.get(s.id)! }));
  const spans = saved.spans.map((s) => ({
    ...s,
    id: spanIds.get(s.id)!,
    spriteId: spriteIds.get(s.spriteId)!,
    channelId: channelIds.get(s.channelId)!,
    firstFrame: firstFrame + s.firstFrame,
    endFrame: firstFrame + s.endFrame,
  }));
  const tracks = saved.tracks.map((t) => ({
    ...t,
    id: crypto.randomUUID(),
    spanId: spanIds.get(t.spanId)!,
    keyframes: t.keyframes.map((k) => ({ ...k, id: crypto.randomUUID() })),
  }));
  const clips = saved.audioClips.map((c) => ({
    ...c,
    id: crypto.randomUUID(),
    sceneId,
    firstFrame: c.firstFrame + firstFrame,
    endFrame: c.endFrame + firstFrame,
  }));
  return {
    graph: withStudioProject(graph, {
      ...project,
      scenes: project.scenes.map((s) =>
        s === scene && s.frameCount < endFrame ? { ...s, frameCount: endFrame } : s,
      ),
      channels: [...project.channels, ...channels],
      sprites: [...project.sprites, ...sprites],
      spans: [...project.spans, ...spans],
      ...(tracks.length && { tracks: [...(project.tracks ?? []), ...tracks] }),
      ...(clips.length && { audioClips: [...(project.audioClips ?? []), ...clips] }),
    }),
    spanIds: spans.map((s) => s.id),
    audioClipIds: clips.map((c) => c.id),
  };
}

export function updateStudioFilmLoop(
  graph: Graph,
  castId: string,
  patch: StudioFilmLoopPatch,
  path = 'filmLoop',
): Graph {
  const project = editable(graph, path);
  const { member, film } = castLoop(project, castId, path);
  if (
    !patch ||
    typeof patch !== 'object' ||
    Array.isArray(patch) ||
    Object.keys(patch).some(
      (k) => !['name', 'loop', 'audio', 'framing', 'source', 'bounds'].includes(k),
    )
  )
    invalid(path, 'Choose Film Loop settings.');
  const { name = member.name, ...changes } = patch;
  const nextName = loopName(name, path);
  const content = { ...film, ...changes };
  if (changes.source && !Object.hasOwn(changes, 'bounds'))
    content.bounds = studioFilmLoopBounds(changes.source, project.cast, path + '.source');
  validateStudioCastContent(content, path);
  if (member.name === nextName && stableJson(content) === stableJson(film)) return graph;
  const next = { ...member, name: nextName, content: structuredClone(content) };
  return withStudioProject(graph, {
    ...project,
    cast: project.cast.map((m) => (m === member ? next : m)),
  });
}

export function setStudioSpriteFilmLoop(
  graph: Graph,
  spriteId: string,
  settings: SpriteInstance['filmLoop'] | null,
  path = 'filmLoop',
): Graph {
  const project = editable(graph, path);
  const sprite = project.sprites.find((item) => item.id === spriteId);
  if (!sprite || !project.cast.some((m) => m.id === sprite.castId && m.content.kind === 'filmLoop'))
    invalid(path + '.spriteId', 'Choose a Film Loop sprite.');
  if (settings !== null) validateStudioSpriteFilmLoop(settings, path + '.settings');
  const { filmLoop, ...rest } = sprite;
  if (stableJson(filmLoop ?? null) === stableJson(settings)) return graph;
  const updated = settings === null ? rest : { ...rest, filmLoop: { ...settings } };
  return withStudioProject(graph, {
    ...project,
    sprites: project.sprites.map((s) => (s === sprite ? updated : s)),
  });
}
