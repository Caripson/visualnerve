import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import { Workspace } from '../src/storage/workspace';
import {
  placeStudioMember,
  placeStudioSpriteAtPlayhead,
  studioSpriteCastMemberChoices,
  updateStudioSprite,
  withStudioProject,
} from '../src/studio/authoring';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import {
  deleteStudioCastMember,
  pruneReleasedStudioCastOriginals,
  upsertStudioCastMember,
  type StudioCastOriginalBatch,
} from '../src/studio/cast-authoring';
import {
  createStudioCastCollection,
  importStudioCastCollection,
  validateStudioCastCollection,
} from '../src/studio/cast-collections';
import {
  getStudioProject,
  studioCastImageIds,
  validateStudioCastContent,
  type StudioPanorama,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { prepareStudioImage } from '../src/studio/images';
import { applyStudioPanorama, type PreparedStudioPanorama } from '../src/studio/panorama-authoring';
import { enableStudioSpritePhysics } from '../src/studio/physics-authoring';
import { projectStudioPlayer, validateStudioPlayerContent } from '../src/studio/player/document';
import { runtimeSpriteContent } from '../src/studio/runtime-sprites';
import { spriteRegistration } from '../src/studio/sprite-registration';

const id = () => crypto.randomUUID();

beforeEach(() => {
  vi.stubGlobal('createImageBitmap', async () => ({ width: 64, height: 32, close: vi.fn() }));
});
afterEach(() => vi.unstubAllGlobals());

async function image(color: string) {
  const buffer = encodeBitmapPng(createBitmap(64, 32, color)).slice().buffer;
  const file = new File([buffer], 'Node.png', { type: 'image/png' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => buffer });
  return prepareStudioImage(file);
}

function tour(): StudioPanorama {
  const link = { id: 1, pan: 0, tilt: 0, width: 20, height: 30 };
  return {
    kind: 'panorama',
    widthPx: 640,
    heightPx: 360,
    startNodeId: 7,
    nodes: [
      {
        id: 7,
        name: 'Hill',
        assetId: id(),
        pan: -180,
        tilt: 20,
        fieldOfView: 110,
        hotspots: [{ ...link, name: 'To coast', targetNodeId: 41 }],
      },
      {
        id: 41,
        name: 'Coast',
        assetId: id(),
        pan: 180,
        tilt: -30,
        fieldOfView: 20,
        hotspots: [{ ...link, name: 'To hill', targetNodeId: 7, disabled: true }],
      },
    ],
  };
}

async function prepared(): Promise<PreparedStudioPanorama> {
  const content = tour();
  return {
    name: 'Walk',
    content,
    images: [
      { assetId: content.nodes[0].assetId, original: await image('#339966') },
      { assetId: content.nodes[1].assetId, original: await image('#336699') },
    ],
  };
}

it('validates linked views, scoped hotspot IDs, viewport limits and angles', () => {
  const panorama = tour();
  const [a, b] = panorama.nodes;
  const [link] = a.hotspots;
  const validate = (value: unknown) => validateStudioCastContent(value, 'tour');
  validate(panorama);
  for (const patch of [
    { nodes: [] },
    { nodes: Array(33).fill(a) },
    { nodes: [a, a] },
    { nodes: [a] },
    { startNodeId: 4 },
    { widthPx: 63 },
    { heightPx: 2049 },
    { heightPx: 64.5 },
    { regPoint: { x: 0, y: 0 } },
  ])
    expect(() => validate({ ...panorama, ...patch })).toThrow();
  const changeNode = (patch: object) => validate({ ...panorama, nodes: [{ ...a, ...patch }, b] });
  for (const patch of [
    { id: 0 },
    { id: 2147483648 },
    { name: '' },
    { assetId: 'url' },
    { pan: -181 },
    { tilt: 91 },
    { fieldOfView: 19 },
    { fieldOfView: 111 },
    { hotspots: [link, link] },
    { hotspots: Array(65).fill(link) },
    { script: '' },
  ])
    expect(() => changeNode(patch)).toThrow();
  for (const patch of [
    { id: -1 },
    { id: 2147483648 },
    { name: ' ' },
    { tilt: NaN },
    { pan: Infinity },
    { width: 0 },
    { height: 181 },
    { targetNodeId: 9 },
    { disabled: 0 },
    { url: 'missing' },
  ])
    expect(() => changeNode({ hotspots: [{ ...link, ...patch }] })).toThrow();
});

it('requires 2:1, stored PNG or JPEG views and rejects missing and shadowed originals', async () => {
  const draft = await prepared();
  const blank = blankGraph('Landscape');
  const { graph, castId } = applyStudioPanorama(blank, draft);
  const project = getStudioProject(graph)!;
  const [a, b] = project.assets;
  const save = () => withStudioProject(graph, project);
  a.mime = 'image/jpeg';
  expect(save).not.toThrow();
  b.mime = 'image/webp';
  expect(save).toThrow(/2:1/);
  b.mime = 'image/png';
  b.widthPx++;
  expect(save).toThrow(/2:1/);
  b.widthPx--;
  expect(() => applyStudioPanorama(graph, draft, castId)).toThrow(/Cast changed/);
  expect(() => applyStudioPanorama(graph, draft, id(), true)).toThrow(/Cast changed/);
  expect(() => applyStudioPanorama(blank, { ...draft, images: draft.images.slice(1) })).toThrow(
    /2:1/,
  );
  const content = project.cast[0].content as StudioPanorama;
  const shadow = { assetId: a.id, original: draft.images[1].original };
  expect(() => applyStudioPanorama(graph, { ...draft, content, images: [shadow] })).toThrow(
    /distinct reference/,
  );
  expect(() => applyStudioPanorama(graph, { ...draft, content })).toThrow(/distinct reference/);
  expect(() =>
    applyStudioPanorama(blank, { ...draft, images: [...draft.images, draft.images[0]] }),
  ).toThrow(/distinct reference/);
  project.assets.pop();
  expect(save).toThrow(/2:1/);
  expect(blank.diagram.settings.studio).toBeUndefined();
});

it('deduplicates across node imports and retains stills and references reused later in a Cast batch', async () => {
  const draft = await prepared();
  const { graph, castId } = applyStudioPanorama(blankGraph('Shared'), draft);
  const source = getStudioProject(graph)!;
  const [a, b] = source.assets;
  const original = source.cast[0];
  const stillId = id();
  const shared = upsertStudioCastMember(graph, {
    id: stillId,
    name: 'Still',
    content: { kind: 'asset', assetId: a.id },
  });
  const sharedDraft = {
    ...draft,
    images: draft.images.map((item) => ({ ...item, original: draft.images[0].original })),
  };
  const replaced = applyStudioPanorama(shared, sharedDraft, castId, true).graph;
  const updated = getStudioProject(replaced)!;
  expect(updated.assets).toEqual([a]);
  expect(studioCastImageIds(updated.cast[0].content)).toEqual([a.id, a.id]);
  expect(getStudioProject(deleteStudioCastMember(replaced, castId))!.assets).toEqual([a]);
  const batch: StudioCastOriginalBatch = { source: () => source, releasedOriginals: [] };
  const restored = upsertStudioCastMember(replaced, original, batch);
  const saved = pruneReleasedStudioCastOriginals(restored, batch.releasedOriginals);
  expect(getStudioProject(saved)!.assets).toEqual([a, b]);
  const removed = deleteStudioCastMember(saved, stillId);
  expect(getStudioProject(removed)!.assets).toEqual([a, b]);
  expect(getStudioProject(deleteStudioCastMember(removed, castId))!.assets).toEqual([]);
});

it('places the viewport with a bitmap pivot, keeps its Cast projection and rejects unsupported effects', async () => {
  const { graph, castId } = applyStudioPanorama(blankGraph('View'), await prepared());
  const pivot = { x: 0, y: 0 };
  const placed = placeStudioMember(
    graph,
    castId,
    { xPx: 340, yPx: 200, anchor: 'center' },
    { pivot },
  );
  const withBody = enableStudioSpritePhysics(placed.graph, placed.spriteId);
  const project = getStudioProject(withBody)!;
  const [sprite] = project.sprites;
  const member = project.cast[0];
  expect(sprite.transform).toMatchObject({ widthPx: 640, heightPx: 360, xPx: 20, yPx: 20 });
  expect(project.bodies![0]).toMatchObject({
    type: 'static',
    // The top-left pivot is pinned to (340, 200), so the centre is (660, 380).
    pose: { xM: 6.6, yM: -3.8 },
    collider: { kind: 'rectangle', widthM: 6.4, heightM: 3.6 },
  });
  expect(runtimeSpriteContent(sprite, member.content)).toBe(member.content);
  expect(spriteRegistration(sprite, member.content)).toEqual({ point: pivot, bitmap: true });
  const update = (patch: Parameters<typeof updateStudioSprite>[2]) =>
    updateStudioSprite(placed.graph, placed.spriteId, patch);
  expect(() => update({ trails: true })).toThrow(/Trails/);
  expect(() => update({ matte: true })).toThrow(/Matte/);
  expect(() => update({ color: '#abcdef' })).toThrow();
  expect(() =>
    update({
      transform: {
        ...sprite.transform,
        quad: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ],
      },
    }),
  ).toThrow(/rectangular/);
  expect(() => update({ ink: { kind: 'blend' }, opacity: 0.5 })).not.toThrow();
  expect(studioSpriteCastMemberChoices(project, { ...sprite, trails: true })).toEqual([]);
  expect(() => deleteStudioCastMember(withBody, castId)).toThrow(/sprites/);
});

