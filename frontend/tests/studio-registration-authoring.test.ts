import { expect, it, vi } from 'vitest';
import { blankGraph, type Graph } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import { Workspace } from '../src/storage/workspace';
import { withStudioProject } from '../src/studio/authoring';
import { applyStudioBridgeCommands } from '../src/studio/bridge-commands';
import {
  createStudioCastCollection,
  importStudioCastCollection,
} from '../src/studio/cast-collections';
import { emptyStudioProject, getStudioProject, validateStudioGraph } from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { enableStudioSpritePhysics } from '../src/studio/physics-authoring';
import { copyStudioScoreSprites, pasteStudioScoreSprites } from '../src/studio/score-clipboard';

const id = () => crypto.randomUUID();
const position = { xPx: 40, yPx: 60, widthPx: 96, heightPx: 72 };
const initial = { x: -8, y: 9 };
const offset = { x: 1.75, y: -0.125 };

function send(graph: Graph, ...actions: unknown[]) {
  return applyStudioBridgeCommands(graph, { baseVersion: graph.diagram.version, actions }).graph;
}

function fixture() {
  const project = emptyStudioProject();
  const data =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  const assetId = id();
  project.assets.push({
    id: assetId,
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: 1,
    heightPx: 1,
    data,
    byteLength: atob(data).length,
    sha256: '5e3d382db4dd83d59aa5742793ad6b7903409e865c83bcbc54835049f043bc15',
  });
  const sceneId = id();
  project.scenes.push({ id: sceneId, name: 'Intro', frameCount: 60 });
  project.channels.push({ id: id(), sceneId, name: 'Artwork' });
  const member = { id: id(), name: 'Stamp', content: { kind: 'asset' as const, assetId } };
  const shape = {
    id: id(),
    name: 'Oval',
    content: { kind: 'shape' as const, shape: 'ellipse' as const },
  };
  project.cast.push(member, shape);
  const graph = withStudioProject(blankGraph('Registration'), project);
  const place = { type: 'sprite.place', spriteId: id(), castId: member.id, position };
  const upsert = (regPoint: unknown) => ({
    type: 'cast.upsert',
    member: { ...member, content: { ...member.content, regPoint } },
  });
  return { graph, member, shape, sceneId, place, upsert };
}

it('persists shared image registration and independent placement pivots through Score placement and project cloning', () => {
  const { graph, member, shape, sceneId, place, upsert } = fixture();
  const regPoint = { ...initial },
    pivot = { ...offset };
  const saved = send(
    graph,
    upsert(regPoint),
    { ...place, pivot },
    {
      ...place,
      type: 'sprite.placeAtPlayhead',
      spriteId: id(),
      sceneId,
      spanId: id(),
      frame: 4,
      pivot: { x: 0, y: 1 },
    },
    { ...place, spriteId: id(), castId: shape.id, pivot },
    { ...place, spriteId: id() },
  );
  regPoint.x = 0;
  pivot.y = 0;
  const before = getStudioProject(saved)!;
  expect(before.cast[0].content).toEqual({ ...member.content, regPoint: initial });
  expect(before.sprites.map((sprite) => sprite.pivot)).toEqual([
    offset,
    { x: 0, y: 1 },
    offset,
    undefined,
  ]);
  expect(before.spans[0].spriteId).toBe(before.sprites[1].id);
  const cloned = remapStudioGraph(saved, new Map(), { clone: true });
  validateStudioGraph(cloned);
  const copy = getStudioProject(cloned)!;
  expect(copy.assets[0].id).not.toBe(member.content.assetId);
  expect(copy.cast[0].content).toEqual({
    kind: 'asset',
    assetId: copy.assets[0].id,
    regPoint: initial,
  });
  expect(copy.sprites.map((sprite) => sprite.pivot)).toEqual(
    before.sprites.map((sprite) => sprite.pivot),
  );
  expect(copy.sprites[0].pivot).not.toBe(before.sprites[0].pivot);
});

