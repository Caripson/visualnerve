import type { CsvDataset } from '../data/types';
import { asWorkspaceStorage } from '../storage/adapter';
import type { WorkspaceStorage } from '../storage/contracts';
import type { WorkspaceDatabase } from '../storage/database';
import { historyStoreNames } from './store';
import type { HistoryBackup } from './types';

export async function exportHistoryBackup(
  input: WorkspaceStorage | WorkspaceDatabase,
  datasets: CsvDataset[],
): Promise<HistoryBackup | undefined> {
  return asWorkspaceStorage(input).atomic('r', historyStoreNames, (scope) =>
    exportHistoryBackupScoped(scope, datasets),
  );
}
async function exportHistoryBackupScoped(
  db: WorkspaceStorage,
  datasets: CsvDataset[],
): Promise<HistoryBackup | undefined> {
  const snapshots = await db.historySnapshots.toArray();
  if (!snapshots.length) return;
  const contents = await db.historyContents.toArray();
  const sources = await db.historySources.toArray();
  const active = new Map(
    datasets.map((source) => [`${source.diagramId}:${source.id}:${source.version}`, source]),
  );
  const references = new Map(
    sources.flatMap((source) => {
      const dataset = active.get(
        `${source.diagramId}:${source.datasetId}:${source.datasetVersion}`,
      );
      return dataset ? [[source.rowId, { id: dataset.id, version: dataset.version }] as const] : [];
    }),
  );
  // Encrypted backends read only the root's authenticated byte-count projection.
  const metadata = (await db.historyRows.metadata('bytes')).map(({ id, value }) => ({
    id,
    bytes: Number(value),
  }));
  const rows = await Promise.all(
    metadata.map(async ({ id, bytes }) => {
      const datasetRef = references.get(id);
      const [diagramId, digest] = id.split(':');
      return datasetRef
        ? { id, diagramId, digest, bytes, datasetRef }
        : (await db.historyRows.get(id))!;
    }),
  );
  return { version: 1, snapshots, contents, sources, rows };
}
