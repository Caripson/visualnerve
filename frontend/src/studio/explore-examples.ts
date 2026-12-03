import type { Graph } from '../model/types';
import { createSimulationGraph } from '../simulation/document';
import type { SimulationEdge, SimulationModel, SimulationNode } from '../simulation/types';
import { emptyStudioProject, type StudioExploreControl } from './document';

export type StudioExploreExampleKind = 'redundancy' | 'queue';

export const studioExploreExampleNames: Record<StudioExploreExampleKind, string> = {
  redundancy: 'Redundancy example',
  queue: 'Queue example',
};

const initialLoad = 3600;

const arrivals: SimulationNode = {
  id: 'arrivals',
  name: 'Arrivals',
  type: 'source',
  source: { particleTypeId: 'item', ratePerHour: initialLoad, distribution: 'regular' },
};

const delivered: SimulationNode = {
  id: 'delivered',
  name: 'Delivered',
  type: 'outcome',
  outcome: { status: 'completed', revenue: false },
};

function work(id: string, name: string, processingSeconds: number): SimulationNode {
  return {
    id,
    name,
    type: 'work',
    work: { processingSeconds, capacity: 1, queueDiscipline: 'fifo' },
  };
}

function connection(
  id: string,
  sourceNodeId: string,
  targetNodeId: string,
  travelSeconds = 0.25,
): SimulationEdge {
  return { id, sourceNodeId, targetNodeId, travelSeconds };
}

const redundancyLayout: Record<string, { x: number; y: number }> = {
  arrivals: { x: 0, y: 120 },
  router: { x: 280, y: 120 },
  primary: { x: 560, y: 0 },
  reserve: { x: 560, y: 240 },
  delivered: { x: 840, y: 120 },
};

/** Build the same native process graph that users can edit and run outside the Explore panel. */
export function createStudioExploreExample(kind: StudioExploreExampleKind): Graph {
  const redundancy = kind === 'redundancy';
  const model: SimulationModel = {
    type: 'process-simulator',
    schemaVersion: 1,
    currency: 'SEK',
    description: redundancy
      ? 'This example models route choice and delivery for abstract items arriving at a regular rate, initially one per second. Each connection takes 0.25 seconds. The router tries the primary route first, then the reserve. New arrivals fail at the router when both routes are closed.'
      : 'Items arrive at regular intervals, initially one per second, and wait in arrival order. Each worker handles one item at a time in 2.4 seconds. With one worker at the initial load, items arrive faster than the desk can serve them.',
    particleTypes: [
      {
        id: 'item',
        name: 'Item',
        color: '#2563eb',
        revenue: 0,
        complexity: { min: 1, max: 1 },
        priority: 1,
      },
    ],
    nodes: redundancy
      ? [
          arrivals,
          {
            id: 'router',
            name: 'Route arrivals',
            type: 'router',
            router: {
              mode: 'first-match',
              rules: [{ edgeId: 'primary-route' }],
              fallbackEdgeId: 'reserve-route',
            },
          },
          work('primary', 'Primary path', 0.35),
          work('reserve', 'Reserve path', 0.35),
          delivered,
        ]
      : [arrivals, work('desk', 'Service desk', 2.4), delivered],
    edges: redundancy
      ? [
          connection('arrivals-router', 'arrivals', 'router'),
          connection('primary-route', 'router', 'primary'),
          connection('reserve-route', 'router', 'reserve'),
          connection('primary-delivered', 'primary', 'delivered'),
          connection('reserve-delivered', 'reserve', 'delivered'),
        ]
      : [
          connection('arrivals-desk', 'arrivals', 'desk'),
          connection('desk-delivered', 'desk', 'delivered'),
        ],
    resources: [],
    improvements: [],
    scenarios: [],
    defaults: { durationSeconds: 600, seed: 42 },
  };
  const graph = createSimulationGraph(studioExploreExampleNames[kind], model);
  const nodeId = (alias: string) => graph.nodes.find((node) => node.externalId === alias)!.id;
  const controls: StudioExploreControl[] = [
    {
      id: crypto.randomUUID(),
      label: 'Offered load',
      help: 'Change how many new items arrive each hour.',
      unit: 'items/hour',
      target: { kind: 'source-rate', nodeId: nodeId('arrivals') },
      input: { kind: 'number', initial: initialLoad, min: 0, max: 7200, step: 1800 },
    },
  ];
  if (redundancy) {
    for (const [alias, label, help] of [
      ['primary-route', 'Primary route', 'Use the primary route whenever it is open.'],
      ['reserve-route', 'Reserve route', 'Use the reserve route when the primary is closed.'],
    ]) {
      controls.push({
        id: crypto.randomUUID(),
        label,
        help,
        unit: '',
        target: {
          kind: 'edge-enabled',
          edgeId: graph.edges.find((edge) => edge.externalId === alias)!.id,
        },
        input: { kind: 'boolean', initial: true },
      });
    }
    graph.nodes = graph.nodes.map((node) => ({ ...node, ...redundancyLayout[node.externalId!] }));
  } else {
    controls.push({
      id: crypto.randomUUID(),
      label: 'Staffing',
      help: 'Change how many items the service desk can handle at once.',
      unit: '',
      target: { kind: 'work-capacity', nodeId: nodeId('desk') },
      input: {
        kind: 'choice',
        initial: 1,
        options: [
          { label: '1 worker', value: 1 },
          { label: '3 workers', value: 3 },
          { label: '5 workers', value: 5 },
        ],
      },
    });
  }
  graph.diagram.settings.studio = { ...emptyStudioProject(), exploreControls: controls };
  return graph;
}