it('remaps image references only, preserving local IDs and including only the tour in the offline Player', async () => {
  const { graph, castId } = applyStudioPanorama(blankGraph('Views'), await prepared());
  const placed = placeStudioMember(graph, castId, { xPx: 0, yPx: 0 });
  const timed = placeStudioSpriteAtPlayhead(placed.graph, placed.spriteId, { frame: 0 });
  const draft = await prepared();
  draft.images[1].original = await image('#663399');
  const extra = applyStudioPanorama(timed.graph, draft).graph;
  const source = getStudioProject(extra)!;
  const panorama = source.cast[0].content as StudioPanorama;
  const clone = getStudioProject(remapStudioGraph(extra, new Map(), { clone: true }))!;
  const selection = { memberIds: [castId], behaviorIds: [] };
  const collection = createStudioCastCollection(extra, 'Walking', selection);
  expect(collection.assets).toEqual(source.assets.slice(0, 2));
  const imported = importStudioCastCollection(blankGraph('New'), collection, selection);
  for (const copy of [clone, getStudioProject(imported.graph)!]) {
    const nodes = panorama.nodes.map((node, i) => ({ ...node, assetId: copy.assets[i].id }));
    expect(copy.cast[0].content).toEqual({ ...panorama, nodes });
    expect(nodes[0].assetId).not.toBe(panorama.nodes[0].assetId);
    expect(nodes[1].assetId).not.toBe(panorama.nodes[1].assetId);
  }
  const { content, dependencies } = projectStudioPlayer(
    extra,
    { sceneIds: [source.scenes[0].id], controlIds: [], explainStepIds: [] },
    { seed: 1, durationSeconds: 5 },
  );
  expect(dependencies.assetIds).toEqual(studioCastImageIds(panorama));
  const portable = getStudioProject(validateStudioPlayerContent(content).graph)!;
  expect(portable.assets).toEqual(collection.assets);
  expect(portable.cast).toEqual([source.cast[0]]);
  collection.assets.pop();
  expect(() => validateStudioCastCollection(collection)).toThrow();
  portable.assets.pop();
  expect(() => validateStudioPlayerContent(content)).toThrow();
});

