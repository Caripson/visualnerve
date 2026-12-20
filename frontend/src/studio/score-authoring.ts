import { StorageError } from '../model/errors';
import { getBehaviorLibrary } from '../behaviors/document';
import { stableJson } from '../history/codec';
import type { Graph } from '../model/types';
import {
  addStudioChannel,
  addStudioScene,
  filterStudioSpans,
  scaleStudioSpanRanges,
  shiftMediaWaits,
  updateStudioSpanRanges,
  updateStudioSpanVolume,
  withStudioProject,
  type StudioSpanRangeEdit,
} from './authoring';
import {
  studioBehaviorReferenceLabel,
  studioEventComparisonRemovalMessage,
} from './behavior-event-usage';
import {
  studioBehaviorBindingGroups,
  studioMarkerParameters,
  studioScopedPrograms,
} from './behavior-references';
import {
  emptyStudioProject,
  getStudioProject,
  isStudioScoreEffectList,
  StudioDocumentError,
  validateStudioAudioClip,
  type Scene,
  type ScoreChannel,
  type ScoreSpan,
  type StudioAudioClip,
  type StudioCastFrame,
  type StudioMarker,
  type StudioProjectV1,
  type StudioScoreCue,
  type StudioTrack,
} from './document';
import { studioMediaFrameCount } from './media-definition';
import { studioScoreEffects, type StudioScoreEffect } from './score-effects';
import type { StudioPalettePoint } from './score-palettes';
import type { StudioTempoPoint } from './score-tempo';
import type { StudioTransitionPoint } from './score-transitions';

export type ScoreEntryEdit<Point> =
  | { point: Point; original?: Point }
  | { point?: never; original: Point };

export type StudioScoreEntryChange =
  | { kind: 'effects'; disabled: StudioScoreEffect[]; expected: StudioScoreEffect[] }
  | { kind: 'tempo'; edit: ScoreEntryEdit<StudioTempoPoint> }
  | { kind: 'clearPalette'; expectedBase: string }
  | {
      kind: 'palette';
      edit: ScoreEntryEdit<StudioPalettePoint>;
      expectedBase?: string;
      baseCastId?: string;
      palettes: StudioProjectV1['cast'];
    }
  | { kind: 'transition'; edit: ScoreEntryEdit<StudioTransitionPoint> }
  | { kind: 'marker'; edit: ScoreEntryEdit<StudioMarker>; move?: true }
  | { kind: 'cue'; edit: ScoreEntryEdit<StudioScoreCue>; move?: true }
  | { kind: 'audio'; edit: { original: StudioAudioClip; point?: StudioAudioClip } };

export type StudioScoreSceneMove = {
  kind: 'move';
  id: string;
  neighborId: string;
  direction: -1 | 1;
};

export type StudioScoreSceneChange =
  | { kind: 'add'; id: string; first?: true }
  | { kind: 'save'; original: Scene; name: string; frameCount: number }
  | StudioScoreSceneMove
  | { kind: 'remove'; id: string; review: string };

export type StudioScoreChannelChange =
  | { kind: 'add'; id: string; sceneId: string }
  | { kind: 'rename'; original: ScoreChannel; name: string }
  | { kind: 'move'; id: string; sceneId: string; neighborId: string; direction: -1 | 1 };

export type StudioScoreSpanChange = {
  sceneId: string;
  originals: readonly ScoreSpan[];
  edits: readonly StudioSpanRangeEdit[];
  mediaVolume?: number;
} & ({ kind: 'range'; castReview?: string } | { kind: 'scale'; tracks: readonly StudioTrack[] });

/** A span can stay unchanged while its base sprite or shared images are replaced. */
export function reviewStudioCastExchange(
  project: StudioProjectV1,
  span: ScoreSpan,
  next: readonly StudioCastFrame[],
) {
  const sprite = project.sprites.find(({ id }) => id === span.spriteId);
  const ids = new Set([
    sprite?.castId,
    sprite?.ink?.kind === 'mask' ? sprite.ink.castId : undefined,
    ...[...(span.castFrames ?? []), ...next].map(({ castId }) => castId),
  ]);
  const assets = new Map(project.assets.map((item) => [item.id, item.sha256]));
  const originals = project.cast
    .filter(({ id }) => ids.has(id))
    .map(({ id, name, content }) => ({
      id,
      name,
      content,
      sha256: content.kind === 'asset' ? assets.get(content.assetId) : undefined,
    }));
  return stableJson({ originals, castId: sprite?.castId, matte: sprite?.matte, ink: sprite?.ink });
}

