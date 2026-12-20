import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import {
  createStudioCastCollection,
  importStudioCastCollection,
} from '../src/studio/cast-collections';
import {
  getStudioProject,
  validateStudioProject,
  type StudioAnimatedGif,
  type StudioAssetV1,
  type StudioProjectV1,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { indexedPngColors } from '../src/studio/indexed-png';
import { interactiveExample } from '../src/studio/interactive-example';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { decodeRgbaPng } from '../src/studio/matte-png';
import { projectStudioPlayer, validateStudioPlayerContent } from '../src/studio/player/document';
import { runtimeSpriteContent } from '../src/studio/runtime-sprites';
import { studioPaletteAt } from '../src/studio/score-palettes';
import { StudioScoreRuntime } from '../src/studio/score-runtime';
import { studioStageFrameSVG } from '../src/studio/stage-frame-export';
import { paletteProject } from '../src/studio/stage-palette';
import { stageFrameExportAt } from '../src/studio/stage-projection';
import { indexedBytes } from './studio-e2e/indexed-png-fixture';

const uuid = () => crypto.randomUUID();
const original = ['#ff0000', '#00ff00'];
const movie = ['#111111', '#222222', '#333333'];

function png(bytes: Uint8Array): StudioAssetV1 {
  return {
    id: uuid(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: 2,
    heightPx: 1,
    data: Buffer.from(bytes).toString('base64'),
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

function fixture() {
  const { graph, studio, add, place } = interactiveExample('GIF', 'Palette', {
    widthPx: 160,
    heightPx: 90,
    background: '#eeeeee',
  });
  const bytes = indexedBytes(2, 1, new Uint8Array([0, 1]), original, [255, 0]);
  const asset = png(bytes);
  studio.assets.push(asset);
  const gif: StudioAnimatedGif = {
    kind: 'animatedGif',
    loopCount: 0,
    frames: [
      { assetId: asset.id, delayMs: 100, paletteIndices: [0, 1] },
      { assetId: asset.id, delayMs: 200, paletteIndices: [2, 0] },
      { assetId: asset.id, delayMs: 300 },
    ],
  };
  add('Light', gif, 0, 0, 80, 40);
  studio.sprites[0].gif = { mode: 'lockStep' };
  const castId = studio.cast[0].id;
  studio.paletteCastId = uuid();
  studio.cast.push({
    id: studio.paletteCastId,
    name: 'Day',
    content: { kind: 'palette', colors: movie },
  });
  const at = (frame: number) => ({ sceneId: studio.scenes[0].id, frame });
  graph.diagram.settings.studio = studio;
  return { graph, studio, asset, gif, castId, add, place, at };
}

function image(project: StudioProjectV1, spriteIndex: number, gifFrame?: number) {
  const sprite = project.sprites[spriteIndex];
  const member = project.cast.find(({ id }) => id === sprite.castId)!;
  const content = runtimeSpriteContent(sprite, member.content, gifFrame);
  if (content.kind !== 'asset') throw new Error('Expected a projected PNG');
  return project.assets.find(({ id }) => id === content.assetId)!;
}

it('validates movie slots against each individual PNG, including repeated asset IDs', () => {
  const { studio, graph, gif } = fixture();
  expect(() => validateStudioProject(studio, graph)).not.toThrow();
  for (const slots of [[], [0], [1, 2, 3], [0, 256], [-1, 0], [1.5, 0], Array(257).fill(0)]) {
    gif.frames[1].paletteIndices = slots;
    expect(() => validateStudioProject(studio, graph)).toThrow();
  }
  gif.frames[1].paletteIndices = [255, 255];
  expect(() => validateStudioProject(studio, graph)).not.toThrow();
  const rgba = png(encodeBitmapPng(createBitmap(2, 1, '#112233')));
  studio.assets.push(rgba);
  gif.frames[1].assetId = rgba.id;
  expect(() => validateStudioProject(studio, graph)).toThrow(/valid indexed PNG/);
  delete gif.frames[1].paletteIndices;
  expect(() => validateStudioProject(studio, graph)).not.toThrow();
});

it('samples only visible GIF frames, following a scripted seek independently of the preview and shared still', () => {
  const { studio, add, place, castId, at, asset } = fixture();
  place('Paused', castId, 80, 0, 80, 40);
  studio.sprites[1].gif = { paused: true, startFrame: 0 };
  add('Still', { kind: 'asset', assetId: asset.id }, 0, 40, 80, 40);
  const before = structuredClone(studio);
  const position = at(0);
  const spriteId = studio.sprites[0].id;
  const palette = studioPaletteAt(studio, position);
  const score = new StudioScoreRuntime(studio);
  score.step(0);
  score.gifs!.control({ kind: 'setGifFrame', spriteId, frame: 1, line: 2, column: 3 }, 0, 0);
  const pose = projectStudioKeyframes(
    studio,
    position,
    true,
    undefined,
    true,
    score.snapshot().gifFrames,
  );
  const projected = paletteProject(studio, palette, pose);
  expect(projected.assets).toHaveLength(3);
  const frame = pose.get(spriteId)?.gifFrame;
  expect([...decodeRgbaPng(image(projected, 0, frame))]).toEqual([51, 51, 51, 255, 17, 17, 17, 0]);
  expect(indexedPngColors(image(projected, 1))).toEqual(movie.slice(0, 2));
  expect(image(projected, 2)).toBe(asset);
  const preview = paletteProject(studio, palette, projectStudioKeyframes(studio, position));
  expect(preview.assets).toHaveLength(2);
  expect(image(preview, 0)).toBe(image(projected, 1));
  expect(studio).toEqual(before);
});

it('uses each frame’s own table during a palette cycle and retains unmapped frame colors', () => {
  const { graph, studio, gif, asset, at } = fixture();
  const local = png(indexedBytes(2, 1, new Uint8Array([0, 0]), ['#990022']));
  studio.assets.push(local);
  gif.frames[1] = { assetId: local.id, delayMs: 200, paletteIndices: [1] };
  studio.palettePoints = [
    {
      id: uuid(),
      ...at(0),
      castId: studio.paletteCastId!,
      cycle: { first: 0, last: 2, intervalFrames: 1 },
    },
  ];
  const exportImage = (frame: number) => {
    const source = stageFrameExportAt(graph, { kind: 'saved', position: at(frame) });
    return image(source.project, 0, frame);
  };
  expect(indexedPngColors(exportImage(0))).toEqual(movie.slice(0, 2));
  expect(indexedPngColors(exportImage(1))).toEqual([movie[0]]);
  expect(exportImage(2).data).toEqual(asset.data);
});

it('exports the sampled frame and palette on both sides of a transition and restores the original when muted', () => {
  const { studio, graph, at, asset } = fixture();
  const next = uuid();
  studio.cast.push({
    id: next,
    name: 'Night',
    content: { kind: 'palette', colors: ['#aaaabb', '#bbbbcc', '#ccccdd'] },
  });
  studio.palettePoints = [{ id: uuid(), ...at(1), castId: next }];
  studio.transitionPoints = [
    { id: uuid(), ...at(1), kind: 'wipe', direction: 'right', durationFrames: 6 },
  ];
  const exportFrame = () => stageFrameExportAt(graph, { kind: 'saved', position: at(4) });
  const source = exportFrame();
  const incoming = image(source.project, 0, 1);
  expect(indexedPngColors(incoming)).toEqual(['#ccccdd', '#aaaabb']);
  const outgoing = image(paletteProject(studio, studioPaletteAt(studio, undefined)), 0);
  const svg = studioStageFrameSVG(source);
  expect(svg).toContain(incoming.data);
  expect(svg).toContain(outgoing.data);
  expect(svg).not.toContain(asset.data);
  studio.disabledScoreEffects = ['palette'];
  expect(studioStageFrameSVG(exportFrame())).toContain(asset.data);
});

it('preserves per-frame mappings while remapping shared asset IDs in copies and Cast collections', () => {
  const { graph, castId, gif, asset } = fixture();
  const selection = { memberIds: [castId], behaviorIds: [] };
  const collection = createStudioCastCollection(graph, 'Lights', selection);
  const imported = importStudioCastCollection(blankGraph('New'), collection, selection).graph;
  const clone = remapStudioGraph(graph, new Map(), { clone: true });
  for (const copy of [imported, clone]) {
    const project = getStudioProject(copy)!;
    expect(project.assets).toHaveLength(1);
    const assetId = project.assets[0].id;
    expect(assetId).not.toBe(asset.id);
    expect(project.cast[0].content).toEqual({
      ...gif,
      frames: gif.frames.map((frame) => ({ ...frame, assetId })),
    });
  }
});

it('ships the base palette only with reachable mapped frames, without needing a Score palette point', () => {
  const { graph, studio, gif, at, asset, add } = fixture();
  const first = at(0).sceneId;
  const second = uuid();
  studio.scenes.push({ id: second, name: 'Still', frameCount: 1800 });
  add('Still', { kind: 'asset', assetId: asset.id }, 0, 0, 80, 40);
  studio.channels[1].sceneId = second;
  const publish = (...sceneIds: string[]) => {
    const { content } = projectStudioPlayer(
      graph,
      { sceneIds, explainStepIds: [], controlIds: [] },
      { seed: 1, durationSeconds: 6 },
    );
    return getStudioProject(
      validateStudioPlayerContent(JSON.parse(JSON.stringify(content))).graph,
    )!;
  };
  for (const project of [publish(first, second), publish(first)]) {
    expect(project.paletteCastId).toBe(studio.paletteCastId);
    expect(project.assets).toEqual([asset]);
    expect(project.cast[0].content).toEqual(gif);
  }
  expect(publish(second).paletteCastId).toBeUndefined();
  studio.disabledScoreEffects = ['palette'];
  const muted = publish(first);
  expect(muted.paletteCastId).toBeUndefined();
  expect(muted.cast[0].content).toEqual({
    ...gif,
    frames: gif.frames.map(({ assetId, delayMs }) => ({ assetId, delayMs })),
  });
  expect(gif.frames[0].paletteIndices).toEqual([0, 1]);
});
