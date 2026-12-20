import { afterEach, expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { withStudioProject } from '../src/studio/authoring';
import {
  emptyStudioProject,
  getStudioProject,
  studioStageFrameMaxPixels,
  type SpriteInstance,
  type StudioAssetV1,
  type StudioEnvelope,
} from '../src/studio/document';
import { createStudioExploreExample } from '../src/studio/explore-examples';
import type { StudioSpriteKeyframeProjection } from '../src/studio/keyframes';
import type { StudioMediaAssetV1 } from '../src/studio/media-definition';
import {
  renderStudioStageFrame,
  studioStageFrameSVG,
  type StudioStageFrameExportSource,
} from '../src/studio/stage-frame-export';
import {
  captureStudioStageChart,
  captureStudioStageTheme,
  stageFrameExportAt,
} from '../src/studio/stage-projection';
import fixture from './fixtures/studio/project.json?raw';

const image: StudioAssetV1 = {
  id: 'asset',
  formatVersion: 1,
  mime: 'image/png',
  encoding: 'base64',
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQDJ0JAAF6AQArmWdNAAAAAElFTkSuQmCC',
  byteLength: 69,
  widthPx: 1,
  heightPx: 1,
  sha256: '0'.repeat(64),
};

function sprite(id: string, castId: string, xPx: number, yPx = 0): SpriteInstance {
  return {
    id,
    castId,
    name: id,
    opacity: 1,
    transform: { xPx, yPx, widthPx: 30, heightPx: 20, rotationRad: 0 },
  };
}

function pose(
  id: string,
  changes: Partial<StudioSpriteKeyframeProjection>,
): StudioSpriteKeyframeProjection {
  return {
    spanId: 'span',
    spriteId: id,
    position: { xPx: 0, yPx: 0 },
    scale: 1,
    rotationRad: 0,
    opacity: 1,
    drivers: {},
    ...changes,
  };
}

function source(): StudioStageFrameExportSource {
  return {
    frame: { widthPx: 180, heightPx: 100, background: 'transparent' },
    chart: { diagramName: 'Stage export', nodeTitles: new Map() },
    theme: captureStudioStageTheme(),
    project: emptyStudioProject(),
  };
}

function parse(source: StudioStageFrameExportSource) {
  const svg = new DOMParser().parseFromString(studioStageFrameSVG(source), 'image/svg+xml');
  expect(svg.querySelector('parsererror')).toBeNull();
  return svg;
}

async function downloadSVG(input: StudioStageFrameExportSource) {
  const blob = await renderStudioStageFrame('svg', input);
  const reader = new FileReader();
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('freezes the saved Score frame and its theme before rendering', () => {
  const { graph } = JSON.parse(fixture) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const { id: sceneId, frameCount } = project.scenes[0];
  const selection = { kind: 'saved' as const, position: { sceneId, frame: 30 } };
  expect(() => stageFrameExportAt(graph, selection)).toThrow('Create a Stage frame');

  project.stageFrame = { widthPx: 550, heightPx: 240, background: '#123456' };
  graph.diagram.settings.studio = project;
  expect(() => stageFrameExportAt(graph, { kind: 'saved' })).toThrow(
    'Choose a frame within an existing Studio scene',
  );
  expect(() =>
    stageFrameExportAt(graph, { ...selection, position: { sceneId, frame: frameCount } }),
  ).toThrow('Choose a frame within an existing Studio scene');

  const style = document.documentElement.style;
  const oldColor = style.getPropertyValue('--surface');
  try {
    style.setProperty('--surface', '#003399');
    const frozen = stageFrameExportAt(graph, selection);
    expect(frozen.project.sprites.map(({ name }) => name)).toEqual(['Intake detail']);
    style.setProperty('--surface', '#558800');
    graph.nodes[0].title = 'New arrival';

    const svg = studioStageFrameSVG(frozen);
    expect(svg).toContain('fill="#003399"');
    expect(svg).toContain('>Intake</tspan>');
    expect(svg).not.toContain('>New arrival</tspan>');
  } finally {
    style.setProperty('--surface', oldColor);
  }
});

it('freezes the pose before a saved cut, restores it on reverse seek and bypasses disabled transitions', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const { graph } = JSON.parse(fixture) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const sceneId = project.scenes[0].id;
  project.stageFrame = { widthPx: 550, heightPx: 240, background: '#123456' };
  project.transitionPoints = [
    { id: crypto.randomUUID(), sceneId, frame: 30, kind: 'dissolve', durationFrames: 4 },
  ];
  graph.diagram.settings.studio = project;
  const at = (frame: number) =>
    stageFrameExportAt(graph, { kind: 'saved', position: { sceneId, frame } });

  const start = at(30);
  expect(start.transition?.sample.from).toEqual({ sceneId, frame: 29 });
  expect(parse(start).querySelector('#incoming')).toBeNull();
  const middle = parse(at(32));
  expect(middle.querySelector('#outgoing > g')?.getAttribute('transform')).toContain(
    'translate(180 160)',
  );
  expect(middle.querySelector('#incoming > g')?.getAttribute('transform')).toContain(
    'translate(440 160)',
  );
  const end = studioStageFrameSVG(at(34));
  expect(end).not.toContain('outgoing');
  expect(end).not.toContain('translate(180 160)');
  expect(studioStageFrameSVG(at(30))).toBe(studioStageFrameSVG(start));
  project.disabledScoreEffects = ['transition'];
  expect(studioStageFrameSVG(at(32))).toBe(end);
});

it('exports an authored Stage without Score at its saved pose and rejects an invented position', () => {
  const project = emptyStudioProject();
  const castId = crypto.randomUUID();
  project.stageFrame = { widthPx: 300, heightPx: 200, background: '#123456' };
  project.cast = [
    {
      id: castId,
      name: 'Shape',
      content: { kind: 'shape', shape: 'rectangle', style: { fill: '#f48a12' } },
    },
  ];
  project.sprites = [sprite(crypto.randomUUID(), castId, 25, 30)];
  const graph = withStudioProject(blankGraph('No Score scenes'), project);

  const frozen = stageFrameExportAt(graph, { kind: 'saved' });
  expect(frozen.animation).toBeUndefined();
  expect(frozen.project.sprites).toEqual(project.sprites);
  const svg = parse(frozen);
  expect(svg.documentElement.getAttribute('viewBox')).toBe('0 0 300 200');
  expect(svg.querySelector('rect[fill="#123456"]')).not.toBeNull();
  const artwork = svg.querySelector('rect[fill="#f48a12"]');
  expect(artwork?.closest('g[transform]')?.getAttribute('transform')).toBe(
    'translate(40 40) rotate(0) scale(1) translate(-15 -10)',
  );

  expect(() =>
    stageFrameExportAt(graph, {
      kind: 'saved',
      position: { sceneId: crypto.randomUUID(), frame: 0 },
    }),
  ).toThrow('Choose a frame within an existing Studio scene');
});

it('exports unscheduled artwork from an Explore-only run without an authored Score scene', () => {
  const graph = createStudioExploreExample('queue');
  const project = getStudioProject(graph)!;
  const model = graph.simulation!;
  const options = { seed: 42, durationSeconds: 2, runId: 'explore-only' };
  project.stageFrame = { widthPx: 300, heightPx: 200, background: 'transparent' };
  project.cast = [{ id: 'label', name: 'Label', content: { kind: 'text', text: 'Queue' } }];
  project.sprites = [sprite('label', 'label', 10)];
  project.sprites[0].transform.widthPx = 140;
  const state = new StudioWorkerRun({ project, model, options }).state();
  expect(project.scenes).toEqual([]);
  expect(state.score.position.sceneId).toBeTruthy();
  const frozen = stageFrameExportAt(graph, {
    kind: 'run',
    run: {
      id: options.runId,
      diagramId: graph.diagram.id,
      diagramVersion: graph.diagram.version,
      snapshotId: 1,
      resetRevision: 0,
      project,
      stageChart: captureStudioStageChart(graph, project),
      model,
      options,
      opening: {},
      state,
    },
  });
  expect(frozen.animation).toBeUndefined();
  expect(studioStageFrameSVG(frozen)).toContain('>Queue</tspan>');
});

it('embeds saved text runs as escaped, inert SVG text, including the editable original', () => {
  const input = source();
  const text = 'AB<hi>&C\nD😀';
  input.project.cast = [
    {
      id: 'label',
      name: 'Label',
      content: {
        kind: 'text',
        editable: true,
        text,
        style: { color: '#bb2200', fontSizePx: 12, textAlign: 'left' },
        runs: [
          { start: 2, end: 7, fontWeight: 'bold', fontSizePx: 20, color: '#007552' },
          { start: 7, end: text.length, fontStyle: 'italic', link: 'Internal name' },
        ],
      },
    },
  ];
  const label = sprite('placed', 'label', 0);
  label.transform.widthPx = 180;
  label.transform.heightPx = 90;
  input.project.sprites = [label];
  const doc = parse(input);
  const parent = doc.querySelector('text')!;
  expect(parent.getAttribute('fill')).toBe('#bb2200');
  expect(parent.getAttribute('xml:space')).toBe('preserve');
  expect(parent.getAttribute('text-anchor')).toBe('start');
  expect([...parent.children].map((element) => element.textContent)).toEqual(text.split('\n'));
  expect(parent.querySelector('hi')).toBeNull();
  expect(parent.querySelectorAll('tspan[text-decoration="underline"]')).toHaveLength(2);
  expect(parent.outerHTML).not.toContain('Internal name');
  expect(parent.querySelector('a, [href]')).toBeNull();
  expect(
    parent.querySelector('tspan[font-size="20"][font-weight="bold"][fill="#007552"]')?.textContent,
  ).toBe('<hi>&');
  expect(
    [...parent.querySelectorAll('tspan[font-style="italic"]')].map(
      (element) => element.textContent,
    ),
  ).toEqual(['C', 'D😀']);
  const heights = [...parent.children].map((element) => Number(element.getAttribute('y')));
  expect(heights[1] - heights[0]).toBe(24);
});

it('keeps styled words together across runs and wraps long tokens without splitting Unicode', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const input = source();
  const text = 'AA BCD 😀😀😀😀😀😀';
  input.project.cast = [
    {
      id: 'label',
      name: 'Label',
      content: {
        kind: 'text',
        text,
        style: { fontSizePx: 10 },
        runs: [
          { start: 4, end: 6, fontWeight: 'bold' },
          { start: 7, end: text.length, color: '#116677' },
        ],
      },
    },
  ];
  const label = sprite('placed', 'label', 0);
  label.transform.widthPx = 42;
  label.transform.heightPx = 100;
  input.project.sprites = [label];
  const doc = parse(input);
  expect([...doc.querySelectorAll('text > tspan')].map((element) => element.textContent)).toEqual([
    'AA ',
    'BCD ',
    '😀😀😀😀',
    '😀😀',
  ]);
  expect(doc.querySelector('tspan[font-weight="bold"]')?.textContent).toBe('CD');
});

