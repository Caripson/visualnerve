import { getBehaviorLibrary } from '../behaviors/document';
import { studioEventComparisonRemovalMessage } from './behavior-event-usage';
import { studioMessageRecipientSource } from './behavior-references';
import { markerReferences } from './score-authoring';
import type { StudioTransitionPoint } from './score-transitions';
import {
  remapCopiedBehaviors,
  scoreClipboardDependencies,
  checkScoreClipboardDependencies,
} from './score-clipboard';
import {
  sliceScoreSpan,
  closeScoreSpanFrames,
  insertScoreSpanFrames,
  scoreFrameSampleLimit,
} from './score-frame-spans';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import {
  getStudioProject,
  type StudioProjectV1,
  type StudioPalettePoint,
  type ScoreSpan,
  type StudioTrack,
  type StudioAudioClip,
  type ScoreChannel,
  type StudioScoreCue,
  type StudioMarker,
} from './document';

// Cutting a fade down to one frame leaves room only for its two endpoints.
function fitPaletteFade(point: StudioPalettePoint, fadeFrames: number): StudioPalettePoint {
  const clipped = { ...point, fadeFrames };
  if (fadeFrames < 2) delete clipped.fadeVia;
  return clipped;
}

export const studioFrameEffects = [
  'markers',
  'cue',
  'frameCode',
  'tempo',
  'palette',
  'transition',
  'audio',
] as const;
export type StudioFrameEffect = (typeof studioFrameEffects)[number];

export interface StudioFrameSelection {
  sceneId: string;
  firstFrame: number;
  endFrame: number;
  channelIds?: string[];
  effects?: StudioFrameEffect[];
}

export type StudioFrameAction =
  | { kind: 'insert'; selection: StudioFrameSelection; count: number }
  | { kind: 'delete' | 'cut' | 'copy'; selection: StudioFrameSelection; shift: boolean }
  | {
      kind: 'paste';
      sceneId: string;
      frame: number;
      channelId?: string;
      shift: boolean;
      truncate?: boolean;
    };

export interface StudioFrameClipboardInfo {
  count: number;
  channelCount: number;
  whole: boolean;
}

function projectOf(graph: Graph) {
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  return project;
}

function readSelection(project: StudioProjectV1, selection: StudioFrameSelection) {
  const { sceneId, firstFrame, endFrame, channelIds, effects } = selection;
  const scene = project.scenes.find((s) => s.id === sceneId);
  if (
    !scene ||
    !Number.isSafeInteger(firstFrame) ||
    !Number.isSafeInteger(endFrame) ||
    firstFrame < 0 ||
    firstFrame >= endFrame ||
    endFrame > scene.frameCount
  )
    throw new StorageError(422, 'Choose one or more frames within this Score scene.');
  const whole = channelIds === undefined && effects === undefined;
  const all = project.channels.filter((c) => c.sceneId === sceneId);
  const firstChannel = channelIds ? all.findIndex((c) => c.id === channelIds[0]) : 0;
  if (
    channelIds &&
    (!channelIds.length ||
      firstChannel < 0 ||
      channelIds.some((id, i) => all[firstChannel + i]?.id !== id))
  )
    throw new StorageError(422, 'Choose consecutive channels in Score order in this scene.');
  if (
    effects &&
    (!effects.length ||
      effects.length !== new Set(effects).size ||
      effects.some((name) => !studioFrameEffects.includes(name)))
  )
    throw new StorageError(422, 'Choose distinct Score effects rows.');
  const channels = whole ? all : all.slice(firstChannel, firstChannel + (channelIds?.length ?? 0));
  return {
    sceneId,
    whole,
    firstFrame,
    endFrame,
    channels,
    firstChannel,
    ids: new Set(channels.map((c) => c.id)),
    effects: new Set(whole ? studioFrameEffects : (effects ?? [])),
  };
}

type SampleBudget = { remaining: number };
type TimedItem = { firstFrame: number; endFrame: number };
type Point = { sceneId: string; frame: number };
function overlaps(a: TimedItem, b: TimedItem) {
  return a.firstFrame < b.endFrame && a.endFrame > b.firstFrame;
}
function shiftItem<T extends TimedItem>(item: T, delta: number): T {
  return delta
    ? { ...item, firstFrame: item.firstFrame + delta, endFrame: item.endFrame + delta }
    : item;
}
function audioSegment(
  clip: StudioAudioClip,
  first: number,
  end: number,
  delta: number,
  fresh = false,
): StudioAudioClip {
  const offset = (clip.offsetFrames ?? 0) + (first - clip.firstFrame);
  return {
    ...clip,
    firstFrame: first + delta,
    endFrame: end + delta,
    ...(fresh && { id: crypto.randomUUID() }),
    ...(offset && { offsetFrames: offset }),
  };
}

