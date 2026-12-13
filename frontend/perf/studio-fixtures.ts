import { blankGraph, newEdge, newNode, type Base } from '../src/model/types';
import { validateGraph } from '../src/model/validation';
import { emptyStudioProject, type StudioEnvelope } from '../src/studio/document';
import { studioScoreFrameTicks, studioScoreTicksPerSecond } from '../src/studio/score-tempo';

export const studioPerfProfiles = {
  reference: { title: 'Studio performance · Reference', nodes: 50, edges: 75, sprites: 25 },
  large: { title: 'Studio performance · Large', nodes: 500, edges: 750, sprites: 250 },
  stress: { title: 'Studio performance · Stress', nodes: 1000, edges: 1500, sprites: 500 },
} as const;

export type StudioPerfProfile = keyof typeof studioPerfProfiles;

export const studioPerfSeed = 42;
export const studioPerfDurationSeconds = 30;
export const studioPerfActor = 'Sprite 001';
export const studioPerfFirstChartTitle = 'Chart 001';

const authoredAt = '2026-12-01T00:00:00.000Z';

/** Reuse the same envelope and seed across runs. Fixed IDs and dates make its JSON reproducible. */
export function createStudioPerfProject(
  profile: StudioPerfProfile,
  { linkSpritesToChart = false }: { linkSpritesToChart?: boolean } = {},
): StudioEnvelope {
  const specification = studioPerfProfiles[profile];
  const profileIndex = Object.keys(studioPerfProfiles).indexOf(profile) + 1;
  const id = (collection: number, index = 0) =>
    `caff${profileIndex.toString(16).padStart(2, '0')}${collection.toString(16).padStart(2, '0')}-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
  const base = (collection: number, index?: number): Base => ({
    id: id(collection, index),
    version: 1,
    createdAt: authoredAt,
    updatedAt: authoredAt,
  });

  const graph = blankGraph(specification.title, 'flowchart');
  Object.assign(graph.diagram, base(0));
  const diagramId = graph.diagram.id;
  const chartColumns = Math.ceil(Math.sqrt(specification.nodes * 1.6));
  graph.nodes = Array.from({ length: specification.nodes }, (_, index) => {
    const row = Math.floor(index / chartColumns);
    const column = index % chartColumns;
    return newNode(diagramId, {
      ...base(1, index),
      title: `Chart ${String(index + 1).padStart(3, '0')}`,
      nodeType: 'process',
      x: (row % 2 === 0 ? column : chartColumns - column - 1) * 212,
      y: row * 96,
      width: 184,
      height: 68,
    });
  });
  // A continuous path connects the whole chart. The additional connections cross rows.
  const pathEdges = graph.nodes.length - 1;
  graph.edges = Array.from({ length: specification.edges }, (_, index) => {
    const source = index < pathEdges ? index : ((index - pathEdges) * 3) % graph.nodes.length;
    const offset = index < pathEdges ? 1 : chartColumns;
    const target = (source + offset) % graph.nodes.length;
    return newEdge(diagramId, graph.nodes[source].id, graph.nodes[target].id, base(2, index));
  });

  const project = emptyStudioProject();
  const stageWidth = 1200;
  const stageHeight = 720;
  const columns = Math.ceil(Math.sqrt(specification.sprites * (stageWidth / stageHeight)));
  const rows = Math.ceil(specification.sprites / columns);
  const cellWidth = stageWidth / columns;
  const cellHeight = stageHeight / rows;
  const frameCount =
    (studioPerfDurationSeconds * studioScoreTicksPerSecond) / studioScoreFrameTicks;
  const sceneId = id(3);
  const markerId = id(4);
  project.stageFrame = { widthPx: stageWidth, heightPx: stageHeight, background: '#f5f8f6' };
  project.scenes = [{ id: sceneId, name: 'Playback load', frameCount }];
  project.markers = [{ id: markerId, sceneId, frame: 0, name: 'Start' }];
  project.cast = [
    {
      id: id(5),
      name: 'Blue rectangle',
      content: { kind: 'shape', shape: 'rectangle', style: { fill: '#315f91' } },
    },
    {
      id: id(5, 1),
      name: 'Green ellipse',
      content: { kind: 'shape', shape: 'ellipse', style: { fill: '#2c755c' } },
    },
  ];
  project.tracks = [];

  for (let index = 0; index < specification.sprites; index++) {
    const channelId = id(6, index);
    const spriteId = id(7, index);
    const spanId = id(8, index);
    const name = `Sprite ${String(index + 1).padStart(3, '0')}`;
    const position = {
      xPx: ((index % columns) + 0.18) * cellWidth,
      yPx: (Math.floor(index / columns) + 0.18) * cellHeight,
    };
    project.channels.push({ id: channelId, sceneId, name });
    project.sprites.push({
      id: spriteId,
      castId: project.cast[index % project.cast.length].id,
      name,
      ...(linkSpritesToChart ? { nodeId: graph.nodes[index].id } : {}),
      transform: {
        ...position,
        widthPx: cellWidth * 0.58,
        heightPx: cellHeight * 0.54,
        rotationRad: 0,
      },
      opacity: 1,
    });
    project.spans.push({ id: spanId, channelId, spriteId, firstFrame: 0, endFrame: frameCount });
    project.tracks.push({
      id: id(9, index),
      spanId,
      property: 'position',
      keyframes: [
        { id: id(10, index * 3), frame: 0, value: position },
        {
          id: id(10, index * 3 + 1),
          frame: Math.floor(frameCount / 2),
          value: { ...position, yPx: position.yPx + cellHeight * 0.14 },
        },
        { id: id(10, index * 3 + 2), frame: frameCount - 1, value: position },
      ],
    });
  }
  project.explainSteps = [
    {
      id: id(11),
      title: 'Review the complete chart',
      instruction: 'Show the entire synthetic chart and animated Stage in the same project.',
      nodeIds: graph.nodes.map(({ id }) => id),
      edgeIds: graph.edges.map(({ id }) => id),
      pauseForExperiment: false,
      score: { markerId, mode: 'continue' },
    },
  ];
  graph.diagram.settings.studio = project;
  validateGraph(graph);
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