function scoreProject(graph: Graph) {
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  return project;
}

function upsert<T extends { id: string }>(items: readonly T[], item: T): T[] {
  return items.some(({ id }) => id === item.id)
    ? items.map((current) => (current.id === item.id ? item : current))
    : [...items, item];
}

export function applyStudioScoreSpanEdit(graph: Graph, change: StudioScoreSpanChange): Graph {
  const project = scoreProject(graph);
  const spans = new Map(project.spans.map((span) => [span.id, span]));
  const originals = new Map(change.originals.map((span) => [span.id, span]));
  for (const { spanId } of change.edits) {
    const original = originals.get(spanId);
    if (!original || stableJson(spans.get(spanId)) !== stableJson(original))
      throw new StorageError(
        409,
        'A selected Score span changed. Discard the draft to edit its saved range.',
      );
  }
  if (change.kind === 'scale') {
    const targets = new Set(change.edits.map(({ spanId }) => spanId));
    const tracks = project.tracks?.filter(({ spanId }) => targets.has(spanId)) ?? [];
    if (stableJson(tracks) !== stableJson(change.tracks))
      throw new StorageError(
        409,
        'The saved keyframes changed. Discard the draft before scaling the animation.',
      );
  } else if (change.castReview !== undefined) {
    const [edit] = change.edits;
    const span = spans.get(edit?.spanId);
    if (
      change.edits.length !== 1 ||
      !span ||
      !edit.castFrames ||
      change.castReview !== reviewStudioCastExchange(project, span, edit.castFrames)
    )
      throw new StorageError(
        409,
        'The sprite or a shared image changed. Reopen Exchange Cast Member.',
      );
  }
  const applyRanges = change.kind === 'scale' ? scaleStudioSpanRanges : updateStudioSpanRanges;
  const changed = applyRanges(graph, change.sceneId, change.edits);
  if (change.mediaVolume === undefined) return changed;
  if (change.edits.length !== 1)
    throw new StorageError(422, 'Choose one video span to edit its volume.');
  return updateStudioSpanVolume(changed, change.edits[0].spanId, change.mediaVolume);
}

export function studioSpanContents(project: StudioProjectV1, spans: readonly ScoreSpan[]) {
  const spanIds = new Set(spans.map((span) => span.id));
  return {
    spans,
    tracks: project.tracks?.filter(({ spanId }) => spanIds.has(spanId)) ?? [],
    spanBehaviors:
      project.behaviorInstances?.filter(({ spanId }) => spanId && spanIds.has(spanId)) ?? [],
  };
}

export function reviewStudioSceneRemoval(project: StudioProjectV1, id: string): string {
  const channels = project.channels.filter(({ sceneId }) => sceneId === id);
  const channelIds = new Set(channels.map((channel) => channel.id));
  return stableJson({
    scene: project.scenes.find((item) => item.id === id),
    channels,
    ...studioSpanContents(
      project,
      project.spans.filter(({ channelId }) => channelIds.has(channelId)),
    ),
    markers: project.markers?.filter(({ sceneId }) => sceneId === id) ?? [],
    cues: project.cues?.filter(({ sceneId }) => sceneId === id) ?? [],
    tempoPoints: project.tempoPoints?.filter(({ sceneId }) => sceneId === id) ?? [],
    palettePoints: project.palettePoints?.filter(({ sceneId }) => sceneId === id) ?? [],
    transitionPoints: project.transitionPoints?.filter(({ sceneId }) => sceneId === id) ?? [],
    audioClips: project.audioClips?.filter(({ sceneId }) => sceneId === id) ?? [],
    frameBehaviors: project.frameBehaviors?.filter(({ sceneId }) => sceneId === id) ?? [],
    sceneBehaviors: project.sceneBehaviors?.filter(({ sceneId }) => sceneId === id) ?? [],
  });
}

