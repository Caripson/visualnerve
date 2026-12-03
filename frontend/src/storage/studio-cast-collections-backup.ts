import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import {
  readStudioCastCollections,
  studioCastCollectionNameKey,
  uniqueStudioCastCollectionName,
  type StudioCastCollection,
} from '../studio/cast-collections';
import type { WorkspaceStorage } from './contracts';
import type { WorkspaceBackup } from './database';
import { studioCastCollectionsPreference } from './studio-cast-collections-preference';

export async function readStudioCastCollectionsBackup(
  settings: WorkspaceBackup['settings'],
  signal?: AbortSignal,
): Promise<StudioCastCollection[]> {
  const entries = settings.filter((entry) => entry?.key === studioCastCollectionsPreference);
  if (entries.length !== 1 || entries[0].value === undefined)
    throw new StorageError(422, 'Invalid saved Cast collections in this workspace backup.');
  const incoming = readStudioCastCollections(entries[0].value);
  const media = incoming.flatMap(({ mediaAssets }) => mediaAssets);
  if (media.length) {
    const { verifyStudioMediaAssets } = await import('../studio/media-assets');
    await verifyStudioMediaAssets(media, signal);
  }
  signal?.throwIfAborted();
  return incoming;
}

export async function prepareStudioCastCollectionsRestore(
  settings: WorkspaceBackup['settings'],
  signal: AbortSignal,
): Promise<(scope: WorkspaceStorage) => Promise<void>> {
  const incoming = await readStudioCastCollectionsBackup(settings, signal);
  return async (scope) => {
    const key = studioCastCollectionsPreference;
    const current = readStudioCastCollections((await scope.settings.get(key))?.value);
    const merged = mergeStudioCastCollections(current, incoming);
    if (merged.length)
      await scope.settings.put({ key, value: { formatVersion: 1, collections: merged } });
    else await scope.settings.delete(key);
  };
}

function mergeStudioCastCollections(
  current: StudioCastCollection[],
  incoming: StudioCastCollection[],
): StudioCastCollection[] {
  const byId = new Map(current.map((collection) => [collection.id, collection]));
  const names = new Set(current.map(({ name }) => studioCastCollectionNameKey(name)));
  for (const collection of incoming) {
    const prior = byId.get(collection.id);
    if (prior && stableJson(prior) === stableJson(collection)) continue;
    const name = uniqueStudioCastCollectionName(collection.name, names);
    let id = collection.id;
    while (byId.has(id)) id = crypto.randomUUID();
    byId.set(id, { ...collection, id, name });
  }
  return readStudioCastCollections({ formatVersion: 1, collections: [...byId.values()] });
}
