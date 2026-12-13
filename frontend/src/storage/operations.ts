import type { CsvDataset } from '../data/types';
import { base, type Diagram, type Graph, type Owner } from '../model/types';
import { templates } from '../templates/catalog';
import type { TemplateFactory } from '../templates/factory';
import { exportHistoryBackup } from '../history/export-backup';
import { IMPORT_LIMIT_SETTING } from '../imports/limits';
import { PROJECT_SOURCE_FILE_LIMIT_SETTING } from '../code/project/limits';
import type { WorkspaceStorage } from './contracts';
import type { WorkspaceBackup } from './database';
export const graphStoreNames = [
  'diagrams',
  'nodes',
  'edges',
  'owners',
  'datasets',
  'simulationModels',
] as const;
const privateBackupSettings = new Set([
  'workspace-id',
  'last-diagram',
  'integration-enabled',
  'mcp-access',
  'bridge-url',
  'privacy-acknowledged',
  'storage-consent',
  'last-export',
  'backup-nudge-dismissed',
  IMPORT_LIMIT_SETTING,
  PROJECT_SOURCE_FILE_LIMIT_SETTING,
]);
/** Helpers receive only an explicit scope; never open a separate ambient transaction. */
export async function initializeWorkspace(scope: WorkspaceStorage, instantiate: TemplateFactory) {
  if (!(await scope.settings.get('workspace-id')))
    await scope.settings.put({ key: 'workspace-id', value: base().id });
  // The encrypted backend authenticates this index projection without loading
  // template graph payloads. Most unlocks need neither an upgrade nor a write.
  const names = new Map(
    (await scope.templates.metadata('name')).map((entry) => [entry.id, entry.value]),
  );
  // Retire only the packaged gallery record; saved diagrams and private templates
  // using its historical key remain the user's content.
  if (names.has('parallel-delivery-simulator')) {
    const retired = await scope.templates.get('parallel-delivery-simulator');
    if (retired?.builtin) await scope.templates.delete(retired.id);
  }
  const candidates = templates.filter((entry) => names.get(entry.key) !== entry.name);
  if (!candidates.length) return;
  // Inspect differing/missing names before seeding or renaming: a private custom
  // template can legitimately reuse a built-in key and must remain untouched.
  const existing = await scope.templates.bulkGet(candidates.map((entry) => entry.key));
  const missing = candidates.filter((_, i) => !existing[i]);
  if (missing.length)
    await scope.templates.bulkPut(
      missing.map((entry) => ({
        id: entry.key,
        name: entry.name,
        graph: instantiate(entry.key, entry.name),
        builtin: true,
      })),
    );
  for (const [i, entry] of candidates.entries())
    if (existing[i]?.builtin && existing[i]!.name !== entry.name)
      await scope.templates.update(entry.key, { name: entry.name });
}
export async function readWorkspaceGraph(
  scope: WorkspaceStorage,
  id: string,
  cache: (diagram: Diagram) => CsvDataset[] | undefined,
): Promise<Graph | undefined> {
  const diagram = await scope.diagrams.get(id);
  if (!diagram) return;
  const cached = cache(diagram);
  const readingNodes = scope.nodes.where('diagramId').equals(id).toArray();
  const [nodes, edges, matchingOwners, datasets, modelRecord] = await Promise.all([
    readingNodes,
    scope.edges.where('diagramId').equals(id).toArray(),
    readingNodes.then((nodes) =>
      scope.owners.bulkGet([...new Set(nodes.flatMap((node) => node.ownerIds))]),
    ),
    cached ? [...cached] : scope.datasets.where('diagramId').equals(id).toArray(),
    scope.simulationModels.get(id),
  ]);
  const order = (diagram.settings.entityOrder ?? {}) as { nodes?: string[]; edges?: string[] };
  const sort = <T extends { id: string }>(items: T[], ids?: string[]) => {
    const positions = new Map(ids?.map((id, i) => [id, i]) ?? []);
    return items.sort(
      (a, b) =>
        (positions.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (positions.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    );
  };
  const owners = matchingOwners.filter((owner): owner is Owner => !!owner);
  sort(datasets, diagram.settings.csvDatasetOrder);
  const [dataset, ...additional] = datasets;
  const simulation = modelRecord?.model;
  return {
    format: 'visual-nerve',
    formatVersion: 1,
    diagram,
    nodes: sort(nodes, order.nodes),
    edges: sort(edges, order.edges),
    owners,
    ...(dataset ? { dataset } : {}),
    ...(additional.length ? { datasets: additional } : {}),
    ...(simulation ? { simulation } : {}),
  };
}
export async function readWorkspaceBackup(scope: WorkspaceStorage): Promise<WorkspaceBackup> {
  const datasets = await scope.datasets.toArray();
  const history = await exportHistoryBackup(scope, datasets);
  return {
    format: 'visual-nerve-workspace',
    formatVersion: 1,
    schemaVersion: scope.schemaVersion,
    exportedAt: new Date().toISOString(),
    diagrams: await scope.diagrams.toArray(),
    nodes: await scope.nodes.toArray(),
    edges: await scope.edges.toArray(),
    owners: await scope.owners.toArray(),
    settings: (await scope.settings.toArray()).filter(
      (setting) =>
        !privateBackupSettings.has(setting.key) &&
        !setting.key.startsWith('vault-') &&
        !setting.key.startsWith('collaboration-profile:'),
    ),
    templates: await scope.templates.toArray(),
    datasets,
    simulationModels: await scope.simulationModels.toArray(),
    simulationRuns: await scope.simulationRuns.toArray(),
    simulationCheckpoints: await scope.simulationCheckpoints.toArray(),
    ...(history ? { history } : {}),
  };
}