export function applyStudioScoreChannelEdit(graph: Graph, change: StudioScoreChannelChange): Graph {
  const project = scoreProject(graph);
  if (change.kind === 'add') {
    if (project.channels.some(({ id, sceneId }) => id === change.id && sceneId === change.sceneId))
      return graph;
    return addStudioChannel(graph, change.sceneId, change.id);
  }
  if (change.kind === 'rename') {
    const channel = project.channels.find(({ id }) => id === change.original.id);
    if (
      !channel ||
      channel.sceneId !== change.original.sceneId ||
      channel.name !== change.original.name
    )
      throw new StorageError(
        409,
        'This Score channel changed. Reopen Rename Channel before editing.',
      );
    return renameStudioChannel(graph, channel.id, change.name);
  }
  const channels = project.channels.filter(({ sceneId }) => sceneId === change.sceneId);
  const from = channels.findIndex(({ id }) => id === change.id);
  const destination = from + change.direction;
  if (from < 0 || channels[destination]?.id !== change.neighborId)
    throw new StorageError(409, 'The channel order changed. Choose a new channel move.');
  return moveStudioChannel(graph, change.id, destination);
}

export function applyStudioScoreSceneEdit(graph: Graph, change: StudioScoreSceneChange): Graph {
  if (change.kind === 'add') {
    const scenes = getStudioProject(graph)?.scenes;
    if (scenes?.some(({ id }) => id === change.id)) return graph;
    if (change.first && scenes?.length)
      throw new StorageError(409, 'This Score already has a scene. Open the saved Score.');
    return addStudioScene(graph, change.id);
  }
  const project = scoreProject(graph);
  if (change.kind === 'save') {
    const scene = project.scenes.find(({ id }) => id === change.original.id);
    if (
      !scene ||
      scene.name !== change.original.name ||
      scene.frameCount !== change.original.frameCount
    )
      throw new StorageError(409, 'This scene changed. Reopen Scene settings before editing.');
    return upsertStudioScene(graph, { ...scene, name: change.name, frameCount: change.frameCount });
  }
  if (change.kind === 'move') {
    const from = project.scenes.findIndex(({ id }) => id === change.id);
    const destination = from + change.direction;
    if (from < 0 || project.scenes[destination]?.id !== change.neighborId)
      throw new StorageError(409, 'The scene order changed. Choose a new scene move.');
    return moveStudioScene(graph, change.id, destination);
  }
  if (reviewStudioSceneRemoval(project, change.id) !== change.review)
    throw new StorageError(409, 'This scene or its Score items changed. Review the removal again.');
  return removeStudioScene(graph, change.id);
}

export function markerReferences(
  graph: Graph,
  project: StudioProjectV1,
  markerIds: ReadonlySet<string>,
  removedSceneId?: string,
): string[] {
  if (!markerIds.size) return [];
  const nodes = new Map(graph.nodes.map(({ id, title }) => [id, title]));
  const scenes = new Map(project.scenes.map(({ id, name }) => [id, name]));
  const definitions = getBehaviorLibrary(graph).definitions;
  const label = studioBehaviorReferenceLabel(project, definitions);
  const behaviorReferences = new Set<string>();
  for (const [scope, key] of studioBehaviorBindingGroups) {
    const bindings = project[key];
    if (!bindings?.length) continue;
    const programs = studioScopedPrograms(bindings, definitions, scope);
    const targets = new Map(
      [...programs].map(([id, program]) => [id, studioMarkerParameters(program)]),
    );
    for (const binding of bindings) {
      if ('sceneId' in binding && binding.sceneId === removedSceneId) continue;
      for (const name of targets.get(binding.definitionId) ?? []) {
        const id = binding.parameters[name];
        if (typeof id === 'string' && markerIds.has(id)) behaviorReferences.add(label(binding));
      }
    }
  }
  return [
    ...(project.chartBindings ?? [])
      .filter(({ action }) => markerIds.has(action.markerId))
      .map(({ nodeId }) => `Chart node “${nodes.get(nodeId)?.trim() || nodeId}”`),
    ...project.cast.flatMap(({ content, name }) =>
      content.kind === 'button' && content.action && markerIds.has(content.action.markerId)
        ? [`Cast button “${name}”`]
        : [],
    ),
    ...(project.explainSteps ?? [])
      .filter(({ score }) => score && markerIds.has(score.markerId))
      .map(({ title }) => `Explain step “${title}”`),
    ...behaviorReferences,
    ...(project.cues ?? [])
      .filter(
        ({ sceneId, action }) =>
          sceneId !== removedSceneId &&
          action.markerId !== undefined &&
          markerIds.has(action.markerId),
      )
      .map(
        ({ sceneId, frame }) =>
          `Score cue at frame ${frame} in “${scenes.get(sceneId) ?? sceneId}”`,
      ),
  ];
}

