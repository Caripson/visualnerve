import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createBehaviorDemo } from '../src/behaviors/demo';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { approveBehaviorSource, canRunBehavior } from '../src/behaviors/trust';
import { useEditor } from '../src/state/editor';
import { WorkspaceDatabase } from '../src/storage/database';
import { WORKSPACE_MIGRATION_SETTING } from '../src/storage/migration-settings';
import { Repository } from '../src/storage/repository';
import { Workspace } from '../src/storage/workspace';
import { holdRefreshRead } from './workspace-test-hooks';

let db: WorkspaceDatabase;
let repo: Repository;
let workspace: Workspace;
const graph = () => useEditor.getState().graph!;

beforeEach(async () => {
  useEditor.getState().setGraph(null);
  db = new WorkspaceDatabase(`behavior-trust-workspace-${crypto.randomUUID()}`);
  // These cases drive cross-tab refreshes explicitly to control transaction ordering.
  vi.spyOn(db.asStorage(), 'subscribe').mockReturnValue(() => {});
  await db.settings.bulkPut([
    { key: 'storage-consent', value: true },
    { key: 'mcp-access', value: 'write' },
  ]);
  repo = new Repository(db);
  workspace = new Workspace(repo);
  await workspace.start();
  await workspace.create(createBehaviorDemo('behaviors-editor'));
});

afterEach(async () => {
  workspace.stop();
  useEditor.getState().setGraph(null);
  vi.restoreAllMocks();
  await db.delete();
});

function approveOpenSource() {
  const { id } = graph().diagram;
  const [definition] = getBehaviorLibrary(graph()).definitions;
  const allowed = () => canRunBehavior(id, definition);
  approveBehaviorSource(id, definition);
  expect(allowed()).toBe(true);
  return { allowed, definition, id };
}

it('preserves grants for ordinary saves and revokes them after deleting or reopening the graph', async () => {
  const { id, allowed } = approveOpenSource();
  useEditor.getState().updateNode(graph().nodes[0].id, { title: 'Local save' });
  await workspace.settled();
  expect(allowed()).toBe(true);

  await workspace.open(id);
  expect(allowed()).toBe(false);
  approveOpenSource();
  await workspace.external(`/diagrams/${id}`, 'DELETE');
  expect(allowed()).toBe(false);
  expect(useEditor.getState().graph).toBeNull();
});

it('preserves grants on unrelated API writes, then clears them for same-ID graph replacement', async () => {
  const { id, allowed } = approveOpenSource();
  await workspace.external(`/diagrams/${id}`, 'PATCH', {
    name: 'External rename',
    version: graph().diagram.version,
  });
  expect(allowed()).toBe(true);

  const replacement = structuredClone(graph());
  replacement.diagram.name = 'Replacement with the same source';
  await workspace.external(`/diagrams/${id}/graph`, 'PUT', {
    graph: replacement,
    baseVersion: replacement.diagram.version,
  });
  expect(graph().diagram.name).toBe(replacement.diagram.name);
  expect(allowed()).toBe(false);
  approveOpenSource();
  workspace.stop();
  expect(allowed()).toBe(false);
});

it('revokes a source after an observed external change and does not restore trust on source rollback', async () => {
  const { id, allowed, definition } = approveOpenSource();
  const changed = structuredClone(graph());
  changed.diagram.settings.behaviors!.definitions[0].source += '\n';
  await repo.saveGraph(changed, changed.diagram.version);
  await workspace.refresh();
  const [different] = getBehaviorLibrary(graph()).definitions;
  expect(different.source).not.toBe(definition.source);
  expect(canRunBehavior(id, different)).toBe(false);
  expect(allowed()).toBe(false);

  const rolledBack = structuredClone(graph());
  rolledBack.diagram.settings.behaviors!.definitions[0] = definition;
  await repo.saveGraph(rolledBack, rolledBack.diagram.version);
  await workspace.refresh();
  expect(getBehaviorLibrary(graph()).definitions).toEqual([definition]);
  expect(allowed()).toBe(false);
});

it('revokes trust when restoring a reviewed history snapshot with the same library through the API', async () => {
  const { id, allowed } = approveOpenSource();
  const snapshot = await repo.history.create(id, {
    name: 'Original graph',
    baseVersion: graph().diagram.version,
  });
  await workspace.external(`/diagrams/${id}`, 'PATCH', {
    name: 'Renamed before restore',
    version: graph().diagram.version,
  });
  expect(allowed()).toBe(true);
  await workspace.external(`/diagrams/${id}/history/${snapshot.id}/restore`, 'POST', {
    baseVersion: graph().diagram.version,
  });
  expect(graph().diagram.name).toBe('Behavior demo: Rename');
  expect(allowed()).toBe(false);
});

