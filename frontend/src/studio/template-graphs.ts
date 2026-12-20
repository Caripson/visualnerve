import { base, blankGraph, newEdge, newNode, type Graph } from '../model/types';
import { createSimulationGraph } from '../simulation/document';
import { createBasicModel } from '../simulation/examples';
import { ensureStudioScene, withStudioProject } from './authoring';
import { copyStudioDefinitions } from './behavior-reference-remap';
import {
  emptyStudioProject,
  getStudioProject,
  studioBehaviorInstances,
  type StudioEnvelope,
  type StudioProjectV1,
} from './document';
import { remapStudioGraph } from './graph-remap';
import { createStudioExploreExample } from './explore-examples';
import { createStudioHeadlineExample } from './headline-example';
import { createStudioProofExample } from './proof-example';
import { createStudioLaunchClockExample } from './launch-clock-example';
import { createStudioConstellationExample } from './constellation-example';
import { createStudioPinwheelsExample } from './pinwheels-example';
import { createStudioPixelArcadeExample } from './pixel-art-example';
import { createStudioVectorWingsExample } from './vector-wings-example';
import { createStudioMoveableExample } from './moveable-example';
import { createStudioOrbitLightsExample } from './orbit-lights-example';
import { createStudioLightTrailsExample } from './light-trails-example';
import { createStudioSemaphoreExample } from './semaphore-example';
import { createStudioMatteExample } from './matte-example';
import { createStudioMinimapExample } from './minimap-example';
import { createStudioHandoffExample } from './handoff-example';
import { createStudioSunriseExample } from './sunrise-example';
import { createStudioPrintDeskExample } from './print-desk-example';
import { createStudioNightMixExample } from './night-mix-example';
import { createStudioKeyboardExample } from './keyboard-example';
import { createStudioPostcardsExample } from './postcards-example';
import { createStudioFieldExample } from './field-example';
import { createStudioSliderExample } from './slider-example';
import { createStudioPhysicsExample } from './physics-examples';
import { defaultStudioStageFrame, setStudioStageFrame } from './stage-frame-authoring';
import type { StudioTemplateKey } from './template-catalog';
import whiteboard from './template-fixtures/checkout-whiteboard.png?inline';
import countdown from './template-fixtures/countdown.json';
import quiz from './template-fixtures/quiz.json';

const uuid = () => crypto.randomUUID();

function blankStudioGraph(name: string) {
  return ensureStudioScene(setStudioStageFrame(blankGraph(name), defaultStudioStageFrame));
}

function whiteboardGraph(name: string) {
  const graph = blankGraph(name, 'flowchart');
  graph.diagram.description =
    'Use the editable Intake and Review nodes to turn a checkout sketch into a flowchart. The original sketch is in Cast and is placed on Stage.';
  const intake = newNode(graph.diagram.id, { title: 'Intake', nodeType: 'process', x: 40, y: 80 });
  const review = newNode(graph.diagram.id, { title: 'Review', nodeType: 'process', x: 360, y: 80 });
  graph.nodes = [intake, review];
  graph.edges = [newEdge(graph.diagram.id, intake.id, review.id)];

  const assetId = uuid();
  const castId = uuid();
  const project: StudioProjectV1 = {
    ...emptyStudioProject(),
    assets: [
      {
        id: assetId,
        formatVersion: 1,
        mime: 'image/png',
        encoding: 'base64',
        data: whiteboard.slice('data:image/png;base64,'.length),
        byteLength: 31377,
        widthPx: 750,
        heightPx: 310,
        sha256: 'a2ab5c4c0a79b4ac1f2f5060472452e49d401fa174f09e7a61e1e1521eccbe43',
      },
    ],
    cast: [{ id: castId, name: 'Checkout sketch', content: { kind: 'asset', assetId } }],
    sprites: [
      {
        id: uuid(),
        castId,
        name: 'Checkout sketch',
        transform: { xPx: 0, yPx: 0, widthPx: 750, heightPx: 310, rotationRad: 0 },
        opacity: 1,
      },
    ],
    stageFrame: { widthPx: 750, heightPx: 310, background: '#ffffff' },
  };
  return withStudioProject(graph, project);
}

