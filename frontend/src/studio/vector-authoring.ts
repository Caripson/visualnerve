import type { Graph } from '../model/types';
import { StorageError } from '../model/errors';
import { stableJson } from '../history/codec';
import {
  emptyStudioProject,
  getStudioProject,
  type StudioVector,
  type CastMember,
} from './document';
import {
  withStudioProject,
  placeStudioMember,
  placeStudioSpriteAtPlayhead,
  type StudioStageScoreTarget,
} from './authoring';
import { updateStudioSpriteWithBody } from './physics-authoring';
import { upsertStudioCastMember } from './cast-authoring';

export type StudioVectorMember = CastMember & { content: StudioVector };
export interface StudioVectorRequest {
  castId?: string;
  spriteId?: string;
}
export interface VectorDraft {
  original?: StudioVectorMember;
  spriteId?: string;
  name: string;
  content: StudioVector;
}
export type VectorSave = 'save' | 'place' | 'copy';
export interface StudioVectorEdit {
  draft: VectorDraft;
  mode: VectorSave;
  placement?: { center: { xPx: number; yPx: number }; target: StudioStageScoreTarget };
}
export interface StudioVectorResult {
  original: StudioVectorMember;
  spriteId?: string;
  spanId?: string;
  channelId?: string;
  sceneId?: string;
}

export function sameVectorMember(a: CastMember | undefined, b: StudioVectorMember) {
  return (
    a === b ||
    (!!a && a.id === b.id && a.name === b.name && stableJson(a.content) === stableJson(b.content))
  );
}

/** A Cast update and an optional first placement or detach share one undo record.
 * Focus may have moved while the floating panel was open. Recheck its source, not
 * the current selection, and leave unrelated Score edits intact. */
export function applyStudioVectorEdit(
  graph: Graph,
  { draft, mode, placement }: StudioVectorEdit,
): { graph: Graph; result: StudioVectorResult } {
  const ready = Object.hasOwn(graph.diagram.settings, 'studio')
    ? graph
    : withStudioProject(graph, emptyStudioProject());
  const project = getStudioProject(ready);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  const { original, spriteId } = draft;
  const name = draft.name.trim();
  if (!name) throw new StorageError(422, 'Enter a name for the vector shape.');
  const copy = mode === 'copy';
  if (
    original &&
    !copy &&
    !sameVectorMember(
      project.cast.find((m) => m.id === original.id),
      original,
    )
  )
    throw new StorageError(
      409,
      'This vector shape changed. Reopen it or save your work as a separate copy.',
    );
  const member: StudioVectorMember = {
    id: copy || !original ? crypto.randomUUID() : original.id,
    name: copy && name === original?.name ? name + ' copy' : name,
    content: draft.content,
  };
  let next = upsertStudioCastMember(ready, member);
  const result: StudioVectorResult = { original: member };
  if (mode === 'place') {
    if (!placement) throw new StorageError(422, 'Choose a Score frame for the vector shape.');
    const { graph: placed, spriteId } = placeStudioMember(next, member.id, {
      ...placement.center,
      anchor: 'center',
    });
    const { graph: timed, ...info } = placeStudioSpriteAtPlayhead(
      placed,
      spriteId,
      placement.target,
    );
    return { graph: timed, result: { ...result, ...info, spriteId } };
  }
  if (spriteId && copy) {
    const current = project.sprites.find((s) => s.id === spriteId);
    if (!current || current.castId !== original?.id)
      throw new StorageError(409, 'This sprite changed. Reopen it before making a separate copy.');
    if (current.locked)
      throw new StorageError(422, 'Unlock the sprite before changing its Cast original.');
    next = updateStudioSpriteWithBody(next, spriteId, { castId: member.id });
    result.spriteId = spriteId;
  }
  return { graph: next, result };
}