function spanTools(project: StudioProjectV1, budget: SampleBudget) {
  const media = new Set(
    project.cast
      .filter(
        ({ content }) =>
          content.kind === 'filmLoop' || content.kind === 'media' || content.kind === 'animatedGif',
      )
      .map((c) => c.id),
  );
  const timed = new Set(project.sprites.filter((s) => media.has(s.castId)).map((s) => s.id));
  const bySpan = new Map<string, StudioTrack[]>();
  for (const track of project.tracks ?? []) {
    const group = bySpan.get(track.spanId);
    if (group) group.push(track);
    else bySpan.set(track.spanId, [track]);
  }
  const tracksFor = (s: ScoreSpan) => bySpan.get(s.id) ?? [];
  function slice(s: ScoreSpan, start: number, end: number, delta = 0, fresh = false) {
    const part = sliceScoreSpan(s, tracksFor(s), start, end, start + delta, fresh, budget);
    if (timed.has(s.spriteId) && start > s.firstFrame)
      part.span.sourceOffsetFrames = (s.sourceOffsetFrames ?? 0) + (start - s.firstFrame);
    return part;
  }
  return { tracksFor, timed, slice };
}

export function copyStudioFrames(
  graph: Graph,
  selection: StudioFrameSelection,
  budget: SampleBudget = { remaining: scoreFrameSampleLimit },
) {
  const project = projectOf(graph);
  const range = readSelection(project, selection);
  // Only copied authoring values, never asset bytes or a previous workspace.
  return structuredClone(collectFrames(graph, project, range, budget));
}

function collectFrames(
  graph: Graph,
  project: StudioProjectV1,
  range: ReturnType<typeof readSelection>,
  budget: SampleBudget,
  source = project,
  effectEnd = range.endFrame,
) {
  const { sceneId, firstFrame, endFrame, whole, channels, firstChannel, ids, effects } = range;
  const tools = spanTools(source, budget);
  const spans: ScoreSpan[] = [];
  const tracks: StudioTrack[] = [];
  for (const s of source.spans) {
    if (!ids.has(s.channelId) || !overlaps(s, range)) continue;
    const clipped = tools.slice(
      s,
      Math.max(firstFrame, s.firstFrame),
      Math.min(endFrame, s.endFrame),
      -firstFrame,
    );
    spans.push(clipped.span);
    tracks.push(...clipped.tracks);
  }
  const spriteIds = new Set(spans.map((s) => s.spriteId));
  const spanIds = new Set(spans.map((s) => s.id));
  const points = <T extends Point>(lane: StudioFrameEffect, items?: readonly T[]) =>
    effects.has(lane)
      ? (items ?? [])
          .filter((p) => p.sceneId === sceneId && firstFrame <= p.frame && p.frame < endFrame)
          .map((p) => ({ ...p, frame: p.frame - firstFrame }))
      : [];
  const frameBehaviors = points('frameCode', source.frameBehaviors);
  const behaviorInstances = (source.behaviorInstances ?? []).filter(
    (b) => spriteIds.has(b.spriteId) && (!b.spanId || spanIds.has(b.spanId)),
  );
  const sprites = source.sprites.filter((s) => spriteIds.has(s.id));
  const propertyBindings = (source.propertyBindings ?? []).filter((b) => spriteIds.has(b.spriteId));
  const markers = points('markers', source.markers);
  const palettePoints = points('palette', source.palettePoints).map((point) =>
    point.fadeFrames
      ? fitPaletteFade(point, Math.min(point.fadeFrames, effectEnd - firstFrame - point.frame))
      : point,
  );
  const dependencies = scoreClipboardDependencies(
    graph,
    project,
    sceneId,
    spans,
    sprites,
    propertyBindings,
    behaviorInstances,
    frameBehaviors,
    new Set(markers.map((m) => m.id)),
    palettePoints,
  );
  const count = endFrame - firstFrame;
  const info: StudioFrameClipboardInfo = { count, channelCount: channels.length, whole };
  const transitions = points('transition', source.transitionPoints);
  // Only a whole-frame copy includes the referenced Stage artwork. A copy
  // of the effect row alone keeps its link to the original source picture.
  const localSources = new Map<string, number>();
  if (whole)
    for (const { id, from } of transitions)
      if (from?.sceneId === sceneId && from.frame >= firstFrame && from.frame < endFrame)
        localSources.set(id, from.frame - firstFrame);
  return {
    diagramId: graph.diagram.id,
    sceneId,
    info,
    channels,
    firstChannel,
    effects,
    spans,
    tracks,
    sprites,
    behaviorInstances,
    frameBehaviors,
    dependencies,
    propertyBindings,
    markers,
    cues: points('cue', source.cues),
    tempoPoints: points('tempo', source.tempoPoints),
    palettePoints,
    paletteBase: palettePoints.length ? project.paletteCastId : undefined,
    localSources,
    transitionPoints: transitions.map((p) => ({
      ...p,
      durationFrames: Math.min(p.durationFrames, effectEnd - firstFrame - p.frame),
    })),
    audioClips: effects.has('audio')
      ? (source.audioClips ?? [])
          .filter((c) => c.sceneId === sceneId && overlaps(c, range))
          .map((c) =>
            audioSegment(
              c,
              Math.max(firstFrame, c.firstFrame),
              Math.min(endFrame, c.endFrame),
              -firstFrame,
            ),
          )
      : [],
  };
}
export type StudioFrameClipboard = ReturnType<typeof copyStudioFrames>;

