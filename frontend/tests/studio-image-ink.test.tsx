import { fireEvent, render, screen } from '@testing-library/react';
import { createHash } from 'node:crypto';
import type { ReactNode } from 'react';
import { vi, it, expect } from 'vitest';
import { blankGraph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import { createBitmap, encodeBitmapPng, setPixel } from '../src/studio/bitmap';
import {
  emptyStudioProject,
  type StudioAssetV1,
  type StudioSpriteInk,
  type StudioFilmLoop,
} from '../src/studio/document';
import { decodeRgbaPng } from '../src/studio/matte-png';
import { studioInkError, studioInkPixels, studioInkSurface } from '../src/studio/sprite-matte';
import { studioInkArtwork } from '../src/studio/sprite-ink-artwork';
import { createSpriteHitTest } from '../src/studio/sprite-hits';
import { studioStageFrameSVG } from '../src/studio/stage-frame-export';
import { captureStudioStageTheme } from '../src/studio/stage-projection';
import { StudioStageSprites } from '../src/studio/StudioStageSprites';
import StudioSpaceToTime from '../src/studio/StudioSpaceToTime';

vi.mock('@xyflow/react', () => ({
  ViewportPortal: ({ children }: { children: ReactNode }) => children,
  useStore: () => 1,
  useReactFlow: () => ({ screenToFlowPosition: (p: unknown) => p }),
}));

function png(id: string, colors: string[], width = colors.length): StudioAssetV1 {
  const image = createBitmap(width, colors.length / width);
  colors.forEach((value, i) => setPixel(image, { x: i % width, y: Math.floor(i / width) }, value));
  const bytes = encodeBitmapPng(image);
  return {
    id,
    mime: 'image/png',
    formatVersion: 1,
    encoding: 'base64',
    widthPx: image.width,
    heightPx: image.height,
    data: Buffer.from(bytes).toString('base64'),
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

const mask = { kind: 'mask', castId: 'alpha' } as const;
const key = { kind: 'backgroundTransparent', color: '#cD1a42' } as const;
const frame = { widthPx: 160, heightPx: 90, background: 'transparent' as const };
const transform = { xPx: 0, yPx: 0, widthPx: 120, heightPx: 40, rotationRad: 0 };

function projectFor(ink: StudioSpriteInk) {
  const project = emptyStudioProject();
  const tile = png('tile', ['#ffffff', '#cd1a42', '#0a3299']);
  const separate = png('mask', ['#000000', '#808080', '#ffffff']);
  project.assets = [tile, separate];
  project.cast = [
    { id: 'src', name: 'Image', content: { kind: 'asset', assetId: tile.id } },
    { id: 'alpha', name: 'Mask image', content: { kind: 'asset', assetId: separate.id } },
  ];
  project.sprites = [
    { id: 'fg', name: 'Layer', castId: 'src', opacity: 0.6, transform: { ...transform }, ink },
  ];
  return project;
}
const alpha = (rgba: Uint8ClampedArray) => Array.from(rgba).filter((_, i) => i % 4 === 3);

it('multiplies two alpha channels by inverse Rec.709 luminance and rounds only at the end', () => {
  const source = png('tile', [
    '#ffffff',
    '#fc7710',
    '#bcac1c80',
    '#ffffff',
    '#ffff00',
    '#ffffff',
    '#28290200',
    '#ffffff',
    '#010101',
  ]);
  const coverage = png('m', [
    '#000000',
    '#808080',
    '#80808080',
    '#ff0000',
    '#00ff00',
    '#0000ff',
    '#000000',
    '#00000000',
    '#ffffff',
  ]);
  const before = structuredClone([source, coverage]);
  const pixels = studioInkPixels(source, mask, coverage);
  expect(alpha(pixels)).toEqual([255, 127, 32, 201, 73, 237, 0, 0, 0]);
  expect(studioInkSurface(source, mask, coverage).outline).toMatchObject({
    ink: [{ left: 0, top: 0, right: 6, bottom: 1 }],
    holes: [{ left: 6, top: 0, right: 9, bottom: 1 }],
  });
  expect([source, coverage]).toEqual(before);
});
it('maps different mask dimensions by the nearest original pixel center in both axes', () => {
  const source = png('tile', Array(9).fill('#ffffff'), 3);
  const separate = png('m', ['#000000', '#ffffff', '#ffffff', '#000000'], 2);
  expect(alpha(studioInkPixels(source, mask, separate))).toEqual([
    255, 0, 0, 0, 255, 255, 0, 255, 255,
  ]);
});
it('distinguishes a selected key from legacy white Matte and keeps alpha for Not Copy', () => {
  const source = png('tile', ['#ffffff', '#cd1a42', '#cd1a4380', '#ffffff00']);
  expect(alpha(studioInkPixels(source, key))).toEqual([255, 0, 128, 0]);
  const invert = studioInkPixels(source, { kind: 'notCopy' });
  expect(Array.from(invert)).toEqual([
    0, 0, 0, 255, 50, 229, 189, 255, 50, 229, 188, 128, 0, 0, 0, 0,
  ]);
  expect(studioInkSurface(source, { kind: 'notCopy' }).outline).toBeUndefined();
  expect(studioInkError(source, { kind: 'blend' })).toBeUndefined();
});
it('refreshes encoded artwork and contours when Paint changes a mask or source under the same ID', () => {
  const p = projectFor(mask);
  const cast = new Map(p.cast.map((member) => [member.id, member]));
  const assets = new Map(p.assets.map((asset) => [asset.id, asset]));
  const [source, m] = p.assets;
  const art = () => studioInkArtwork(p.sprites[0], source, cast, assets)!;
  const initial = art();
  expect(art().outline).toBe(initial.outline);
  expect(studioInkError(source, mask)).toMatch(/PNG/);
  Object.assign(m, png(m.id, ['#ffffff', '#ffffff', '#000000']));
  expect(art().png).not.toEqual(initial.png);
  expect(art().outline?.ink).toEqual([{ left: 2, top: 0, right: 3, bottom: 1 }]);
  Object.assign(source, png(source.id, ['#aa6600', '#000000', '#ffff0000']));
  expect(art().outline?.ink).toEqual([]);
  m.data = m.data.replace(/^./, 'X');
  expect(studioInkError(source, mask, m)).toMatch(/PNG/);
  expect(() => art()).toThrow(/PNG/);
});
it('uses the sampled Score image and the mask for two-way hit testing under reflection', () => {
  const p = projectFor(mask);
  p.assets.push(png('other', ['#ffffff00', '#111111', '#ffffff']));
  p.cast.push(
    { id: 'other', name: 'Next', content: { kind: 'asset', assetId: 'other' } },
    { id: 'probe', name: 'Probe', content: { kind: 'shape', shape: 'rectangle' } },
  );
  p.sprites.push({
    id: 'probe',
    name: 'Probe',
    castId: 'probe',
    matte: true,
    opacity: 1,
    transform,
  });
  let current = 'src';
  const compare = createSpriteHitTest(p, (id) => (id === 'fg' ? current : undefined));
  const tile = { transform: { ...transform, flipH: true }, scale: 1 };
  function check(xPx: number) {
    const needle = { transform: { ...transform, widthPx: 6, heightPx: 6, xPx, yPx: 11 }, scale: 1 };
    const hit = compare('probe', needle, 'fg', tile);
    expect(compare('fg', tile, 'probe', needle).intersects).toBe(hit.intersects);
    return hit.within;
  }
  expect([check(15), check(55), check(95)]).toEqual([false, true, true]);
  current = 'other';
  expect([check(15), check(55), check(95)]).toEqual([false, true, false]);
  p.sprites[0].ink = key;
  current = 'src';
  expect([check(15), check(55), check(95)]).toEqual([true, false, true]);
});
it('draws the same masked and keyed PNGs on Stage and standalone SVG without replacing sibling placements', () => {
  const project = projectFor(mask);
  const shared = project.sprites[0];
  for (const ink of [key, { kind: 'notCopy' }, { kind: 'blend' }] as const)
    project.sprites.push({ ...shared, id: ink.kind, ink });
  shared.color = '#a0ff00';
  const { container } = render(
    <StudioStageSprites
      project={project}
      graph={blankGraph('Layer')}
      interactive={false}
      selection=""
      choose={vi.fn()}
    />,
  );
  const svg = studioStageFrameSVG({
    project,
    frame,
    chart: { diagramName: 'Stage', nodeTitles: new Map() },
    theme: captureStudioStageTheme(),
  });
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const images = [...container.querySelectorAll('img')].map((img) => img.src);
  expect([...doc.querySelectorAll('image')].map((img) => img.getAttribute('href'))).toEqual(images);
  expect(images).toHaveLength(4);
  expect(images[3]).toBe('data:image/png;base64,' + project.assets[0].data);
  expect(doc.querySelector('feColorMatrix')?.getAttribute('values')).toEqual(
    container.querySelector('feColorMatrix')?.getAttribute('values'),
  );
  const read = (index: number) => {
    const data = images[index].split(',')[1];
    return decodeRgbaPng({
      ...project.assets[0],
      data,
      byteLength: Buffer.from(data, 'base64').length,
    });
  };
  expect(alpha(read(0))).toEqual([255, 127, 0]);
  expect(alpha(read(1))).toEqual([255, 0, 255]);
  expect(Array.from(read(2).slice(0, 4))).toEqual([0, 0, 0, 255]);
  const targets = container.querySelectorAll<HTMLElement>('[data-stage-matte]');
  expect(targets).toHaveLength(2);
  expect(targets[0].style.clipPath).toContain('M0 0H80V40H0Z');
  expect(targets[1].style.clipPath).toContain('M80 0H120V40H80Z');
  expect(doc.getElementById('matte-0')?.firstElementChild?.getAttribute('d')).toEqual(
    'M0 0H80V40H0Z',
  );
});
it('applies local ink and mask references inside shared Film Loops', () => {
  const project = projectFor(mask);
  const loop: StudioFilmLoop = {
    kind: 'filmLoop',
    loop: true,
    audio: false,
    framing: 'scale',
    bounds: { xPx: 0, yPx: 0, widthPx: 120, heightPx: 40 },
    source: {
      scene: { id: 'scene', name: 'Scene', frameCount: 1 },
      stageLayerOrder: 'sprite',
      sprites: project.sprites,
      tracks: [],
      channels: [{ id: 'ch', name: 'Channel', sceneId: 'scene' }],
      spans: [{ id: 'span', spriteId: 'fg', channelId: 'ch', firstFrame: 0, endFrame: 1 }],
      audioClips: [],
    },
  };
  project.cast.push({ id: 'film', name: 'Film', content: loop });
  project.sprites = [{ id: 'placement', castId: 'film', name: 'Film', transform, opacity: 1 }];
  const { container } = render(
    <StudioStageSprites
      project={project}
      graph={blankGraph('Film')}
      interactive={false}
      selection=""
      choose={vi.fn()}
    />,
  );
  const svg = studioStageFrameSVG({
    project,
    frame,
    chart: { diagramName: 'Film', nodeTitles: new Map() },
    theme: captureStudioStageTheme(),
  });
  const layer = container.querySelector<HTMLElement>('[data-film-layer]')!;
  expect(layer.style.clipPath).toContain('M0 0H80V40H0Z');
  expect(svg).toContain(layer.querySelector('img')!.src);
});

it('projects holes with the four corners before testing the other sprite', () => {
  const project = projectFor(mask);
  const fg = project.sprites[0];
  fg.transform.quad = [
    { x: 0.25, y: 0.25 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const probe = {
    ...fg,
    id: 'probe',
    ink: key,
    transform: { ...transform, widthPx: 6, heightPx: 6, yPx: 16 },
  };
  project.sprites.push(probe);
  const test = createSpriteHitTest(project);
  const at = (xPx: number) =>
    test('probe', { transform: { ...probe.transform, xPx }, scale: 1 }, 'fg', {
      transform: fg.transform,
      scale: 1,
    });
  expect(at(2).intersects).toBe(false);
  expect(at(50)).toMatchObject({ intersects: true, within: true, matte: true });
  expect(at(110).intersects).toBe(false);
});

it('previews the same ink across exposures in Space to Time', () => {
  const uuid = () => crypto.randomUUID();
  const project = emptyStudioProject(),
    sceneId = uuid(),
    maskId = uuid();
  project.scenes.push({ id: sceneId, name: 'Motion', frameCount: 20 });
  const maskAsset = png(uuid(), ['#000000', '#808080', '#ffffff']);
  project.assets.push(maskAsset);
  project.cast.push({
    id: maskId,
    name: 'Mask',
    content: { kind: 'asset', assetId: maskAsset.id },
  });
  for (const [i, color] of ['#ffcc11', '#ffaa22'].entries()) {
    const channelId = uuid(),
      castId = uuid(),
      spriteId = uuid();
    const source = png(uuid(), [color, '#ffffff', '#112233']);
    project.assets.push(source);
    project.cast.push({ id: castId, name: color, content: { kind: 'asset', assetId: source.id } });
    project.sprites.push({
      id: spriteId,
      name: color,
      castId,
      opacity: 1,
      transform: { ...transform, xPx: i * 120 },
      ink: { kind: 'mask', castId: maskId },
    });
    project.channels.push({ id: channelId, sceneId, name: color });
    project.spans.push({ id: uuid(), spriteId, channelId, firstFrame: 0, endFrame: 4 });
  }
  const graph = withStudioProject(blankGraph('Motion', 'freeform'), project);
  render(
    <StudioSpaceToTime
      graph={graph}
      sceneId={sceneId}
      spanIds={project.spans.map((s) => s.id)}
      onSave={vi.fn()}
      onCancel={vi.fn()}
    />,
  );
  const preview = screen.getByRole('img', { name: 'Motion preview' });
  const cast = new Map(project.cast.map((m) => [m.id, m]));
  const assets = new Map(project.assets.map((a) => [a.id, a]));
  for (let i = 0; i < 2; i++) {
    fireEvent.click(screen.getByRole('button', { name: 'Preview step ' + (i + 1) }));
    const ink = studioInkArtwork(project.sprites[i], project.assets[i + 1], cast, assets);
    expect(preview.querySelector('image')).toHaveAttribute(
      'href',
      'data:image/png;base64,' + ink!.png,
    );
    expect(preview.querySelector('clipPath > path')).toHaveAttribute('d', 'M0 0H80V40H0Z');
  }
});