it('copies a pivot with its Score sprite and carries only the shared point through a Cast collection', () => {
  const { graph, member, sceneId, place, upsert } = fixture();
  const spanId = id();
  const saved = send(graph, upsert(initial), {
    ...place,
    type: 'sprite.placeAtPlayhead',
    sceneId,
    spanId,
    frame: 0,
    stillDurationFrames: 20,
    pivot: offset,
  });
  const { channelId } = getStudioProject(saved)!.spans[0];
  const clipboard = copyStudioScoreSprites(saved, [spanId]);
  const pasted = pasteStudioScoreSprites(saved, clipboard, { sceneId, channelId, frame: 30 });
  const [original, copy] = getStudioProject(pasted.graph)!.sprites;
  expect(copy.castId).toBe(original.castId);
  expect(copy.pivot).toEqual(offset);
  expect(copy.pivot).not.toBe(original.pivot);

  const selection = { memberIds: [member.id], behaviorIds: [] };
  const collection = createStudioCastCollection(saved, 'Gallery', selection);
  const destination = withStudioProject(blankGraph('Target'), emptyStudioProject());
  const imported = getStudioProject(
    importStudioCastCollection(destination, collection, selection).graph,
  )!;
  expect(imported.cast[0].content).toEqual({
    kind: 'asset',
    assetId: imported.assets[0].id,
    regPoint: initial,
  });
  expect(imported.sprites).toEqual([]);
});

it('blocks locked pivot edits, keeps overrides on relink and resets each level independently', () => {
  const { graph, place, member, shape, upsert } = fixture();
  const update = (changes: object) => ({
    type: 'sprite.update',
    spriteId: place.spriteId,
    changes,
  });
  const locked = send(graph, upsert(initial), place, update({ locked: true }));
  expect(() => send(locked, update({ pivot: offset }))).toThrow('Unlock the sprite');
  const changed = send(
    locked,
    update({ locked: false, pivot: offset }),
    update({ castId: shape.id }),
  );
  expect(getStudioProject(changed)?.sprites[0]).toMatchObject({ castId: shape.id, pivot: offset });
  const cleared = send(changed, update({ castId: member.id, pivot: null }));
  expect(getStudioProject(cleared)?.sprites[0]).not.toHaveProperty('pivot');
  expect(getStudioProject(cleared)?.cast[0].content).toHaveProperty('regPoint', initial);
  const reset = send(cleared, update({ pivot: offset }), { type: 'cast.upsert', member });
  expect(getStudioProject(reset)?.cast[0].content).toEqual(member.content);
  expect(getStudioProject(reset)?.sprites[0].pivot).toEqual(offset);
});

it('realigns a dedicated collider on Cast and sprite edits while respecting an explicit override', () => {
  const { graph, member, place, upsert } = fixture();
  const base = enableStudioSpritePhysics(send(graph, place), place.spriteId);
  const before = getStudioProject(base)!;
  const original = before.bodies![0].pose;
  const ppm = before.physics!.pixelsPerMetre;
  const shifted = send(base, upsert({ x: 0, y: 0 }));
  const pose = (source: Graph) => getStudioProject(source)!.bodies![0].pose;
  expect(pose(shifted).xM).toBeCloseTo(original.xM + position.widthPx / 2 / ppm);
  expect(pose(shifted).yM).toBeCloseTo(original.yM - position.heightPx / 2 / ppm);
  const update = (pivot: { x: number; y: number } | null) => ({
    type: 'sprite.update',
    spriteId: place.spriteId,
    changes: { pivot },
  });
  const overridden = send(shifted, update({ x: 1, y: 1 }));
  expect(pose(overridden).xM).toBeCloseTo(original.xM - position.widthPx / 2 / ppm);
  expect(pose(overridden).yM).toBeCloseTo(original.yM + position.heightPx / 2 / ppm);
  const reset = send(overridden, { type: 'cast.upsert', member });
  expect(pose(reset)).toEqual(pose(overridden));
  const inherited = send(reset, update(null));
  expect(pose(inherited).xM).toBeCloseTo(original.xM);
  expect(pose(inherited).yM).toBeCloseTo(original.yM);
});