const scoreRemovalErrors = {
  scene: { code: 'STUDIO_SCENE_IN_USE', collection: 'scenes' },
  channel: { code: 'STUDIO_CHANNEL_IN_USE', collection: 'channels' },
  span: { code: 'STUDIO_SPAN_IN_USE', collection: 'spans' },
} as const;

function protectScoreReferences(
  graph: Graph,
  before: StudioProjectV1,
  after: StudioProjectV1,
  kind: keyof typeof scoreRemovalErrors,
  index: number,
  markerMessage?: string,
) {
  const eventMessage = studioEventComparisonRemovalMessage(graph, before, after);
  if (!markerMessage && !eventMessage) return;
  const { code, collection } = scoreRemovalErrors[kind];
  throw new StudioDocumentError(
    422,
    code,
    eventMessage
      ? `diagram.settings.studio.${collection}.${index}`
      : `diagram.settings.studio.${collection}`,
    [markerMessage, eventMessage].filter(Boolean).join(' '),
  );
}

export function upsertStudioScene(graph: Graph, scene: Scene): Graph {
  const project = scoreProject(graph);
  const previous = project.scenes.find(({ id }) => id === scene.id);
  if (previous?.name === scene.name && previous.frameCount === scene.frameCount) return graph;
  if (previous && scene.frameCount < previous.frameCount) {
    const channelIds = new Set(
      project.channels.filter(({ sceneId }) => sceneId === scene.id).map(({ id }) => id),
    );
    let minimum = 1;
    for (const span of project.spans) {
      if (channelIds.has(span.channelId)) minimum = Math.max(minimum, span.endFrame);
    }
    for (const entries of [
      project.markers,
      project.cues,
      project.frameBehaviors,
      project.tempoPoints,
    ]) {
      for (const item of entries ?? []) {
        if (item.sceneId === scene.id) minimum = Math.max(minimum, item.frame + 1);
      }
    }
    for (const point of project.palettePoints ?? []) {
      if (point.sceneId === scene.id)
        minimum = Math.max(minimum, point.frame + (point.fadeFrames ?? 0) + 1);
    }
    for (const point of project.transitionPoints ?? []) {
      if (point.sceneId === scene.id)
        minimum = Math.max(minimum, point.frame + point.durationFrames + 1);
      if (point.from?.sceneId === scene.id) minimum = Math.max(minimum, point.from.frame + 1);
    }
    for (const clip of project.audioClips ?? []) {
      if (clip.sceneId === scene.id) minimum = Math.max(minimum, clip.endFrame);
    }
    if (scene.frameCount < minimum)
      throw new StudioDocumentError(
        422,
        'STUDIO_SCENE_TOO_SHORT',
        'diagram.settings.studio.scenes.frameCount',
        `“${previous.name}” needs at least ${minimum} frames for its Score items. Move or remove the items at the end first.`,
      );
  }
  return withStudioProject(graph, { ...project, scenes: upsert(project.scenes, scene) });
}

export function moveStudioScene(graph: Graph, sceneId: string, index: number): Graph {
  const project = scoreProject(graph);
  const from = project.scenes.findIndex(({ id }) => id === sceneId);
  if (from < 0) throw new StorageError(422, 'Choose a scene in this Score.');
  if (!Number.isInteger(index) || index < 0 || index >= project.scenes.length)
    throw new StorageError(422, 'Choose a scene position in this Score.');
  if (from === index) return graph;
  const scenes = [...project.scenes];
  const [scene] = scenes.splice(from, 1);
  scenes.splice(index, 0, scene);
  return withStudioProject(graph, { ...project, scenes });
}

