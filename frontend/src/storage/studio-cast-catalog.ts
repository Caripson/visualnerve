import { readStudioCastCollections, type StudioCastCollection } from '../studio/cast-collections';
import type { WorkspaceStorage } from './contracts';
import { studioCastCollectionsPreference as key } from './studio-cast-collections-preference';

export async function readStudioCastCatalog(scope: WorkspaceStorage) {
  return readStudioCastCollections((await scope.settings.get(key))?.value);
}

export async function updateStudioCastCatalog(
  scope: WorkspaceStorage,
  change: (stored: StudioCastCollection[]) => StudioCastCollection[],
  authorize: () => Promise<void>,
) {
  const collections = readStudioCastCollections({
    formatVersion: 1,
    collections: change(await readStudioCastCatalog(scope)),
  });
  await authorize();
  if (collections.length)
    await scope.settings.put({ key, value: { formatVersion: 1, collections } });
  else await scope.settings.delete(key);
  return collections;
}