it('exports vector text, transforms and local shared images inside the authored transparent frame', () => {
  const input = source();
  const text = sprite('shown text', 'text', 20);
  text.transform.widthPx = 125;
  input.project.cast = [
    { id: 'text', name: 'Text', content: { kind: 'text', text: 'Q & <test>' } },
    { id: 'offstage', name: 'Text', content: { kind: 'text', text: 'kept off stage' } },
    { id: 'shape', name: 'Shape', content: { kind: 'shape', shape: 'ellipse' } },
    { id: 'image', name: 'Image', content: { kind: 'asset', assetId: image.id } },
  ];
  input.project.assets = [image];
  input.project.sprites = [
    text,
    sprite('oval', 'shape', 100),
    sprite('tinted', 'image', 110),
    sprite('copy', 'image', 165),
    sprite('off-frame', 'offstage', 1000),
  ];
  input.animation = new Map([
    [
      'shown text',
      pose('shown text', {
        position: { xPx: 20, yPx: 10 },
        rotationRad: Math.PI / 2,
        scale: 0.5,
        drivers: { position: 'text-position', rotation: 'text-rotation', scale: 'text-scale' },
      }),
    ],
    [
      'oval',
      pose('oval', {
        position: { xPx: 100, yPx: 20 },
        opacity: 0.7,
        drivers: { position: 'oval-position', opacity: 'oval-opacity' },
      }),
    ],
    [
      'tinted',
      pose('tinted', {
        position: { xPx: 110, yPx: 10 },
        color: '#335577',
        drivers: { position: 'image-position', color: 'image-color' },
      }),
    ],
  ]);
  input.opacityOverrides = ['shown text', 'oval'].map((spriteId) => ({
    spriteId,
    spanId: 'span',
    instanceId: 'effect',
    percent: 35,
  }));
  input.colorOverrides = [
    { spriteId: 'tinted', spanId: 'span', instanceId: 'effect', color: '#112233' },
  ];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

  const svg = parse(input);
  expect(svg.documentElement.getAttribute('viewBox')).toBe('0 0 180 100');
  const clip = svg.querySelector('clipPath#frame rect')!;
  expect(clip.getAttribute('width')).toBe('180');
  expect(clip.getAttribute('height')).toBe('100');
  const content = svg.querySelector('g[clip-path="url(#frame)"]')!;
  expect(content.querySelector(':scope > rect')).toBeNull();
  expect(content.querySelector('text')?.textContent).toBe('Q & <test>');
  expect(content.textContent).not.toContain('kept off stage');
  expect(content.firstElementChild?.getAttribute('transform')).toBe(
    'translate(82.5 20) rotate(90) scale(0.5) translate(-62.5 -10)',
  );
  expect(content.firstElementChild?.getAttribute('opacity')).toBe('0.35');
  expect(content.children[1].getAttribute('opacity')).toBe('0.7');
  expect(content.querySelector('ellipse')).not.toBeNull();
  expect(svg.querySelectorAll('image')).toHaveLength(1);
  expect(svg.querySelector('image')?.getAttribute('href')).toBe(
    `data:image/png;base64,${image.data}`,
  );
  expect(content.querySelectorAll('use[href="#asset-0"]')).toHaveLength(2);
  expect(svg.querySelector('filter feFlood')?.getAttribute('flood-color')).toBe('#335577');
});