export function removeStudioScene(graph: Graph, sceneId: string): Graph {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return graph;
  const project = scoreProject(graph);
  const index = project.scenes.findIndex(({ id }) => id === sceneId);
  if (index < 0) return graph;
  const scene = project.scenes[index];

  const channelIds = new Set(
    project.channels.filter((channel) => channel.sceneId === sceneId).map(({ id }) => id),
  );
  const withoutSpans = filterStudioSpans(project, ({ channelId }) => !channelIds.has(channelId));
  const removedMarkers = new Set(
    (project.markers ?? []).filter((marker) => marker.sceneId === sceneId).map(({ id }) => id),
  );
  const references = markerReferences(graph, withoutSpans, removedMarkers, sceneId);

  const { tempoPoints, palettePoints, transitionPoints, audioClips, ...remainingProject } =
    withoutSpans;
  const survivingTempo = tempoPoints?.filter((point) => point.sceneId !== sceneId);
  const survivingPalettes = palettePoints?.filter((point) => point.sceneId !== sceneId);
  const survivingTransitions = transitionPoints?.filter((point) => point.sceneId !== sceneId);
  const dependent = survivingTransitions?.find((point) => point.from?.sceneId === sceneId);
  if (dependent) {
    const target = project.scenes.find(({ id }) => id === dependent.sceneId);
    throw new StudioDocumentError(
      422,
      'STUDIO_SCENE_IN_USE',
      `diagram.settings.studio.scenes.${index}`,
      `“${scene.name}” supplies the source picture for the transition at frame ${dependent.frame} in “${target?.name}”. Change or remove that transition first.`,
    );
  }
  const survivingAudio = audioClips?.filter((clip) => clip.sceneId !== sceneId);
  const next = {
    ...remainingProject,
    scenes: project.scenes.filter(({ id }) => id !== sceneId),
    channels: project.channels.filter((channel) => channel.sceneId !== sceneId),
    ...(project.markers
      ? { markers: project.markers.filter((marker) => marker.sceneId !== sceneId) }
      : {}),
    ...(project.cues ? { cues: project.cues.filter((cue) => cue.sceneId !== sceneId) } : {}),
    ...(survivingTempo?.length ? { tempoPoints: survivingTempo } : {}),
    ...(survivingPalettes?.length ? { palettePoints: survivingPalettes } : {}),
    ...(survivingTransitions?.length ? { transitionPoints: survivingTransitions } : {}),
    ...(survivingAudio?.length ? { audioClips: survivingAudio } : {}),
    ...(project.frameBehaviors
      ? {
          frameBehaviors: project.frameBehaviors.filter((behavior) => behavior.sceneId !== sceneId),
        }
      : {}),
    ...(project.sceneBehaviors
      ? {
          sceneBehaviors: project.sceneBehaviors.filter((behavior) => behavior.sceneId !== sceneId),
        }
      : {}),
  };
  const markerMessage = references.length
    ? `Markers in “${scene.name}” are used by ${references.join(', ')}. Retarget or remove those references first.`
    : undefined;
  protectScoreReferences(graph, project, next, 'scene', index, markerMessage);
  return withStudioProject(graph, next);
}

export function removeStudioChannel(graph: Graph, channelId: string): Graph {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return graph;
  const project = scoreProject(graph);
  const index = project.channels.findIndex(({ id }) => id === channelId);
  if (index < 0) return graph;
  const next = {
    ...filterStudioSpans(project, (span) => span.channelId !== channelId),
    channels: project.channels.filter(({ id }) => id !== channelId),
  };
  protectScoreReferences(graph, project, next, 'channel', index);
  return withStudioProject(graph, next);
}

export function upsertStudioChannel(graph: Graph, channel: ScoreChannel): Graph {
  const project = scoreProject(graph);
  return withStudioProject(graph, { ...project, channels: upsert(project.channels, channel) });
}

