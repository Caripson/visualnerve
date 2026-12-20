import { createHash } from 'node:crypto';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import { emptyStudioProject, type StudioFilmLoop } from '../src/studio/document';
import { studioFilmLoopBounds } from '../src/studio/film-loop';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { projectStudioMedia } from '../src/studio/media-projection';
import {
  createStudioPlayerCapture,
  projectStudioPlayer,
  validateStudioPlayerContent,
} from '../src/studio/player/document';
import { PlayerStage } from '../src/studio/player/PlayerStage';
import { studioStageFrameSVG } from '../src/studio/stage-frame-export';
import {
  captureStudioStageChart,
  projectStudioStage,
  stageFrameExportAt,
} from '../src/studio/stage-projection';
import { StudioStageSprites } from '../src/studio/StudioStageSprites';

vi.mock('@xyflow/react', () => ({
  ReactFlowProvider: ({ children }: { children: ReactNode }) => children,
  ViewportPortal: ({ children }: { children: ReactNode }) => children,
  useStore: () => 1,
  useReactFlow: () => ({ screenToFlowPosition: (p: { x: number; y: number }) => p }),
}));
vi.mock('../src/studio/StudioStageViewport', () => ({ StudioStageViewport: () => null }));

const id = () => crypto.randomUUID();