it('projects untimed Behavior effects and rejects effects carried over from a different span', () => {
  const input = source();
  input.project.cast = [
    {
      id: 'shape',
      name: 'Shape',
      content: { kind: 'shape', shape: 'rectangle', style: { fill: '#ddeeff' } },
    },
  ];
  input.project.sprites = [
    { ...sprite('untimed', 'shape', 0), opacity: 0.7 },
    { ...sprite('scheduled', 'shape', 50), opacity: 0.7 },
  ];
  input.animation = new Map([
    [
      'scheduled',
      pose('scheduled', { spanId: 'current', position: { xPx: 50, yPx: 0 }, opacity: 0.7 }),
    ],
  ]);
  const effects = [
    { spriteId: 'untimed', spanId: '', instanceId: 'effect' },
    { spriteId: 'scheduled', spanId: 'previous', instanceId: 'effect' },
  ];
  input.opacityOverrides = effects.map((effect) => ({ ...effect, percent: 25 }));
  input.colorOverrides = effects.map((effect) => ({ ...effect, color: '#aabbcc' }));

  const [untimed, scheduled] = Array.from(parse(input).querySelectorAll('g[opacity]'));
  expect(untimed.getAttribute('opacity')).toBe('0.25');
  expect(untimed.querySelector('rect')?.getAttribute('fill')).toBe('#aabbcc');
  expect(scheduled.getAttribute('opacity')).toBe('0.7');
  expect(scheduled.querySelector('rect')?.getAttribute('fill')).toBe('#ddeeff');
});

