import { afterEach, expect, it, vi } from 'vitest';
import { blankGraph, type Graph } from '../src/model/types';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import {
  emptyStudioProject,
  getStudioProject,
  validateStudioProject,
} from '../src/studio/document';
import {
  importStudioImage,
  prepareStudioImage,
  replaceStudioCastImage,
  setStudioImagePalette,
} from '../src/studio/images';
import { indexedBytes } from './studio-e2e/indexed-png-fixture';

const colors = ['#010000', '#fedcba', '#010000', '#000000'];
const source = indexedBytes(4, 1, new Uint8Array([0, 1, 2, 3]), colors, [255, 255, 0, 128]);
const regPoint = { x: 0.125, y: 1.5 };

async function prepare(bytes: Uint8Array = source, width = 4) {
  const buffer = bytes.slice().buffer;
  const file = new File([buffer], 'Tile');
  Object.defineProperty(file, 'arrayBuffer', { value: async () => buffer });
  vi.stubGlobal('createImageBitmap', async () => ({ width, height: 1, close() {} }));
  return prepareStudioImage(file);
}

afterEach(() => vi.unstubAllGlobals());

function movie(withPalette = true) {
  const graph = blankGraph('Tiles');
  const project = emptyStudioProject();
  if (withPalette) {
    project.paletteCastId = crypto.randomUUID();
    project.cast.push({
      id: project.paletteCastId,
      name: 'Movie',
      content: { kind: 'palette', colors: ['#020000', '#000000', '#FEDCBA'] },
    });
  }
  graph.diagram.settings.studio = project;
  return graph;
}

function member(graph: Graph, castId: string) {
  return getStudioProject(graph)!.cast.find((item) => item.id === castId)!;
}

function importPalette(useAsMovie: boolean) {
  return {
    mode: 'import' as const,
    paletteId: crypto.randomUUID(),
    name: '  Tile palette  ',
    useAsMovie,
  };
}

it('keeps the original and clears only the mapping when restoring colors', async () => {
  const { graph, assetId, castId, spriteId } = importStudioImage(movie(), await prepare(), {
    palette: { mode: 'original' },
    position: { xPx: 1, yPx: 2 },
    regPoint,
  });
  const project = getStudioProject(graph)!;
  const before = structuredClone(project);
  expect(member(graph, castId).content).toEqual({ kind: 'asset', assetId, regPoint });
  expect(project.sprites).toMatchObject([{ id: spriteId, castId }]);
  expect(setStudioImagePalette(graph, castId, { mode: 'original' })).toBe(graph);
  const mapped = setStudioImagePalette(graph, castId, { mode: 'index' });
  expect(member(mapped, castId).content).toEqual({
    kind: 'asset',
    assetId,
    regPoint,
    paletteIndices: [0, 1, 2, 3],
  });
  expect(setStudioImagePalette(mapped, castId, { mode: 'index' })).toBe(mapped);
  const restored = setStudioImagePalette(mapped, castId, { mode: 'original' });
  expect(getStudioProject(restored)).toEqual(before);
  expect(project).toEqual(before);
});

it.each([false, true])(
  'imports distinct RGB slots as a movie palette (existing base %s)',
  async (hasBase) => {
    const graph = movie(hasBase);
    const before = structuredClone(graph);
    const palette = importPalette(true);
    const imported = importStudioImage(graph, await prepare(), { palette });
    const project = getStudioProject(imported.graph)!;
    expect(project.paletteCastId).toBe(palette.paletteId);
    expect(member(imported.graph, palette.paletteId)).toEqual({
      id: palette.paletteId,
      name: 'Tile palette',
      content: { kind: 'palette', colors: ['#010000', '#fedcba', '#000000'] },
    });
    expect(member(imported.graph, imported.castId).content).toMatchObject({
      paletteIndices: [0, 1, 0, 2],
    });
    expect(project.assets).toMatchObject([{ data: Buffer.from(source).toString('base64') }]);
    expect(project.cast.slice(0, -2)).toEqual(getStudioProject(graph)!.cast);
    expect(graph).toEqual(before);
    expect(() => setStudioImagePalette(imported.graph, imported.castId, palette)).toThrow(
      expect.objectContaining({ status: 409 }),
    );
  },
);

it.each([false, true])(
  'can import into Cast without changing the movie or image (existing base %s)',
  async (hasBase) => {
    const imported = importStudioImage(movie(hasBase), await prepare(), {
      palette: { mode: hasBase ? 'nearest' : 'original' },
    });
    const project = getStudioProject(imported.graph)!;
    const palette = importPalette(false);
    const next = setStudioImagePalette(imported.graph, imported.castId, palette);
    const updated = getStudioProject(next)!;
    expect(updated.paletteCastId).toBe(project.paletteCastId);
    expect(updated.cast.slice(0, -1)).toEqual(project.cast);
    expect(updated.cast.at(-1)).toMatchObject({
      id: palette.paletteId,
      content: { kind: 'palette', colors: ['#010000', '#fedcba', '#000000'] },
    });
    expect(updated.assets).toBe(project.assets);
  },
);