function checkoutGraph(name: string) {
  const model = createBasicModel({ particles: 6, processingSeconds: 0.2 });
  model.defaults.durationSeconds = 8;
  model.description =
    'All arrivals happen at time zero. One worker serves one item every 0.2 seconds in arrival order. Normal day sends six items and Rush hour sends twenty-four. Each completed item contributes SEK 100 in illustrative revenue.';
  model.scenarios = [
    {
      id: uuid(),
      name: 'Normal day',
      overrides: { nodes: { source: { source: { burst: 6, maxCount: 6 } } } },
    },
    {
      id: uuid(),
      name: 'Rush hour',
      overrides: { nodes: { source: { source: { burst: 24, maxCount: 24 } } } },
    },
  ];
  const graph = createSimulationGraph(name, model);
  graph.diagram.description = model.description;

  const sceneId = uuid();
  const channelId = uuid();
  const normalId = uuid();
  const rushId = uuid();
  const frameCount = 120;
  const markers = [
    { id: normalId, name: 'Normal day', sceneId, frame: 0 },
    { id: rushId, name: 'Rush hour', sceneId, frame: 30 },
  ];
  const project: StudioProjectV1 = {
    ...emptyStudioProject(),
    scenes: [{ id: sceneId, name: 'Checkout', frameCount }],
    channels: [{ id: channelId, sceneId, name: 'Queue status' }],
    markers,
    cues: [
      { id: uuid(), sceneId, frame: 0, action: { kind: 'wait', signal: 'rush', markerId: rushId } },
      {
        id: uuid(),
        sceneId,
        frame: 30,
        action: { kind: 'wait', signal: 'normal', markerId: normalId },
      },
    ],
    stageFrame: { widthPx: 400, heightPx: 100, background: '#f5f8f6' },
    exploreControls: [
      {
        id: uuid(),
        label: 'Checkout staff',
        help: 'Change how many items the checkout can serve at once.',
        unit: 'workers',
        target: {
          kind: 'work-capacity',
          nodeId: graph.simulation!.nodes.find(({ type }) => type === 'work')!.id,
        },
        input: {
          kind: 'choice',
          initial: 1,
          options: [
            { label: '1 worker', value: 1 },
            { label: '2 workers', value: 2 },
            { label: '3 workers', value: 3 },
          ],
        },
      },
    ],
  };
  for (const [index, marker] of markers.entries()) {
    const castId = uuid();
    const spriteId = uuid();
    project.cast.push({
      id: castId,
      name: marker.name,
      content: {
        kind: 'text',
        text: marker.name,
        style: {
          color: index === 0 ? '#18654d' : '#a2442a',
          fontWeight: 'bold',
          fontSizePx: 22,
          textAlign: 'center',
        },
      },
    });
    project.sprites.push({
      id: spriteId,
      castId,
      name: marker.name,
      transform: { xPx: 16 + 188 * index, yPx: 28, widthPx: 180, heightPx: 44, rotationRad: 0 },
      opacity: 1,
    });
    project.spans.push({
      id: uuid(),
      channelId,
      spriteId,
      firstFrame: marker.frame,
      endFrame: markers[index + 1]?.frame ?? frameCount,
    });
  }
  return withStudioProject(graph, project);
}

function fixtureGraph(fixture: StudioEnvelope, name: string, description: string) {
  const graph = structuredClone(fixture.graph);
  const studio = getStudioProject(graph)!;
  // Studio remaps the instance and its recipient. Give each copy its own script definitions too.
  const library = graph.diagram.settings.behaviors;
  if (library) {
    const ids = new Map(library.definitions.map(({ id }) => [id, uuid()]));
    library.definitions = copyStudioDefinitions(library.definitions, ids);
    for (const instance of [...studioBehaviorInstances(studio), ...library.bindings])
      instance.definitionId = ids.get(instance.definitionId) ?? instance.definitionId;
  }
  graph.diagram.settings.studio = studio;
  graph.diagram = {
    ...graph.diagram,
    ...base(),
    name,
    description,
  };
  return remapStudioGraph(graph, new Map(), { clone: true });
}