it('retains authored text color and reuses Stage contrast for automatic ink in frame exports', () => {
  const input = source();
  const nodeId = 'chart-node';
  input.chart = { ...input.chart, nodeTitles: new Map([[nodeId, 'Linked chart']]) };
  input.project.cast = [
    { id: 'plain', name: 'Plain', content: { kind: 'text', text: 'Light fill' } },
    { id: 'node', name: 'Chart', content: { kind: 'chartNode' } },
    {
      id: 'styled',
      name: 'Styled',
      content: { kind: 'text', text: 'Author color', style: { color: '#23664d' } },
    },
  ];
  input.project.sprites = [
    sprite('light', 'plain', 0),
    { ...sprite('dark', 'node', 40), nodeId },
    sprite('authored', 'styled', 80),
  ];
  input.animation = new Map(
    input.project.sprites.map(({ id, transform }) => [
      id,
      pose(id, {
        position: { xPx: transform.xPx, yPx: transform.yPx },
        color: id === 'dark' ? '#182437' : '#bbdacb',
        drivers: { color: 'fill' },
      }),
    ]),
  );
  const text = [...parse(input).querySelectorAll('text')];
  expect(text.map((element) => element.getAttribute('fill'))).toEqual([
    '#000000',
    '#ffffff',
    '#23664d',
  ]);
});

it('uses the captured body pose over Score motion while keeping the frame background', () => {
  const input = source();
  input.frame.background = '#203040';
  input.project.cast = [
    { id: 'shape', name: 'Shape', content: { kind: 'shape', shape: 'rectangle' } },
  ];
  input.project.sprites = [{ ...sprite('linked', 'shape', 0), bodyId: 'body' }];
  input.project.physics = { id: 'physics', pixelsPerMetre: 10, gravityMps2: 9.81 };
  input.project.bodies = [
    {
      id: 'body',
      type: 'static',
      collider: { id: 'collider', kind: 'rectangle', widthM: 3, heightM: 2 },
      pose: { xM: 1.5, yM: -1, rotationRad: 0 },
      restitution: 0,
      friction: 0.4,
    },
  ];
  input.physics = {
    tick: 20,
    bodies: [
      {
        id: 'body',
        pose: { xM: 4, yM: -2, rotationRad: Math.PI / 2 },
        velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
      },
    ],
  };
  input.animation = new Map([
    ['linked', pose('linked', { position: { xPx: 500, yPx: 500 }, scale: 3, rotationRad: 1 })],
  ]);

  const svg = parse(input);
  const content = svg.querySelector('g[clip-path="url(#frame)"]')!;
  expect(content.firstElementChild?.getAttribute('fill')).toBe('#203040');
  expect(content.lastElementChild?.getAttribute('transform')).toBe(
    'translate(40 20) rotate(-90) scale(1) translate(-15 -10)',
  );

  input.physics = { tick: 50, bodies: [] };
  expect(parse(input).querySelector('g[opacity]')).toBeNull();
  input.physics = undefined;
  expect(parse(input).querySelector('g[opacity]')?.getAttribute('transform')).toBe(
    'translate(15 10) rotate(0) scale(1) translate(-15 -10)',
  );
});

it('exports faded overlapping sprites as one artwork group over the unmodified background', () => {
  const input = source();
  input.frame.background = '#203040';
  input.project.cast = [
    { id: 'shape', name: 'Shape', content: { kind: 'shape', shape: 'rectangle' } },
  ];
  input.project.sprites = [
    { ...sprite('back', 'shape', 0), opacity: 0.6 },
    sprite('front', 'shape', 12),
  ];
  for (const transitionOpacity of [0.5, 0]) {
    const svg = parse({ ...input, transitionOpacity });
    const clipped = svg.querySelector('g[clip-path="url(#frame)"]')!;
    const [background, artwork] = clipped.children;
    expect(background.tagName).toBe('rect');
    expect(background.getAttribute('fill')).toBe('#203040');
    expect(background.getAttribute('opacity')).toBeNull();
    expect(artwork.tagName).toBe('g');
    expect(artwork.getAttribute('opacity')).toBe(String(transitionOpacity));
    expect([...artwork.children].map((sprite) => sprite.getAttribute('opacity'))).toEqual([
      '0.6',
      '1',
    ]);
  }
  expect(studioStageFrameSVG({ ...input, transitionOpacity: 1 })).toBe(studioStageFrameSVG(input));
});

