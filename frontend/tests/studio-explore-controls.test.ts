import { expect, it } from 'vitest';
import { newNode, type Graph } from '../src/model/types';
import { createSimulationGraph } from '../src/simulation/document';
import { createBasicModel } from '../src/simulation/examples';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import { withStudioProject } from '../src/studio/authoring';
import {
  applyStudioBridgeCommands,
  readStudioBridgeProjection,
} from '../src/studio/bridge-commands';
import {
  createStudioIdMap,
  emptyStudioProject,
  getStudioProject,
  validateStudioGraph,
  type StudioExplainStep,
  type StudioExploreControl,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { upsertStudioExplainStep } from '../src/studio/explain-step-authoring';
import {
  getStudioExploreTargetIssue,
  getStudioExploreControlRemovalIssue,
  removeStudioExploreControl,
  selectStudioExploreControls,
  upsertStudioExploreControl,
  validateStudioExploreValue,
} from '../src/studio/explore-controls';
import { instantiate } from '../src/templates/templates';

const id = () => crypto.randomUUID();
const explainStep = (title: string, exploreControlIds?: string[]): StudioExplainStep => ({
  id: id(),
  title,
  instruction: '',
  nodeIds: [],
  edgeIds: [],
  pauseForExperiment: false,
  ...(exploreControlIds === undefined ? {} : { exploreControlIds }),
});

function fixture() {
  const graph = createSimulationGraph('Model inputs', createBasicModel());
  const { nodes, edges } = graph.simulation!;
  const edge: StudioExploreControl = {
    id: id(),
    label: 'Primary route',
    help: 'Allow traffic on the primary route.',
    unit: '',
    target: { kind: 'edge-enabled', edgeId: edges[0].id },
    input: { kind: 'boolean', initial: true },
  };
  const arrival: StudioExploreControl = {
    id: id(),
    label: 'Arrivals',
    help: '',
    unit: 'items/hour',
    target: { kind: 'source-rate', nodeId: nodes.find(({ type }) => type === 'source')!.id },
    input: { kind: 'number', initial: 0.3, min: 0, max: 1, step: 0.1 },
  };
  const work: StudioExploreControl = {
    id: id(),
    label: 'Staffing',
    help: '',
    unit: 'workers',
    target: { kind: 'work-capacity', nodeId: nodes.find(({ type }) => type === 'work')!.id },
    input: {
      kind: 'choice',
      initial: 1,
      options: [
        { label: 'One', value: 1 },
        { label: 'Two', value: 2 },
      ],
    },
  };
  return { graph, edge, arrival, work };
}

it('validates booleans, decimal increments, safe integer capacity and exact choices', () => {
  const { edge, arrival, work } = fixture();
  expect(validateStudioExploreValue(edge, false)).toBe(false);
  expect(() => validateStudioExploreValue(edge, 'false')).toThrow('on or off');
  for (const value of [0, 0.1, 0.1 + 0.2, 1])
    expect(validateStudioExploreValue(arrival, value)).toBe(value);
  for (const value of [-1, 1.1, 0.11, NaN, Infinity, '0.5'])
    expect(() => validateStudioExploreValue(arrival, value)).toThrow();
  expect(validateStudioExploreValue(work, 2)).toBe(2);
  expect(() => validateStudioExploreValue(work, 0)).toThrow('saved option');
  expect(() => validateStudioExploreValue(work, 1.5)).toThrow('safe integer');
  const large = {
    ...arrival,
    input: { kind: 'number', initial: 1e16, min: 1e16, max: 1e16 + 12, step: 3 },
  } as const;
  expect(validateStudioExploreValue(large, 1e16 + 6)).toBe(1e16 + 6);
  expect(() => validateStudioExploreValue(large, 1e16 + 4)).toThrow('increments');
});

it('rejects invalid authored input and checks new targets against the canonical simulation model', () => {
  const { graph, edge, arrival, work } = fixture();
  const ordinary = newNode(graph.diagram.id);
  graph.nodes.push(ordinary);
  expect(() =>
    upsertStudioExploreControl(graph, {
      ...arrival,
      target: { kind: 'source-rate', nodeId: ordinary.id },
    }),
  ).toThrow('needs a simulation Source');
  expect(() =>
    upsertStudioExploreControl(graph, {
      ...work,
      target: {
        kind: 'work-capacity',
        nodeId: 'nodeId' in arrival.target ? arrival.target.nodeId : '',
      },
    }),
  ).toThrow('needs a simulation Work card');
  expect(() => upsertStudioExploreControl(graph, { ...edge, input: arrival.input })).toThrow(
    'on/off input',
  );
  expect(() =>
    upsertStudioExploreControl(graph, {
      ...work,
      input: { kind: 'number', initial: 1, min: 1, max: 4, step: 0.5 },
    }),
  ).toThrow('safe integer');
  expect(() =>
    upsertStudioExploreControl(graph, {
      ...arrival,
      input: { kind: 'number', initial: 10, min: 10, max: 30, step: 0 },
    }),
  ).toThrow('increment greater than zero');
  expect(() =>
    upsertStudioExploreControl(graph, {
      ...work,
      input: {
        kind: 'choice',
        initial: 1,
        options: [
          { label: 'One', value: 1 },
          { label: 'Again', value: 1 },
        ],
      },
    }),
  ).toThrow('distinct value');
  expect(() =>
    upsertStudioExploreControl(graph, {
      ...work,
      input: { kind: 'choice', initial: 3, options: [{ label: 'One', value: 1 }] },
    }),
  ).toThrow('saved option');
});

it('copies live targets by type and retains a diagnosed missing reference without changing another control', () => {
  const { graph, edge, arrival, work } = fixture();
  const saved = [edge, arrival, work].reduce(upsertStudioExploreControl, graph);
  expect(getStudioProject(saved)?.exploreControls).toEqual([edge, arrival, work]);
  expect(saved.simulation).toBe(graph.simulation);
  expect(upsertStudioExploreControl(saved, { ...edge })).toBe(saved);
  expect(() =>
    upsertStudioExploreControl(saved, { ...edge, id: id(), label: 'Duplicate' }),
  ).toThrow('only one Explore control');
  const edited = upsertStudioExploreControl(saved, { ...edge, label: 'Transit link' });
  expect(getStudioProject(edited)?.exploreControls?.[0]).toEqual({
    ...edge,
    label: 'Transit link',
  });

  const copied = instantiate('explore-test', 'Copy of model inputs', saved);
  const [copiedEdge, copiedArrival, copiedWork] = getStudioProject(copied)!.exploreControls!;
  expect(copiedEdge.id).not.toBe(edge.id);
  expect(copiedEdge.target).toEqual({
    kind: 'edge-enabled',
    edgeId: copied.simulation!.edges[0].id,
  });
  expect(copiedArrival.target).toEqual({
    kind: 'source-rate',
    nodeId: copied.simulation!.nodes.find(({ type }) => type === 'source')!.id,
  });
  expect(copiedWork.target).toEqual({
    kind: 'work-capacity',
    nodeId: copied.simulation!.nodes.find(({ type }) => type === 'work')!.id,
  });

  const missing = { ...saved, simulation: { ...saved.simulation!, edges: [] }, edges: [] };
  expect(() => validateStudioGraph(missing)).not.toThrow();
  expect(getStudioProject(missing)?.exploreControls).toEqual([edge, arrival, work]);
  expect(getStudioExploreTargetIssue(missing, edge)).toContain('needs a simulation connection');
  expect(getStudioExploreTargetIssue(missing, arrival)).toBeUndefined();
  expect(getStudioProject(removeStudioExploreControl(missing, edge.id))?.exploreControls).toEqual([
    arrival,
    work,
  ]);
});

it.each(['template copy', 'explicit ID map', 'workspace merge'] as const)(
  'remaps only captured Explore target parameters in a %s',
  async (operation) => {
    const { graph, edge } = fixture();
    const sceneId = id();
    const required = {
      id: id(),
      name: 'Close the selected route',
      version: 4,
      source: `parameter route as text
parameter caption as text
on frameEntered
  signal score caption
  local selected as text = route
  set control selected to false
end`,
    };
    const defaulted = {
      id: id(),
      name: 'Close the default route',
      version: 4,
      source: `parameter route as text = "${edge.id}"
parameter caption as text
on frameEntered
  signal score caption
  set control route to true
end`,
    };
    const definitions = [required, defaulted];
    graph.diagram.settings.behaviors = { definitions, bindings: [] };
    const saved = withStudioProject(graph, {
      ...emptyStudioProject(),
      scenes: [{ id: sceneId, name: 'Network', frameCount: 2 }],
      exploreControls: [edge],
      frameBehaviors: [
        {
          id: id(),
          sceneId,
          frame: 0,
          definitionId: required.id,
          enabled: true,
          parameters: { route: edge.id, caption: edge.id },
        },
        {
          id: id(),
          sceneId,
          frame: 1,
          definitionId: defaulted.id,
          enabled: true,
          parameters: { caption: edge.id },
        },
      ],
    });
    let copy: Graph;
    if (operation === 'template copy') {
      copy = instantiate('explore-test', 'Copy of network', saved);
    } else if (operation === 'explicit ID map') {
      const assignedId = id();
      const idMap = createStudioIdMap();
      idMap.exploreControls.set(edge.id, assignedId);
      copy = remapStudioGraph(saved, new Map(), { idMap });
      expect(getStudioProject(copy)?.exploreControls?.[0].id).toBe(assignedId);
    } else {
      const db = new WorkspaceDatabase(`studio-explore-merge-${id()}`);
      const repository = new Repository(db);
      try {
        await db.initialize();
        const original = await repository.importGraph(saved);
        await repository.history.create(original.diagram.id, {
          name: 'Network before merge',
          baseVersion: original.diagram.version,
        });
        const [merged] = await repository.restore(await db.backup(), 'merge');
        copy = await repository.getGraph(merged.diagram.id);
        expect(copy.diagram.id).not.toBe(original.diagram.id);
        const [entry] = await repository.history.list(copy.diagram.id);
        const archived = (await repository.history.read(copy.diagram.id, entry.id)).graph;
        expect(getStudioProject(archived)).toEqual(getStudioProject(copy));
      } finally {
        await db.delete();
      }
    }
    const project = getStudioProject(copy)!;
    const [control] = project.exploreControls!;
    expect(control.id).not.toBe(edge.id);
    expect(project.frameBehaviors?.map(({ parameters }) => parameters)).toEqual([
      { route: control.id, caption: edge.id },
      { route: control.id, caption: edge.id },
    ]);
    expect(getStudioProject(saved)?.frameBehaviors?.[1].parameters).toEqual({ caption: edge.id });
    expect(copy.diagram.settings.behaviors).toEqual({ definitions, bindings: [] });
    const model = copy.simulation!;
    const run = new StudioWorkerRun({
      project,
      model,
      options: { ...model.defaults, seed: 42, runId: 'copied-explore' },
      behaviorSources: definitions,
    });
    run.play();
    run.advance(20);
    expect(run.state().explore?.values[control.id]).toBe(false);
    run.advance(120);
    expect(run.state().explore?.values[control.id]).toBe(true);
    expect(run.state().explore?.changes).toMatchObject([
      { controlId: control.id, value: false, source: 'behavior' },
      { controlId: control.id, value: true, source: 'behavior' },
    ]);
  },
);

it.each(['literal', 'bound alias', 'default', 'initial property'] as const)(
  'protects an Explore control identified by a saved Behavior %s',
  (target) => {
    const { graph, edge, arrival } = fixture();
    const sceneId = id();
    const declarations = {
      literal: '',
      'bound alias': 'parameter route as text\n',
      default: `parameter route as text = "${edge.id}"\n`,
      'initial property': `property route as text = "${edge.id}"\n`,
    };
    const select = {
      literal: `  set control "${edge.id}" to false`,
      'bound alias': '  local selected as text = route\n  set control selected to false',
      default: '  set control route to false',
      'initial property': '  set control route to false',
    };
    const definition = {
      id: id(),
      name: 'Close the route',
      version: 4,
      source: `${declarations[target]}parameter note as text\non frameEntered\n  signal score note\n${select[target]}\nend`,
    };
    graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
    const attachment = {
      id: id(),
      definitionId: definition.id,
      sceneId,
      frame: 0,
      enabled: false,
      parameters: { note: arrival.id, ...(target === 'bound alias' ? { route: edge.id } : {}) },
    };
    const saved = withStudioProject(graph, {
      ...emptyStudioProject(),
      scenes: [{ id: sceneId, name: 'Routes', frameCount: 30 }],
      exploreControls: [edge, arrival],
      frameBehaviors: [attachment],
    });
    const issue = getStudioExploreControlRemovalIssue(saved, edge.id);
    expect(issue).toMatchObject({
      status: 422,
      code: 'STUDIO_EXPLORE_CONTROL_IN_USE',
      message: expect.stringContaining('Behavior “Close the route”'),
    });
    expect(() => removeStudioExploreControl(saved, edge.id)).toThrow(issue?.message);
    expect(
      getStudioProject(removeStudioExploreControl(saved, arrival.id))?.exploreControls,
    ).toEqual([edge]);

    const baseVersion = saved.diagram.version;
    const remove = { type: 'exploreControl.remove', controlId: edge.id };
    const removeBinding = {
      type: 'behavior.binding.remove',
      target: { sceneId, frame: 0 },
      bindingId: attachment.id,
    };
    expect(() =>
      applyStudioBridgeCommands(saved, { baseVersion, actions: [remove, removeBinding] }),
    ).toThrow(issue?.message);
    expect(getStudioProject(saved)?.exploreControls).toEqual([edge, arrival]);
    const result = applyStudioBridgeCommands(saved, {
      baseVersion,
      actions: [removeBinding, remove],
    });
    expect(getStudioProject(result.graph)?.exploreControls).toEqual([arrival]);
  },
);

it('uses the same model authoring in an atomic revisioned bridge batch', () => {
  const { graph, edge, arrival } = fixture();
  graph.diagram.version = 2;
  const baseVersion = 2;
  const input = {
    baseVersion,
    actions: [
      { type: 'exploreControl.upsert', control: edge },
      { type: 'exploreControl.upsert', control: arrival },
      { type: 'exploreControl.remove', controlId: edge.id },
    ],
  };
  const result = applyStudioBridgeCommands(graph, input);
  expect(result.results.map(({ id }) => id)).toEqual([edge.id, arrival.id, edge.id]);
  expect(readStudioBridgeProjection(result.graph).project?.exploreControls).toEqual([arrival]);
  expect(() =>
    applyStudioBridgeCommands(graph, {
      ...input,
      actions: [
        ...input.actions,
        {
          type: 'exploreControl.upsert',
          control: { ...edge, input: { kind: 'boolean', initial: true, extra: true } },
        },
      ],
    }),
  ).toThrow(
    expect.objectContaining({
      issues: [expect.objectContaining({ path: 'actions.3.control.input.extra' })],
    }),
  );
  expect(readStudioBridgeProjection(graph).project).toBeNull();
});

it('preserves omitted, empty and ordered Explore selections and validates their UUIDs', () => {
  const { graph, edge, arrival, work } = fixture();
  graph.diagram.version = 2;
  const controls = [edge, arrival, work];
  const steps = [
    explainStep('Legacy'),
    explainStep('Hide all controls', []),
    explainStep('Compare staffing and routes', [work.id, edge.id]),
  ];
  const saved = steps.reduce(
    upsertStudioExplainStep,
    controls.reduce(upsertStudioExploreControl, graph),
  );
  expect(readStudioBridgeProjection(saved).project?.explainSteps).toEqual(steps);
  expect(
    selectStudioExploreControls(new Map(controls.map((control) => [control.id, control])), [
      work.id,
      id(),
      edge.id,
    ]),
  ).toEqual([work, edge]);

  const invalidStep = explainStep('Invalid control list');
  for (const [ids, path] of [
    [null, 'actions.0.step.exploreControlIds'],
    [[edge.id, 'not-a-uuid'], 'actions.0.step.exploreControlIds.1'],
    [[edge.id, edge.id], 'actions.0.step.exploreControlIds.1'],
    [Array(20_001).fill(edge.id), 'actions.0.step.exploreControlIds'],
    [[edge.id, id()], 'diagram.settings.studio.explainSteps.3.exploreControlIds.1'],
  ] as const)
    expect(() =>
      applyStudioBridgeCommands(saved, {
        baseVersion: saved.diagram.version,
        actions: [{ type: 'explainStep.upsert', step: { ...invalidStep, exploreControlIds: ids } }],
      }),
    ).toThrow(expect.objectContaining({ issues: [expect.objectContaining({ path })] }));
  expect(getStudioProject(saved)?.explainSteps).toEqual(steps);

  const copied = getStudioProject(instantiate('explain-controls', 'Copied controls', saved))!;
  const [copiedEdge, , copiedWork] = copied.exploreControls!;
  expect(copied.explainSteps?.[0]).not.toHaveProperty('exploreControlIds');
  expect(copied.explainSteps?.[1].exploreControlIds).toEqual([]);
  expect(copied.explainSteps?.[2].exploreControlIds).toEqual([copiedWork.id, copiedEdge.id]);
});

it('counts Explore selections in the total Explain reference budget', () => {
  const { graph, edge } = fixture();
  const nodeIds = Array.from({ length: 20_000 }, id);
  const chartSteps = Array.from({ length: 5 }, (_, index) => ({
    ...explainStep(`Chart references ${index + 1}`),
    nodeIds,
  }));
  expect(() =>
    withStudioProject(graph, {
      ...emptyStudioProject(),
      exploreControls: [edge],
      explainSteps: [...chartSteps, explainStep('One more reference', [edge.id])],
    }),
  ).toThrow(
    expect.objectContaining({
      status: 413,
      code: 'STUDIO_LIMIT',
      issues: [expect.objectContaining({ path: 'diagram.settings.studio.explainSteps' })],
    }),
  );
});

it('allows control deletion after dependent Explain steps are retargeted or removed in batch order', () => {
  const { graph, edge, work } = fixture();
  graph.diagram.version = 2;
  const first = explainStep('Choose route', [edge.id, work.id]);
  const second = explainStep('Compare route', [edge.id]);
  const saved = [first, second].reduce(
    upsertStudioExplainStep,
    [edge, work].reduce(upsertStudioExploreControl, graph),
  );
  const removeControl = { type: 'exploreControl.remove', controlId: edge.id };
  const retargeted = { ...first, exploreControlIds: [work.id] };
  const updateStep = { type: 'explainStep.upsert', step: retargeted };
  const removeStep = { type: 'explainStep.remove', stepId: second.id };
  const baseVersion = saved.diagram.version;
  expect(() =>
    applyStudioBridgeCommands(saved, {
      baseVersion,
      actions: [removeControl, updateStep, removeStep],
    }),
  ).toThrow(
    expect.objectContaining({
      status: 422,
      code: 'STUDIO_EXPLORE_CONTROL_IN_USE',
      message: expect.stringMatching(/Explain step “Choose route”.*Explain step “Compare route”/),
      issues: [expect.objectContaining({ path: 'diagram.settings.studio.exploreControls.0' })],
    }),
  );
  expect(getStudioProject(saved)?.explainSteps).toEqual([first, second]);
  expect(getStudioProject(saved)?.exploreControls).toEqual([edge, work]);

  const result = applyStudioBridgeCommands(saved, {
    baseVersion,
    actions: [updateStep, removeStep, removeControl],
  });
  expect(readStudioBridgeProjection(result.graph).project).toMatchObject({
    explainSteps: [retargeted],
    exploreControls: [work],
  });
});

it('preserves future Explore fields in place and blocks remaps requiring their semantics', () => {
  const { graph, edge } = fixture();
  const saved = upsertStudioExploreControl(graph, edge);
  const studio = getStudioProject(saved)!;
  saved.diagram.settings.studio = {
    ...studio,
    exploreControls: [{ ...edge, input: { ...edge.input, futureRule: true } }],
  };
  expect(() => validateStudioGraph(saved)).not.toThrow();
  expect(getStudioProject(saved)).toBeUndefined();
  expect(remapStudioGraph(saved, new Map())).toBe(saved);
  expect(() => remapStudioGraph(saved, new Map(), { clone: true })).toThrow('without remapping');
});
