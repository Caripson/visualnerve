import type { Graph } from '../model/types';
import { StorageError } from '../model/errors';
import {
  ensureStudioScene,
  placeStudioMember,
  removeStudioSprite,
  withStudioProject,
} from './authoring';
import { getStudioProject, type StudioFilmLoop, type SpriteInstance } from './document';
import {
  captureStudioFilmLoop,
  restoreStudioFilmLoop,
  setStudioSpriteFilmLoop,
  updateStudioFilmLoop,
  type StudioFilmLoopCapture,
} from './film-loop';
import { removeStudioAudioClip, removeStudioSpan } from './score-authoring';

export type StudioFilmLoopRequest =
  | { kind: 'capture'; sceneId: string; spanIds: readonly string[] }
  | { kind: 'edit'; sceneId?: string; castId: string; spriteId?: string; frame: number };

export type StudioFilmLoopEdit =
  | { kind: 'capture'; input: StudioFilmLoopCapture; combine: boolean; replaceCastId?: string }
  | { kind: 'restore'; castId: string; sceneId?: string; firstFrame: number }
  | { kind: 'update'; castId: string; name: string; content: StudioFilmLoop }
  | {
      kind: 'placement';
      castId: string;
      spriteId: string;
      settings: SpriteInstance['filmLoop'] | null;
    };

interface Result {
  castId: string;
  spanIds?: string[];
  sceneId?: string;
  firstFrame?: number;
}

export function filmLoopMember(graph: Graph, castId: string) {
  const member = getStudioProject(graph)?.cast.find((m) => m.id === castId);
  if (member?.content.kind !== 'filmLoop')
    throw new StorageError(422, 'Choose a Film Loop in Cast.');
  return { ...member, content: member.content };
}

// Keep the original in Cast even if the source spans are subsequently removed.
// All removals use the normal reference checks and are part of the same saved edit.
function combineFilmLoop(graph: Graph, castId: string, input: StudioFilmLoopCapture) {
  const project = getStudioProject(graph)!;
  const { sceneId, firstFrame, endFrame } = input;
  const ids = new Set(input.spanIds);
  const audio = new Set(input.audioClipIds);
  const chosen = project.spans.filter((span) => ids.has(span.id));
  const inside = (item: { firstFrame: number; endFrame: number }) =>
    item.firstFrame >= firstFrame && item.endFrame <= endFrame;
  if (
    !chosen.every(inside) ||
    project.audioClips?.some((clip) => audio.has(clip.id) && !inside(clip))
  )
    throw new StorageError(
      422,
      'To replace the selection, include all frames of each span and sound. You can also keep the originals.',
    );
  const selected = new Set(chosen.map((s) => s.spriteId));
  if (project.sprites.some((s) => selected.has(s.id) && s.locked))
    throw new StorageError(422, 'Unlock the selected sprites before replacing them.');
  const channels = new Set(chosen.map((s) => s.channelId));
  const channel = project.channels.find(
    (c) =>
      channels.has(c.id) &&
      !project.spans.some(
        (span) =>
          span.channelId === c.id &&
          !ids.has(span.id) &&
          span.firstFrame < endFrame &&
          span.endFrame > firstFrame,
      ),
  );
  if (!channel)
    throw new StorageError(
      422,
      'No selected channel has room for the whole Film Loop. Move the other spans or keep the originals.',
    );
  let next = graph;
  for (const id of ids) next = removeStudioSpan(next, id);
  for (const id of selected)
    if (!project.spans.some((span) => span.spriteId === id && !ids.has(span.id)))
      next = removeStudioSprite(next, id);
  for (const id of audio) next = removeStudioAudioClip(next, id);
  const { bounds } = filmLoopMember(next, castId).content;
  const placed = placeStudioMember(next, castId, bounds);
  const updated = getStudioProject(placed.graph)!;
  const span = {
    id: crypto.randomUUID(),
    spriteId: placed.spriteId,
    channelId: channel.id,
    firstFrame,
    endFrame,
  };
  const order = new Map(project.sprites.map((s, i) => [s.id, i]));
  const slot = project.sprites.findIndex((s) => selected.has(s.id));
  const sprites = updated.sprites
    .slice()
    .sort((a, b) => (order.get(a.id) ?? slot) - (order.get(b.id) ?? slot));
  return {
    graph: withStudioProject(placed.graph, {
      ...updated,
      sprites,
      spans: [...updated.spans, span],
    }),
    result: { castId, spanIds: [span.id], sceneId, firstFrame },
  };
}

export function applyStudioFilmLoopEdit(
  graph: Graph,
  edit: StudioFilmLoopEdit,
): { graph: Graph; result: Result } {
  if (edit.kind === 'capture') {
    const captured = captureStudioFilmLoop(graph, edit.input);
    const castId = edit.replaceCastId ?? captured.castId;
    const { name, content } = filmLoopMember(captured.graph, captured.castId);
    const next = edit.replaceCastId
      ? updateStudioFilmLoop(graph, castId, {
          name,
          source: content.source,
          bounds: content.bounds,
          loop: content.loop,
          audio: content.audio,
          framing: content.framing,
        })
      : captured.graph;
    return edit.combine
      ? combineFilmLoop(next, castId, edit.input)
      : { graph: next, result: { castId } };
  }
  const { castId } = edit;
  if (edit.kind === 'placement') {
    return {
      graph: setStudioSpriteFilmLoop(graph, edit.spriteId, edit.settings),
      result: { castId },
    };
  }
  if (edit.kind === 'update') {
    const { source, bounds, loop, audio, framing } = edit.content;
    return {
      graph: updateStudioFilmLoop(graph, castId, {
        name: edit.name,
        source,
        bounds,
        loop,
        audio,
        framing,
      }),
      result: { castId },
    };
  }
  const prepared = ensureStudioScene(graph);
  const sceneId = edit.sceneId ?? getStudioProject(prepared)!.scenes[0].id;
  const { graph: changed, spanIds } = restoreStudioFilmLoop(
    prepared,
    castId,
    sceneId,
    edit.firstFrame,
  );
  return { graph: changed, result: { castId, spanIds, sceneId, firstFrame: edit.firstFrame } };
}
