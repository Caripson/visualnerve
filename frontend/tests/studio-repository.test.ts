import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sharedGraph, defaultCollaborationShareScope } from '../src/collaboration/document/scope';
import { parseImport } from '../src/export/semantic';
import type { Diagram, Graph } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import { getStudioProject } from '../src/studio/document';
import { instantiate } from '../src/templates/templates';
import fixture from './fixtures/studio/project.json?raw';

vi.mock(import('../src/studio/feature'), async (load) => ({
  ...(await load()),
  studioDevEnabled: true,
}));

let db: WorkspaceDatabase;
let repo: Repository;
beforeEach(async () => {
  db = new WorkspaceDatabase(`studio-project-${crypto.randomUUID()}`);
  repo = new Repository(db);
  await db.initialize();
});
afterEach(async () => {
  useEditor.getState().setGraph(null);
  await db.delete();
});

const project = () => parseImport('json', fixture);

it('preserves sprite identities and independent transforms through edit, undo and reopen', async () => {
  const graph = await repo.importGraph(project());
  const studio = getStudioProject(graph)!;
  const [first, second] = studio.sprites;
  expect(first.castId).toBe(second.castId);
  expect(first.nodeId).toBe(second.nodeId);
  useEditor.getState().setGraph(graph);
  useEditor.getState().command('Move sprite', (current) => ({
    ...current,
    diagram: {
      ...current.diagram,
      settings: {
        ...current.diagram.settings,
        studio: {
          ...studio,
          sprites: [{ ...first, transform: { ...first.transform, xPx: 240 } }, second],
        },
      },
    },
  }));
  const changed = useEditor.getState().graph!;
  expect(getStudioProject(changed)?.sprites).toMatchObject([
    { id: first.id, transform: { xPx: 240 } },
    second,
  ]);
  expect(getStudioProject(changed)?.spans).toEqual(studio.spans);
  expect(changed.nodes).toEqual(graph.nodes);
  useEditor.getState().undo();
  expect(getStudioProject(useEditor.getState().graph!)).toEqual(studio);
  useEditor.getState().redo();
  const saved = await repo.saveGraph(useEditor.getState().graph!, graph.diagram.version);
  db.close();
  await db.open();
  expect(getStudioProject(await repo.getGraph(saved.diagram.id))).toEqual(
    getStudioProject(changed),
  );
});

it('remaps shared references on template copy and uses the same identities in imported history', async () => {
  const source = await repo.importGraph(project());
  const studio = getStudioProject(source)!;
  const instantiated = instantiate('studio-demo', 'Copy of Studio demo', source);
  const template = getStudioProject(instantiated)!;
  expect(template.cast[0].id).not.toBe(studio.cast[0].id);
  expect(template.sprites.map(({ castId }) => castId)).toEqual([
    template.cast[0].id,
    template.cast[0].id,
  ]);
  expect(template.sprites.map(({ nodeId }) => nodeId)).toEqual([
    instantiated.nodes[0].id,
    instantiated.nodes[0].id,
  ]);

  await repo.history.create(source.diagram.id, {
    name: 'Before copy',
    baseVersion: source.diagram.version,
  });
  const [copy] = await repo.restore(await db.backup(), 'merge');
  const copied = getStudioProject(copy)!;
  const [snapshot] = await repo.history.list(copy.diagram.id);
  const archived = getStudioProject((await repo.history.read(copy.diagram.id, snapshot.id)).graph);
  expect(copy.diagram.id).not.toBe(source.diagram.id);
  expect(copied.sprites[0].id).not.toBe(studio.sprites[0].id);
  expect(archived).toEqual(copied);
  expect(copied.sprites.map(({ nodeId }) => nodeId)).toEqual([copy.nodes[0].id, copy.nodes[0].id]);
});

it('preserves Studio across older API edits and rejects detached or unwrapped transfers', async () => {
  const graph = await repo.importGraph(project());
  const id = graph.diagram.id;
  const patched = await repo.request<Diagram>(`/diagrams/${id}`, 'PATCH', {
    version: graph.diagram.version,
    settings: { grid: false },
  });
  expect(patched.settings.studio).toEqual(graph.diagram.settings.studio);

  const { studio: _studio, ...settings } = patched.settings;
  const replaced = await repo.request<Graph>(`/diagrams/${id}/graph`, 'PUT', {
    graph: { ...graph, diagram: { ...patched, settings: { ...settings, grid: true } } },
    baseVersion: patched.version,
  });
  expect(replaced.diagram.settings.studio).toEqual(graph.diagram.settings.studio);
  await expect(repo.request(`/nodes/${graph.nodes[0].id}`, 'DELETE')).rejects.toMatchObject({
    status: 422,
  });
  await expect(
    repo.request('/export', 'POST', { diagramId: id, format: 'json' }),
  ).rejects.toMatchObject({ status: 422 });
  await expect(repo.request('/workspace/export')).rejects.toMatchObject({ status: 422 });
  await expect(
    repo.request('/import', 'POST', { format: 'json', data: graph }),
  ).rejects.toMatchObject({ status: 422 });
  expect(await repo.getGraph(id)).toEqual(replaced);
  expect(() => sharedGraph(replaced, defaultCollaborationShareScope)).toThrow('local workspace');
});

it('keeps a newer Studio payload readable while rejecting saves and copies that could lose it', async () => {
  const source = project();
  const opaque = { schemaVersion: 2, data: { futureReference: source.nodes[0].id } };
  source.diagram.settings.studio = opaque;
  const graph = await repo.importGraph(source);
  expect((await repo.getGraph(graph.diagram.id)).diagram.settings.studio).toEqual(opaque);
  expect(getStudioProject(graph)).toBeUndefined();
  await expect(repo.importGraph(source)).rejects.toMatchObject({
    code: 'STUDIO_UNSUPPORTED_VERSION',
  });
  await expect(repo.saveGraph(graph, graph.diagram.version)).rejects.toMatchObject({ status: 422 });
  expect((await repo.getGraph(graph.diagram.id)).diagram.settings.studio).toEqual(opaque);
});
