import { registrationShift, spriteRotation, type SpriteRegistration } from './sprite-registration';
import type { SpriteInstance } from './document';

export type StageSpriteResizeEdge = 'right' | 'bottom';
type Transform = SpriteInstance['transform'];
type ResizeProjection = { rotationRad: number; scale: number; registration?: SpriteRegistration };

export function stageSpriteResizeAmount(
  edge: StageSpriteResizeEdge,
  delta: { x: number; y: number },
  { rotationRad, scale }: ResizeProjection,
) {
  const { cos, sin } = spriteRotation(rotationRad);
  const projected =
    edge === 'right' ? delta.x * cos + delta.y * sin : delta.y * cos - delta.x * sin;
  return projected / scale;
}

export function resizeStageSpriteTransform(
  origin: Transform,
  edge: StageSpriteResizeEdge,
  amount: number,
  { rotationRad, scale, registration }: ResizeProjection,
  keepSquare: boolean,
): Transform | undefined {
  if (!Number.isFinite(amount) || !Number.isFinite(scale) || scale <= 0) return;
  if (Math.abs(amount) < 1e-8) return origin;
  const widthPx =
    edge === 'right' || keepSquare
      ? Math.max(Math.min(1, origin.widthPx), origin.widthPx + amount)
      : origin.widthPx;
  const heightPx =
    edge === 'bottom' || keepSquare
      ? Math.max(Math.min(1, origin.heightPx), origin.heightPx + amount)
      : origin.heightPx;
  const halfWidthChange = (widthPx - origin.widthPx) / 2;
  const halfHeightChange = (heightPx - origin.heightPx) / 2;
  const { cos, sin } = spriteRotation(rotationRad);
  // Keep the opposite edge fixed in Stage space, then undo the change in
  // center translation caused by scaling the local registration coordinates.
  let xPx = origin.xPx + scale * (halfWidthChange * cos - halfHeightChange * sin) - halfWidthChange;
  let yPx =
    origin.yPx + scale * (halfWidthChange * sin + halfHeightChange * cos) - halfHeightChange;
  if (registration) {
    const shift = registrationShift(
      { widthPx: widthPx - origin.widthPx, heightPx: heightPx - origin.heightPx, rotationRad },
      scale,
      registration,
    );
    xPx -= shift.xPx;
    yPx -= shift.yPx;
  }
  if (![widthPx, heightPx, xPx, yPx].every(Number.isFinite)) return;
  return { ...origin, xPx, yPx, widthPx, heightPx };
}
