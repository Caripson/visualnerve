import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { assertStudioBridgeVersion } from '../studio/bridge-commands';
import {
  appendStudioCastCollection,
  createStudioCastCollection,
  importStudioCastCollection,
  previewStudioCastCollectionImport,
  type StudioCastCollection,
} from '../studio/cast-collections';
import { getStudioProject } from '../studio/document';
import { readStudioCastCatalog, updateStudioCastCatalog } from './studio-cast-catalog';
import type { WorkspaceStorage } from './contracts';
import { readWorkspaceIdentity } from './migration-settings';
import type { Repository } from './repository';

export type StudioTransaction = <Result>(
  mode: 'r' | 'rw',
  run: (repo: Repository, current: Graph, scope: WorkspaceStorage) => Promise<Result>,
) => Promise<Result>;

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

function collectionSummary({ id, name, members, behaviors }: StudioCastCollection) {
  return {
    id,
    name,
    members: members.map(({ id, name, content }) => ({ id, name, kind: content.kind })),
    behaviors: behaviors.map(({ id, name, version }) => ({ id, name, version })),
  };
}

function selectionIds(value: unknown, key: 'memberIds' | 'behaviorIds'): string[] {
  if (
    !Array.isArray(value) ||
    !value.every(
      (id) =>
        typeof id === 'string' &&
        (key === 'memberIds' ? uuid.test(id) : id.length > 0 && id.length <= 200),
    ) ||
    new Set(value).size !== value.length
  )
    throw new StorageError(422, `Provide distinct saved IDs in ${key}.`);
  return value;
}

function readMarkerTargets(value: unknown): Record<string, string> {
  if (value === undefined) return {};
  if (
    !value ||
    typeof value !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    !Object.entries(value).every(
      ([id, marker]) => uuid.test(id) && typeof marker === 'string' && uuid.test(marker),
    )
  )
    throw new StorageError(422, 'Map Cast member IDs to destination Score marker IDs.');
  return value as Record<string, string>;
}

export function studioCastCollectionsCommand(
  transact: StudioTransaction,
  request:
    | { kind: 'list' }
    | { kind: 'create'; baseVersion: number; body: Record<string, unknown> }
    | {
        kind: 'preview' | 'import';
        collectionId: string;
        baseVersion: number;
        body: Record<string, unknown>;
      },
  authorize: (scope: WorkspaceStorage) => Promise<void>,
) {
  const { kind } = request;
  const read = kind === 'list' || kind === 'preview';
  return transact(read ? 'r' : 'rw', async (repo, graph, scope) => {
    await authorize(scope);
    if ((await readWorkspaceIdentity(scope)).transferPending)
      throw new StorageError(
        409,
        'Wait for the encrypted transfer to be verified before using Cast collections.',
      );
    if (kind === 'list') {
      const collections = await readStudioCastCatalog(scope);
      await authorize(scope);
      return { collections: collections.map(collectionSummary) };
    }

    assertStudioBridgeVersion(graph, request.baseVersion);
    const { body } = request;
    const selection = {
      memberIds: selectionIds(body.memberIds, 'memberIds'),
      behaviorIds: selectionIds(body.behaviorIds, 'behaviorIds'),
    };
    if (!selection.memberIds.length && !selection.behaviorIds.length)
      throw new StorageError(422, 'Choose at least one Cast member or Behavior.');
    if (kind === 'create') {
      if (typeof body.name !== 'string')
        throw new StorageError(422, 'Provide a Cast collection name.');
      const saved = createStudioCastCollection(graph, body.name, selection);
      await updateStudioCastCatalog(
        scope,
        (current) => appendStudioCastCollection(current, saved),
        () => authorize(scope),
      );
      return collectionSummary(saved);
    }

    const collection = (await readStudioCastCatalog(scope)).find(
      ({ id }) => id === request.collectionId,
    );
    if (!collection) throw new StorageError(404, 'Cast collection not found.');
    const { id: diagramId, version: baseVersion } = graph.diagram;
    if (kind === 'preview') {
      const preview = previewStudioCastCollectionImport(graph, collection, selection);
      await authorize(scope);
      return {
        diagramId,
        baseVersion,
        members: preview.members.map(({ source, name, marker }) => ({
          id: source.id,
          name,
          ...(marker ? { marker } : {}),
        })),
        behaviors: preview.behaviors.map(({ source, name, references }) => ({
          id: source.id,
          name,
          references,
        })),
        destinationMarkers: getStudioProject(graph)?.markers ?? [],
      };
    }
    const imported = importStudioCastCollection(
      graph,
      collection,
      selection,
      readMarkerTargets(body.markerTargets),
    );
    const saved = await repo.saveGraph(imported.graph, baseVersion, authorize);
    return {
      diagramId,
      baseVersion: saved.diagram.version,
      memberIds: imported.memberIds,
      behaviorIds: imported.behaviorIds,
    };
  });
}