export function moveStudioChannel(graph: Graph, channelId: string, index: number): Graph {
  const project = scoreProject(graph);
  const channel = project.channels.find(({ id }) => id === channelId);
  if (!channel) throw new StorageError(422, 'Choose a saved Score channel.');

  const sceneChannels = project.channels.filter(({ sceneId }) => sceneId === channel.sceneId);
  if (!Number.isInteger(index) || index < 0 || index >= sceneChannels.length)
    throw new StorageError(422, 'Choose a channel position within this Score scene.');
  const from = sceneChannels.indexOf(channel);
  if (from === index) return graph;

  sceneChannels.splice(from, 1);
  sceneChannels.splice(index, 0, channel);
  let next = 0;
  const channels = project.channels.map((current) =>
    current.sceneId === channel.sceneId ? sceneChannels[next++] : current,
  );
  return withStudioProject(graph, { ...project, channels });
}

export function renameStudioChannel(graph: Graph, channelId: string, name: string): Graph {
  const channel = scoreProject(graph).channels.find(({ id }) => id === channelId);
  if (!channel) throw new StorageError(422, 'Choose a saved Score channel.');
  if (channel.name === name) return graph;
  return upsertStudioChannel(graph, { ...channel, name });
}

export function removeStudioSpan(graph: Graph, spanId: string): Graph {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return graph;
  const project = scoreProject(graph);
  const index = project.spans.findIndex(({ id }) => id === spanId);
  if (index < 0) return graph;
  const next = filterStudioSpans(project, ({ id }) => id !== spanId);
  protectScoreReferences(graph, project, next, 'span', index);
  return withStudioProject(graph, next);
}

export function upsertStudioAudioClip(graph: Graph, clip: StudioAudioClip): Graph {
  const project = scoreProject(graph);
  validateStudioAudioClip(clip, 'diagram.settings.studio.audioClips');
  const clips = project.audioClips ?? [];
  const previous = clips.find(({ id }) => id === clip.id);
  if (previous && JSON.stringify(previous) === JSON.stringify(clip)) return graph;
  const next = { ...project, audioClips: upsert(clips, structuredClone(clip)) };
  if (
    previous &&
    previous.sceneId === clip.sceneId &&
    previous.castId === clip.castId &&
    (previous.offsetFrames ?? 0) === (clip.offsetFrames ?? 0)
  ) {
    const delta = clip.firstFrame - previous.firstFrame;
    if (delta && delta === clip.endFrame - previous.endFrame)
      return withStudioProject(graph, shiftMediaWaits(next, 'audio', new Map([[clip.id, delta]])));
  }
  return withStudioProject(graph, next);
}

export function placeStudioAudioClip(
  graph: Graph,
  castId: string,
  sceneId: string,
  firstFrame: number,
): Graph {
  const project = scoreProject(graph);
  const member = project.cast.find(({ id }) => id === castId);
  const assetId = member?.content.kind === 'media' ? member.content.assetId : undefined;
  const asset = project.mediaAssets?.find(({ id }) => id === assetId);
  const scene = project.scenes.find(({ id }) => id === sceneId);
  if (!member || asset?.kind !== 'audio' || !scene)
    throw new StorageError(422, 'Choose a Cast audio member and a Score scene.');
  return upsertStudioAudioClip(graph, {
    id: crypto.randomUUID(),
    sceneId,
    castId,
    name: member.name,
    firstFrame,
    endFrame: Math.min(scene.frameCount, firstFrame + studioMediaFrameCount(asset)),
    volume: 1,
  });
}

export function removeStudioAudioClip(graph: Graph, clipId: string): Graph {
  const { audioClips = [], ...project } = scoreProject(graph);
  const remaining = audioClips.filter(({ id }) => id !== clipId);
  if (remaining.length === audioClips.length) return graph;
  return withStudioProject(graph, {
    ...project,
    ...(remaining.length ? { audioClips: remaining } : {}),
  });
}

export function upsertStudioMarker(graph: Graph, marker: StudioMarker): Graph {
  const project = scoreProject(graph);
  return withStudioProject(graph, { ...project, markers: upsert(project.markers ?? [], marker) });
}

