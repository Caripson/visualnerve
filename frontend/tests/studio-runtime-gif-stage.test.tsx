import { createHash } from 'node:crypto';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import type { StudioAssetV1 } from '../src/studio/document';
import { indexedPngColors } from '../src/studio/indexed-png';
import { interactiveExample } from '../src/studio/interactive-example';
import {
  createStudioPlayerCapture,
  projectStudioPlayer,
  validateStudioPlayerContent,
} from '../src/studio/player/document';
import { PlayerStage } from '../src/studio/player/PlayerStage';
import {
  runtimeSpriteContent,
  withRuntimeSprites,
  type RuntimeSprite,
} from '../src/studio/runtime-sprites';
import { studioStageFrameSVG } from '../src/studio/stage-frame-export';
import { captureStudioStageChart, stageFrameExportAt } from '../src/studio/stage-projection';
import { indexedBytes } from './studio-e2e/indexed-png-fixture';

vi.mock('@xyflow/react', () => ({
  ReactFlowProvider: ({ children }: { children: ReactNode }) => children,
  ViewportPortal: ({ children }: { children: ReactNode }) => children,
  useStore: () => 1,
  useReactFlow: () => ({ screenToFlowPosition: vi.fn() }),
}));
vi.mock('../src/studio/StudioStageViewport', () => ({ StudioStageViewport: () => null }));

const id = () => crypto.randomUUID();

function fixture() {
  const { graph, studio } = interactiveExample('Signal lights', 'Harbour', {
    widthPx: 96,
    heightPx: 48,
    background: '#eeeeee',
  });
  const bytes = indexedBytes(2, 1, new Uint8Array([0, 1]), ['#ff0000', '#00ff00']);
  const asset: StudioAssetV1 = {
    id: id(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: 2,
    heightPx: 1,
    data: Buffer.from(bytes).toString('base64'),
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  studio.assets.push(asset);
  const gifId = id();
  studio.paletteCastId = id();
  studio.cast.push(
    {
      id: gifId,
      name: 'Signal',
      content: {
        kind: 'animatedGif',
        loopCount: 0,
        directToStage: true,
        frames: [
          { assetId: asset.id, delayMs: 100, paletteIndices: [0, 1] },
          { assetId: asset.id, delayMs: 200, paletteIndices: [2, 0] },
        ],
      },
    },
    {
      id: studio.paletteCastId,
      name: 'Lights',
      content: { kind: 'palette', colors: ['#111111', '#222222', '#333333'] },
    },
    { id: id(), name: 'Unused', content: { kind: 'text', text: 'Private' } },
  );
  const definitionId = id();
  graph.diagram.settings.behaviors = {
    bindings: [],
    definitions: [
      {
        id: definitionId,
        name: 'First lights',
        version: 4,
        source: `on startMovie
  place sprite 1 from member "Signal" at 0, 0 size 48, 24
  place sprite 2 from member "Signal" at 48, 0 size 48, 24
  set layer of sprite 1 to 5
  pause gif sprite 1
end`,
      },
    ],
  };
  studio.movieBehaviors = [{ id: id(), definitionId, enabled: true, parameters: {} }];
  graph.diagram.settings.studio = studio;
  return { graph, studio, gifId, asset };
}

it('matches GIF samples to runtime sprite IDs even on hidden or reused channels', () => {
  const { studio, gifId } = fixture();
  const sprite: RuntimeSprite = {
    spriteId: id(),
    castId: gifId,
    channel: 4,
    visible: true,
    layer: 4,
    x: 0,
    y: 0,
    width: 96,
    height: 48,
    angle: 0,
  };
  const source = structuredClone(studio);
  const project = (placement: RuntimeSprite) =>
    withRuntimeSprites(studio, [placement], undefined, undefined, undefined, undefined, [
      { spriteId: sprite.spriteId, frame: 1, status: 'paused' },
    ]);
  expect(project({ ...sprite, visible: false }).sprites).toHaveLength(0);
  expect(project(sprite).sprites[0].gif?.startFrame).toBe(1);
  expect(project({ ...sprite, spriteId: id() }).sprites[0].gif).toBeUndefined();
  expect(studio).toEqual(source);
});

it('publishes a script-only GIF, projects simultaneous layers and palettes into Player and SVG, and clears runtime artwork on scrub and reset', () => {
  const { graph, studio, gifId, asset } = fixture();
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [studio.scenes[0].id], explainStepIds: [], controlIds: [] },
    { seed: 1, durationSeconds: 5 },
  );
  const opened = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
  const runId = id();
  const capture = createStudioPlayerCapture(opened, runId);
  const { project, model, options } = capture;
  expect(project.cast.map((member) => member.id)).toEqual([gifId, studio.paletteCastId]);
  expect(project.assets).toEqual([asset]);
  const saved = structuredClone(project);
  const run = new StudioWorkerRun(capture);
  run.play();
  while (!run.advance(450)) {}
  run.pause();
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  const props = {
    graph: opened.graph,
    project,
    position: state.score.position,
    state,
    enabled: true,
    onActivate: vi.fn(),
    spriteActivationIndex: { bySprite: new Map(), scheduledSprites: new Set<string>() },
  };
  const { container, rerender } = render(<PlayerStage {...props} />);
  const rendered = () =>
    Array.from(container.querySelectorAll('[data-runtime-channel]'), (node) => [
      node.getAttribute('data-runtime-channel'),
      node.getAttribute('data-gif-frame'),
      node.getAttribute('data-direct-to-stage'),
    ]);
  expect(rendered()).toEqual([
    ['2', '1', 'true'],
    ['1', '0', 'true'],
  ]);
  const view = {
    id: runId,
    diagramId: opened.graph.diagram.id,
    diagramVersion: opened.graph.diagram.version,
    snapshotId: 1,
    resetRevision: 0,
    stageChart: captureStudioStageChart(opened.graph, project),
    project,
    model,
    options,
    opening: {},
    state,
  };
  const frame = stageFrameExportAt(opened.graph, { kind: 'run', run: view });
  const svg = studioStageFrameSVG(frame);
  const images = frame.project.sprites.map((sprite) => {
    const content = runtimeSpriteContent(sprite, frame.project.cast[0].content);
    if (content.kind !== 'asset') throw new Error('Expected GIF frame');
    const png = frame.project.assets.find((a) => a.id === content.assetId)!;
    expect(container.querySelector('[data-sprite-id="' + sprite.id + '"] img')).toHaveAttribute(
      'src',
      'data:image/png;base64,' + png.data,
    );
    expect(svg).toContain(png.data);
    return png;
  });
  expect(images.map(indexedPngColors)).toEqual([
    ['#333333', '#111111'],
    ['#111111', '#222222'],
  ]);
  expect(svg.indexOf(images[0].data)).toBeLessThan(svg.indexOf(images[1].data));
  const preview = {
    ...state,
    preview: { position: state.score.position, activeSpanIds: [], activeSpriteIds: [] },
  };
  rerender(<PlayerStage {...props} state={preview} />);
  expect(rendered()).toEqual([]);
  expect(
    stageFrameExportAt(opened.graph, { kind: 'run', run: { ...view, state: preview } }).project
      .sprites,
  ).toHaveLength(0);
  rerender(<PlayerStage {...props} />);
  expect(rendered()).toHaveLength(2);
  run.reset();
  rerender(<PlayerStage {...props} state={run.state()} />);
  expect(rendered()).toEqual([]);
  expect(project).toEqual(saved);
  expect(project.sprites).toEqual([]);
  expect(project.channels).toEqual([]);
});