const transition = { id: 'change', frame: 2, sceneId: 'film', durationFrames: 4 };

it('clips a partial push in fixed Stage space and shares image definitions between two vector poses', async () => {
  const input = source();
  const outgoing = source();
  input.frame.background = '#203040';
  for (const [i, pose] of [input, outgoing].entries()) {
    pose.project.assets = [image];
    pose.project.cast = [
      { id: 'image', name: 'Image', content: { kind: 'asset', assetId: image.id } },
      {
        id: 'emblem',
        name: 'Triangle',
        content: {
          kind: 'vector',
          intrinsicSize: { widthPx: 30, heightPx: 20 },
          paths: [
            {
              closed: true,
              vertices: [
                { x: 0, y: 0 },
                { x: 15, y: 20 },
                { x: 30, y: 0 },
              ],
            },
          ],
          stroke: '#112233',
          strokeWidthPx: 1,
          fill: {
            kind: 'linear',
            start: i ? '#ff0000' : '#0000ff',
            end: '#ffffff',
            angle: 90,
            cycles: 1,
            spread: 50,
            offsetX: 0,
            offsetY: 0,
          },
        },
      },
    ];
    pose.project.sprites = [sprite('flag', 'emblem', 60, 35), sprite('stamp', 'image', 110, 30)];
  }
  input.transition = {
    outgoing,
    sample: {
      point: {
        ...transition,
        kind: 'push',
        direction: 'left',
        area: { x: 25, y: 20, width: 50, height: 60 },
      },
      progress: 0.5,
    },
  };
  const svg = parse(input);
  expect(await downloadSVG(input)).toBe(studioStageFrameSVG(input));
  const ids = [...svg.querySelectorAll('[id]')].map((e) => e.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(svg.querySelectorAll('rect[fill="#203040"]')).toHaveLength(1);
  expect(svg.querySelectorAll('image')).toHaveLength(1);
  expect(svg.querySelectorAll('use[href="#asset-0"]')).toHaveLength(2);
  expect(svg.querySelector('#incoming use[href="#vector-0"]')).not.toBeNull();
  expect(svg.querySelector('#outgoing use[href="#vector-1"]')).not.toBeNull();
  expect(svg.querySelector('#vector-0-paint stop')?.getAttribute('stop-color')).toBe('#0000ff');
  expect(svg.querySelector('#vector-1-paint stop')?.getAttribute('stop-color')).toBe('#ff0000');
  const uses = [...svg.querySelectorAll('g[clip-path] > use')];
  expect(uses.map((node) => [node.getAttribute('href'), node.getAttribute('transform')])).toEqual([
    ['#incoming', null],
    ['#outgoing', 'translate(-45 0)'],
    ['#incoming', 'translate(45 0)'],
  ]);
  expect(svg.querySelector('#transition-0 path')?.getAttribute('clip-rule')).toBe('evenodd');
  expect(svg.querySelector('#transition-0 path')?.getAttribute('d')).toContain('M45 20h90v60');
  expect(uses[1].parentElement?.getAttribute('clip-path')).toBe('url(#transition-1)');
  expect(svg.querySelector('#transition-1 path')?.getAttribute('d')).toContain('M45 20h45v60');
});

it('weights both transparent foregrounds independently and leaves a missing source clear', async () => {
  const input = source();
  const outgoing = source();
  input.transition = {
    outgoing,
    sample: { point: { ...transition, kind: 'dissolve' }, progress: 0.25 },
  };
  const svg = parse(input);
  const layers = svg.querySelectorAll('g[style="isolation:isolate"] > g');
  expect([...layers].map((e) => e.getAttribute('opacity'))).toEqual(['0.75', '0.25']);
  expect(layers[1].getAttribute('style')).toBe('mix-blend-mode:plus-lighter');
  expect(svg.querySelector('g[clip-path="url(#frame)"] > rect')).toBeNull();
  delete input.transition.outgoing;
  expect(parse(input).querySelector('use[href="#outgoing"]')).toBeNull();
  expect(await downloadSVG(input)).toBe(studioStageFrameSVG(input));
});

it('keeps styled artwork and animated fill while exporting buttons as inert vector shapes', () => {
  const input = source();
  input.project.cast = [
    {
      id: 'shape',
      name: 'Styled ellipse',
      content: {
        kind: 'shape',
        shape: 'ellipse',
        style: { fill: '#125634', stroke: '#ca3020', strokeWidthPx: 4 },
      },
    },
    {
      id: 'text',
      name: 'Styled text',
      content: {
        kind: 'text',
        text: 'Ready',
        style: {
          color: '#334499',
          background: 'transparent',
          fontSizePx: 18,
          fontWeight: 'bold',
          fontStyle: 'italic',
          textAlign: 'right',
        },
      },
    },
    {
      id: 'button',
      name: 'Continue',
      content: {
        kind: 'button',
        text: 'Go <now>',
        action: { kind: 'goto', markerId: 'target-marker' },
      },
    },
  ];
  const styledText = sprite('label', 'text', 70);
  styledText.transform.widthPx = 56;
  const button = sprite('action', 'button', 125);
  button.transform.widthPx = 54;
  const pastCorner = sprite('rotated away from the top-right corner', 'shape', 165, -6.5);
  pastCorner.transform.widthPx = 40;
  pastCorner.transform.heightPx = 3;
  pastCorner.transform.rotationRad = Math.PI / 4;
  input.project.sprites = [
    sprite('still', 'shape', 0),
    sprite('animated', 'shape', 35),
    styledText,
    button,
    pastCorner,
  ];
  input.animation = new Map([
    ['animated', pose('animated', { position: { xPx: 35, yPx: 0 }, color: '#223355' })],
  ]);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

  const svg = parse(input);
  expect(svg.querySelectorAll('ellipse')).toHaveLength(2);
  const [still, animated] = svg.querySelectorAll('ellipse');
  expect(still.getAttribute('fill')).toBe('#125634');
  expect(animated.getAttribute('fill')).toBe('#223355');
  expect(animated.getAttribute('stroke')).toBe('#ca3020');
  expect(animated.getAttribute('stroke-width')).toBe('4');
  expect(animated.getAttribute('rx')).toBe('13');
  const [caption, control] = svg.querySelectorAll('text');
  expect(caption.getAttribute('fill')).toBe('#334499');
  expect(caption.previousElementSibling?.getAttribute('fill')).toBe('transparent');
  expect(caption.previousElementSibling?.getAttribute('stroke')).toBe('transparent');
  expect(caption.getAttribute('font-size')).toBe('18');
  expect(caption.getAttribute('font-weight')).toBe('700');
  expect(caption.getAttribute('font-style')).toBe('italic');
  expect(caption.getAttribute('text-anchor')).toBe('end');
  expect(caption.getAttribute('x')).toBe('47');
  expect(control.textContent).toBe('Go <now>');
  expect(control.getAttribute('font-weight')).toBe('600');
  expect(control.previousElementSibling?.tagName).toBe('rect');
  expect(svg.querySelector('button, a, script, foreignObject, [onclick]')).toBeNull();
  expect(svg.documentElement.outerHTML).not.toContain('target-marker');
});

it('rejects invalid authored frames and checks authority before returning an export', async () => {
  const input = source();
  const controller = new AbortController();
  const guard = { signal: controller.signal, assertCurrent: vi.fn(), check: vi.fn() };
  const blob = await renderStudioStageFrame('svg', input, guard);
  expect(blob.type).toBe('image/svg+xml;charset=utf-8');
  expect(guard.check).toHaveBeenCalledOnce();
  controller.abort();
  await expect(renderStudioStageFrame('svg', input, guard)).rejects.toHaveProperty(
    'name',
    'AbortError',
  );
  expect(() =>
    studioStageFrameSVG({
      ...input,
      frame: { ...input.frame, widthPx: studioStageFrameMaxPixels + 1 },
    }),
  ).toThrow('Invalid Stage frame dimensions.');
  expect(() =>
    studioStageFrameSVG({
      ...input,
      frame: { ...input.frame, background: 'url(https://example.test/background.png)' },
    }),
  ).toThrow('Invalid Stage frame background.');
});

const videoAsset: StudioMediaAssetV1 = {
  id: 'movie',
  formatVersion: 1,
  mime: 'video/webm',
  kind: 'video',
  encoding: 'base64',
  data: 'AA==',
  byteLength: 1,
  widthPx: 40,
  heightPx: 30,
  durationMs: 2000,
  sha256: '1'.repeat(64),
};
const decodedFrame = `data:image/png;base64,${image.data}`;

function frameWithVideo() {
  const input = source();
  input.project.cast = [
    { id: 'video', name: 'Film', content: { kind: 'media', assetId: videoAsset.id } },
  ];
  input.project.mediaAssets = [videoAsset];
  input.project.sprites = [sprite('front', 'video', 20), sprite('outside', 'video', 200)];
  input.media = new Map([
    [
      'front',
      {
        id: 'span',
        name: 'Film',
        asset: videoAsset,
        timeSeconds: 0.6,
        playing: true,
        playbackRate: 1,
        volume: 1,
        seekKey: 'captured',
      },
    ],
  ]);
  return input;
}

function localVideoDecoder() {
  const allocate = vi.fn(() => 'blob:http://localhost/studio-video-snapshot');
  const revoke = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = allocate;
      static revokeObjectURL = revoke;
    },
  );
  const create = document.createElement.bind(document);
  const video = create('video');
  const createVideo = vi.fn(() => video);
  vi.spyOn(document, 'createElement').mockImplementation((tag, options) =>
    tag === 'video' ? createVideo() : create(tag, options),
  );
  vi.spyOn(video, 'duration', 'get').mockReturnValue(2);
  vi.spyOn(video, 'videoWidth', 'get').mockReturnValue(40);
  vi.spyOn(video, 'videoHeight', 'get').mockReturnValue(30);
  vi.spyOn(video, 'readyState', 'get').mockReturnValue(2);
  const pause = vi.spyOn(video, 'pause').mockImplementation(() => {});
  const load = vi.spyOn(video, 'load').mockImplementation(() => {});
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage,
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(decodedFrame);
  return { video, createVideo, allocate, revoke, pause, load, drawImage };
}

