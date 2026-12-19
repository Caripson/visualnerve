import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import { Workspace } from '../src/storage/workspace';
import {
  studioSpriteCastMemberChoices,
  updateStudioSprite,
  withStudioProject,
} from '../src/studio/authoring';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import {
  emptyStudioProject,
  getStudioProject,
  studioCastOriginalKey,
  studioInkMaskSource,
  validateStudioInk,
} from '../src/studio/document';
import {
  importStudioImage,
  placeStudioImage,
  prepareStudioImage,
  replaceStudioCastImage,
} from '../src/studio/images';

const id = () => crypto.randomUUID();

beforeEach(() => {
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close: vi.fn() }));
});
afterEach(() => vi.unstubAllGlobals());

function prepare(bytes: Uint8Array, name: string) {
  const buffer = bytes.slice().buffer;
  const file = new File([buffer], name);
  Object.defineProperty(file, 'arrayBuffer', { value: async () => buffer });
  return prepareStudioImage(file);
}
const png = (color: string) => prepare(encodeBitmapPng(createBitmap(1, 1, color)), 'Pixel.png');

async function fixture() {
  const empty = withStudioProject(blankGraph('Ink'), emptyStudioProject());
  const photo = await png('#558899');
  const base = importStudioImage(empty, photo, { name: 'Base', position: { xPx: 1, yPx: 2 } });
  const stencil = importStudioImage(base.graph, photo, { name: 'Stencil' });
  const frame = importStudioImage(stencil.graph, await png('#000000'), { name: 'Frame' });
  const jpeg = await prepare(
    new Uint8Array([255, 216, 255, 192, 0, 8, 8, 0, 1, 0, 1, 1, 255, 217]),
    'Other.jpg',
  );
  const other = importStudioImage(frame.graph, jpeg);
  const graph = other.graph;
  const project = getStudioProject(graph)!;
  const spriteId = base.spriteId!;
  const sceneId = id(),
    channelId = id();
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount: 20 });
  project.channels.push({ id: channelId, sceneId, name: 'Photos' });
  project.spans.push({
    id: id(),
    spriteId,
    channelId,
    firstFrame: 0,
    endFrame: 12,
    castFrames: [{ frame: 4, castId: frame.castId }],
  });
  const ink = { kind: 'mask', castId: stencil.castId } as const;
  return { graph, project, base, stencil, frame, jpeg, other, spriteId, ink };
}

it('allows separate originals backed by identical PNG bytes and filters the original picker by Cast identity', async () => {
  const { graph, spriteId, base, stencil, frame, ink } = await fixture();
  expect(stencil.assetId).toBe(base.assetId);
  const copy = placeStudioImage(graph, base.castId, { xPx: 3, yPx: 4 }, { ink });
  const saved = getStudioProject(updateStudioSprite(copy.graph, spriteId, { ink }))!;
  expect(saved.sprites[1].ink).toEqual(ink);
  expect(saved.sprites[1].ink).not.toBe(ink);
  const choices = studioSpriteCastMemberChoices(saved, saved.sprites[0]);
  expect(choices.map((m) => m.id)).toEqual([base.castId, frame.castId]);
  expect(() => updateStudioSprite(copy.graph, copy.spriteId, { castId: stencil.castId })).toThrow(
    /compatible/,
  );
  expect(() =>
    updateStudioSprite(graph, spriteId, { ink: { kind: 'mask', castId: frame.castId } }),
  ).toThrow(/different Cast member/);
});

it('rejects replacing any required PNG with JPEG and leaves the shared original intact', async () => {
  const { graph, spriteId, base, stencil, frame, ink, jpeg } = await fixture();
  const masked = updateStudioSprite(graph, spriteId, { ink });
  const before = structuredClone(masked);
  for (const { castId } of [base, stencil, frame])
    expect(() => replaceStudioCastImage(masked, castId, jpeg)).toThrow(/PNG/);
  expect(masked).toEqual(before);
  const replacement = replaceStudioCastImage(masked, stencil.castId, await png('#ffffff'));
  const saved = getStudioProject(replacement.graph)!;
  expect(saved.cast[0].content).toEqual({ kind: 'asset', assetId: base.assetId });
  expect(saved.cast[1].content).toEqual({ kind: 'asset', assetId: replacement.assetId });
  expect(saved.sprites[0].ink).toEqual(ink);
});

