import type { SpriteInstance } from './document';
import { spriteQuadBounds } from './sprite-quad';
import {
  registeredTransform,
  spriteMatrix,
  spriteOrientation,
  type SpriteRegistration,
} from './sprite-registration';
import { studioCastFrameTransform } from './sprite-properties';
import { snapStageAxis, stageAxisSnapCandidate, type StagePrecision } from './stage-precision';
import { resizeStageSpriteTransform, type StageSpriteResizeHandle } from './stage-sprite-resize';

type Transform = SpriteInstance['transform'];
type Point = { x: number; y: number };

/** The displayed transform includes the Cast exposure and the registration shift. */
export function stageSpriteAnchors(
  transform: Transform,
  scale: number,
  registration?: SpriteRegistration,
) {
  const box = spriteQuadBounds(transform, scale);
  const x = transform.xPx + transform.widthPx / 2;
  const y = transform.yPx + transform.heightPx / 2;
  const { a, b, c, d } = spriteMatrix(transform, scale);
  const dx = ((registration?.point.x ?? 0.5) - 0.5) * transform.widthPx;
  const dy = ((registration?.point.y ?? 0.5) - 0.5) * transform.heightPx;
  return { ...box, x: x + a * dx + c * dy, y: y + b * dx + d * dy };
}

export function snapStageSpriteMove(
  anchors: ReturnType<typeof stageSpriteAnchors>,
  delta: Point,
  precision: StagePrecision,
  zoom: number,
) {
  function move(axis: 'x' | 'y', from: number, to: number) {
    const distance = delta[axis];
    // Do not pull a straight drag sideways, or nudge a sprite returned to its start.
    if (!distance) return 0;
    const values = [from, to, anchors[axis]].map((value) => value + distance);
    const result = distance + snapStageAxis(precision, axis, values, zoom);
    return Math.abs(result) < 1e-8 ? 0 : result;
  }
  return { x: move('x', anchors.left, anchors.right), y: move('y', anchors.top, anchors.bottom) };
}

function resizedBounds(size: Transform, handle: StageSpriteResizeHandle) {
  const exposed = studioCastFrameTransform(
    { ...size, ...spriteOrientation(handle), rotationRad: handle.rotationRad },
    handle,
  );
  return spriteQuadBounds(
    registeredTransform(exposed, handle.scale, handle.registration),
    handle.scale,
  );
}

export function stageSpriteDragResize(
  origin: Transform,
  handle: StageSpriteResizeHandle,
  amount: number,
  precision?: StagePrecision,
  zoom = 1,
) {
  const resize = (value: number) =>
    resizeStageSpriteTransform(origin, handle.edge, value, handle, handle.keepSquare);
  const size = resize(amount);
  if (!size) return;
  const raw = { amount, size };
  if (!precision || size === origin) return raw;
  const guides = precision.guidesVisible && precision.snapGuides && precision.guides.length > 0;
  const grid = precision.grid && precision.snapGrid;
  if (!guides && !grid) return raw;
  // Beyond the minimum size, the pointer and the moving edge no longer coincide.
  const actual =
    handle.edge === 'right'
      ? (size.widthPx - origin.widthPx) * (handle.widthScale ?? 1)
      : (size.heightPx - origin.heightPx) * (handle.heightScale ?? 1);
  if (Math.abs(actual - amount) > 1e-8) return raw;
  const before = resizedBounds(origin, handle);
  const after = resizedBounds(size, handle);
  // A handle moves along one local axis. The changing outer edges can be on
  // either side after rotation or reflection, and both dimensions can change.
  const shift = (edge: keyof typeof before) => after[edge] - before[edge];
  const horizontal = Math.abs(shift('left')) > Math.abs(shift('right')) ? 'left' : 'right';
  const vertical = Math.abs(shift('top')) > Math.abs(shift('bottom')) ? 'top' : 'bottom';
  const travel = Math.max(
    Math.abs(amount * handle.scale),
    Math.abs(shift(horizontal)),
    Math.abs(shift(vertical)),
  );
  // A single degree of freedom means a guide on either axis wins over both grid axes.
  const modes =
    guides && grid
      ? [
          { ...precision, snapGrid: false },
          { ...precision, snapGuides: false },
        ]
      : [precision];
  for (const mode of modes) {
    let best: typeof raw | undefined;
    for (const edge of [horizontal, vertical] as const) {
      const distance = shift(edge);
      if (Math.abs(distance) < 1e-8) continue;
      // Keep snap tolerance in screen pixels even for nearly parallel guides.
      const axis = edge === horizontal ? 'x' : 'y';
      const offset = stageAxisSnapCandidate(
        mode,
        axis,
        [after[edge]],
        (zoom * travel) / Math.abs(distance),
      );
      if (offset === undefined) continue;
      const change = (amount * offset) / distance;
      if (best && Math.abs(change) >= Math.abs(best.amount - amount)) continue;
      const snapped = amount + change;
      const adjusted = resize(snapped);
      // A deformed quad can switch its outermost corner mid-drag.
      if (adjusted && Math.abs(resizedBounds(adjusted, handle)[edge] - after[edge] - offset) < 1e-7)
        best = { amount: snapped, size: adjusted };
    }
    if (best) return best;
  }
  return raw;
}