interface Splice {
  sceneId: string;
  from: number;
  to: number;
  put: number;
  extend: boolean;
  ids: Set<string>;
  effects: Set<StudioFrameEffect>;
  whole: boolean;
}
function deltaOf(edit: Splice) {
  return edit.put - (edit.to - edit.from);
}

function spliceAudio(clips: StudioAudioClip[], edit: Splice, splitIds: Map<string, string>) {
  const { sceneId, from, to } = edit;
  const delta = deltaOf(edit);
  return clips.flatMap((c) => {
    if (c.sceneId !== sceneId || c.endFrame <= from) return [c];
    if (c.firstFrame >= to) return [shiftItem(c, delta)];
    const parts: StudioAudioClip[] = [];
    if (c.firstFrame < from) parts.push(audioSegment(c, c.firstFrame, from, 0));
    if (c.endFrame > to) {
      const after = audioSegment(c, to, c.endFrame, delta, !!parts.length);
      if (parts.length) splitIds.set(c.id, after.id);
      parts.push(after);
    }
    return parts;
  });
}

function freshIds(items: readonly { id: string }[]) {
  return new Map(items.map((item) => [item.id, crypto.randomUUID()]));
}

// Work against the pre-edit coordinates. A cut through a normal tween can be
// joined. Clearing or making room needs two separate runs of exposure. Media
// also needs two pieces when deleting an interior source interval.
function spliceSprites(graph: Graph, project: StudioProjectV1, edit: Splice, budget: SampleBudget) {
  const { ids, from, to, put, extend } = edit;
  const delta = deltaOf(edit);
  const { tracksFor, timed, slice } = spanTools(project, budget);
  const spans: ScoreSpan[] = [];
  const replaced = new Set<string>();
  const replacementTracks: StudioTrack[] = [];
  const splitIds = new Map<string, string>();
  const removed = new Set<string>();
  const unplaced = new Set<string>();
  function write(part: { span: ScoreSpan; tracks: StudioTrack[] }) {
    spans.push(part.span);
    replacementTracks.push(...part.tracks);
  }
  for (const s of project.spans) {
    // Do not advance timed sources through the inserted gap. Resume at
    // the same source frame as any separately authored audio.
    const stretch = extend && !timed.has(s.spriteId);
    if (!ids.has(s.channelId) || s.endFrame < from || (!stretch && s.endFrame === from)) {
      spans.push(s);
      continue;
    }
    if (s.firstFrame >= to) {
      spans.push(shiftItem(s, delta));
      continue;
    }
    replaced.add(s.id);
    if (stretch) {
      write(insertScoreSpanFrames(s, tracksFor(s), from, put, budget));
      continue;
    }
    const before = s.firstFrame < from;
    const after = s.endFrame > to;
    if (before && after && !put && !timed.has(s.spriteId)) {
      write(closeScoreSpanFrames(s, tracksFor(s), from, to, budget));
      continue;
    }
    if (before) write(slice(s, s.firstFrame, from));
    if (after) {
      const part = slice(s, to, s.endFrame, delta, before);
      write(part);
      if (before) splitIds.set(s.id, part.span.id);
    }
    if (!before && !after) {
      removed.add(s.id);
      unplaced.add(s.spriteId);
    }
  }
  // An orphaned timed sprite would otherwise become visible in every scene.
  for (const span of spans) unplaced.delete(span.spriteId);
  const retained = (project.behaviorInstances ?? []).filter(
    (b) => !unplaced.has(b.spriteId) && !(b.spanId && removed.has(b.spanId)),
  );
  const splitBindings = retained.filter((b) => b.spanId && splitIds.has(b.spanId));
  const copied = remapCopiedBehaviors(graph, splitBindings, {
    sprites: new Map(splitBindings.map((b) => [b.spriteId, b.spriteId])),
    spans: splitIds,
    behaviorInstances: freshIds(splitBindings),
  });
  const result: StudioProjectV1 = { ...project, spans };
  if (project.tracks && replaced.size)
    result.tracks = [
      ...project.tracks.filter((t) => !replaced.has(t.spanId)),
      ...replacementTracks,
    ];
  if (project.behaviorInstances) result.behaviorInstances = [...retained, ...copied.bindings];
  if (unplaced.size) {
    result.sprites = project.sprites.filter((s) => !unplaced.has(s.id));
    if (project.propertyBindings)
      result.propertyBindings = project.propertyBindings.filter((b) => !unplaced.has(b.spriteId));
  }
  return {
    project: result,
    graph: copied.graph,
    rewritten: copied.rewrittenBehaviorCount,
    splitIds,
  };
}

