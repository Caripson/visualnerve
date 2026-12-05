import { StorageError } from '../model/errors';
import { getBehaviorLibrary } from '../behaviors/document';
import type { Graph } from '../model/types';
import { filterStudioSpans, withStudioProject } from './authoring';
import {
  studioBehaviorEventReferences,
  type StudioBehaviorEventTarget,
} from './behavior-reference-remap';
import {
  studioMarkerParameters,
  studioScopedPrograms,
  studioSpritePrograms,
} from './behavior-references';
import {
  getStudioProject,
  StudioDocumentError,
  validateStudioAudioClip,
  type Scene,
  type StudioAudioClip,
  type StudioMarker,
  type StudioProjectV1,
  type StudioScoreCue,
} from './document';
import { studioMediaFrameCount } from './media-definition';
import type { StudioTempoPoint } from './score-tempo';
import type { StudioTransitionPoint } from './score-transitions';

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

function markerReferences(
  graph: Graph,
  project: StudioProjectV1,
  markerIds: ReadonlySet<string>,
  removedSceneId?: string,
): string[] {
  const nodes = new Map(graph.nodes.map(({ id, title }) => [id, title]));
  const scenes = new Map(project.scenes.map(({ id, name }) => [id, name]));
  const definitions = getBehaviorLibrary(graph).definitions;
  const definitionNames = new Map(definitions.map(({ id, name }) => [id, name]));
  const spriteNames = new Map(project.sprites.map(({ id, name }) => [id, name]));
  const behaviorTargets = new Map(
    [...studioSpritePrograms(project, definitions)].map(([id, program]) => [
      id,
      studioMarkerParameters(program),
    ]),
  );
  return [
    ...(project.chartBindings ?? [])
      .filter(({ action }) => markerIds.has(action.markerId))
      .map(({ nodeId }) => `Chart node “${nodes.get(nodeId)?.trim() || nodeId}”`),
    ...project.cast.flatMap(({ content, name }) =>
      content.kind === 'button' && markerIds.has(content.action.markerId)
        ? [`Cast button “${name}”`]
        : [],
    ),
    ...(project.explainSteps ?? [])
      .filter(({ score }) => score && markerIds.has(score.markerId))
      .map(({ title }) => `Explain step “${title}”`),
    ...(project.behaviorInstances ?? []).flatMap(({ definitionId, spriteId, parameters }) => {
      const targets = behaviorTargets.get(definitionId);
      return targets &&
        [...targets].some((name) => {
          const id = parameters[name];
          return typeof id === 'string' && markerIds.has(id);
        })
        ? [
            `Behavior “${definitionNames.get(definitionId)}” on sprite “${spriteNames.get(spriteId)}”`,
          ]
        : [];
    }),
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

function removedIds(before: readonly { id: string }[], after: readonly { id: string }[]) {
  const surviving = new Set(after.map(({ id }) => id));
  return new Set(before.map(({ id }) => id).filter((id) => !surviving.has(id)));
}

const scoreRemovalErrors = {
  scene: { code: 'STUDIO_SCENE_IN_USE', collection: 'scenes' },
  channel: { code: 'STUDIO_CHANNEL_IN_USE', collection: 'channels' },
  span: { code: 'STUDIO_SPAN_IN_USE', collection: 'spans' },
} as const;

function scoreEventReferences(graph: Graph, before: StudioProjectV1, after: StudioProjectV1) {
  const references = new Set<string>();
  if (!after.behaviorInstances?.length && !after.frameBehaviors?.length) return references;
  const removed: Partial<Record<StudioBehaviorEventTarget, ReadonlySet<string>>> = {
    scenes: removedIds(before.scenes, after.scenes),
    spans: removedIds(before.spans, after.spans),
    senderBindings: removedIds(
      [...(before.behaviorInstances ?? []), ...(before.frameBehaviors ?? [])],
      [...(after.behaviorInstances ?? []), ...(after.frameBehaviors ?? [])],
    ),
  };
  if (!Object.values(removed).some(({ size }) => size)) return references;

  const definitions = getBehaviorLibrary(graph).definitions;
  const names = new Map(definitions.map(({ id, name }) => [id, name]));
  const sprites = new Map(after.sprites.map(({ id, name }) => [id, name]));
  const scenes = new Map(after.scenes.map(({ id, name }) => [id, name]));
  for (const [scope, attachments] of [
    ['sprite', after.behaviorInstances],
    ['frame', after.frameBehaviors],
  ] as const) {
    const programs = studioScopedPrograms(attachments, definitions, scope);
    const byDefinition = new Map(
      [...programs].map(([id, program]) => [
        id,
        {
          defaults: new Map(
            program.parameters.map(({ name, defaultValue }) => [name, defaultValue]),
          ),
          comparisons: [...studioBehaviorEventReferences(program)].filter(
            ({ target }) => removed[target]?.size,
          ),
        },
      ]),
    );
    for (const attachment of attachments ?? []) {
      const { definitionId, parameters } = attachment;
      const program = byDefinition.get(definitionId);
      if (!program) continue;
      const hasReference = program.comparisons.some(({ target, literals, parameters: used }) => {
        const ids = removed[target]!;
        return (
          [...literals].some(({ value }) => ids.has(value)) ||
          [...used].some((name) => {
            const value = Object.hasOwn(parameters, name)
              ? parameters[name]
              : program.defaults.get(name);
            return typeof value === 'string' && ids.has(value);
          })
        );
      });
      if (!hasReference) continue;
      const location =
        'spriteId' in attachment
          ? `on sprite “${sprites.get(attachment.spriteId) ?? attachment.spriteId}”`
          : `at frame ${attachment.frame} in “${scenes.get(attachment.sceneId) ?? attachment.sceneId}”`;
      references.add(`Behavior “${names.get(definitionId) ?? definitionId}” ${location}`);
    }
  }
  return references;
}

function protectScoreReferences(
  graph: Graph,
  before: StudioProjectV1,
  after: StudioProjectV1,
  kind: keyof typeof scoreRemovalErrors,
  index: number,
  markerMessage?: string,
) {
  const references = scoreEventReferences(graph, before, after);
  if (!markerMessage && !references.size) return;
  const { code, collection } = scoreRemovalErrors[kind];
  const messages = markerMessage ? [markerMessage] : [];
  if (references.size)
    messages.push(
      `This removal would break an event comparison in ${[...references].join(', ')}. Retarget those comparisons or detach the Behaviors first.`,
    );
  throw new StudioDocumentError(
    422,
    code,
    references.size
      ? `diagram.settings.studio.${collection}.${index}`
      : `diagram.settings.studio.${collection}`,
    messages.join(' '),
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
    for (const point of project.transitionPoints ?? []) {
      if (point.sceneId === scene.id)
        minimum = Math.max(minimum, point.frame + point.durationFrames + 1);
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

  const { tempoPoints, transitionPoints, audioClips, ...remainingProject } = withoutSpans;
  const survivingTempo = tempoPoints?.filter((point) => point.sceneId !== sceneId);
  const survivingTransitions = transitionPoints?.filter((point) => point.sceneId !== sceneId);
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
    ...(survivingTransitions?.length ? { transitionPoints: survivingTransitions } : {}),
    ...(survivingAudio?.length ? { audioClips: survivingAudio } : {}),
    ...(project.frameBehaviors
      ? {
          frameBehaviors: project.frameBehaviors.filter((behavior) => behavior.sceneId !== sceneId),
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
  return withStudioProject(graph, { ...project, audioClips: upsert(clips, structuredClone(clip)) });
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
    previous.rate === point.rate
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

export function upsertStudioTransitionPoint(graph: Graph, point: StudioTransitionPoint): Graph {
  const project = scoreProject(graph);
  const points = project.transitionPoints ?? [];
  const previous = points.find(({ id }) => id === point.id);
  if (
    previous?.sceneId === point.sceneId &&
    previous.frame === point.frame &&
    previous.kind === point.kind &&
    previous.durationFrames === point.durationFrames
  )
    return graph;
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