it('embeds a decoded Stage video PNG at the sprite pose under tint and grouped fade', () => {
  const input = frameWithVideo();
  input.project.sprites[0].color = '#993355';
  input.transitionOpacity = 0.5;
  input.animation = new Map([
    [
      'front',
      pose('front', {
        position: { xPx: 10, yPx: 12 },
        rotationRad: Math.PI / 2,
        color: '#335577',
        opacity: 0.6,
      }),
    ],
  ]);
  expect(() => studioStageFrameSVG(input)).toThrow('A visible Stage video has no decoded frame.');
  expect(() =>
    studioStageFrameSVG(input, new Map([['front', 'https://example.test/remote.png']])),
  ).toThrow('A visible Stage video has no decoded frame.');
  const text = studioStageFrameSVG(input, new Map([['front', decodedFrame]]));
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml');
  const artwork = svg.querySelector('g[clip-path] > g[opacity="0.5"] > g[opacity="0.6"]');
  expect(artwork?.getAttribute('transform')).toBe(
    'translate(25 22) rotate(90) scale(1) translate(-15 -10)',
  );
  expect(artwork?.querySelector('use')?.getAttribute('filter')).toBe('url(#tint-0)');
  expect(svg.querySelector('feFlood')?.getAttribute('flood-color')).toBe('#335577');
  expect(svg.querySelector('image')?.getAttribute('href')).toBe(decodedFrame);
  expect(svg.querySelectorAll('use')).toHaveLength(1);
  expect(
    studioStageFrameSVG({ ...input, animation: undefined }, new Map([['front', decodedFrame]])),
  ).toContain('flood-color="#993355"');
  expect(parse({ ...input, transitionOpacity: 0 }).querySelector('image')).toBeNull();
});

