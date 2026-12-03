import { afterEach, expect, it, vi } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { allowReviewedBehaviorSource } from '../src/behaviors/interaction';
import { compileBehavior } from '../src/behaviors/language';
import { projectGraph } from '../src/canvas/projection';
import { parseImport } from '../src/export/semantic';
import { validateGraph } from '../src/model/validation';
import { presentationSteps } from '../src/presentation/sequence';
import { runSimulation, SimulationEngine } from '../src/simulation/engine';
import { useEditor } from '../src/state/editor';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import behavior from './fixtures/studio-baseline/behavior.json?raw';
import charts from './fixtures/studio-baseline/charts.json?raw';
import presentation from './fixtures/studio-baseline/presentation.json?raw';
import queue from './fixtures/studio-baseline/queue.json?raw';
import { overviewFixture } from './overview-fixture';

vi.mock('../src/behaviors/feature', () => ({ behaviorsEnabled: true }));

afterEach(() => useEditor.getState().setGraph(null));

it.each(Object.entries({ charts, queue, behavior, presentation }))(
  'imports and reopens the %s fixture through the repository',
  async (_name, text) => {
    const graph = parseImport('json', text);
    validateGraph(graph);
    const db = new WorkspaceDatabase(`studio-baseline-${crypto.randomUUID()}`);
    const repo = new Repository(db);
    try {
      await db.initialize();
      const imported = await repo.importGraph(graph);
      db.close();
      await db.open();
      expect(await repo.getGraph(imported.diagram.id)).toEqual(imported);
      expect(imported.diagram.settings).not.toHaveProperty('studio');
    } finally {
      await db.delete();
    }
  },
);

it('keeps the plain Charts card identities and edge endpoints in the 2D projection', () => {
  const graph = parseImport('json', charts);
  const { nodes, edges } = projectGraph(graph, []);
  const [intake, review] = graph.nodes;
  expect(graph.nodes.map(({ title }) => title)).toEqual(['Intake', 'Review']);
  expect(nodes.map(({ id }) => id)).toEqual([intake.id, review.id]);
  expect(edges).toMatchObject([{ id: graph.edges[0].id, source: intake.id, target: review.id }]);
});

it('reproduces the queue result with whole-run and incremental advancement', () => {
  const graph = parseImport('json', queue);
  const model = graph.simulation!;
  const options = { seed: 42, durationSeconds: 95 };
  const run = runSimulation(model, options);
  const engine = new SimulationEngine(model, options);
  for (const second of [1, 30, 60, 90, 95]) engine.advance(second);
  const stepped = engine.result();
  expect(run.metrics).toMatchObject({ completed: 3, queue: { maximum: 3 } });
  expect(stepped.modelHash).toBe(run.modelHash);
  expect(stepped.events).toEqual(run.events);
  expect(stepped.metrics).toEqual(run.metrics);
});

it('keeps versions 1 to 3 compilable and runs a reviewed connection as one undoable edit', () => {
  const graph = parseImport('json', behavior);
  const { definitions } = getBehaviorLibrary(graph);
  expect(definitions.map(({ version }) => version)).toEqual([1, 2, 3]);
  for (const { source, version } of definitions)
    expect(compileBehavior(source, version).ok).toBe(true);

  const [from, to] = graph.nodes;
  useEditor.getState().setGraph(graph);
  useEditor.getState().connect(from.id, to.id);
  expect(useEditor.getState().graph?.nodes[1]).toMatchObject({ id: to.id, title: 'Review' });
  useEditor.getState().undo();
  for (const definition of definitions.slice(0, 2))
    expect(allowReviewedBehaviorSource(graph.diagram.id, definition)).toBe(true);

  useEditor.getState().connect(from.id, to.id);
  expect(useEditor.getState().graph?.nodes[1]).toMatchObject({
    id: to.id,
    title: 'Quality check',
    status: 'in-progress',
  });
  expect(useEditor.getState().graph?.edges).toHaveLength(1);
  useEditor.getState().undo();
  expect(useEditor.getState().graph).toMatchObject({ nodes: graph.nodes, edges: [] });
});

it('keeps storyboard timing and stable object references in the player sequence', () => {
  const graph = parseImport('json', presentation);
  expect(presentationSteps(graph, 'storyboard')).toMatchObject([
    { name: 'Intake', nodeIds: [graph.nodes[0].id], seconds: 2, transitionMs: 200 },
    {
      name: 'Review',
      nodeIds: [graph.nodes[1].id],
      edgeIds: [graph.edges[0].id],
      seconds: 3,
      transitionMs: 200,
    },
  ]);
});

it('round-trips the reproducible large graph with all canonical connections', () => {
  const graph = overviewFixture(5_000);
  const imported = parseImport('json', JSON.stringify(graph));
  validateGraph(imported);
  expect(imported.nodes).toHaveLength(5_000);
  expect(imported.edges).toHaveLength(15_000);
  expect(imported).toEqual(graph);
});
