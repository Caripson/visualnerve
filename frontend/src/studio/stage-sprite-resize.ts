import {
  isSpriteEdgeOn,
  registrationShift,
  spriteMatrix,
  type SpriteRegistration,
} from './sprite-registration';
import type { SpriteInstance, SpriteOrientation, StudioCastFrame } from './document';

export type StageSpriteResizeEdge = 'right' | 'bottom';
type Transform = SpriteInstance['transform'];
type ResizeProjection = Pick<StudioCastFrame, 'widthScale' | 'heightScale'> &
  SpriteOrientation & {
    rotationRad: number;
    scale: number;
    registration?: SpriteRegistration;
  };
export type StageSpriteResizeHandle = ResizeProjection & {
  edge: StageSpriteResizeEdge;
  keepSquare: boolean;
};

export function stageSpriteResizeAmount(
  edge: StageSpriteResizeEdge,
  delta: { x: number; y: number },
  projection: ResizeProjection,
) {
  const { a, b, c, d } = spriteMatrix(projection);
  const projected = edge === 'right' ? delta.x * a + delta.y * b : delta.x * c + delta.y * d;
  return projected / projection.scale;
}

export function resizeStageSpriteTransform(
  origin: Transform,
  edge: StageSpriteResizeEdge,
  amount: number,
  { rotationRad, scale, registration, widthScale = 1, heightScale = 1 }: ResizeProjection,
  keepSquare: boolean,
): Transform | undefined {
  if (!Number.isFinite(amount) || !Number.isFinite(scale) || scale <= 0) return;
  if (Math.abs(amount) < 1e-8) return origin;
  // The handle edits the current exposure. Save the equivalent change on
  // the base box so all other exposures retain their authored proportions.
  const delta = amount / (edge === 'right' ? widthScale : heightScale);
  const widthPx =
    edge === 'right' || keepSquare
      ? Math.max(Math.min(1, origin.widthPx), origin.widthPx + delta)
      : origin.widthPx;
  const heightPx =
    edge === 'bottom' || keepSquare
      ? Math.max(Math.min(1, origin.heightPx), origin.heightPx + delta)
      : origin.heightPx;
  const halfWidthChange = (widthPx - origin.widthPx) / 2;
  const halfHeightChange = (heightPx - origin.heightPx) / 2;
  const dx = halfWidthChange * widthScale,
    dy = halfHeightChange * heightScale;
  if (isSpriteEdgeOn(origin)) return;
  const { a, b, c, d } = spriteMatrix({ ...origin, rotationRad }, scale);
  // Keep the opposite edge fixed in Stage space, then undo the change in
  // center translation caused by scaling the local registration coordinates.
  let xPx = origin.xPx + (dx * a + dy * c) - halfWidthChange;
  let yPx = origin.yPx + (dx * b + dy * d) - halfHeightChange;
  if (registration) {
    const shift = registrationShift(
      { ...origin, widthPx: 2 * dx, heightPx: 2 * dy, rotationRad },
      scale,
      registration,
    );
    xPx -= shift.xPx;
    yPx -= shift.yPx;
  }
  if (![widthPx, heightPx, xPx, yPx].every(Number.isFinite)) return;
  return { ...origin, xPx, yPx, widthPx, heightPx };
}