it('keeps Blend on a mixed sequence while refusing pixel effects on its later JPEG exposure', async () => {
  const { graph, spriteId, frame, jpeg, other } = await fixture();
  const mixed = replaceStudioCastImage(graph, frame.castId, jpeg).graph;
  const blended = updateStudioSprite(mixed, spriteId, { opacity: 0.3, ink: { kind: 'blend' } });
  const project = getStudioProject(blended)!;
  expect(studioSpriteCastMemberChoices(project, project.sprites[0])).toContainEqual(
    project.cast.find(({ id }) => id === other.castId),
  );
  for (const ink of [
    { kind: 'notCopy' },
    { kind: 'backgroundTransparent', color: '#ffffff' },
    { kind: 'lighten', foreground: '#000000', background: '#ffffff' },
    { kind: 'darken', foreground: '#000000', background: '#ffffff' },
  ] as const)
    expect(() => updateStudioSprite(blended, spriteId, { ink })).toThrow(/Score frames/);
  const reset = updateStudioSprite(blended, spriteId, { ink: null });
  expect(getStudioProject(reset)?.sprites[0]).toEqual({
    ...getStudioProject(mixed)!.sprites[0],
    opacity: 0.3,
  });
});

it('guards Inspector drafts against changed originals, masks and Matte and persists the reviewed Ink', async () => {
  const { graph } = await fixture();
  const db = new WorkspaceDatabase('ink-' + id());
  await db.initialize();
  await db.settings.put({ key: 'storage-consent', value: true });
  const workspace = new Workspace(new Repository(db));
  try {
    await workspace.start();
    await workspace.create(graph);
    const { graph: saved, documentSession } = useEditor.getState();
    const destination = { diagramId: saved!.diagram.id, documentSession };
    const current = () => getStudioProject(useEditor.getState().graph!)!;
    const [base, stencil, frame] = current().cast;
    const spriteId = current().sprites[0].id;
    const mask = { kind: 'mask', castId: stencil.id } as const;
    function review() {
      const { content } = current().cast[0];
      return {
        assetId: content.kind === 'asset' ? content.assetId : undefined,
        maskSource: studioInkMaskSource(current(), mask),
        matte: current().sprites[0].matte,
        ink: current().sprites[0].ink,
      };
    }
    const setMask = (draft: ReturnType<typeof review>) =>
      workspace.saveStudioSpriteProperty(destination, spriteId, 'ink', mask, null, base.id, draft);
    async function replace(castId: string, color: string) {
      await workspace.saveStudioCastAsset(
        { ...destination, workspaceIdentity: workspace.backupRestoreDestination },
        { kind: 'image', original: await png(color) },
        { castId, originalKey: studioCastOriginalKey(current(), castId)! },
      );
    }
    const first = review();
    await replace(stencil.id, '#123456');
    await expect(setMask(first)).rejects.toMatchObject({ status: 409 });
    const beforeOriginal = review();
    await replace(base.id, '#abcdef');
    await expect(setMask(beforeOriginal)).rejects.toMatchObject({ status: 409 });
    const beforeMask = review();
    await setMask(beforeMask);
    const setMatte = (draft: ReturnType<typeof review>) =>
      workspace.saveStudioSpriteProperty(
        destination,
        spriteId,
        'matte',
        true,
        false,
        base.id,
        draft,
      );
    await expect(setMatte(beforeMask)).rejects.toMatchObject({ status: 409 });
    await expect(
      workspace.saveStudioSpriteProperty(
        destination,
        spriteId,
        'castId',
        frame.id,
        base.id,
        base.id,
        beforeMask,
      ),
    ).rejects.toMatchObject({ status: 409 });
    await setMatte(review());
    expect(current().sprites[0].matte).toBe(true);
    expect(current().sprites[0]).not.toHaveProperty('ink');
    await expect(setMask(beforeMask)).rejects.toMatchObject({ status: 409 });
    await setMask(review());
    await workspace.open(destination.diagramId);
    expect(current().sprites[0].ink).toEqual(mask);
    expect(current().sprites[0]).not.toHaveProperty('matte');
  } finally {
    workspace.stop();
    useEditor.getState().setGraph(null);
    await db.delete();
  }
});

it('requires both RGB colors and rejects foreign fields or invalid color mask modes', () => {
  const colors = { foreground: '#1E2D32', background: '#ffd7be' };
  const mask = { kind: 'mask', castId: id() };
  for (const kind of ['lighten', 'darken']) {
    expect(() => validateStudioInk({ kind, ...colors }, 'ink')).not.toThrow();
    for (const fields of [
      { foreground: colors.foreground },
      { background: colors.background },
      { ...colors, background: '#FFF' },
      { ...colors, foreground: '#000000ff' },
      { ...colors, colorMode: 'rgb' },
      { ...colors, castId: mask.castId },
    ])
      expect(() => validateStudioInk({ kind, ...fields }, 'ink')).toThrow();
  }
  for (const colorMode of [true, 'RGB', null, '', 0])
    expect(() => validateStudioInk({ ...mask, colorMode }, 'ink')).toThrow();
  expect(() => validateStudioInk({ ...mask, ...colors }, 'ink')).toThrow();
});
