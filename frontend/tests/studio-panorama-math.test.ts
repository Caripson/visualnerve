import { expect, it } from 'vitest';
import type { StudioPanoramaHotspot, StudioPanoramaNode } from '../src/studio/document';
import {
  movePanorama,
  panoramaAngles,
  panoramaHotspotAt,
  panoramaHotspotRect,
  panoramaLens,
  panoramaNode,
  panoramaView,
  wrapPan,
} from '../src/studio/panorama';
import { renderPanorama } from '../src/studio/panorama-render';

const square = { width: 200, height: 200 };
const centre = { x: 100, y: 100 };
const link: StudioPanoramaHotspot = {
  id: 17,
  name: 'Lookout',
  pan: 0,
  tilt: 0,
  width: 60,
  height: 30,
  targetNodeId: 3,
};
const node: StudioPanoramaNode = {
  id: 8,
  name: 'Station',
  assetId: crypto.randomUUID(),
  pan: 0,
  tilt: 0,
  fieldOfView: 90,
  hotspots: [link],
};
const view = panoramaView(node);

it('resolves a non-sequential start ID and moves the camera without changing the saved view', () => {
  const second = { ...node, id: 3, pan: 170, tilt: -30, fieldOfView: 46 };
  const tour = {
    kind: 'panorama' as const,
    startNodeId: second.id,
    nodes: [node, second],
    widthPx: 200,
    heightPx: 200,
  };
  const camera = panoramaView(panoramaNode(tour));
  expect(camera).toEqual({ nodeId: 3, pan: 170, tilt: -30, fieldOfView: 46 });
  expect(panoramaNode(tour, 8)).toBe(node);
  expect(() => panoramaNode(tour, 2)).toThrow(/missing/);
  expect(movePanorama(camera, { pan: 190, tilt: 93, fieldOfView: 12 })).toEqual({
    nodeId: 3,
    pan: -170,
    tilt: 90,
    fieldOfView: 20,
  });
  expect(movePanorama(camera, { tilt: -95, fieldOfView: 150 })).toEqual({
    nodeId: 3,
    pan: 170,
    tilt: -90,
    fieldOfView: 110,
  });
  expect(camera).toEqual(panoramaView(second));
  expect([-1261, -180, 180, 541].map(wrapPan)).toEqual([179, -180, -180, -179]);
});

it('uses vertical FOV, positive tilt upward and the opposite longitude beyond the pole', () => {
  const wide = { width: 400, height: 200 };
  expect(panoramaLens(view, wide).focal).toBeCloseTo(100);
  const camera = movePanorama(view, { pan: 170, tilt: 60 });
  expect(panoramaAngles(view, wide, { x: 300, y: 100 }).pan).toBeCloseTo(45);
  expect(panoramaAngles(view, wide, { x: 200, y: 0 }).tilt).toBeCloseTo(45);
  const above = panoramaAngles(camera, square, { x: 100, y: 0 });
  expect(above.pan).toBeCloseTo(-10);
  expect(above.tilt).toBeCloseTo(75);
  const below = panoramaAngles(camera, square, { x: 100, y: 200 });
  expect(below.pan).toBeCloseTo(170);
  expect(below.tilt).toBeCloseTo(15);
});

it('finds enabled hotspots on either side of the seam, returning zero outside the viewport or link', () => {
  const seam = { ...link, pan: 179, width: 16 };
  const source = {
    ...node,
    hotspots: [{ ...seam, id: 2, disabled: true }, seam, { ...seam, id: 3 }],
  };
  const camera = movePanorama(view, { pan: -178 });
  const find = (x: number, y = 100) => panoramaHotspotAt(source, camera, square, { x, y });
  expect(find(100)).toBe(17);
  expect(find(90)).toBe(17);
  expect(find(115)).toBe(0);
  expect(find(95, 40)).toBe(0);
  const cover = { ...node, hotspots: [{ ...link, width: 180, height: 180 }] };
  expect(panoramaHotspotAt(cover, view, square, { x: 0, y: 0 })).toBe(17);
  for (const point of [
    { x: -1, y: 0 },
    { x: 0, y: -1 },
    { x: 200, y: 99 },
    { x: 99, y: 200 },
  ])
    expect(panoramaHotspotAt(cover, view, square, point)).toBe(0);
});

