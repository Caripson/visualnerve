import { expect, it } from 'vitest';
import { newNode } from '../src/model/types';
import { createSimulationGraph } from '../src/simulation/document';
import { createBasicModel } from '../src/simulation/examples';
import {
  applyStudioBridgeCommands,
  readStudioBridgeProjection,
} from '../src/studio/bridge-commands';
import {
  getStudioProject,
  remapStudioGraph,
  validateStudioGraph,
  type StudioExploreControl,
} from '../src/studio/document';
import {
  getStudioExploreTargetIssue,
  removeStudioExploreControl,
  upsertStudioExploreControl,
  validateStudioExploreValue,
} from '../src/studio/explore-controls';
import { instantiate } from '../src/templates/templates';

const id = () => crypto.randomUUID();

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