it('rejects invalid coordinates and non-image registration with a precise path and no partial edits', () => {
  const { graph, place, upsert, shape } = fixture();
  const invalid = (action: unknown, path: string) =>
    expect(() => send(graph, place, action)).toThrow(
      expect.objectContaining({ issues: [expect.objectContaining({ path: 'actions.1.' + path })] }),
    );
  for (const [value, suffix] of [
    [{ x: -8.0001, y: 0 }, '.x'],
    [{ x: 0, y: 9.001 }, '.y'],
    [{ x: Infinity, y: 0 }, '.x'],
    [{ x: 0, y: NaN }, '.y'],
    [{ x: 0, y: '1' }, '.y'],
    [{ x: 1 }, '.y'],
    [{ x: 0, y: 1, z: 2 }, '.z'],
  ] as const) {
    invalid(upsert(value), 'member.content.regPoint' + suffix);
    invalid({ ...place, spriteId: id(), pivot: value }, 'pivot' + suffix);
    invalid(
      { type: 'sprite.update', spriteId: place.spriteId, changes: { pivot: value } },
      'changes.pivot' + suffix,
    );
  }
  invalid(upsert(null), 'member.content.regPoint');
  invalid({ ...place, spriteId: id(), pivot: null }, 'pivot');
  invalid(
    { type: 'cast.upsert', member: { ...shape, content: { ...shape.content, regPoint: initial } } },
    'member.content.regPoint',
  );
  expect(getStudioProject(graph)?.sprites).toHaveLength(0);
  const malformed = send(graph, place);
  getStudioProject(malformed)!.sprites[0].pivot = { x: 1, y: 10 };
  expect(() => validateStudioGraph(malformed)).toThrow('registration coordinate');
});

it('saves pivots by value and rejects stale Cast registration, original and placement drafts', async () => {
  const { graph, place, upsert } = fixture();
  const db = new WorkspaceDatabase('registration-' + id());
  await db.initialize();
  await db.settings.put({ key: 'storage-consent', value: true });
  const workspace = new Workspace(new Repository(db));
  try {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close: vi.fn() }));
    await workspace.start();
    await workspace.create(send(graph, upsert(initial), { ...place, pivot: offset }));
    const { graph: saved, documentSession } = useEditor.getState();
    const destination = { diagramId: saved!.diagram.id, documentSession };
    const project = getStudioProject(saved!)!;
    const sprite = project.sprites[0];
    const assetId = project.assets[0].id;
    const editing = { assetId, regPoint: { y: initial.y, x: initial.x } };
    const clear = (expected = offset, reviewed = editing) =>
      workspace.saveStudioSpriteProperty(
        destination,
        sprite.id,
        'pivot',
        null,
        expected,
        sprite.castId,
        reviewed,
      );
    await expect(clear(initial)).rejects.toMatchObject({ status: 409 });
    await expect(clear(offset, { ...editing, assetId: id() })).rejects.toMatchObject({
      status: 409,
    });
    await expect(clear(offset, { ...editing, regPoint: offset })).rejects.toMatchObject({
      status: 409,
    });
    await clear({ y: offset.y, x: offset.x });
    const current = () => getStudioProject(useEditor.getState().graph!)!;
    expect(current().sprites[0]).not.toHaveProperty('pivot');
    await workspace.saveStudioCastContent(destination, sprite.castId, project.cast[0].content, {
      kind: 'asset',
      assetId,
    });
    await expect(
      workspace.saveStudioSpriteProperty(
        destination,
        sprite.id,
        'pivot',
        offset,
        null,
        sprite.castId,
        editing,
      ),
    ).rejects.toMatchObject({ status: 409 });
    await workspace.saveStudioSpriteProperty(
      destination,
      sprite.id,
      'pivot',
      offset,
      null,
      sprite.castId,
      { assetId },
    );
    await workspace.open(destination.diagramId);
    expect(current().sprites[0].pivot).toEqual(offset);
    expect(current().cast[0].content).toEqual({ kind: 'asset', assetId });
  } finally {
    vi.unstubAllGlobals();
    workspace.stop();
    useEditor.getState().setGraph(null);
    await db.delete();
  }
});