it('saves a panorama and edits its links atomically, rejects stale edits and reopens the tour', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, removeItem: vi.fn() });
  const db = new WorkspaceDatabase('panorama-' + id());
  await db.initialize();
  await db.settings.put({ key: 'storage-consent', value: true });
  const workspace = new Workspace(new Repository(db));
  try {
    await workspace.start();
    await workspace.create(blankGraph('Local'));
    const { graph, documentSession } = useEditor.getState();
    const destination = {
      diagramId: graph!.diagram.id,
      documentSession,
      workspaceIdentity: workspace.backupRestoreDestination,
    };
    const draft = await prepared();
    const version = graph!.diagram.version;
    const castId = await workspace.saveStudioPanorama(destination, version, draft);
    const current = () => useEditor.getState().graph!;
    const studio = () => getStudioProject(current())!;
    const content = structuredClone(studio().cast[0].content as StudioPanorama);
    content.startNodeId = 41;
    content.nodes[0].hotspots[0].disabled = true;
    const edit = { content, name: 'Hill walk', images: [] };
    await expect(
      workspace.saveStudioPanorama(destination, version, edit, castId),
    ).rejects.toMatchObject({ status: 409 });
    expect((studio().cast[0].content as StudioPanorama).startNodeId).toBe(7);
    await workspace.saveStudioPanorama(destination, current().diagram.version, edit, castId);
    await workspace.open(destination.diagramId);
    expect(studio().cast).toEqual([{ id: castId, name: edit.name, content }]);
    expect(studio().assets).toHaveLength(2);
  } finally {
    workspace.stop();
    useEditor.getState().setGraph(null);
    await db.delete();
  }
});
