import {
  canvasGuideLimit,
  isCanvasGuide,
  isRulerOrigin,
  type CanvasGuide,
  type RulerOrigin,
} from '../model/canvas-guides';

export interface StagePrecision {
  rulers: boolean;
  guidesVisible: boolean;
  locked?: boolean;
  snapGuides: boolean;
  guideColor?: string;
  guides: readonly CanvasGuide[];
  origin: RulerOrigin;
  grid: boolean;
  snapGrid: boolean;
  gridSize: number;
  gridHeight?: number;
  gridStyle?: 'lines' | 'dots';
  gridColor?: string;
}

export const stageGridLimit = 4096;
export const stagePrecisionDefaults: StagePrecision = {
  rulers: true,
  guidesVisible: true,
  snapGuides: true,
  guides: [],
  origin: { x: 0, y: 0 },
  grid: false,
  snapGrid: false,
  gridSize: 20,
};
const color = (value: unknown) =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
const spacing = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= stageGridLimit
    ? value
    : undefined;

export function readStagePrecision(value: unknown): StagePrecision {
  if (!value || typeof value !== 'object') return stagePrecisionDefaults;
  const raw = value as Partial<StagePrecision>;
  const ids = new Set<string>();
  const guides: CanvasGuide[] = [];
  if (Array.isArray(raw.guides)) {
    for (const entry of raw.guides.slice(0, canvasGuideLimit)) {
      if (!isCanvasGuide(entry) || ids.has(entry.id)) continue;
      const { id, axis, position } = entry;
      guides.push({ id, axis, position });
      ids.add(id);
    }
  }
  return {
    rulers: raw.rulers !== false,
    guidesVisible: raw.guidesVisible !== false,
    locked: raw.locked === true,
    snapGuides: raw.snapGuides !== false,
    guideColor: color(raw.guideColor),
    guides,
    origin: isRulerOrigin(raw.origin)
      ? { x: raw.origin.x, y: raw.origin.y }
      : stagePrecisionDefaults.origin,
    grid: raw.grid === true,
    snapGrid: raw.snapGrid === true,
    gridSize: spacing(raw.gridSize) ?? stagePrecisionDefaults.gridSize,
    gridHeight: spacing(raw.gridHeight),
    gridStyle: raw.gridStyle === 'dots' ? 'dots' : 'lines',
    gridColor: color(raw.gridColor),
  };
}

// A guide that looks close should feel equally close at any magnification.
// Use the first candidate on ties and prefer deliberate guides to the grid.
export function stageAxisSnapCandidate(
  precision: StagePrecision,
  axis: 'x' | 'y',
  values: readonly number[],
  zoom: number,
) {
  if (!Number.isFinite(zoom) || zoom <= 0) return;
  let best: number | undefined;
  function consider(delta: number) {
    const distance = Math.abs(delta);
    if (distance * zoom <= 6 && (best === undefined || distance < Math.abs(best))) best = delta;
  }
  if (precision.snapGuides && precision.guidesVisible) {
    const direction = axis === 'x' ? 'vertical' : 'horizontal';
    for (const value of values)
      for (const guide of precision.guides) {
        if (guide.axis === direction) consider(guide.position - value);
      }
  }
  if (best === undefined && precision.snapGrid && precision.grid) {
    const step = axis === 'x' ? precision.gridSize : (precision.gridHeight ?? precision.gridSize);
    for (const value of values) consider(Math.round(value / step) * step - value);
  }
  return best;
}
export function snapStageAxis(
  precision: StagePrecision,
  axis: 'x' | 'y',
  values: readonly number[],
  zoom: number,
) {
  return stageAxisSnapCandidate(precision, axis, values, zoom) ?? 0;
}