function splicePoints<T extends Point>(items: T[], edit: Splice): T[] {
  const { sceneId, from, to } = edit;
  const delta = deltaOf(edit);
  return items
    .filter((p) => p.sceneId !== sceneId || p.frame < from || p.frame >= to)
    .map((p) =>
      p.sceneId === sceneId && p.frame >= to && delta ? { ...p, frame: p.frame + delta } : p,
    );
}

function moveTransitionSource(point: StudioTransitionPoint, edit: Splice) {
  const { from } = point;
  const delta = deltaOf(edit);
  if (!edit.whole || !delta || from?.sceneId !== edit.sceneId || from.frame < edit.from)
    return point;
  if (from.frame < edit.to)
    throw new StorageError(
      422,
      `Frame ${from.frame} supplies a transition picture. Change or remove the transition before deleting this frame.`,
    );
  return { ...point, from: { ...from, frame: from.frame + delta } };
}

function spliceEffects(project: StudioProjectV1, edit: Splice, splitSpans: Map<string, string>) {
  const { effects, sceneId, from, to } = edit;
  if (effects.has('markers') && project.markers)
    project.markers = splicePoints(project.markers, edit);
  if (effects.has('cue') && project.cues) project.cues = splicePoints(project.cues, edit);
  if (effects.has('tempo') && project.tempoPoints)
    project.tempoPoints = splicePoints(project.tempoPoints, edit);
  if (effects.has('frameCode') && project.frameBehaviors)
    project.frameBehaviors = splicePoints(project.frameBehaviors, edit);
  const splitAudio = new Map<string, string>();
  if (effects.has('audio') && project.audioClips)
    project.audioClips = spliceAudio(project.audioClips, edit, splitAudio);
  // Splitting a recording keeps the original ID on the left. Waits on
  // the right still address the same absolute time in the same original.
  if (project.cues && (splitSpans.size || splitAudio.size))
    project.cues = project.cues.map((cue) => {
      const { action } = cue;
      if (action.kind !== 'waitMedia' || cue.frame < from + edit.put) return cue;
      const targetId = (action.target === 'audio' ? splitAudio : splitSpans).get(action.targetId);
      return targetId ? { ...cue, action: { ...action, targetId } } : cue;
    });
  // Inserting time extends a fade. A paste interrupts it, whereas removing
  // time shortens it by the intersecting duration.
  function durationAfterSplice(p: Point, duration: number) {
    const last = p.frame + duration;
    if (p.sceneId !== sceneId || p.frame >= from || last < from) return duration;
    const nextLast = edit.extend
      ? last + edit.put
      : edit.put
        ? from
        : Math.max(from, last - (to - from));
    return nextLast - p.frame;
  }
  if (effects.has('palette') && project.palettePoints) {
    const points = project.palettePoints.map((p) =>
      p.fadeFrames ? fitPaletteFade(p, durationAfterSplice(p, p.fadeFrames)) : p,
    );
    project.palettePoints = splicePoints(points, edit);
  }
  if (effects.has('transition') && project.transitionPoints) {
    const points = project.transitionPoints.map((p) => ({
      ...p,
      durationFrames: durationAfterSplice(p, p.durationFrames),
    }));
    project.transitionPoints = splicePoints(points, edit).map((p) => moveTransitionSource(p, edit));
  }
}