function asset(bytes: Uint8Array) {
  return {
    id: id(),
    formatVersion: 1 as const,
    encoding: 'base64' as const,
    data: Buffer.from(bytes).toString('base64'),
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

function fixture() {
  const graph = blankGraph('Film Loop');
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  project.stageFrame = { widthPx: 500, heightPx: 300, background: 'transparent' };
  project.assets = ['#ffaa11', '#112233'].map((color) => ({
    ...asset(encodeBitmapPng(createBitmap(1, 1, color))),
    mime: 'image/png',
    widthPx: 1,
    heightPx: 1,
  }));
  // 1 second, 8 kHz, unsigned 8-bit mono PCM.
  const header = Buffer.from(
    '52494646641f000057415645666d74201000000001000100401f0000401f00000100080064617461401f0000',
    'hex',
  );
  project.mediaAssets = [128, 129].map((level) => ({
    ...asset(Buffer.concat([header, Buffer.alloc(8000, level)])),
    kind: 'audio',
    mime: 'audio/wav',
    durationMs: 1000,
  }));
  const shape = id(),
    image = id(),
    label = id(),
    sound = id(),
    filmId = id();
  const hostId = id(),
    layerId = id(),
    spanId = id();
  const sceneId = id(),
    shapeChannel = id(),
    labelChannel = id();
  const film: StudioFilmLoop = {
    kind: 'filmLoop',
    framing: 'scale',
    loop: true,
    audio: true,
    bounds: { xPx: -20, yPx: 15, widthPx: 60, heightPx: 80 },
    source: {
      scene: { id: sceneId, name: 'Local', frameCount: 3 },
      stageLayerOrder: 'score',
      channels: [
        { id: shapeChannel, name: 'Shape', sceneId },
        { id: labelChannel, name: 'Label', sceneId },
      ],
      // Local IDs deliberately collide with the outer Score. Source array
      // order is the reverse of the authored Score layer order.
      sprites: [
        {
          id: layerId,
          castId: label,
          name: 'Label',
          opacity: 1,
          transform: { xPx: -20, yPx: 65, widthPx: 60, heightPx: 30, rotationRad: 0 },
        },
        {
          id: hostId,
          castId: shape,
          name: 'Moving disc',
          opacity: 0.7,
          matte: true,
          transform: { xPx: -15, yPx: 35, widthPx: 20, heightPx: 12, rotationRad: 0 },
        },
      ],
      spans: [
        {
          id: spanId,
          spriteId: hostId,
          channelId: shapeChannel,
          firstFrame: 0,
          endFrame: 3,
          castFrames: [{ frame: 2, castId: image, widthScale: 1.5, heightScale: 1.5 }],
        },
        { id: id(), spriteId: layerId, channelId: labelChannel, firstFrame: 1, endFrame: 3 },
      ],
      tracks: [
        {
          id: id(),
          spanId,
          property: 'position',
          keyframes: [
            { id: id(), frame: 0, value: { xPx: -15, yPx: 35 } },
            { id: id(), frame: 2, value: { xPx: 5, yPx: 35 } },
          ],
        },
      ],
      audioClips: [
        {
          id: id(),
          sceneId,
          name: 'Tick',
          castId: sound,
          firstFrame: 0,
          endFrame: 3,
          offsetFrames: 2,
          volume: 0.4,
        },
      ],
    },
  };
  project.cast = [
    { id: filmId, name: 'Pulse', content: film },
    {
      id: shape,
      name: 'Disc',
      content: { kind: 'shape', shape: 'ellipse', style: { fill: '#00aadd' } },
    },
    {
      id: image,
      name: 'Flash',
      content: { kind: 'asset', assetId: project.assets[0].id, regPoint: { x: 0, y: 0 } },
    },
    { id: label, name: 'Label', content: { kind: 'text', text: 'Hi' } },
    { id: sound, name: 'Click', content: { kind: 'media', assetId: project.mediaAssets[0].id } },
    {
      id: id(),
      name: 'Private picture',
      content: { kind: 'asset', assetId: project.assets[1].id },
    },
    {
      id: id(),
      name: 'Private sound',
      content: { kind: 'media', assetId: project.mediaAssets[1].id },
    },
  ];
  project.scenes = [
    { id: sceneId, name: 'Published', frameCount: 15 },
    { id: id(), name: 'Private', frameCount: 15 },
  ];
  project.channels = project.scenes.map(({ id: sceneId }) => ({
    id: id(),
    sceneId,
    name: 'Artwork',
  }));
  const transform = { xPx: 60, yPx: 20, widthPx: 120, heightPx: 80, rotationRad: Math.PI / 2 };
  project.sprites = [
    { id: hostId, name: 'Host', castId: filmId, transform, opacity: 0.6 },
    { id: id(), name: 'Private sprite', castId: project.cast[5].id, transform, opacity: 1 },
  ];
  project.spans = project.sprites.map(({ id: spriteId }, index) => ({
    id: index ? id() : spanId,
    spriteId,
    channelId: project.channels[index].id,
    firstFrame: 2,
    endFrame: 12,
  }));
  const clip = film.source.audioClips[0];
  project.audioClips = [
    { ...clip, name: 'Private clip', sceneId: project.scenes[1].id, castId: project.cast[6].id },
  ];
  const publish = () =>
    projectStudioPlayer(
      graph,
      { sceneIds: [sceneId], controlIds: [], explainStepIds: [] },
      { durationSeconds: 2, seed: 1 },
    );
  const position = (frame: number) => ({ sceneId, frame });
  return { graph, project, film, hostId, spanId, sceneId, publish, position };
}

it('packages a single Film Loop with its passive originals, alternate image and trimmed audio only', () => {
  const { graph, project, film, publish } = fixture();
  const script = {
    id: id(),
    name: 'Original only',
    version: 4,
    source: 'on castPointer\n  pass\nend',
  };
  graph.diagram.settings.behaviors = { definitions: [script], bindings: [] };
  project.castBehaviors = [
    {
      id: id(),
      castId: project.cast[1].id,
      definitionId: script.id,
      enabled: true,
      parameters: {},
    },
  ];
  const { content, dependencies } = publish();
  expect(dependencies).toMatchObject({
    sceneIds: [project.scenes[0].id],
    castIds: project.cast.slice(0, 5).map(({ id }) => id),
    assetIds: [project.assets[0].id, project.mediaAssets![0].id],
    behaviorDefinitionIds: [],
  });
  const reopened = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
  const capture = createStudioPlayerCapture(reopened, id());
  expect(capture.project.sprites).toEqual([project.sprites[0]]);
  expect(capture.project.cast[0].content).toEqual(film);
  expect(capture.project.audioClips).toEqual([]);
  expect(JSON.stringify(reopened)).not.toMatch(/Private|Original only/);
  const tampered = () => JSON.parse(JSON.stringify(content)) as typeof content;
  const missing = tampered();
  (missing.graph.diagram.settings.studio as typeof project).cast.splice(2, 1);
  expect(() => validateStudioPlayerContent(missing)).toThrow();
  const extra = tampered();
  const studio = extra.graph.diagram.settings.studio as typeof project;
  studio.cast.push(project.cast[6]);
  studio.mediaAssets!.push(project.mediaAssets![1]);
  expect(() => validateStudioPlayerContent(extra)).toThrow(/unused Cast/);
  const unusedScript = tampered();
  unusedScript.graph.diagram.settings.behaviors = graph.diagram.settings.behaviors;
  (unusedScript.graph.diagram.settings.studio as typeof project).castBehaviors =
    project.castBehaviors;
  expect(() => validateStudioPlayerContent(unusedScript)).toThrow(/unused Cast Behavior/);
  // The same attachment is active if the original also has a normal placement.
  project.sprites.push({ ...project.sprites[0], id: id(), castId: project.cast[1].id });
  const shared = publish();
  expect(shared.dependencies.behaviorDefinitionIds).toEqual([script.id]);
  expect(() => validateStudioPlayerContent(shared.content)).not.toThrow();
});

it('preserves a passive caption shared with an inherited text field in a partial publication', () => {
  const { project, film, publish } = fixture();
  const castId = film.source.sprites[0].castId;
  for (const [index, scene] of project.scenes.entries()) {
    const channelId = id(),
      spriteId = id();
    project.channels.push({ id: channelId, sceneId: scene.id, name: 'Field' });
    project.sprites.push({
      ...project.sprites[0],
      castId,
      id: spriteId,
      ...(index > 0 && { editable: true }),
    });
    project.spans.push({ id: id(), channelId, spriteId, firstFrame: 0, endFrame: 12 });
  }
  const reopened = validateStudioPlayerContent(publish().content);
  const { project: kept } = createStudioPlayerCapture(reopened, id());
  expect(kept.scenes).toEqual([project.scenes[0]]);
  expect(kept.cast[0].content).toEqual(film);
  expect(kept.sprites.find((sprite) => sprite.castId === castId)?.editable).toBe(false);
});

it.each([
  ['scale', 0, 0, 2, 1],
  ['crop', 0, 0, 1, 1],
  ['center', 30, 0, 1, 1],
] as const)(
  'renders scoped layers and clips the rotated %s viewport in Stage and SVG',
  (mode, x, y, sx, sy) => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { graph, project, film, position, hostId } = fixture();
    film.framing = mode;
    function props(frame: number, playing: boolean) {
      const animation = projectStudioKeyframes(project, position(frame), true, undefined, playing);
      return {
        graph,
        project: projectStudioStage(project, animation),
        animation,
        selection: '',
        choose: vi.fn(),
        interactive: false,
      };
    }
    const { container, rerender } = render(<StudioStageSprites {...props(4, false)} />);
    const host = () => container.querySelector('[data-sprite-id]')!;
    const children = () => host().querySelectorAll('[data-film-layer]');
    expect(host()).toHaveAttribute('data-film-frame', '0');
    expect(host()).toHaveStyle({ opacity: '0.6', transform: 'rotate(1.5707963267948966rad)' });
    expect(host().firstElementChild).toHaveStyle({
      left: x + 'px',
      top: y + 'px',
      transform: 'scale(' + sx + ', ' + sy + ')',
      overflow: 'hidden',
    });
    expect(children()).toHaveLength(1);
    expect(children()[0]).toHaveStyle({ left: '5px', top: '20px', opacity: '0.7' });
    const saved = stageFrameExportAt(graph, { kind: 'saved', position: position(4) });
    const still = studioStageFrameSVG(saved);
    expect(still).toContain('rotate(90)');
    expect(still).toContain('translate(' + x + ' ' + y + ') scale(' + sx + ' ' + sy + ')');
    expect(still).toContain('<ellipse');
    expect(still).not.toContain('data:image/');
    rerender(<StudioStageSprites {...props(3, true)} />);
    expect(children()).toHaveLength(2);
    expect(children()[0]).toHaveAttribute('data-film-layer', hostId);
    expect(children()[0]).toHaveStyle({ left: '15px' });
    expect(children()[1]).toHaveTextContent('Hi');
    const live = props(4, true);
    rerender(<StudioStageSprites {...live} />);
    expect(host()).toHaveAttribute('data-film-frame', '2');
    expect(children()[0].querySelector('img')).toHaveAttribute('alt', 'Flash');
    expect(children()[0]).toHaveStyle({ left: '35px', top: '26px', width: '30px', height: '18px' });
    expect(host().querySelector('[data-sprite-id]')).toBeNull();
    const svg = studioStageFrameSVG({ ...saved, animation: live.animation });
    expect(svg).toContain('translate(50 35) rotate(0) scale(1) translate(-15 -9)');
    expect(svg).toContain('data:image/png;base64,' + project.assets[0].data);
    expect(svg).toContain('clip-path="url(#matte-0)"');
    expect(svg).toContain('>Hi</tspan>');
    expect(svg).not.toContain('<ellipse');
  },
);

it('captures oriented Film Loop bounds and preserves both the inner and outer transforms in Player and SVG', () => {
  const { graph, project, film, position, publish } = fixture();
  const [label, disc] = film.source.sprites;
  label.transform.skewDeg = 90;
  disc.transform.skewDeg = 30;
  disc.transform.flipH = true;
  project.sprites[0].transform = { ...project.sprites[0].transform, flipV: true };
  // The leftmost point is the scaled, registered image on the third frame.
  // The second frame's ellipse extends furthest right. The caption has no area.
  film.bounds = studioFilmLoopBounds(film.source, project.cast);
  expect(film.bounds).toEqual({
    xPx: expect.closeTo(-24),
    yPx: expect.closeTo(41 - 3 * Math.sqrt(3)),
    widthPx: expect.closeTo(42),
    heightPx: expect.closeTo(12 * Math.sqrt(3)),
  });
  const opened = validateStudioPlayerContent(publish().content);
  const capture = createStudioPlayerCapture(opened, id());
  const run = new StudioWorkerRun(capture);
  run.play();
  while (!run.advance(400)) {}
  run.pause();
  const state = run.state();
  const { container } = render(
    <PlayerStage
      graph={opened.graph}
      project={capture.project}
      state={state}
      position={state.score.position}
      enabled
      onActivate={vi.fn()}
      spriteActivationIndex={{ bySprite: new Map(), scheduledSprites: new Set() }}
    />,
  );
  expect(container.querySelectorAll('[data-film-layer]')).toHaveLength(1);
  const host = container.querySelector<HTMLElement>('[data-film-frame="2"]')!;
  const layer = host.querySelector<HTMLElement>('[data-film-layer]')!;
  expect(host.style.transform).toBe('matrix(0, 1, 1, 0, 0, 0)');
  expect(
    layer.style.transform
      .match(/matrix\((.+)\)/)?.[1]
      .split(',')
      .map(Number),
  ).toEqual([-1, 0, expect.closeTo(-0.5), expect.closeTo(Math.sqrt(3) / 2), 0, 0]);
  expect(layer.style.clipPath).toContain('path(');
  const saved = stageFrameExportAt(graph, { kind: 'saved', position: position(4) });
  const animation = projectStudioKeyframes(project, position(4), true, undefined, true);
  const svg = studioStageFrameSVG({ ...saved, animation });
  expect(svg).toContain(host.style.transform);
  expect(svg).toContain(layer.style.transform);
  expect(svg).toContain('clip-path="url(#matte-0)"');
  expect(svg).not.toContain('>Hi</tspan>');
  disc.transform.skewDeg = -90;
  expect(() => studioFilmLoopBounds(film.source, project.cast)).toThrow(/visible artwork/);
});

it('advances in a reopened Player, holds the live image when paused and uses the opening phase for previews', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const { publish } = fixture();
  const opened = validateStudioPlayerContent(publish().content);
  const graph = opened.graph;
  const runId = id();
  const capture = createStudioPlayerCapture(opened, runId);
  const { project, model, options } = capture;
  const run = new StudioWorkerRun(capture);
  run.play();
  while (!run.advance(400)) {}
  run.pause();
  const state = run.state();
  const props = {
    graph,
    project,
    position: state.score.position,
    state,
    enabled: true,
    onActivate: vi.fn(),
    spriteActivationIndex: { bySprite: new Map(), scheduledSprites: new Set<string>() },
  };
  const { container, rerender } = render(<PlayerStage {...props} />);
  expect(container.querySelector('[data-film-frame="2"] img')).toHaveAttribute('alt', 'Flash');
  const view = {
    id: runId,
    diagramId: graph.diagram.id,
    diagramVersion: graph.diagram.version,
    snapshotId: 1,
    resetRevision: 0,
    stageChart: captureStudioStageChart(graph, project),
    project,
    model,
    options,
    opening: {},
    state,
  };
  const frame = stageFrameExportAt(graph, { kind: 'run', run: view });
  expect(studioStageFrameSVG(frame)).toContain('data:image/png;base64,');
  const preview = {
    ...state,
    preview: { position: state.score.position, activeSpanIds: [], activeSpriteIds: [] },
  };
  rerender(<PlayerStage {...props} state={preview} />);
  expect(container.querySelector('[data-film-frame="0"] .studio-stage-ellipse')).not.toBeNull();
  expect(
    studioStageFrameSVG(
      stageFrameExportAt(graph, { kind: 'run', run: { ...view, state: preview } }),
    ),
  ).toContain('<ellipse');
});

