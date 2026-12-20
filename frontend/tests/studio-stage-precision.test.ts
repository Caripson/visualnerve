import { expect, it } from 'vitest';
import { canvasGuideLimit } from '../src/model/canvas-guides';
import {
  readStagePrecision,
  stagePrecisionDefaults,
  stageAxisSnapCandidate,
  snapStageAxis,
} from '../src/studio/stage-precision';

const guide = {
  id: '11111111-2222-3333-4444-555555555555',
  axis: 'vertical',
  position: -121.5,
} as const;
const settings = {
  ...stagePrecisionDefaults,
  guides: [guide],
  grid: true,
  snapGrid: true,
  gridHeight: 30,
};

it('uses a screen-pixel tolerance and resolves guides before a nearer grid line', () => {
  for (const zoom of [0.2, 0.5, 1, 2, 4]) {
    const at = guide.position + 6 / zoom;
    expect(stageAxisSnapCandidate({ ...settings, grid: false }, 'x', [at], zoom)).toBeCloseTo(
      -6 / zoom,
    );
    expect(
      stageAxisSnapCandidate({ ...settings, grid: false }, 'x', [at + 0.1], zoom),
    ).toBeUndefined();
  }
  expect(snapStageAxis(settings, 'x', [-120], 1)).toBe(-1.5);
  expect(stageAxisSnapCandidate(settings, 'x', [-121.5], 1)).toBe(0);
  expect(snapStageAxis(settings, 'x', [-124, -122], 1)).toBe(0.5);
  expect(snapStageAxis(settings, 'y', [-121.5], 1)).toBe(1.5);
});

it('keeps grid and snap points in Stage space when the ruler zero moves', () => {
  const moved = { ...settings, origin: { x: 12, y: -7 }, locked: true };
  expect(snapStageAxis(moved, 'x', [-120], 1)).toBe(-1.5);
  expect(snapStageAxis({ ...moved, guidesVisible: false }, 'x', [-119], 1)).toBe(-1);
  expect(snapStageAxis({ ...moved, grid: false }, 'y', [29], 1)).toBe(0);
  expect(snapStageAxis(moved, 'y', [29], 1)).toBe(1);
  expect(snapStageAxis(moved, 'x', [29], 1)).toBe(0);
  expect(snapStageAxis(moved, 'x', [59], NaN)).toBe(0);
});

it('reads only finite coordinates, distinct guides, supported colors and valid grid settings', () => {
  expect(readStagePrecision(undefined)).toEqual(stagePrecisionDefaults);
  const value = readStagePrecision({
    guides: [guide, guide, { ...guide, id: crypto.randomUUID(), position: NaN }],
    locked: 'true',
    grid: true,
    gridSize: -1,
    gridHeight: 1.75,
    gridStyle: 'unknown',
    gridColor: 'red',
    guideColor: '#ce6f56',
    origin: { x: Infinity, y: 0 },
  });
  expect(value).toMatchObject({
    guides: [guide],
    locked: false,
    grid: true,
    gridSize: 20,
    gridStyle: 'lines',
    guideColor: '#ce6f56',
    origin: { x: 0, y: 0 },
  });
  expect(value.gridColor).toBeUndefined();
  expect(value.gridHeight).toBeUndefined();
  expect(
    readStagePrecision({
      guides: Array.from({ length: canvasGuideLimit + 1 }, () => ({
        ...guide,
        id: crypto.randomUUID(),
      })),
    }).guides,
  ).toHaveLength(canvasGuideLimit);
});
