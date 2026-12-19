import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  emptyStudioProject,
  type StudioFilmLoop,
  type StudioVector,
  type StudioVectorFill,
} from '../src/studio/document';
import {
  createStudioPlayerCapture,
  projectStudioPlayer,
  validateStudioPlayerContent,
} from '../src/studio/player/document';
import { PlayerStage } from '../src/studio/player/PlayerStage';
import { studioStageFrameSVG } from '../src/studio/stage-frame-export';
import {
  captureStudioStageFrameExport,
  projectStudioStageEffects,
} from '../src/studio/stage-projection';
import { StudioStageSprites } from '../src/studio/StudioStageSprites';
import { StudioVectorArtwork } from '../src/studio/StudioVectorArtwork';
import { StudioScoreKeyframeAdd } from '../src/studio/StudioScoreKeyframes';
import { StudioKeyframeDialog } from '../src/studio/StudioKeyframeDialog';
import { StudioKeyframesPanel } from '../src/studio/StudioKeyframesPanel';
import { studioVectorDrawing, studioVectorPathData } from '../src/studio/vector-artwork';

vi.mock('@xyflow/react', () => ({
  ReactFlowProvider: ({ children }: { children: ReactNode }) => children,
  ViewportPortal: ({ children }: { children: ReactNode }) => children,
  useStore: () => 1,
  useReactFlow: () => ({ screenToFlowPosition: (p: { x: number; y: number }) => p }),
}));
vi.mock('../src/studio/StudioStageViewport', () => ({ StudioStageViewport: () => null }));

const id = () => crypto.randomUUID();
const gradient = {
  kind: 'linear',
  start: '#f46930',
  end: '#31207e',
  angle: 90,
  cycles: 2,
  spread: 50,
  offsetX: 0,
  offsetY: 0,
} as const;

function emblem(fill: StudioVectorFill = gradient): StudioVector {
  return {
    kind: 'vector',
    intrinsicSize: { widthPx: 80, heightPx: 60 },
    stroke: '#123456',
    strokeWidthPx: 2,
    fill,
    paths: [
      {
        closed: true,
        vertices: [
          { x: 4, y: 30, in: { x: 0, y: 15 }, out: { x: 0, y: -15 } },
          { x: 40, y: 4, in: { x: -18, y: 0 } },
          { x: 76, y: 30 },
          { x: 40, y: 56, out: { x: -18, y: 0 } },
        ],
      },
      {
        closed: true,
        vertices: [
          { x: 30, y: 24 },
          { x: 50, y: 24 },
          { x: 40, y: 42 },
        ],
      },
      {
        closed: false,
        vertices: [
          { x: -5, y: 57 },
          { x: 20, y: 35, out: { x: 10, y: -7 } },
          { x: 90, y: 57 },
        ],
      },
    ],
  };
}

it('uses relative Bézier handles on both sides of the seam and never fills an open contour', () => {
  const shape = emblem();
  expect(studioVectorPathData({ closed: false, vertices: [] })).toBe('');
  expect(studioVectorPathData({ closed: true, vertices: [{ x: 2, y: 7 }] })).toBe('M2 7');
  const { paths, stroke, strokeWidth } = studioVectorDrawing(shape, 'paint');
  expect(paths).toEqual([
    {
      d: 'M4 30 C4 15 22 4 40 4 L76 30 L40 56 C22 56 4 45 4 30 Z M30 24 L50 24 L40 42 Z',
      fill: 'url(#paint)',
      fillRule: 'evenodd',
    },
    { d: 'M-5 57 L20 35 C30 28 90 57 90 57', fill: 'none' },
  ]);
  expect(stroke).toBe('#123456');
  expect(strokeWidth).toBe(2);
  const solid = studioVectorDrawing(
    { ...emblem({ kind: 'solid', color: '#fcab08' }), strokeWidthPx: 0 },
    'solid',
  );
  expect(solid.paths).toHaveLength(1);
  expect(solid.paths[0].fill).toBe('#fcab08');
  expect(solid.stroke).toBe('none');
  expect(solid.gradient).toBeUndefined();
  expect(
    studioVectorDrawing(emblem({ kind: 'none' }), 'bare').paths.map((path) => path.fill),
  ).toEqual(['none', 'none']);
});