function redundancyGraph() {
  const graph = createStudioExploreExample('redundancy');
  const project = getStudioProject(graph)!;
  const [load, primary, reserve] = project.exploreControls!;
  const nodes = new Map(graph.nodes.map(({ externalId, id }) => [externalId, id]));
  const edges = new Map(graph.edges.map(({ externalId, id }) => [externalId, id]));
  return withStudioProject(graph, {
    ...project,
    explainSteps: [
      {
        id: uuid(),
        title: 'Follow the primary route',
        instruction:
          'Watch the latest route in the readout. Both routes start open, and the router sends new items along the primary path first. Try changing the offered load.',
        nodeIds: [
          nodes.get('arrivals')!,
          nodes.get('router')!,
          nodes.get('primary')!,
          nodes.get('delivered')!,
        ],
        edgeIds: [
          edges.get('arrivals-router')!,
          edges.get('primary-route')!,
          edges.get('primary-delivered')!,
        ],
        exploreControlIds: [load.id, primary.id],
        pauseForExperiment: false,
      },
      {
        id: uuid(),
        title: 'Switch to the reserve',
        instruction:
          'Turn off Primary route while Reserve route stays on. New items take the reserve path and deliveries continue.',
        nodeIds: [nodes.get('router')!, nodes.get('reserve')!, nodes.get('delivered')!],
        edgeIds: [edges.get('reserve-route')!, edges.get('reserve-delivered')!],
        exploreControlIds: [primary.id, reserve.id],
        pauseForExperiment: false,
      },
      {
        id: uuid(),
        title: 'Test a full outage',
        instruction:
          'Close both routes to see failed deliveries increase. Open either route to resume deliveries. Restart Explain to restore both routes and the original load.',
        nodeIds: [nodes.get('router')!, nodes.get('primary')!, nodes.get('reserve')!],
        edgeIds: [edges.get('primary-route')!, edges.get('reserve-route')!],
        exploreControlIds: [primary.id, reserve.id],
        pauseForExperiment: false,
      },
    ],
  });
}

const factories: Record<StudioTemplateKey, (name: string) => Graph> = {
  'studio-blank': blankStudioGraph,
  'studio-whiteboard': whiteboardGraph,
  'studio-queue': checkoutGraph,
  'studio-countdown': (name) =>
    fixtureGraph(
      countdown as StudioEnvelope,
      name,
      'A five-second Score counts 3, 2, 1, Go! at 30 frames per second. Edit the card’s keyframes or the number spans in Score.',
    ),
  'studio-quiz': (name) =>
    fixtureGraph(
      quiz as StudioEnvelope,
      name,
      'Answer 6 × 7 on Stage. The Result sprite receives each answer and keeps a sorted list of scores for up to ten attempts.',
    ),
  'studio-slider': createStudioSliderExample,
  'studio-fields': createStudioFieldExample,
  'studio-headline': createStudioHeadlineExample,
  'studio-proof': createStudioProofExample,
  'studio-print-desk': createStudioPrintDeskExample,
  'studio-postcards': createStudioPostcardsExample,
  'studio-night-mix': createStudioNightMixExample,
  'studio-keyboard': createStudioKeyboardExample,
  'studio-sunrise': createStudioSunriseExample,
  'studio-pinwheels': createStudioPinwheelsExample,
  'studio-launch-clock': createStudioLaunchClockExample,
  'studio-constellation': createStudioConstellationExample,
  'studio-pixel-arcade': createStudioPixelArcadeExample,
  'studio-vector-wings': createStudioVectorWingsExample,
  'studio-handoff': createStudioHandoffExample,
  'studio-moveable': createStudioMoveableExample,
  'studio-minimap': createStudioMinimapExample,
  'studio-matte': createStudioMatteExample,
  'studio-semaphore': createStudioSemaphoreExample,
  'studio-orbit-lights': createStudioOrbitLightsExample,
  'studio-light-trails': createStudioLightTrailsExample,
  'studio-redundancy': redundancyGraph,
  'studio-bouncing-ball': () => createStudioPhysicsExample('bounce'),
  'studio-mass-and-impulse': () => createStudioPhysicsExample('impulse'),
};

export function createStudioTemplateGraph(key: StudioTemplateKey, name: string): Graph {
  const graph = factories[key](name);
  graph.diagram.name = name;
  graph.diagram.metadata.studioTemplate = key;
  graph.diagram.description ??= graph.simulation?.description;
  return graph;
}
