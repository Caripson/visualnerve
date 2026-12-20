import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import { Workspace } from '../src/storage/workspace';
import {
  addStudioSpan,
  placeStudioMember,
  placeStudioSpriteAtPlayhead,
  updateStudioSprite,
  withStudioProject,
} from '../src/studio/authoring';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import {
  deleteStudioCastMember,
  updateStudioCastContent,
  upsertStudioCastMember,
} from '../src/studio/cast-authoring';
import {
  createStudioCastCollection,
  importStudioCastCollection,
  validateStudioCastCollection,
} from '../src/studio/cast-collections';
import {
  emptyStudioProject,
  getStudioProject,
  studioCastFrameLimit,
  type StudioAnimatedGif,
  type StudioAssetV1,
  validateStudioCastContent,
  validateStudioGifPlayback,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import {
  enableStudioSpritePhysics,
  updateStudioSpriteWithBody,
} from '../src/studio/physics-authoring';
import { runtimeSpriteContent } from '../src/studio/runtime-sprites';
import { spriteRegistration } from '../src/studio/sprite-registration';
import { copyStudioFrames, editStudioFrames } from '../src/studio/score-frames';
import { projectStudioPlayer, validateStudioPlayerContent } from '../src/studio/player/document';

const id = () => crypto.randomUUID();
const position = { xPx: 20, yPx: 10 };

function png(color: string): StudioAssetV1 {
  const bytes = encodeBitmapPng(createBitmap(24, 16, color));
  return {
    id: id(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: 24,
    heightPx: 16,
    byteLength: bytes.length,
    data: Buffer.from(bytes).toString('base64'),
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

function fixture() {
  const project = emptyStudioProject();
  const sceneId = id(),
    channelId = id(),
    castId = id(),
    stillId = id();
  const [red, green, blue] = ['#ff0000', '#00ff00', '#0000ff'].map(png);
  const gif: StudioAnimatedGif = {
    kind: 'animatedGif',
    frames: [
      { assetId: red.id, delayMs: 200 },
      { assetId: green.id, delayMs: 300 },
      { assetId: red.id, delayMs: 100 },
    ],
    loopCount: 1,
  };
  project.scenes.push({ id: sceneId, name: 'Pulse', frameCount: 180 });
  project.channels.push({ id: channelId, name: 'Light', sceneId });
  project.assets.push(red, green, blue);
  project.cast.push(
    { id: castId, name: 'Beacon', content: gif },
    { id: stillId, name: 'Stop', content: { kind: 'asset', assetId: red.id } },
    { id: id(), name: 'Unused', content: { kind: 'asset', assetId: blue.id } },
  );
  const graph = withStudioProject(blankGraph('Lamps'), project);
  return { graph, project, gif, red, green, blue, castId, stillId, sceneId, channelId };
}

it('validates GIF delays, repeat counts, dimensions, frame count and decoded pixel limits', () => {
  const { gif, project } = fixture();
  for (const delayMs of [0, 10, 655350]) {
    const frame = { ...gif.frames[0], delayMs };
    expect(() =>
      validateStudioCastContent({ ...gif, frames: [frame], loopCount: 65535 }, 'gif'),
    ).not.toThrow();
  }
  for (const frame of [
    { ...gif.frames[1], delayMs: 5 },
    { ...gif.frames[1], delayMs: 655360 },
    { ...gif.frames[1], assetId: '' },
    { ...gif.frames[1], extra: true },
  ])
    expect(() => validateStudioCastContent({ ...gif, frames: [frame] }, 'gif')).toThrow();
  for (const patch of [
    { frames: [] },
    { frames: Array(studioCastFrameLimit + 1).fill(gif.frames[1]) },
    { loopCount: -1 },
    { loopCount: 65536 },
  ])
    expect(() => validateStudioCastContent({ ...gif, ...patch }, 'gif')).toThrow();
  const save = () => withStudioProject(blankGraph('Invalid'), project);
  project.assets[1].mime = 'image/jpeg';
  expect(save).toThrow(/PNG images/);
  project.assets[1].mime = 'image/png';
  project.assets[1].widthPx++;
  expect(save).toThrow(/same size/);
  for (const asset of project.assets) Object.assign(asset, { widthPx: 3000, heightPx: 2000 });
  expect(save).toThrow(/16 million/);
  project.assets.shift();
  expect(save).toThrow(/PNG images/);
});

it('retains per-sprite settings, sizes and timing from one shared Cast source', () => {
  const { graph, castId, stillId, channelId } = fixture();
  const first = placeStudioMember(graph, castId, position);
  const one = addStudioSpan(first.graph, first.spriteId, channelId, 10, 5);
  const settings = {
    mode: 'fixed',
    fixedRate: 6,
    startFrame: 1,
    loopCount: 2,
    paused: true,
  } as const;
  const second = placeStudioMember(
    one.graph,
    castId,
    { ...position, widthPx: 48, heightPx: 32 },
    { gif: settings },
  );
  const two = placeStudioSpriteAtPlayhead(second.graph, second.spriteId, {
    frame: 10,
    stillDurationFrames: 3,
  });
  const project = getStudioProject(two.graph)!;
  expect(project.spans.map((s) => s.endFrame)).toEqual([46, 35]);
  expect(project.sprites[0].transform).toMatchObject({ widthPx: 24, heightPx: 16 });
  expect(project.sprites[0]).not.toHaveProperty('gif');
  expect(project.sprites[1]).toMatchObject({
    transform: { widthPx: 48, heightPx: 32 },
    gif: settings,
  });
  const updated = updateStudioSprite(two.graph, first.spriteId, {
    gif: { mode: 'lockStep' },
    opacity: 0.3,
    ink: { kind: 'blend' },
  });
  const swap = updateStudioSprite(updated, second.spriteId, { castId: stillId });
  expect(getStudioProject(swap)!.sprites[1]).not.toHaveProperty('gif');
  expect(getStudioProject(swap)!.sprites[0]).toMatchObject({
    gif: { mode: 'lockStep' },
    opacity: 0.3,
  });
  expect(() => updateStudioSprite(swap, second.spriteId, { gif: { mode: 'normal' } })).toThrow(
    /Only animated GIF/,
  );
  expect(() => placeStudioMember(graph, stillId, position, { gif: {} })).toThrow(
    /Only animated GIF/,
  );
  expect(() => placeStudioMember(graph, castId, position, { gif: { startFrame: 3 } })).toThrow(
    /start frame/,
  );
  expect(() => updateStudioSprite(first.graph, first.spriteId, { trails: true })).toThrow(/Trails/);
  expect(() => updateStudioSprite(first.graph, first.spriteId, { matte: true })).toThrow(/Matte/);
  expect(() => updateStudioSprite(first.graph, first.spriteId, { color: '#ffe503' })).toThrow();
});

it('rejects invalid sprite playback values and distinguishes total plays from file repeats', () => {
  expect(() =>
    validateStudioGifPlayback({ fixedRate: 120, startFrame: 255, loopCount: 65536 }, 'gif'),
  ).not.toThrow();
  for (const value of [
    { mode: 'auto' },
    { fixedRate: 0 },
    { fixedRate: 1.5 },
    { fixedRate: 121 },
    { startFrame: -1 },
    { startFrame: 256 },
    { loopCount: 65537 },
    { paused: 0 },
    { hidden: true },
  ])
    expect(() => validateStudioGifPlayback(value, 'gif')).toThrow();
});

it('reclaims only the unused frames after removing, replacing or relinking a GIF', () => {
  const { graph, castId, stillId, red, green, blue, gif } = fixture();
  const stillRemoved = deleteStudioCastMember(graph, stillId);
  expect(getStudioProject(stillRemoved)!.assets).toEqual([red, green, blue]);
  const removed = deleteStudioCastMember(graph, castId);
  expect(getStudioProject(removed)!.assets).toEqual([red, blue]);
  const edited = updateStudioCastContent(stillRemoved, castId, { ...gif, frames: [gif.frames[1]] });
  expect(getStudioProject(edited)!.assets).toEqual([green, blue]);
  const replaced = updateStudioCastContent(edited, castId, { kind: 'shape', shape: 'ellipse' });
  expect(getStudioProject(replaced)!.assets).toEqual([blue]);
  const restored = upsertStudioCastMember(
    removed,
    { id: castId, name: 'Beacon', content: gif },
    {
      source: () => getStudioProject(graph),
      releasedOriginals: [],
    },
  );
  expect(getStudioProject(restored)!.assets).toEqual([red, green, blue]);
});

it('remaps shared animation frames in diagram copies and Cast collections and filters Player assets', () => {
  const { graph, castId, red, green, sceneId } = fixture();
  const first = placeStudioMember(graph, castId, position, { gif: { mode: 'lockStep' } });
  const placed = placeStudioSpriteAtPlayhead(first.graph, first.spriteId, { frame: 0 });
  const clone = getStudioProject(remapStudioGraph(placed.graph, new Map(), { clone: true }))!;
  const selection = { memberIds: [castId], behaviorIds: [] };
  const collection = createStudioCastCollection(placed.graph, 'Lights', selection);
  expect(collection.assets).toEqual([red, green]);
  const imported = importStudioCastCollection(blankGraph('New'), collection, selection);
  const copy = getStudioProject(imported.graph)!;
  for (const studio of [clone, copy]) {
    const [a, b] = studio.assets;
    expect(a.id).not.toEqual(red.id);
    expect(b.id).not.toEqual(green.id);
    expect(studio.cast[0].content).toEqual({
      kind: 'animatedGif',
      loopCount: 1,
      frames: [
        { assetId: a.id, delayMs: 200 },
        { assetId: b.id, delayMs: 300 },
        { assetId: a.id, delayMs: 100 },
      ],
    });
  }
  const { content, dependencies } = projectStudioPlayer(
    placed.graph,
    { sceneIds: [sceneId], controlIds: [], explainStepIds: [] },
    { seed: 1, durationSeconds: 6 },
  );
  expect(dependencies.assetIds).toEqual([red.id, green.id]);
  const exported = getStudioProject(validateStudioPlayerContent(content).graph)!;
  expect(exported.assets).toEqual([red, green]);
  expect(exported.cast).toHaveLength(1);
  expect(exported.sprites[0].gif).toEqual({ mode: 'lockStep' });
  collection.assets.pop();
  expect(() => validateStudioCastCollection(collection)).toThrow();
  exported.assets.pop();
  expect(() => validateStudioPlayerContent(content)).toThrow();
});

it('anchors every frame and its rectangular collider to the same sprite pivot', () => {
  const { graph, castId, gif } = fixture();
  const pivot = { x: 0, y: 0 };
  const placed = placeStudioMember(graph, castId, position, { pivot });
  const linked = enableStudioSpritePhysics(placed.graph, placed.spriteId);
  const project = getStudioProject(linked)!;
  const sprite = project.sprites[0];
  const [body] = project.bodies!;
  expect(body).toMatchObject({
    type: 'static',
    pose: { xM: 0.44, yM: -0.26 },
    collider: { kind: 'rectangle', widthM: 0.24, heightM: 0.16 },
  });
  for (const index of gif.frames.keys()) {
    const frame = runtimeSpriteContent(sprite, gif, index);
    expect(spriteRegistration(sprite, gif)).toEqual(spriteRegistration(sprite, frame));
  }
  const paused = updateStudioSpriteWithBody(linked, placed.spriteId, {
    gif: { startFrame: 1, paused: true },
  });
  expect(getStudioProject(paused)!.bodies).toEqual([body]);
  const centered = updateStudioSpriteWithBody(paused, placed.spriteId, { pivot: null });
  const saved = getStudioProject(centered)!;
  expect(saved.bodies![0].pose.xM).toBeCloseTo(0.32);
  expect(saved.bodies![0].pose.yM).toBeCloseTo(-0.18);
  expect(saved.sprites[0].gif).toEqual({ startFrame: 1, paused: true });
});

it.each(['normal', 'fixed', 'lockStep'] as const)(
  'retains the GIF source offset after a partial span copy or cut in %s mode',
  (mode) => {
    const { graph, castId, channelId, sceneId } = fixture();
    const sprite = placeStudioMember(graph, castId, position, {
      gif: { mode, fixedRate: 10, loopCount: 0 },
    });
    const source = addStudioSpan(sprite.graph, sprite.spriteId, channelId, 0).graph;
    const selection = { sceneId, firstFrame: 7, endFrame: 16 };
    const copied = copyStudioFrames(source, selection);
    expect(copied.spans[0].sourceOffsetFrames).toBe(7);
    const pasted = editStudioFrames(
      source,
      { kind: 'paste', sceneId, frame: 100, shift: false },
      copied,
    ).graph;
    const cut = editStudioFrames(source, { kind: 'delete', selection, shift: true }).graph;
    const project = getStudioProject(cut)!;
    expect(project.spans.find((s) => s.firstFrame === 7)?.sourceOffsetFrames).toBe(16);
    function image(g: typeof source, frame: number) {
      const poses = projectStudioKeyframes(getStudioProject(g)!, { sceneId, frame });
      return [...poses.values()][0].gifFrame;
    }
    for (let i = 0; i < 9; i++) {
      expect(image(pasted, 100 + i)).toBe(image(source, 7 + i));
      expect(image(cut, 7 + i)).toBe(image(source, 16 + i));
    }
  },
);

it('checks the saved frame list and previous settings before accepting a GIF Inspector edit', async () => {
  const { graph, castId } = fixture();
  const db = new WorkspaceDatabase('gif-' + id());
  await db.initialize();
  await db.settings.put({ key: 'storage-consent', value: true });
  const workspace = new Workspace(new Repository(db));
  try {
    vi.stubGlobal('localStorage', { getItem: () => null, removeItem: vi.fn() });
    vi.stubGlobal('createImageBitmap', async () => ({ width: 24, height: 16, close: vi.fn() }));
    await workspace.start();
    await workspace.create(placeStudioMember(graph, castId, position).graph);
    const { graph: saved, documentSession } = useEditor.getState();
    const destination = { diagramId: saved!.diagram.id, documentSession };
    const current = () => getStudioProject(useEditor.getState().graph!)!;
    const gifSource = current().cast[0].content as StudioAnimatedGif;
    const sprite = current().sprites[0];
    const settings = { mode: 'fixed', fixedRate: 8, paused: true } as const;
    const set = (source: StudioAnimatedGif) =>
      workspace.saveStudioSpriteProperty(
        destination,
        sprite.id,
        'gif',
        settings,
        null,
        sprite.castId,
        { gifSource: source },
      );
    await expect(set({ ...gifSource, frames: gifSource.frames.slice(1) })).rejects.toMatchObject({
      status: 409,
    });
    await set(structuredClone(gifSource));
    await expect(set(gifSource)).rejects.toMatchObject({ status: 409 });
    await workspace.open(destination.diagramId);
    expect(current().sprites[0].gif).toEqual(settings);
  } finally {
    vi.unstubAllGlobals();
    workspace.stop();
    useEditor.getState().setGraph(null);
    await db.delete();
  }
});