it('computes ramp spread and hard cycle boundaries in intrinsic coordinates before stretching', () => {
  const paint = (overrides: Partial<Extract<StudioVectorFill, { kind: 'linear' | 'radial' }>>) =>
    studioVectorDrawing(emblem({ ...gradient, ...overrides }), 'ramp').gradient!;
  expect(paint({}).coords).toEqual({ x1: 40, y1: 15, x2: 40, y2: 45 });
  expect(paint({}).stops).toEqual([
    { offset: 0, color: gradient.start },
    { offset: 0.5, color: gradient.end },
    { offset: 0.5, color: gradient.start },
    { offset: 1, color: gradient.end },
  ]);
  expect(paint({ angle: -180, spread: 100, offsetX: 25, offsetY: -50 }).coords).toEqual({
    x1: 100,
    y1: 0,
    x2: 20,
    y2: 0,
  });
  expect(paint({ kind: 'radial', offsetX: -25, offsetY: 50 }).coords).toEqual({
    cx: 20,
    cy: 60,
    r: 25,
  });
  expect(paint({ cycles: 16 }).stops).toHaveLength(32);
});

it('gives each mounted preview its own gradient and removes stale paints on edit', () => {
  const shape = emblem();
  const { container, rerender } = render(
    <>
      <StudioVectorArtwork content={shape} />
      <StudioVectorArtwork content={shape} />
    </>,
  );
  const pictures = container.querySelectorAll('svg');
  expect(pictures).toHaveLength(2);
  const ids = new Set<string>();
  for (const picture of pictures) {
    expect(picture).toHaveAttribute('viewBox', '0 0 80 60');
    expect(picture).toHaveAttribute('preserveAspectRatio', 'none');
    expect(picture).toHaveAttribute('overflow', 'hidden');
    const gradient = picture.querySelector('linearGradient')!;
    ids.add(gradient.id);
    expect(gradient).toHaveAttribute('gradientUnits', 'userSpaceOnUse');
    expect(picture.querySelector('path[fill-rule="evenodd"]')).toHaveAttribute(
      'fill',
      'url(#' + gradient.id + ')',
    );
    expect(picture.querySelector('path:last-child')).toHaveAttribute('fill', 'none');
  }
  expect(ids.size).toBe(2);
  rerender(<StudioVectorArtwork content={emblem({ kind: 'solid', color: '#ffffff' })} />);
  expect(container.querySelector('defs')).toBeNull();
  expect(container.querySelector('path')).toHaveAttribute('fill', '#ffffff');
});

function scene() {
  const graph = blankGraph('Vectors');
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  project.stageFrame = { widthPx: 600, heightPx: 240, background: 'transparent' };
  const sceneId = id(),
    channelId = id(),
    castId = id(),
    spriteId = id(),
    filmId = id(),
    radialId = id(),
    vns = id();
  const transform = { xPx: 0, yPx: 0, widthPx: 80, heightPx: 60, rotationRad: 0 };
  const loop: StudioFilmLoop = {
    kind: 'filmLoop',
    framing: 'scale',
    audio: false,
    loop: true,
    bounds: { xPx: 0, yPx: 0, widthPx: 80, heightPx: 60 },
    source: {
      scene: { id: sceneId, name: 'Local', frameCount: 2 },
      stageLayerOrder: 'score',
      channels: [{ id: channelId, sceneId, name: 'Inner' }],
      sprites: [{ id: spriteId, name: 'Radial', transform, castId: radialId, opacity: 1 }],
      spans: [{ id: id(), channelId, spriteId, firstFrame: 0, endFrame: 2 }],
      tracks: [],
      audioClips: [],
    },
  };
  project.scenes = [{ id: sceneId, name: 'Show', frameCount: 100 }];
  project.cast = [
    { id: castId, name: 'Flag', content: { ...emblem(), regPoint: { x: 0, y: 0 } } },
    { id: filmId, name: 'Loop', content: loop },
    { id: radialId, name: 'Disc', content: emblem({ ...gradient, kind: 'radial' }) },
    { id: vns, name: 'Via script', content: emblem({ kind: 'solid', color: '#add611' }) },
    { id: id(), name: 'Private vector', content: emblem() },
  ];
  project.sprites = [
    {
      id: spriteId,
      name: 'North',
      transform: { ...transform, xPx: 5, yPx: 10, widthPx: 160, rotationRad: Math.PI / 2 },
      castId,
      opacity: 0.75,
    },
    {
      id: id(),
      name: 'South',
      transform: { ...transform, xPx: 180, yPx: 20 },
      castId,
      opacity: 1,
      pivot: { x: 0.5, y: 0.5 },
    },
    {
      id: id(),
      name: 'East',
      transform: { ...transform, xPx: 280, yPx: 30, widthPx: 140 },
      castId: filmId,
      opacity: 1,
    },
  ];
  const script = {
    id: id(),
    name: 'Place artwork',
    version: 4,
    source: 'on startMovie\n  place sprite 1 from member "Via script" at 440, 10 size 80, 60\nend',
  };
  graph.diagram.settings.behaviors = { definitions: [script], bindings: [] };
  project.movieBehaviors = [{ id: id(), definitionId: script.id, enabled: true, parameters: {} }];
  return { graph, project, sceneId };
}