export function removeStudioMarker(graph: Graph, markerId: string): Graph {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return graph;
  const { markers = [], ...project } = scoreProject(graph);
  const markerIndex = markers.findIndex(({ id }) => id === markerId);
  if (markerIndex === -1) return graph;

  const references = markerReferences(graph, project, new Set([markerId]));
  if (references.length)
    throw new StudioDocumentError(
      422,
      'STUDIO_MARKER_IN_USE',
      `diagram.settings.studio.markers.${markerIndex}`,
      `“${markers[markerIndex].name}” is used by ${references.join(', ')}. Retarget or remove those references first.`,
    );

  const remaining = markers.filter(({ id }) => id !== markerId);
  return withStudioProject(graph, {
    ...project,
    ...(remaining.length ? { markers: remaining } : {}),
  });
}

export function upsertStudioCue(graph: Graph, cue: StudioScoreCue): Graph {
  const project = scoreProject(graph);
  return withStudioProject(graph, { ...project, cues: upsert(project.cues ?? [], cue) });
}

export function removeStudioCue(graph: Graph, cueId: string): Graph {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return graph;
  const { cues = [], ...project } = scoreProject(graph);
  const remaining = cues.filter(({ id }) => id !== cueId);
  if (remaining.length === cues.length) return graph;
  return withStudioProject(graph, { ...project, ...(remaining.length ? { cues: remaining } : {}) });
}

export function upsertStudioTempoPoint(graph: Graph, point: StudioTempoPoint): Graph {
  const project = scoreProject(graph);
  const points = project.tempoPoints ?? [];
  const previous = points.find(({ id }) => id === point.id);
  if (
    previous?.sceneId === point.sceneId &&
    previous.frame === point.frame &&
    previous.rate === point.rate &&
    previous.fps === point.fps
  )
    return graph;
  return withStudioProject(graph, { ...project, tempoPoints: upsert(points, point) });
}

export function removeStudioTempoPoint(graph: Graph, pointId: string): Graph {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return graph;
  const { tempoPoints = [], ...project } = scoreProject(graph);
  const remaining = tempoPoints.filter(({ id }) => id !== pointId);
  if (remaining.length === tempoPoints.length) return graph;
  return withStudioProject(graph, {
    ...project,
    ...(remaining.length ? { tempoPoints: remaining } : {}),
  });
}

export function setStudioPaletteBase(graph: Graph, castId?: string): Graph {
  const { paletteCastId, ...project } = Object.hasOwn(graph.diagram.settings, 'studio')
    ? scoreProject(graph)
    : emptyStudioProject();
  if (castId === paletteCastId) return graph;
  return withStudioProject(
    graph,
    castId === undefined ? project : { ...project, paletteCastId: castId },
  );
}

export function upsertStudioPalettePoint(
  graph: Graph,
  point: StudioPalettePoint,
  baseCastId?: string,
): Graph {
  const project = scoreProject(graph);
  const paletteCastId = baseCastId ?? project.paletteCastId;
  const points = project.palettePoints ?? [];
  const previous = points.find(({ id }) => id === point.id);
  if (
    paletteCastId === project.paletteCastId &&
    previous &&
    stableJson(previous) === stableJson(point)
  )
    return graph;
  return withStudioProject(graph, {
    ...project,
    ...(paletteCastId !== undefined && { paletteCastId }),
    palettePoints: upsert(points, point),
  });
}

export function removeStudioPalettePoint(graph: Graph, pointId: string): Graph {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return graph;
  const { palettePoints = [], ...project } = scoreProject(graph);
  const remaining = palettePoints.filter(({ id }) => id !== pointId);
  if (remaining.length === palettePoints.length) return graph;
  return withStudioProject(graph, {
    ...project,
    ...(remaining.length ? { palettePoints: remaining } : {}),
  });
}

export function upsertStudioTransitionPoint(graph: Graph, point: StudioTransitionPoint): Graph {
  const project = scoreProject(graph);
  const points = project.transitionPoints ?? [];
  const previous = points.find(({ id }) => id === point.id);
  if (previous && stableJson(previous) === stableJson(point)) return graph;
  return withStudioProject(graph, { ...project, transitionPoints: upsert(points, point) });
}