it('breaks nearest ties by movie order, shares source bytes and drops stale indices on replacement', async () => {
  const image = await prepare();
  const first = importStudioImage(movie(), image, { palette: { mode: 'nearest' }, regPoint });
  const second = importStudioImage(first.graph, image, { palette: { mode: 'index' } });
  expect(second.assetId).toBe(first.assetId);
  const shared = getStudioProject(second.graph)!;
  expect(shared.assets).toHaveLength(1);
  // Both #010000 slots are equally far from #020000 and #000000, even with zero alpha.
  expect(member(second.graph, first.castId).content).toMatchObject({
    paletteIndices: [0, 2, 0, 1],
  });
  expect(member(second.graph, second.castId).content).toMatchObject({
    paletteIndices: [0, 1, 2, 3],
  });
  expect(replaceStudioCastImage(second.graph, first.castId, image).graph).toBe(second.graph);
  const painted = await prepare(encodeBitmapPng(createBitmap(4, 1)));
  const replaced = replaceStudioCastImage(second.graph, first.castId, painted);
  expect(member(replaced.graph, first.castId).content).toEqual({
    kind: 'asset',
    assetId: replaced.assetId,
    regPoint,
  });
  expect(member(replaced.graph, second.castId)).toEqual(member(second.graph, second.castId));
  const assets = getStudioProject(replaced.graph)!.assets;
  expect(assets).toHaveLength(2);
  expect(assets[0]).toBe(shared.assets[0]);
});

it('requires a movie palette for index and nearest modes and accepts monochrome sources for both', async () => {
  const mono = await prepare(indexedBytes(1, 1, new Uint8Array([0]), ['#000000']), 1);
  for (const mode of ['index', 'nearest'] as const) {
    const graph = movie(false);
    expect(() => importStudioImage(graph, mono, { palette: { mode } })).toThrow(/movie palette/);
    expect(getStudioProject(graph)!.assets).toEqual([]);
    const imported = importStudioImage(movie(), mono, { palette: { mode } });
    expect(member(imported.graph, imported.castId).content).toMatchObject({
      paletteIndices: mode === 'index' ? [0] : [1],
    });
  }
  expect(() => importStudioImage(movie(), mono, { palette: importPalette(true) })).toThrow(
    /two distinct colors/,
  );
});

function validateMapping(graph: Graph, castId: string, paletteIndices: unknown) {
  const project = getStudioProject(graph)!;
  const cast = project.cast.map((m) =>
    m.id === castId ? { ...m, content: { ...m.content, paletteIndices } } : m,
  );
  return validateStudioProject({ ...project, cast }, graph);
}

it('validates slot counts, sparse arrays and integer ranges, including before a movie palette exists', async () => {
  const { graph, castId } = importStudioImage(movie(false), await prepare());
  const sparse = [0, 1, 2, 3];
  delete sparse[1];
  for (const invalid of [
    null,
    undefined,
    '0123',
    [],
    [0, 1, 2],
    [0, 1, 2, 3, 4],
    Array(257).fill(0),
    sparse,
    [0, 1, -1, 3],
    [0, 256, 2, 3],
    [0, 0.5, 2, 3],
    [0, '1', 2, 3],
  ]) {
    expect(() => validateMapping(graph, castId, invalid)).toThrow(
      expect.objectContaining({
        status: 422,
        issues: [
          expect.objectContaining({ path: expect.stringMatching(/\.paletteIndices(\.\d+)?$/) }),
        ],
      }),
    );
  }
  expect(validateMapping(graph, castId, [255, 0, 255, 1])).toBeDefined();
});

it.each([
  ['JPEG', new Uint8Array([255, 216, 255, 192, 0, 8, 8, 0, 1, 0, 1, 1, 255, 217])],
  ['RGBA PNG', encodeBitmapPng(createBitmap(1, 1))],
  [
    'grayscale PNG',
    Uint8Array.from(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
        'base64',
      ),
    ),
  ],
] as const)('rejects palette operations and persisted mappings on a %s', async (_label, bytes) => {
  const { graph, castId } = importStudioImage(movie(), await prepare(bytes, 1));
  expect(() => setStudioImagePalette(graph, castId, { mode: 'index' })).toThrow(/indexed PNG/);
  expect(() => setStudioImagePalette(graph, castId, importPalette(true))).toThrow(/indexed PNG/);
  expect(() => validateMapping(graph, castId, [0])).toThrow(/indexed PNG/);
});