it.each(['vector', 'filmLoop'])(
  'prevents a %s tint track in Score, Inspector and Stage',
  (kind) => {
    const { project, sceneId } = scene();
    const sprite = project.sprites.find((s) =>
      project.cast.some((m) => m.id === s.castId && m.content.kind === kind),
    )!;
    const span = { id: id(), channelId: id(), spriteId: sprite.id, firstFrame: 0, endFrame: 12 };
    project.channels.push({ id: span.channelId, sceneId, name: 'Artwork' });
    project.spans.push(span);
    const onEdit = vi.fn();
    const score = render(
      <StudioScoreKeyframeAdd
        project={project}
        span={span}
        sprite={sprite}
        frame={0}
        tracks={[]}
        onEdit={onEdit}
      />,
    );
    const property = screen.getByLabelText('Score keyframe property');
    expect(within(property).queryByRole('option', { name: 'Color' })).toBeNull();
    fireEvent.change(property, { target: { value: 'opacity' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add keyframe at frame 0' }));
    expect(onEdit).toHaveBeenCalledWith(span.id, 'opacity', undefined, 0);
    score.unmount();
    const inspector = render(
      <StudioKeyframesPanel project={project} spanId={span.id} onEditKeyframe={onEdit} />,
    );
    expect(screen.getByRole('option', { name: 'Color' })).toBeDisabled();
    expect(screen.getByRole('option', { name: 'Opacity' })).toBeEnabled();
    const body = { ...sprite, bodyId: id() };
    const physical = { ...project, sprites: [body] };
    inspector.rerender(
      <StudioKeyframesPanel project={physical} spanId={span.id} onEditKeyframe={onEdit} />,
    );
    expect(screen.getByLabelText('Animated property')).toHaveValue('opacity');
    expect(screen.getByText(/Only opacity can be animated/)).toBeVisible();
    inspector.unmount();
    const props = { project, close: vi.fn(), edit: onEdit };
    const request = { sceneId, sceneFrame: 0, spanId: span.id };
    const stage = render(
      <StudioKeyframeDialog {...props} request={{ ...request, origin: 'stage' }} />,
    );
    expect(screen.queryByRole('option', { name: 'Color' })).toBeNull();
    expect(screen.getByRole('option', { name: 'Rotation' })).toBeEnabled();
    stage.rerender(
      <StudioKeyframeDialog
        {...props}
        request={{ ...request, origin: 'score', property: 'color' }}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('no longer available');
  },
);

it('traces conflicts for scripted vector and Film Loop tint without blocking other actions', () => {
  const { project, sceneId } = scene();
  const script = {
    id: id(),
    name: 'Change appearance',
    version: 4 as const,
    source:
      'on spriteEntered\n  set color of sprite to "#654321"\n  set opacity of sprite to 50\nend',
  };
  const plain = id();
  project.cast.push({ id: plain, name: 'Plain', content: { kind: 'shape', shape: 'rectangle' } });
  project.sprites[1].castId = plain;
  project.movieBehaviors = [];
  project.channels = project.sprites.map(({ name }) => ({ id: id(), sceneId, name }));
  project.spans = project.sprites.map(({ id: spriteId }, index) => ({
    id: id(),
    spriteId,
    channelId: project.channels[index].id,
    firstFrame: 0,
    endFrame: 12,
  }));
  project.behaviorInstances = project.sprites.map(({ id: spriteId }) => ({
    id: id(),
    spriteId,
    definitionId: script.id,
    enabled: true,
    parameters: {},
  }));
  const run = new StudioWorkerRun({
    project,
    model: createEmptySimulationModel(),
    behaviorSources: [script],
    options: { durationSeconds: 1, seed: 1, runId: id() },
  });
  run.play();
  run.advance(0);
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(state.behaviors?.spriteOpacity).toHaveLength(3);
  expect(state.behaviors?.spriteColor).toMatchObject([
    { spriteId: project.sprites[1].id, color: '#654321' },
  ]);
  expect(state.behaviors?.trace.filter(({ outcome }) => outcome === 'conflict')).toHaveLength(2);
});

it('projects registration, rotation and clipped layers in Stage and saves only reachable artwork in Player', () => {
  const { graph, project, sceneId } = scene();
  const stage = render(
    <StudioStageSprites
      graph={graph}
      project={project}
      selection=""
      choose={vi.fn()}
      interactive={false}
    />,
  );
  expect(stage.container.querySelector('[data-sprite-id]')).toHaveStyle({
    left: '-25px',
    top: '90px',
    opacity: '0.75',
  });
  expect(stage.container.querySelectorAll('svg[data-studio-vector]')).toHaveLength(3);
  expect(stage.container.querySelector('[data-film-layer] radialGradient')).not.toBeNull();
  const { content, dependencies } = projectStudioPlayer(
    graph,
    { sceneIds: [sceneId], controlIds: [], explainStepIds: [] },
    { durationSeconds: 1, seed: 1 },
  );
  expect(dependencies.castIds).toEqual(project.cast.slice(0, 4).map(({ id }) => id));
  expect(dependencies.assetIds).toEqual([]);
  const opened = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
  const capture = createStudioPlayerCapture(opened, id());
  const run = new StudioWorkerRun(capture);
  run.play();
  run.advance(0);
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  const { container } = render(
    <PlayerStage
      graph={opened.graph}
      project={capture.project}
      state={state}
      enabled
      position={state.score.position}
      spriteActivationIndex={{ bySprite: new Map(), scheduledSprites: new Set<string>() }}
      onActivate={vi.fn()}
    />,
  );
  expect(container.querySelectorAll('svg[data-studio-vector]')).toHaveLength(4);
  expect(container.querySelector('[data-runtime-channel="1"] path')).toHaveAttribute(
    'fill',
    '#add611',
  );
  const snapshot = captureStudioStageFrameExport(capture.project, {
    frame: project.stageFrame!,
    chart: { diagramName: 'Vectors', nodeTitles: new Map() },
    effects: projectStudioStageEffects(capture.project, {
      live: state,
      preview: false,
      position: state.score.position,
    }),
  });
  const image = new DOMParser().parseFromString(studioStageFrameSVG(snapshot), 'image/svg+xml');
  expect(image.querySelector('parsererror')).toBeNull();
  expect(image.querySelector('image')).toBeNull();
  expect(image.querySelectorAll('linearGradient')).toHaveLength(1);
  expect(image.querySelectorAll('radialGradient')).toHaveLength(1);
  expect(image.querySelectorAll('use[href="#vector-0"]')).toHaveLength(2);
  expect(
    image.querySelectorAll('svg[viewBox="0 0 80 60"][preserveAspectRatio="none"]'),
  ).toHaveLength(4);
  expect(image.querySelectorAll('path[fill-rule="evenodd"]')).toHaveLength(3);
  expect(image.querySelector('#vector-0 > path')?.getAttribute('d')).toBe(
    stage.container.querySelector('path')!.getAttribute('d'),
  );
  expect(image.querySelector('#vector-0 > path')?.getAttribute('fill')).toBe(
    'url(#vector-0-paint)',
  );
  expect(image.querySelector('#vector-0')?.getAttribute('stroke')).toBe('#123456');
});