export function removeStudioTransitionPoint(graph: Graph, pointId: string): Graph {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return graph;
  const { transitionPoints = [], ...project } = scoreProject(graph);
  const remaining = transitionPoints.filter(({ id }) => id !== pointId);
  if (remaining.length === transitionPoints.length) return graph;
  return withStudioProject(graph, {
    ...project,
    ...(remaining.length ? { transitionPoints: remaining } : {}),
  });
}

export function setStudioScoreEffects(
  graph: Graph,
  disabled: readonly StudioScoreEffect[],
  expected?: readonly StudioScoreEffect[],
): Graph {
  const project = Object.hasOwn(graph.diagram.settings, 'studio')
    ? scoreProject(graph)
    : emptyStudioProject();
  const { disabledScoreEffects = [], ...rest } = project;
  if (!isStudioScoreEffectList(disabled))
    throw new StorageError(422, 'Choose each supported Score effect at most once.');
  if (
    expected !== undefined &&
    (!isStudioScoreEffectList(expected) ||
      expected.length !== disabledScoreEffects.length ||
      expected.some((effect) => !disabledScoreEffects.includes(effect)))
  )
    throw new StorageError(
      409,
      'The saved Score effects changed. Review them before trying again.',
    );
  const next = studioScoreEffects.filter((effect) => disabled.includes(effect));
  if (stableJson(next) === stableJson(disabledScoreEffects)) return graph;
  return withStudioProject(graph, next.length ? { ...rest, disabledScoreEffects: next } : rest);
}

export function applyStudioScoreEntryEdit(graph: Graph, change: StudioScoreEntryChange): Graph {
  if (change.kind === 'effects')
    return setStudioScoreEffects(graph, change.disabled, change.expected);
  const project = scoreProject(graph);
  if (change.kind === 'clearPalette') {
    if (project.paletteCastId !== change.expectedBase || project.palettePoints?.length)
      throw new StorageError(409, 'The movie palette or points changed. Review the Score again.');
    return setStudioPaletteBase(graph);
  }
  const { point, original } = change.edit;
  const id = original?.id ?? point?.id;
  const entries = {
    audio: project.audioClips,
    cue: project.cues,
    marker: project.markers,
    tempo: project.tempoPoints,
    palette: project.palettePoints,
    transition: project.transitionPoints,
  };
  const saved = entries[change.kind]?.find((current) => current.id === id);
  if (stableJson(saved) !== stableJson(original)) {
    const item = change.kind === 'audio' ? 'audio clip' : 'Score point';
    throw new StorageError(409, `This ${item} changed. Reopen it before editing again.`);
  }
  if (change.kind === 'palette') {
    const ids = new Set([
      change.expectedBase,
      change.baseCastId,
      change.edit.point?.castId,
      change.edit.original?.castId,
    ]);
    const used = (members: StudioProjectV1['cast']) => members.filter(({ id }) => ids.has(id));
    if (
      project.paletteCastId !== change.expectedBase ||
      stableJson(used(project.cast)) !== stableJson(used(change.palettes))
    )
      throw new StorageError(
        409,
        'The movie palette or Cast colors changed. Reopen this point before editing again.',
      );
    return change.edit.point
      ? upsertStudioPalettePoint(graph, change.edit.point, change.baseCastId)
      : removeStudioPalettePoint(graph, change.edit.original.id);
  }
  if (point && stableJson(point) === stableJson(original)) return graph;

  switch (change.kind) {
    case 'audio':
      return change.edit.point
        ? upsertStudioAudioClip(graph, change.edit.point)
        : removeStudioAudioClip(graph, change.edit.original.id);
    case 'cue':
      return change.edit.point
        ? upsertStudioCue(graph, change.edit.point)
        : removeStudioCue(graph, change.edit.original.id);
    case 'marker':
      return change.edit.point
        ? upsertStudioMarker(graph, change.edit.point)
        : removeStudioMarker(graph, change.edit.original.id);
    case 'tempo':
      return change.edit.point
        ? upsertStudioTempoPoint(graph, change.edit.point)
        : removeStudioTempoPoint(graph, change.edit.original.id);
    case 'transition':
      return change.edit.point
        ? upsertStudioTransitionPoint(graph, change.edit.point)
        : removeStudioTransitionPoint(graph, change.edit.original.id);
  }
}
