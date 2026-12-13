import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WorkspaceDatabase } from '../src/storage/database';
import type { WorkspaceChange } from '../src/storage/contracts';
import { Repository } from '../src/storage/repository';
import { Workspace } from '../src/storage/workspace';
import { useEditor } from '../src/state/editor';
import { blankGraph, newNode } from '../src/model/types';
import { holdRefreshRead } from './workspace-test-hooks';

let db: WorkspaceDatabase, repo: Repository, workspace: Workspace;
beforeEach(async () => {
  useEditor.getState().setGraph(null);
  useEditor.setState({ status: 'saved', message: '' });
  db = new WorkspaceDatabase(`workspace-sync-${crypto.randomUUID()}`);
  await db.initialize();
  await db.settings.bulkPut([
    { key: 'storage-consent', value: true },
    { key: 'mcp-access', value: 'write' },
  ]);
  repo = new Repository(db);
  workspace = new Workspace(repo);
  await workspace.start();
  const graph = blankGraph('Autosave synchronization', 'mindmap');
  graph.nodes = [newNode(graph.diagram.id, { title: 'Original' })];
  await workspace.create(graph);
});
afterEach(async () => {
  workspace.stop();
  useEditor.getState().setGraph(null);
  vi.restoreAllMocks();
  await db.delete();
});

async function observeChangesManually() {
  workspace.stop();
  let dispatch!: (change: WorkspaceChange) => void;
  vi.spyOn(repo.db, 'subscribe').mockImplementation((listener) => {
    dispatch = listener;
    return () => {};
  });
  await workspace.start();
  return () => dispatch({ stores: ['diagrams'] });
}

it('combines storage notifications received while the local save queue drains', async () => {
  const notify = await observeChangesManually();
  const refresh = vi.spyOn(workspace, 'refresh');
  const graph = useEditor.getState().graph!;
  const persist = Repository.prototype.saveGraph;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const save = vi.spyOn(Repository.prototype, 'saveGraph').mockImplementation(async function (
    this: Repository,
    ...args
  ) {
    await gate;
    return persist.apply(this, args);
  });
  useEditor.getState().updateNode(graph.nodes[0].id, { title: 'Saved before refresh' });
  try {
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    notify();
    notify();
    notify();
    expect(refresh).not.toHaveBeenCalled();
  } finally {
    release();
  }
  await workspace.settled();
  await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  await refresh.mock.results[0].value;
  expect(useEditor.getState().graph!.nodes[0].title).toBe('Saved before refresh');
});

it('reads again for an external revision committed during an observed refresh', async () => {
  const notify = await observeChangesManually();
  const before = useEditor.getState().graph!;
  const snapshot = holdRefreshRead(db);
  const refresh = vi.spyOn(workspace, 'refresh');
  notify();
  await snapshot.entered;
  try {
    const changed = structuredClone(before);
    changed.nodes[0].title = 'Newer external revision';
    await repo.saveGraph(changed, before.diagram.version);
    notify();
    notify();
    expect(refresh).toHaveBeenCalledOnce();
  } finally {
    snapshot.release();
  }
  await vi.waitFor(() =>
    expect(useEditor.getState().graph!.nodes[0].title).toBe('Newer external revision'),
  );
  expect(refresh).toHaveBeenCalledTimes(2);
});

it('serializes an editor save appended after an MCP read begins waiting for the old queue', async () => {
  const graph = useEditor.getState().graph!;
  const save = vi.spyOn(Repository.prototype, 'saveGraph');
  const reading = workspace.external(`/diagrams/${graph.diagram.id}`, 'GET');
  // Resize/viewport/title edits can arrive before the first await resumes.
  useEditor.getState().updateNode(graph.nodes[0].id, { title: 'Saved during inspection' });
  const result = await reading;
  expect(result).toMatchObject({ nodes: [{ title: 'Saved during inspection' }] });
  expect(save).toHaveBeenCalledOnce();
  expect((await repo.getGraph(graph.diagram.id)).diagram.version).toBe(graph.diagram.version + 1);
  expect(useEditor.getState().status).toBe('saved');
});

it('drains a new revision appended while a prior transaction is in flight without a second writer', async () => {
  const graph = useEditor.getState().graph!;
  const originalSave = Repository.prototype.saveGraph;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const save = vi.spyOn(Repository.prototype, 'saveGraph').mockImplementation(async function (
    this: Repository,
    ...args
  ) {
    if (save.mock.calls.length === 1) await gate;
    return originalSave.apply(this, args);
  });
  useEditor.getState().updateNode(graph.nodes[0].id, { title: 'First revision' });
  const reading = workspace.external(`/diagrams/${graph.diagram.id}`, 'GET');
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
  useEditor.getState().updateNode(graph.nodes[0].id, { title: 'Final revision' });
  release();
  const result = await reading;
  expect(result).toMatchObject({ nodes: [{ title: 'Final revision' }] });
  expect(save).toHaveBeenCalledTimes(2);
  expect((await repo.getGraph(graph.diagram.id)).diagram.version).toBe(graph.diagram.version + 2);
  expect(useEditor.getState().status).toBe('saved');
});

it('retains real cross-tab conflict detection and preserves unsaved local edits', async () => {
  const graph = useEditor.getState().graph!;
  const other = structuredClone(graph);
  other.nodes[0].title = 'Other tab';
  await repo.saveGraph(other, graph.diagram.version);
  useEditor.getState().updateNode(graph.nodes[0].id, { title: 'Local unsaved draft' });
  await expect(workspace.external(`/diagrams/${graph.diagram.id}`, 'GET')).rejects.toMatchObject({
    status: 409,
  });
  expect(useEditor.getState().graph!.nodes[0].title).toBe('Local unsaved draft');
  expect((await repo.getGraph(graph.diagram.id)).nodes[0].title).toBe('Other tab');
});

it('does not treat a delayed refresh snapshot from before its own save as another tab', async () => {
  const graph = useEditor.getState().graph!;
  const snapshot = holdRefreshRead(db);
  const refreshing = workspace.refresh();
  await snapshot.entered;
  useEditor.getState().updateNode(graph.nodes[0].id, { title: 'First saved revision' });
  await workspace.settled();
  useEditor.getState().updateNode(graph.nodes[0].id, { title: 'Newer local revision' });
  const history = useEditor.getState().history;
  snapshot.release();
  await refreshing;
  await workspace.settled();
  expect(useEditor.getState().status).toBe('saved');
  expect(useEditor.getState().history).toEqual(history);
  expect((await repo.getGraph(graph.diagram.id)).nodes[0].title).toBe('Newer local revision');
});