// One common end keeps all destination rows synchronized, even if the
// clipboard begins with blank cells or an occupied row is currently hidden.
function emptyFrames(project: StudioProjectV1, edit: Splice, end: number) {
  const { sceneId, effects, ids, from } = edit;
  const block = (first: number, last = first) => {
    if (last >= from) end = Math.min(end, first);
  };
  for (const span of project.spans)
    if (ids.has(span.channelId)) block(span.firstFrame, span.endFrame - 1);
  if (effects.has('audio'))
    for (const clip of project.audioClips ?? [])
      if (clip.sceneId === sceneId) block(clip.firstFrame, clip.endFrame - 1);
  if (effects.has('palette'))
    for (const p of project.palettePoints ?? [])
      if (p.sceneId === sceneId) block(p.frame, p.frame + (p.fadeFrames ?? 0));
  if (effects.has('transition'))
    for (const p of project.transitionPoints ?? [])
      if (p.sceneId === sceneId) block(p.frame, p.frame + p.durationFrames);
  function points(lane: StudioFrameEffect, entries?: Point[]) {
    if (!effects.has(lane)) return;
    for (const p of entries ?? []) if (p.sceneId === sceneId) block(p.frame);
  }
  points('cue', project.cues);
  points('frameCode', project.frameBehaviors);
  points('markers', project.markers);
  points('tempo', project.tempoPoints);
  return Math.max(0, end - from);
}

function fitFrameCopy(
  graph: Graph,
  project: StudioProjectV1,
  clip: StudioFrameClipboard,
  room: number,
  budget: SampleBudget,
) {
  if (
    clip.info.count <= room &&
    clip.palettePoints.every((p) => p.frame + (p.fadeFrames ?? 0) < room) &&
    clip.transitionPoints.every((p) => p.frame + p.durationFrames < room)
  )
    return clip;
  // Read only the original snapshot, including after a cut. The first
  // occupied frame cannot be used even as the end of a fade.
  const part = collectFrames(
    graph,
    project,
    {
      sceneId: clip.sceneId,
      firstFrame: 0,
      endFrame: Math.min(room, clip.info.count),
      whole: clip.info.whole,
      channels: clip.channels,
      firstChannel: clip.firstChannel,
      ids: new Set(clip.channels.map((c) => c.id)),
      effects: clip.effects,
    },
    budget,
    { ...project, ...clip },
    room - 1,
  );
  if (part.palettePoints.some((p) => p.fadeFrames === 0))
    throw new StorageError(422, 'The pasted palette fade needs another empty frame to finish.');
  if (part.transitionPoints.some((p) => p.durationFrames < 1))
    throw new StorageError(422, 'The pasted transition needs another empty frame to finish.');
  // Never redirect a copied transition, cue or script to its original target simply
  // because the target fell outside the fitted selection.
  const markers = new Set(clip.markers.map((p) => p.id));
  const kept = new Set(part.markers.map((p) => p.id));
  const dependencies = new Set(clip.dependencies.map((d) => d.kind + ':' + d.id));
  if (
    part.transitionPoints.some(({ id }) => (clip.localSources.get(id) ?? -1) >= part.info.count) ||
    part.cues.some(
      ({ action }) => action.markerId && markers.has(action.markerId) && !kept.has(action.markerId),
    ) ||
    part.dependencies.some((d) => !dependencies.has(d.kind + ':' + d.id))
  )
    throw new StorageError(
      422,
      'A copied target would fall outside the empty frames. Choose a longer gap or shift later frames.',
    );
  return { ...part, localSources: clip.localSources };
}