it('seeks and rasterizes deduplicated detached local video at the captured time', async () => {
  const decoder = localVideoDecoder();
  const input = frameWithVideo();
  input.project.sprites.push(sprite('copy', 'video', 50));
  input.media = new Map([...input.media!, ['copy', input.media!.get('front')!]]);
  const blob = renderStudioStageFrame('svg', input);
  expect(decoder.video.isConnected).toBe(false);
  expect(decoder.video.src).toBe('blob:http://localhost/studio-video-snapshot');
  decoder.video.dispatchEvent(new Event('loadedmetadata'));
  expect(decoder.video.currentTime).toBe(0.6);
  expect((await blob).type).toBe('image/svg+xml;charset=utf-8');
  expect(decoder.createVideo).toHaveBeenCalledOnce();
  expect(decoder.drawImage).toHaveBeenCalledExactlyOnceWith(decoder.video, 0, 0);
  expect(decoder.pause).toHaveBeenCalledOnce();
  expect(decoder.load).toHaveBeenCalledOnce();
  expect(decoder.video).not.toHaveAttribute('src');
  expect(decoder.revoke).toHaveBeenCalledExactlyOnceWith(
    'blob:http://localhost/studio-video-snapshot',
  );
});

it('samples both times of the same video sprite once each for a wipe and uses distinct stills', async () => {
  const input = frameWithVideo();
  const outgoing = frameWithVideo();
  outgoing.media = new Map([['front', { ...outgoing.media!.get('front')!, timeSeconds: 0.2 }]]);
  input.transition = {
    outgoing,
    sample: { point: { ...transition, kind: 'wipe' }, progress: 0.5 },
  };
  const still = new Map([['front', decodedFrame]]);
  const previous = 'data:image/png;base64,AAAA';
  expect(() => studioStageFrameSVG(input, still)).toThrow('no decoded frame');
  const expected = studioStageFrameSVG(input, still, new Map([['front', previous]]));
  const decoder = localVideoDecoder();
  vi.mocked(HTMLCanvasElement.prototype.toDataURL)
    .mockReturnValueOnce(decodedFrame)
    .mockReturnValueOnce(previous);
  const pending = downloadSVG(input);
  decoder.video.dispatchEvent(new Event('loadedmetadata'));
  expect(decoder.video.currentTime).toBe(0.6);
  await vi.waitFor(() => expect(decoder.createVideo).toHaveBeenCalledTimes(2));
  decoder.video.dispatchEvent(new Event('loadedmetadata'));
  expect(decoder.video.currentTime).toBe(0.2);
  expect(await pending).toBe(expected);
  expect(decoder.drawImage).toHaveBeenCalledTimes(2);
  expect(decoder.revoke).toHaveBeenCalledTimes(2);
  const svg = new DOMParser().parseFromString(expected, 'image/svg+xml');
  expect(svg.querySelector('#outgoing use')?.getAttribute('href')).toBe('#asset-1');
  expect(svg.querySelector('#asset-1')?.getAttribute('href')).toBe(previous);
  expect(svg.querySelector('#incoming use')?.getAttribute('href')).toBe('#asset-0');
  expect(svg.querySelector('#asset-0')?.getAttribute('href')).toBe(decodedFrame);
});