it('distinguishes a projected bounding rectangle from its curved hit region', () => {
  const rect = panoramaHotspotRect(node, link.id, view, square);
  const x = 100 * Math.tan(Math.PI / 6);
  const y = (100 * Math.tan(Math.PI / 12)) / Math.cos(Math.PI / 6);
  expect(rect.left).toBeCloseTo(100 - x);
  expect(rect.right).toBeCloseTo(100 + x);
  expect(rect.top).toBeCloseTo(100 - y);
  expect(rect.bottom).toBeCloseTo(100 + y);
  expect(panoramaHotspotAt(node, view, square, centre)).toBe(link.id);
  expect(panoramaHotspotAt(node, view, square, { x: 100, y: 70 })).toBe(0);
  expect(panoramaHotspotAt(node, view, square, { x: 155, y: 70 })).toBe(link.id);
});

it('clips bounds at visible edges, including covering, wrapped, missing and rear-facing links', () => {
  const empty = { left: 0, top: 0, right: 0, bottom: 0 };
  const bounds = (patch: Partial<StudioPanoramaHotspot>) =>
    panoramaHotspotRect({ ...node, hotspots: [{ ...link, ...patch }] }, link.id, view, square);
  expect(panoramaHotspotRect(node, 404, view, square)).toEqual(empty);
  expect(bounds({ pan: 180 })).toEqual(empty);
  expect(bounds({ width: 180, height: 180 })).toEqual({ left: 0, top: 0, right: 200, bottom: 200 });
  const side = bounds({ pan: 60 });
  expect(side.left).toBeCloseTo(100 + 100 * Math.tan(Math.PI / 6));
  expect(side.right).toBeCloseTo(200);
  const top = bounds({ tilt: 45 });
  expect(top.top).toBeCloseTo(0);
  expect(top.bottom).toBeCloseTo(100 - 100 * Math.tan(Math.PI / 6));
  const seam = { ...node, hotspots: [{ ...link, pan: -180 }] };
  const wrapped = panoramaHotspotRect(seam, link.id, { ...view, pan: 180 }, square);
  expect(wrapped.left).toBeCloseTo(bounds({}).left);
  expect(wrapped.right).toBeCloseTo(bounds({}).right);
});

function pixels(width: number, height: number): ImageData {
  return { width, height, colorSpace: 'srgb', data: new Uint8ClampedArray(width * height * 4) };
}

it('keeps the color of a translucent seam next to transparent black', () => {
  const texture = pixels(2, 1);
  texture.data.set([210, 100, 10, 255]);
  const out = pixels(1, 1);
  renderPanorama(texture, view, out);
  expect([...out.data]).toEqual([210, 100, 10, 128]);
});

it('interpolates pixel centres across the longitude seam and clamps latitude at both poles', () => {
  const texture = pixels(8, 4);
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 8; x++)
      texture.data.set([x * 30, y * 80, x === 7 ? 200 : 0, 255], 4 * (8 * y + x));
  const out = pixels(1, 1);
  function sample(pan: number, tilt = 0) {
    renderPanorama(texture, { ...view, pan, tilt }, out);
    return [...out.data];
  }
  expect(sample(0)).toEqual([105, 120, 0, 255]);
  expect(sample(157.5, 90)).toEqual([210, 0, 200, 255]);
  expect(sample(-157.5, -90)).toEqual([0, 240, 0, 255]);
  expect(sample(180)).toEqual([105, 120, 100, 255]);
  expect(sample(-180)).toEqual(sample(180));
  expect(sample(168.75)).toEqual([158, 120, 150, 255]);
});

it('samples the same directions that hit testing reports across a tilted, non-square viewport', () => {
  const texture = pixels(32, 16);
  // Linear red and green ramps encode longitude and latitude in the texture.
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 32; x++)
      texture.data.set([8 * x + 4, 16 * y + 8, 80, 255], 4 * (y * 32 + x));
  const out = pixels(13, 9);
  const camera = { ...view, pan: 15, tilt: -20, fieldOfView: 65 };
  renderPanorama(texture, camera, out);
  for (let y = 0; y < out.height; y++)
    for (let x = 0; x < out.width; x++) {
      const { pan, tilt } = panoramaAngles(camera, out, { x: x + 0.5, y: y + 0.5 });
      const offset = (y * out.width + x) * 4;
      expect(out.data[offset]).toBe(Math.round(128 + (pan * 256) / 360));
      expect(out.data[offset + 1]).toBe(Math.round(128 - (tilt * 256) / 180));
    }
});