function destination(
  project: StudioProjectV1,
  clipboard: StudioFrameClipboard,
  target: Extract<StudioFrameAction, { kind: 'paste' }>,
) {
  const { sceneId, frame, shift, channelId, truncate } = target;
  if (shift && truncate)
    throw new StorageError(422, 'Fit empty frames without shifting later frames.');
  const { count, whole, channelCount } = clipboard.info;
  const scene = project.scenes.find((s) => s.id === sceneId);
  if (
    !scene ||
    !Number.isSafeInteger(frame) ||
    frame < 0 ||
    frame > scene.frameCount ||
    (!shift && !truncate && frame + count > scene.frameCount)
  )
    throw new StorageError(
      422,
      'Choose a paste position that fits in this scene or shift later frames.',
    );
  const rows = project.channels.filter((c) => c.sceneId === sceneId);
  const first =
    channelId === undefined ? clipboard.firstChannel : rows.findIndex((c) => c.id === channelId);
  if (channelId !== undefined && (whole || !channelCount || first < 0))
    throw new StorageError(
      422,
      'Choose a destination channel only for a selection of sprite channels.',
    );
  const added: ScoreChannel[] = [];
  if (whole)
    for (let i = rows.length; i < channelCount; i++)
      added.push({ ...clipboard.channels[i], id: crypto.randomUUID(), sceneId });
  const channels = [...rows, ...added];
  if (first + channelCount > channels.length)
    throw new StorageError(422, 'Choose a destination with enough consecutive sprite channels.');
  const channelMap = new Map(clipboard.channels.map((c, i) => [c.id, channels[first + i].id]));
  const edit: Splice = {
    sceneId,
    from: frame,
    to: shift ? frame : frame + count,
    put: count,
    extend: false,
    whole,
    ids: new Set(whole ? channels.map((c) => c.id) : channelMap.values()),
    effects: clipboard.effects,
  };
  if (truncate) {
    const room = emptyFrames(project, edit, scene.frameCount);
    if (!room) throw new StorageError(422, 'Choose an empty start frame on all destination rows.');
    edit.put = Math.min(count, room);
    edit.to = frame + edit.put;
    return { edit, added, channelMap, room };
  }
  return { edit, added, channelMap, room: undefined };
}

function appendFrames(
  graph: Graph,
  project: StudioProjectV1,
  source: StudioFrameClipboard,
  edit: Splice,
  channelMap: Map<string, string>,
) {
  const { sceneId, from } = edit;
  const markers = freshIds(source.markers);
  const sprites = freshIds(source.sprites);
  const spans = freshIds(source.spans);
  const audio = freshIds(source.audioClips);
  const newTime = <T extends Point & { id: string }>(point: T): T => ({
    ...point,
    id: crypto.randomUUID(),
    sceneId,
    frame: point.frame + from,
  });
  const names = new Set(
    project.markers?.filter((p) => p.sceneId === sceneId).map((p) => p.name.trim()),
  );
  const markerCopies = source.markers.map((p): StudioMarker => {
    let name = p.name;
    for (let i = 2; names.has(name.trim()); i++) name = p.name.trim() + ' (' + i + ')';
    names.add(name.trim());
    return { ...p, id: markers.get(p.id)!, sceneId, frame: p.frame + from, name };
  });
  const cues = source.cues.map((p): StudioScoreCue => {
    const action = { ...p.action };
    if (action.markerId) action.markerId = markers.get(action.markerId) ?? action.markerId;
    if (action.kind === 'waitMedia') {
      const targets = action.target === 'audio' ? audio : spans;
      action.targetId = targets.get(action.targetId) ?? action.targetId;
    }
    return { ...newTime(p), action };
  });
  const behaviorCopies = remapCopiedBehaviors(
    graph,
    source.behaviorInstances,
    {
      sprites,
      spans,
      markers,
      scenes: new Map([[source.sceneId, sceneId]]),
      behaviorInstances: freshIds(source.behaviorInstances),
      frameBehaviors: freshIds(source.frameBehaviors),
    },
    source.frameBehaviors,
  );
  project.sprites = [
    ...project.sprites,
    ...source.sprites.map((s) => ({ ...s, id: sprites.get(s.id)! })),
  ];
  project.spans = [
    ...project.spans,
    ...source.spans.map((s) => ({
      ...shiftItem(s, from),
      id: spans.get(s.id)!,
      spriteId: sprites.get(s.spriteId)!,
      channelId: channelMap.get(s.channelId)!,
    })),
  ];
  if (source.tracks.length)
    project.tracks = [
      ...(project.tracks ?? []),
      ...source.tracks.map((t) => ({
        ...t,
        id: crypto.randomUUID(),
        spanId: spans.get(t.spanId)!,
        keyframes: t.keyframes.map((k) => ({ ...k, id: crypto.randomUUID() })),
      })),
    ];
  if (source.propertyBindings.length)
    project.propertyBindings = [
      ...(project.propertyBindings ?? []),
      ...source.propertyBindings.map((b) => ({
        ...b,
        id: crypto.randomUUID(),
        spriteId: sprites.get(b.spriteId)!,
      })),
    ];
  if (behaviorCopies.bindings.length)
    project.behaviorInstances = [...(project.behaviorInstances ?? []), ...behaviorCopies.bindings];
  if (behaviorCopies.frames.length)
    project.frameBehaviors = [
      ...(project.frameBehaviors ?? []),
      ...behaviorCopies.frames.map((b) => ({ ...b, frame: b.frame + from })),
    ];
  if (markerCopies.length) project.markers = [...(project.markers ?? []), ...markerCopies];
  if (cues.length) project.cues = [...(project.cues ?? []), ...cues];
  if (source.tempoPoints.length)
    project.tempoPoints = [...(project.tempoPoints ?? []), ...source.tempoPoints.map(newTime)];
  if (source.palettePoints.length)
    project.palettePoints = [
      ...(project.palettePoints ?? []),
      ...source.palettePoints.map(newTime),
    ];
  if (source.transitionPoints.length)
    project.transitionPoints = [
      ...(project.transitionPoints ?? []),
      ...source.transitionPoints.map((point) => {
        const offset = source.localSources.get(point.id);
        const placed = newTime(point);
        return offset === undefined
          ? moveTransitionSource(placed, edit)
          : { ...placed, from: { sceneId, frame: from + offset } };
      }),
    ];
  if (source.audioClips.length)
    project.audioClips = [
      ...(project.audioClips ?? []),
      ...source.audioClips.map((c) => ({
        ...shiftItem(c, from),
        id: audio.get(c.id)!,
        sceneId,
      })),
    ];
  return { graph: behaviorCopies.graph, rewritten: behaviorCopies.rewrittenBehaviorCount };
}