it('reuses one decoded still across two poses when both sample the same video time', async () => {
  const decoder = localVideoDecoder();
  const input = frameWithVideo();
  input.transition = {
    outgoing: frameWithVideo(),
    sample: { point: { ...transition, kind: 'push' }, progress: 0.5 },
  };
  const pending = downloadSVG(input);
  decoder.video.dispatchEvent(new Event('loadedmetadata'));
  const svg = new DOMParser().parseFromString(await pending, 'image/svg+xml');
  expect(decoder.createVideo).toHaveBeenCalledOnce();
  expect(svg.querySelectorAll('image')).toHaveLength(1);
  expect(svg.querySelectorAll('use[href="#asset-0"]')).toHaveLength(2);
});

it.each(['wipe', 'push', 'dissolve'] as const)(
  'skips the hidden video at the endpoints of a full %s',
  async (kind) => {
    const decoder = localVideoDecoder();
    const input = frameWithVideo();
    const outgoing = source();
    input.transition = { outgoing, sample: { point: { ...transition, kind }, progress: 0 } };
    expect(await downloadSVG(input)).toBe(studioStageFrameSVG(input));
    const end = source();
    end.transition = { outgoing: input, sample: { point: { ...transition, kind }, progress: 1 } };
    expect(await downloadSVG(end)).toBe(studioStageFrameSVG(end));
    expect(decoder.createVideo).not.toHaveBeenCalled();
  },
);

it.each(['timeout', 'abort'] as const)('cleans up stalled video decoding on %s', async (reason) => {
  vi.useFakeTimers();
  const decoder = localVideoDecoder();
  const controller = new AbortController();
  const guard = { signal: controller.signal, assertCurrent: vi.fn(), check: vi.fn() };
  const pending = renderStudioStageFrame('svg', frameWithVideo(), guard);
  const result =
    reason === 'timeout'
      ? expect(pending).rejects.toThrow('Timed out while decoding the Stage video.')
      : expect(pending).rejects.toHaveProperty('name', 'AbortError');
  if (reason === 'timeout') await vi.advanceTimersByTimeAsync(10_000);
  else controller.abort();
  await result;
  expect(decoder.drawImage).not.toHaveBeenCalled();
  expect(decoder.pause).toHaveBeenCalledOnce();
  expect(decoder.video).not.toHaveAttribute('src');
  expect(decoder.revoke).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('omits absent bodies from a live frame and restores their artwork with the live pose', () => {
  const input = source();
  input.project.cast = [
    { id: 'moving-art', name: 'Body art', content: { kind: 'shape', shape: 'ellipse' } },
    {
      id: 'stationary-art',
      name: 'Independent art',
      content: { kind: 'shape', shape: 'rectangle' },
    },
  ];
  input.project.sprites = [
    { ...sprite('body', 'moving-art', 20), bodyId: 'live-body' },
    sprite('independent', 'stationary-art', 90),
  ];
  input.project.physics = { id: 'world', pixelsPerMetre: 100, gravityMps2: 0 };
  const pose = { xM: 0.35, yM: -0.1, rotationRad: 0 };
  const velocity = { xMps: 0, yMps: 0, angularRadps: 0 };
  input.project.bodies = [
    {
      id: 'live-body',
      type: 'dynamic',
      pose,
      velocity,
      restitution: 0.3,
      friction: 0.3,
      massKg: 1,
      linearDamping: 0,
      angularDamping: 0,
      collider: { id: 'collider', kind: 'circle', radiusM: 0.1 },
    },
  ];
  expect(parse(input).querySelector('ellipse')).not.toBeNull();
  const removed = parse({ ...input, physics: { tick: 50, bodies: [] } });
  expect(removed.querySelector('ellipse')).toBeNull();
  expect(removed.querySelector('g rect')).not.toBeNull();
  const restored = parse({
    ...input,
    physics: { tick: 100, bodies: [{ id: 'live-body', pose: { ...pose, xM: 0.75 }, velocity }] },
  });
  expect(restored.querySelector('ellipse')?.closest('g')?.getAttribute('transform')).toMatch(
    /^translate\(75 10\) /,
  );
});

it('includes the active multiline cue in tinted video stills without interpreting markup or exporting inactive cues', () => {
  const input = frameWithVideo();
  const clip = input.media!.get('front')!;
  clip.caption = 'First & last\n<script>hello</script>';
  clip.textTrack = 4;
  input.project.sprites[0].color = '#acbdef';
  const render = () =>
    new DOMParser().parseFromString(
      studioStageFrameSVG(input, new Map([['front', decodedFrame]])),
      'image/svg+xml',
    );
  const xml = render();
  expect(xml.querySelector('parsererror,script,foreignObject')).toBeNull();
  expect([...xml.querySelectorAll('g[filter] text')].map((node) => node.textContent)).toEqual([
    'First & last',
    '<script>hello</script>',
  ]);
  delete clip.caption;
  expect(render().querySelector('text')).toBeNull();
});
