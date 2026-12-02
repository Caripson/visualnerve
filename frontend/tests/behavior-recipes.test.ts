import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { setBehaviorLibrary, type BehaviorBinding } from '../src/behaviors/document';
import { allowReviewedBehaviorSource } from '../src/behaviors/interaction';
import { compileBehavior } from '../src/behaviors/language';
import { builtInBehaviorTemplates, copyBehaviorTemplate } from '../src/behaviors/templates';
import { blankGraph, newNode } from '../src/model/types';
import { captureSimulationBehaviors } from '../src/simulation/behaviors';
import { createSimulationGraph } from '../src/simulation/document';
import { runSimulation } from '../src/simulation/engine';
import { createBasicModel } from '../src/simulation/examples';
import { useEditor } from '../src/state/editor';

vi.mock('../src/behaviors/feature', () => ({ behaviorsEnabled: true }));

const guide = readFileSync('../hugo/content/help/behaviors.md', 'utf8').replace(/\r\n/gu, '\n');
const recipes = Array.from(
  guide.matchAll(/^### ([^\n]+)\n[\s\S]*?<!-- vn-recipe: ([\w-]+) -->\n```text\n([\s\S]+?)\n```/gm),
  ([, heading, id, source]) => ({
    id: `builtin:${id}`,
    anchor: heading.toLowerCase().replaceAll(' ', '-'),
    source,
  }),
);

afterEach(() => useEditor.getState().setGraph(null));

function activeRecipe(id: string) {
  const template = builtInBehaviorTemplates.find((entry) => entry.id === `builtin:${id}`)!;
  const copy = copyBehaviorTemplate(template.name, template.revisions[0]);
  return { ...copy, source: copy.draftSource!, draftSource: undefined };
}

it('publishes the five editable, parser-validated recipe copies from the built-in catalog', () => {
  expect(builtInBehaviorTemplates).toHaveLength(5);
  expect(recipes).toEqual(
    builtInBehaviorTemplates.map(({ id, guideAnchor, revisions }) => ({
      id,
      anchor: guideAnchor,
      source: revisions[0].source,
    })),
  );
  for (const { name, revisions } of builtInBehaviorTemplates) {
    for (const revision of revisions) {
      const first = copyBehaviorTemplate(name, revision);
      const second = copyBehaviorTemplate(name, revision);
      expect(first).toMatchObject({
        source: '',
        draftSource: revision.source,
        version: revision.languageVersion,
      });
      expect(second.id).not.toBe(first.id);
      expect(compileBehavior(first.draftSource!, first.version).ok).toBe(true);
    }
  }
});

it.each([
  { id: 'rename-connected-node', expected: { title: 'Quality check', status: 'planned' } },
  { id: 'status-on-connect', expected: { title: 'To review', status: 'in-progress' } },
])(
  'runs the $id recipe through the actual editor connection and undo command',
  ({ id, expected }) => {
    const graph = blankGraph('Editor recipe');
    const source = newNode(graph.diagram.id, { title: 'Intake' });
    const target = newNode(graph.diagram.id, { title: 'To review', status: 'planned' });
    graph.nodes = [source, target];
    const definition = activeRecipe(id);
    const binding: BehaviorBinding = {
      id: crypto.randomUUID(),
      definitionId: definition.id,
      nodeId: source.id,
      parameters: {},
      enabled: true,
    };
    useEditor
      .getState()
      .setGraph(setBehaviorLibrary(graph, { definitions: [definition], bindings: [binding] }));
    expect(allowReviewedBehaviorSource(graph.diagram.id, definition)).toBe(true);
    useEditor.getState().connect(source.id, target.id);
    const current = () => useEditor.getState().graph!;
    expect(current().edges).toHaveLength(1);
    expect(current().nodes.find(({ id }) => id === target.id)).toMatchObject(expected);
    useEditor.getState().undo();
    expect(current().edges).toEqual([]);
    expect(current().nodes.find(({ id }) => id === target.id)).toMatchObject(target);
  },
);

function simulateRecipe(
  id: string,
  { particles = 17, staff = 2, secondWork = false, durationSeconds = 75 } = {},
) {
  const model = createBasicModel({ particles, capacity: 1, processingSeconds: 60 });
  model.defaults = { durationSeconds: 75, seed: 42 };
  model.resources = [{ id: 'staff', name: 'Staff', capacity: staff, unit: 'person' }];
  const work = model.nodes.find((node) => node.type === 'work')!;
  work.work.resourceRequirements = [{ resourceId: 'staff', units: 1 }];
  if (secondWork) {
    model.nodes.push(
      {
        id: 'second-arrivals',
        type: 'source',
        name: 'Second arrivals',
        source: { particleTypeId: model.particleTypes[0].id, burst: particles },
      },
      { ...structuredClone(work), id: 'second-work', name: 'Second Work' },
    );
    model.edges.push(
      { id: 'to-second', sourceNodeId: 'second-arrivals', targetNodeId: 'second-work' },
      { id: 'from-second', sourceNodeId: 'second-work', targetNodeId: 'outcome' },
    );
  }
  const graph = createSimulationGraph('Simulation recipe', model);
  const definition = activeRecipe(id);
  const bindings = graph
    .simulation!.nodes.filter(({ type }) => type === 'work')
    .map(({ id: nodeId }) => ({
      id: crypto.randomUUID(),
      definitionId: definition.id,
      nodeId,
      parameters: { receiver: nodeId, staffing: 'staff' },
      enabled: true,
    }));
  const configured = setBehaviorLibrary(graph, { definitions: [definition], bindings });
  const options = { behaviors: captureSimulationBehaviors(configured), seed: 42, durationSeconds };
  const result = runSimulation(configured.simulation!, options);
  return { result, capturedModel: configured.simulation!, options, bindings };
}

it('opens shared capacity at the threshold and records both the busy and exact-boundary outcomes', () => {
  const run = simulateRecipe('shared-capacity-threshold').result;
  expect(run.metrics.completed).toBe(2);
  expect(run.behaviorTrace?.filter(({ kind }) => kind === 'send')).toHaveLength(1);
  expect(run.behaviorTrace?.filter(({ kind }) => kind === 'reserve')).toMatchObject([
    { decision: 'opened-and-allocated' },
  ]);
  const busy = simulateRecipe('shared-capacity-threshold', { staff: 1 }).result;
  expect(busy.metrics.completed).toBe(1);
  expect(busy.behaviorTrace?.filter(({ kind }) => kind === 'reserve')).toMatchObject([
    { decision: 'staff-busy' },
  ]);
  const boundary = simulateRecipe('shared-capacity-threshold', { particles: 16 }).result;
  expect(boundary.behaviorTrace?.filter(({ kind }) => kind === 'send')).toEqual([]);
});

it('delivers the delayed recipe at five seconds and traces a shorter run horizon', () => {
  const run = simulateRecipe('delayed-reserve').result;
  expect(run.metrics.completed).toBe(2);
  expect(run.behaviorTrace?.find(({ kind }) => kind === 'send')).toMatchObject({
    timeSeconds: 0,
    dueAtSeconds: 5,
  });
  expect(run.behaviorTrace?.find(({ kind }) => kind === 'reserve')).toMatchObject({
    timeSeconds: 5,
    decision: 'opened-and-allocated',
  });
  const short = simulateRecipe('delayed-reserve', { durationSeconds: 4 }).result;
  expect(short.behaviorTrace?.find(({ kind }) => kind === 'discard')).toMatchObject({
    decision: 'beyond-horizon',
    dueAtSeconds: 5,
  });
});

it('counts queue increases independently in two Work nodes and reproduces them from the capture', () => {
  const { result, capturedModel, options, bindings } = simulateRecipe('independent-queue-counter', {
    particles: 3,
    staff: 4,
    secondWork: true,
  });
  expect(result.metrics.completed).toBe(4);
  expect(result.behaviorTrace?.filter(({ kind }) => kind === 'send')).toMatchObject(
    bindings.map(({ id, nodeId }) => ({ bindingId: id, nodeId, targetNodeId: nodeId })),
  );
  expect(result.behaviorTrace?.filter(({ kind }) => kind === 'reserve')).toMatchObject([
    { decision: 'opened-and-allocated' },
    { decision: 'opened-and-allocated' },
  ]);
  const replay = runSimulation(capturedModel, options);
  expect(replay.behaviorTrace).toEqual(result.behaviorTrace);
});