function fitScene(project: StudioProjectV1, edit: Splice) {
  const { sceneId, whole, from, put } = edit;
  const scene = project.scenes.find((s) => s.id === sceneId)!;
  let frames = Math.max(1, scene.frameCount + (whole ? deltaOf(edit) : 0));
  if (!whole) {
    // A row operation does not move the rest of the scene or shorten it.
    frames = Math.max(frames, from + put);
    for (const s of project.spans)
      if (edit.ids.has(s.channelId)) frames = Math.max(frames, s.endFrame);
    for (const clip of project.audioClips ?? [])
      if (clip.sceneId === sceneId) frames = Math.max(frames, clip.endFrame);
    for (const points of [
      project.markers,
      project.frameBehaviors,
      project.tempoPoints,
      project.palettePoints,
      project.cues,
      project.transitionPoints,
    ])
      for (const point of points ?? [])
        if (point.sceneId === sceneId) frames = Math.max(frames, point.frame + 1);
    for (const point of project.palettePoints ?? [])
      if (
        point.sceneId === sceneId &&
        point.fadeFrames &&
        (edit.extend || point.frame >= from + put)
      )
        frames = Math.max(frames, point.frame + point.fadeFrames + 1);
    for (const point of project.transitionPoints ?? [])
      if (point.sceneId === sceneId && (edit.extend || point.frame >= from + put))
        frames = Math.max(frames, point.frame + point.durationFrames + 1);
  }
  if (!Number.isSafeInteger(frames))
    throw new StorageError(422, 'The edited Score would exceed its frame limit.');
  if (frames !== scene.frameCount)
    project.scenes = project.scenes.map((s) =>
      s.id === sceneId ? { ...s, frameCount: frames } : s,
    );
  // A cut at the end can take the entire tail of an effect with it.
  if (project.palettePoints && edit.effects.has('palette'))
    project.palettePoints = project.palettePoints.map((p) => {
      if (p.sceneId !== sceneId || !p.fadeFrames || p.frame + p.fadeFrames < frames) return p;
      const fadeFrames = frames - p.frame - 1;
      if (fadeFrames > 0) return fitPaletteFade(p, fadeFrames);
      if (put && !edit.extend && p.frame >= from && p.frame < from + put)
        throw new StorageError(
          422,
          'A pasted palette fade needs a frame after its start. Paste earlier or add a frame at the end of the scene.',
        );
      // The starting frame survived, so retain its palette as a switch.
      const point = { ...p };
      delete point.fadeFrames;
      delete point.fadeVia;
      return point;
    });
  if (project.transitionPoints && edit.effects.has('transition'))
    project.transitionPoints = project.transitionPoints.flatMap((p) => {
      if (p.sceneId !== sceneId || p.frame + p.durationFrames < frames) return [p];
      if (put && !edit.extend && p.frame >= from && p.frame < from + put && p.frame === frames - 1)
        throw new StorageError(
          422,
          'A pasted transition needs a frame after its start. Paste earlier or add a frame at the end of the scene.',
        );
      const durationFrames = frames - p.frame - 1;
      return durationFrames > 0 ? [{ ...p, durationFrames }] : [];
    });
}

