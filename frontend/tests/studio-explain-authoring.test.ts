import { expect, it } from 'vitest';
import { blankGraph, newEdge, newNode } from '../src/model/types';
import { createSimulationGraph } from '../src/simulation/document';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { withStudioProject } from '../src/studio/authoring';
import {
  applyStudioBridgeCommands,
  readStudioBridgeProjection,
} from '../src/studio/bridge-commands';
import {
  emptyStudioProject,
  getStudioProject,
  validateStudioGraph,
  type StudioExplainStep,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import {
  getStudioExplainStepMissingReferences,
  moveStudioExplainStep,
  removeStudioExplainStep,
  upsertStudioExplainStep,
} from '../src/studio/explain-step-authoring';
import {
  removeStudioPhysicsScenario,
  upsertStudioPhysicsScenario,
} from '../src/studio/physics-authoring';
import { removeStudioMarker, removeStudioScene } from '../src/studio/score-authoring';
import { instantiate } from '../src/templates/templates';

const id = () => crypto.randomUUID();
const step = (title: string, changes: Partial<StudioExplainStep> = {}): StudioExplainStep => ({
  id: id(),
  title,
  instruction: '',
  nodeIds: [],
  edgeIds: [],
  pauseForExperiment: false,
  ...changes,
});

function scored() {
  const model = {
    ...createEmptySimulationModel(),
    scenarios: [{ id: 'rush-hour', name: 'Rush hour', overrides: {} }],
  };
  const graph = createSimulationGraph('Explain checkout', model);
  const scene = { id: id(), name: 'Checkout', frameCount: 60 };
  const marker = { id: id(), sceneId: scene.id, name: 'Rush', frame: 15 };
  return {
    scene,
    marker,
    graph: withStudioProject(graph, {
      ...emptyStudioProject(),
      scenes: [scene],
      markers: [marker],
    }),
  };
}

it('saves, edits, orders and removes Stage-only steps without touching the model or original project', () => {
  const graph = blankGraph('Stage-only demo');
  const first = step('Introduction');
  const second = step('Experiment', { pauseForExperiment: true });
  const third = step('Debrief', { view: { mode: '2d', viewport: { x: 42, y: 64, zoom: 2 } } });
  let edited = [first, second, third].reduce(upsertStudioExplainStep, graph);
  edited = upsertStudioExplainStep(edited, { ...first, instruction: 'Watch the ball.' });
  edited = moveStudioExplainStep(edited, third.id, 0);
  expect(getStudioProject(edited)?.explainSteps).toEqual([
    third,
    { ...first, instruction: 'Watch the ball.' },
    second,
  ]);
  expect(moveStudioExplainStep(edited, third.id, 0)).toBe(edited);
  expect(() => moveStudioExplainStep(edited, third.id, 3)).toThrow('position');
  expect(getStudioProject(graph)).toBeUndefined();
  expect(edited.nodes).toBe(graph.nodes);
  expect(edited.edges).toBe(graph.edges);
  expect(getStudioProject(removeStudioExplainStep(edited, first.id))?.explainSteps).toEqual([
    third,
    second,
  ]);
});

it('retains the original UUID of a deleted Chart node and edge and reports both for repair', () => {
  const graph = blankGraph('Chart demo');
  const left = newNode(graph.diagram.id);
  const right = newNode(graph.diagram.id);
  const edge = newEdge(graph.diagram.id, left.id, right.id);
  graph.nodes.push(left, right);
  graph.edges.push(edge);
  const authored = upsertStudioExplainStep(
    graph,
    step('Follow the link', { nodeIds: [left.id, right.id], edgeIds: [edge.id] }),
  );
  const changed = { ...authored, nodes: [left], edges: [] };
  expect(() => validateStudioGraph(changed)).not.toThrow();
  const saved = getStudioProject(changed)!.explainSteps![0];
  expect(saved).toEqual(getStudioProject(authored)!.explainSteps![0]);
  expect(getStudioExplainStepMissingReferences(changed, saved)).toEqual({
    nodeIds: [right.id],
    edgeIds: [edge.id],
  });
  expect(() =>
    upsertStudioExplainStep(graph, step('Duplicate', { nodeIds: [left.id, left.id] })),
  ).toThrow('only once');
});

it('preserves new saved view semantics as opaque and guards edge-only remaps', () => {
  const graph = blankGraph('Future Explain view');
  const extraViewStep = step('Look', {
    view: { mode: '2d', viewport: { x: 40, y: 30, zoom: 1 } },
  });
  graph.diagram.settings.studio = {
    ...emptyStudioProject(),
    explainSteps: [
      { ...extraViewStep, view: { mode: '2d', viewport: { x: 40, y: 30, zoom: 1, tilt: 12 } } },
    ],
  };
  expect(() => validateStudioGraph(graph)).not.toThrow();
  expect(getStudioProject(graph)).toBeUndefined();
  expect(remapStudioGraph(graph, new Map())).toBe(graph);
  expect(() => remapStudioGraph(graph, new Map(), { edgeIds: new Map([[id(), id()]]) })).toThrow(
    'preserved without remapping',
  );
});

it('checks view, marker and scenario inputs and protects referenced markers and scenes', () => {
  const { graph, marker, scene } = scored();
  const score = { mode: 'reset', markerId: marker.id, scenarioId: 'rush-hour' } as const;
  const practice = step('Practice in rush hour', { score });
  const saved = upsertStudioExplainStep(graph, practice);
  expect(saved.simulation).toBe(graph.simulation);
  const copied = instantiate('explain-scenario', 'Copy of rush-hour training', saved);
  const copy = getStudioProject(copied)!;
  expect(copy.explainSteps?.[0].score).toEqual({ ...score, markerId: copy.markers![0].id });
  expect(copied.simulation?.scenarios[0].id).toBe('rush-hour');
  expect(() => removeStudioMarker(saved, marker.id)).toThrow(
    'Explain step “Practice in rush hour”',
  );
  expect(() => removeStudioScene(saved, scene.id)).toThrow('Explain step “Practice in rush hour”');
  const invalidCases: [Partial<StudioExplainStep>, string][] = [
    [{ score: { ...score, mode: 'continue' } }, 'scenarioId'],
    [{ score: { ...score, scenarioId: 'unknown' } }, 'scenarioId'],
    [{ score: { ...score, markerId: id() } }, 'markerId'],
    [{ view: { mode: '2d', viewport: { x: 0, y: 0, zoom: 0 } } }, 'view'],
  ];
  for (const [changes, field] of invalidCases) {
    expect(() => upsertStudioExplainStep(graph, step('Invalid', changes))).toThrow(
      expect.objectContaining({
        issues: [expect.objectContaining({ path: expect.stringMatching(new RegExp(`${field}$`)) })],
      }),
    );
  }
  expect(() =>
    validateStudioGraph({ ...saved, simulation: { ...saved.simulation!, scenarios: [] } }),
  ).toThrow('references a missing simulation scenario');
  expect(() =>
    upsertStudioExplainStep(
      graph,
      step('Default model', { score: { mode: 'reset', markerId: marker.id } }),
    ),
  ).not.toThrow();
  const removed = removeStudioExplainStep(saved, practice.id);
  expect(getStudioProject(removeStudioScene(removed, scene.id))?.scenes).toEqual([]);
});

it('preserves reset physics choices through copy and protects the saved variant while referenced', () => {
  const { graph, marker } = scored();
  const project = getStudioProject(graph)!;
  const physical = withStudioProject(graph, {
    ...project,
    physics: { id: id(), pixelsPerMetre: 100, gravityMps2: 9.81 },
  });
  const scenario = { id: id(), name: 'Empty world', initialBodyIds: [] };
  const authored = upsertStudioPhysicsScenario(physical, scenario);
  const reset = { markerId: marker.id, mode: 'reset', scenarioId: 'rush-hour' } as const;
  const named = step('Begin with an empty world', {
    score: { ...reset, physicsScenarioId: scenario.id },
  });
  const all = step('Restore all bodies', { score: { ...reset, physicsScenarioId: null } });
  const preferred = step('Use the playback choice', { score: reset });
  const saved = [named, all, preferred].reduce(upsertStudioExplainStep, authored);
  const copy = getStudioProject(remapStudioGraph(saved, new Map(), { clone: true }))!;
  const [copiedNamed, copiedAll, copiedPreferred] = copy.explainSteps!;
  expect(copiedNamed.score).toEqual({
    ...reset,
    markerId: copy.markers![0].id,
    physicsScenarioId: copy.physicsScenarios![0].id,
  });
  expect(copiedNamed.score?.physicsScenarioId).not.toBe(scenario.id);
  expect(copiedAll.score?.physicsScenarioId).toBeNull();
  expect(copiedPreferred.score).not.toHaveProperty('physicsScenarioId');

  for (const physicsScenarioId of [scenario.id, null]) {
    expect(() =>
      upsertStudioExplainStep(
        authored,
        step('Invalid continue', {
          score: { markerId: marker.id, mode: 'continue', physicsScenarioId },
        }),
      ),
    ).toThrow('only when resetting');
  }
  expect(() =>
    upsertStudioExplainStep(
      authored,
      step('Missing physics', {
        score: { ...reset, physicsScenarioId: id() },
      }),
    ),
  ).toThrow('references a missing physics scenario');
  expect(() => removeStudioPhysicsScenario(saved, scenario.id)).toThrow(
    expect.objectContaining({ code: 'STUDIO_PHYSICS_SCENARIO_IN_USE' }),
  );
  const updated = applyStudioBridgeCommands(saved, {
    baseVersion: saved.diagram.version,
    actions: [
      {
        type: 'explainStep.upsert',
        step: { ...named, score: { ...reset, physicsScenarioId: null } },
      },
      { type: 'physics.scenario.remove', scenarioId: scenario.id },
    ],
  });
  expect(getStudioProject(updated.graph)?.physicsScenarios).toBeUndefined();
  expect(getStudioProject(updated.graph)?.explainSteps?.[0].score?.physicsScenarioId).toBeNull();
});

it('shares the saved sequence and validates all steps before an ordered bridge batch can commit', () => {
  const { graph, marker } = scored();
  const first = step('Arrive');
  const second = step('Wait', { score: { markerId: marker.id, mode: 'continue' } });
  const baseVersion = 2;
  graph.diagram.version = baseVersion;
  const input = {
    baseVersion,
    actions: [
      { type: 'explainStep.upsert', step: first },
      { type: 'explainStep.upsert', step: second },
      { type: 'explainStep.move', stepId: second.id, index: 0 },
    ],
  };
  const result = applyStudioBridgeCommands(graph, input);
  expect(result.results.map(({ id }) => id)).toEqual([first.id, second.id, second.id]);
  expect(readStudioBridgeProjection(result.graph).project?.explainSteps).toEqual([second, first]);
  expect(() =>
    applyStudioBridgeCommands(graph, {
      ...input,
      actions: [
        ...input.actions,
        { type: 'explainStep.upsert', step: { ...first, arbitrary: true } },
      ],
    }),
  ).toThrow(
    expect.objectContaining({
      issues: [expect.objectContaining({ path: 'actions.3.step.arbitrary' })],
    }),
  );
  expect(readStudioBridgeProjection(graph).project?.explainSteps).toBeUndefined();
  const removed = applyStudioBridgeCommands(result.graph, {
    baseVersion,
    actions: [{ type: 'explainStep.remove', stepId: first.id }],
  });
  expect(readStudioBridgeProjection(removed.graph).project?.explainSteps).toEqual([second]);
});