it('synchronizes independent phases, looping, hold, mute, pause, silence in gaps and trimmed audio on the Score clock', () => {
  const { project, position, hostId, sceneId, film } = fixture();
  const second = id(),
    untimed = id();
  const [host] = project.sprites;
  project.sprites.push(
    { ...host, id: second, filmLoop: { startFrame: 1, loop: false } },
    { ...host, id: untimed, filmLoop: { startFrame: 2, audio: false } },
  );
  const channelId = id();
  project.channels.push({ id: channelId, sceneId, name: 'Second' });
  project.spans.push({ ...project.spans[0], id: id(), spriteId: second, channelId });
  project.tempoPoints = [{ id: id(), sceneId, frame: 0, rate: 2 }];
  project.audioClips!.push({
    ...film.source.audioClips[0],
    id: id(),
    name: 'Outer',
    firstFrame: 2,
    endFrame: 4,
    offsetFrames: 6,
  });
  function read(frame: number, paused = false, preview = false) {
    const tick = frame * 50 + 25;
    const at = position(frame);
    const audio = projectStudioMedia(project, {
      position: at,
      preview,
      state: {
        tick,
        status: paused ? 'paused' : 'running',
        trace: [],
        score: {
          position: at,
          tick,
          arrivalOrdinal: frame + 1,
          started: true,
          held: false,
          waits: [],
          activeSpanIds: [],
          activeSpriteIds: [],
          nextBoundaryTick: tick + 25,
        },
      },
    }).audio;
    const poses = projectStudioKeyframes(project, at, true, undefined, !preview);
    return { audio, frames: [hostId, second, untimed].map((id) => poses.get(id)?.filmFrame) };
  }
  expect(read(1)).toEqual({ frames: [undefined, undefined, 0], audio: [] });
  const first = read(2);
  expect(first.frames).toEqual([0, 1, 1]);
  expect(first.audio.map(({ timeSeconds }) => timeSeconds)).toEqual([6.5 / 30, 2.5 / 30, 3.5 / 30]);
  expect(first.audio[1]).toMatchObject({ playing: true, playbackRate: 2, volume: 0.4 });
  expect(first.audio[1].id).not.toEqual(first.audio[2].id);
  project.disabledScoreEffects = ['audio'];
  expect(read(2).audio).toEqual(first.audio.slice(1));
  delete project.disabledScoreEffects;
  expect(read(2, true).audio[1]).toMatchObject({ playing: false, timeSeconds: 2.5 / 30 });
  expect(read(2, true, true).audio).toEqual([]);
  expect(read(4).audio).toHaveLength(1);
  const looped = read(5);
  expect(looped.frames).toEqual([0, 2, 1]);
  expect(looped.audio[0].id).toBe(first.audio[1].id);
  expect(looped.audio[0].seekKey).not.toEqual(first.audio[1].seekKey);
  expect(looped.audio[0].timeSeconds).toBe(first.audio[1].timeSeconds);
  expect(read(12)).toEqual({ frames: [undefined, undefined, 2], audio: [] });
  film.audio = false;
  project.sprites[3].filmLoop = { audio: true };
  expect(read(4).audio.map(({ timeSeconds }) => timeSeconds)).toEqual([3.5 / 30]);
});

it('freezes the same local picture and audio sample when a puppet holds the host beyond its span', () => {
  const { project, position, hostId, spanId, sceneId } = fixture();
  const pins = [
    {
      sceneId,
      scoreChannel: 1,
      channelId: project.channels[0].id,
      spanId,
      spriteId: hostId,
      frame: 3,
    },
  ];
  const at = position(13);
  expect(projectStudioKeyframes(project, at, true, pins, true).get(hostId)?.filmFrame).toBe(1);
  const { audio } = projectStudioMedia(project, {
    position: at,
    state: {
      status: 'running',
      tick: 1350,
      trace: [],
      score: {
        position: at,
        tick: 1350,
        arrivalOrdinal: 14,
        started: true,
        held: false,
        waits: [],
        activeSpanIds: [],
        activeSpriteIds: [],
        nextBoundaryTick: 1400,
      },
      behaviors: {
        spriteColor: [],
        spriteOpacity: [],
        instanceProperties: [],
        trace: [],
        puppetChannels: pins,
      },
    },
  });
  expect(audio).toHaveLength(1);
  expect(audio[0]).toMatchObject({ playing: false, timeSeconds: 3 / 30 });
});