function protectReferences(graph: Graph, before: StudioProjectV1, project: StudioProjectV1) {
  const markers = new Set(project.markers?.map((p) => p.id));
  const removedMarkers = new Set(
    before.markers?.filter((p) => !markers.has(p.id)).map((p) => p.id),
  );
  if (removedMarkers.size) {
    const refs = markerReferences(graph, project, removedMarkers);
    if (refs.length)
      throw new StorageError(
        422,
        'A marker in these frames is still used by ' +
          refs.join(', ') +
          '. Retarget the reference before removing it.',
      );
  }
  const sprites = new Set(project.sprites.map((s) => s.id));
  const removed = new Set(before.sprites.filter((s) => !sprites.has(s.id)).map((s) => s.id));
  if (removed.size) {
    const sender = studioMessageRecipientSource(
      project,
      getBehaviorLibrary(graph).definitions,
      removed,
    );
    if (sender)
      throw new StorageError(
        422,
        'A sprite in these frames is still used by “' +
          sender.name +
          '”. Retarget the reference before removing it.',
      );
  }
  const issue = studioEventComparisonRemovalMessage(graph, before, project);
  if (issue) throw new StorageError(422, issue);
}

export function editStudioFrames(
  graph: Graph,
  action: StudioFrameAction,
  clipboard?: StudioFrameClipboard,
  budget: SampleBudget = { remaining: scoreFrameSampleLimit },
) {
  const before = projectOf(graph);
  let edit: Splice;
  let paste: ReturnType<typeof destination> | undefined;
  let copied: StudioFrameClipboard | undefined;
  if (action.kind === 'paste') {
    if (!clipboard || clipboard.diagramId !== graph.diagram.id)
      throw new StorageError(422, 'Copy frames in this Studio project before pasting.');
    if (clipboard.palettePoints.length && before.paletteCastId !== clipboard.paletteBase)
      throw new StorageError(409, 'The movie palette changed. Copy the palette points again.');
    checkScoreClipboardDependencies(graph, before, clipboard.dependencies);
    paste = destination(before, clipboard, action);
    edit = paste.edit;
    if (paste.room !== undefined)
      clipboard = fitFrameCopy(graph, before, clipboard, paste.room, budget);
  } else {
    const { selection } = action;
    const { sceneId, whole, firstFrame, endFrame, ids, effects } = readSelection(before, selection);
    if (action.kind === 'copy' || action.kind === 'cut') {
      copied = copyStudioFrames(graph, selection, budget);
      if (action.kind === 'copy') return { graph, copied, rewritten: 0, pastedFrames: undefined };
    }
    const base = { sceneId, whole, ids, effects };
    if (action.kind === 'insert') {
      if (!Number.isSafeInteger(action.count) || action.count < 1)
        throw new StorageError(422, 'Insert at least one whole frame.');
      edit = { ...base, from: firstFrame + 1, to: firstFrame + 1, put: action.count, extend: true };
    } else
      edit = {
        ...base,
        from: firstFrame,
        to: endFrame,
        put: action.shift ? 0 : endFrame - firstFrame,
        extend: false,
      };
  }
  if (!Number.isSafeInteger(edit.from + edit.put))
    throw new StorageError(422, 'The edited Score would exceed its frame limit.');
  const result = spliceSprites(graph, before, edit, budget);
  const project = result.project;
  spliceEffects(project, edit, result.splitIds);
  if (copied && edit.whole && deltaOf(edit))
    copied.transitionPoints = copied.transitionPoints.map((point) =>
      copied.localSources.has(point.id) ? point : moveTransitionSource(point, edit),
    );
  if (paste && clipboard) {
    project.channels = [...project.channels, ...paste.added];
    const appended = appendFrames(result.graph, project, clipboard, edit, paste.channelMap);
    result.graph = appended.graph;
    result.rewritten += appended.rewritten;
  }
  fitScene(project, edit);
  protectReferences(result.graph, before, project);
  return {
    graph: withStudioProject(result.graph, project),
    copied,
    rewritten: result.rewritten,
    pastedFrames: paste?.edit.put,
  };
}