it('loads a workspace replacement with the same diagram ID and version without keeping a grant', async () => {
  const { allowed, id } = approveOpenSource();
  const identity = await db.settings.get('workspace-id');
  const version = graph().diagram.version;
  const backup = await db.backup();
  backup.diagrams[0].name = 'Restored elsewhere';
  await repo.restore(backup, 'replace');
  expect(await db.settings.get('workspace-id')).not.toEqual(identity);
  expect((await repo.getGraph(id)).diagram.version).toBe(version);

  await workspace.refresh();
  expect(graph().diagram).toMatchObject({ id, version, name: 'Restored elsewhere' });
  expect(allowed()).toBe(false);
  expect(getBehaviorLibrary(graph()).definitions).toHaveLength(1);
  approveOpenSource();
});

it('does not reapply a delayed refresh from before the workspace replacement', async () => {
  const backup = await db.backup();
  backup.diagrams[0].name = 'Replaced externally';
  const snapshot = holdRefreshRead(db);
  const refreshing = workspace.refresh();
  await snapshot.entered;
  try {
    await repo.restore(backup, 'replace');
    await workspace.refresh();
    const { allowed } = approveOpenSource();
    snapshot.release();
    await refreshing;
    expect(graph().diagram.name).toBe('Replaced externally');
    expect(allowed()).toBe(true);
  } finally {
    snapshot.release();
  }
});

it('uses the encrypted transfer marker even when destination identity and diagram version stay the same', async () => {
  const { allowed, id } = approveOpenSource();
  const identity = await db.settings.get('workspace-id');
  const version = graph().diagram.version;
  const marker = { startedAt: '2026-01-01T10:00:00Z', expectedDigest: 'a'.repeat(64) };
  // The actual transfer writes these tables atomically. Use the same change shape here.
  await db.asStorage().atomic('rw', ['diagrams', 'settings'], async (scope) => {
    await scope.diagrams.update(id, { name: 'Transferred graph' });
    await scope.settings.put({
      key: WORKSPACE_MIGRATION_SETTING,
      value: { ...marker, state: 'pending-verification' },
    });
  });
  await workspace.refresh();
  expect(await db.settings.get('workspace-id')).toEqual(identity);
  expect(graph().diagram).toMatchObject({ id, version, name: 'Behavior demo: Rename' });
  expect(allowed()).toBe(false);
  await expect(workspace.open(id)).rejects.toMatchObject({ status: 409 });

  await db.settings.put({
    key: WORKSPACE_MIGRATION_SETTING,
    value: { ...marker, state: 'verified' },
  });
  await workspace.refresh();
  expect(graph().diagram).toMatchObject({ id, version, name: 'Transferred graph' });
  expect(allowed()).toBe(false);
  approveOpenSource();
  await workspace.refresh();
  expect(allowed()).toBe(true);
});

it('does not save commands queued before an external same-version workspace replacement', async () => {
  const { id, allowed } = approveOpenSource();
  const version = graph().diagram.version;
  const backup = await db.backup();
  const nodeId = graph().nodes[0].id;
  const original = backup.nodes.find((node) => node.id === nodeId)!.title;
  const saveGraph = Repository.prototype.saveGraph;
  let release!: () => void;
  let enter!: () => void;
  const hold = new Promise<void>((resolve) => (release = resolve));
  const entered = new Promise<void>((resolve) => (enter = resolve));
  vi.spyOn(Repository.prototype, 'saveGraph').mockImplementationOnce(async function (
    this: Repository,
    ...args
  ) {
    enter();
    await hold;
    return saveGraph.apply(this, args);
  });
  useEditor.getState().updateNode(nodeId, { title: 'Unsaved name from the old workspace' });
  await entered;
  try {
    await repo.restore(backup, 'replace');
  } finally {
    release();
  }
  await expect(workspace.settled()).rejects.toMatchObject({ status: 409 });
  await workspace.refresh();
  expect(allowed()).toBe(false);
  expect(graph().nodes[0].title).toBe('Unsaved name from the old workspace');
  expect((await repo.getGraph(id)).nodes[0].title).toBe(original);
  expect((await repo.getGraph(id)).diagram.version).toBe(version);
});
