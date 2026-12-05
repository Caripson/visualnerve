import type { SpriteInstance } from './document';

export type StageSpriteResizeEdge = 'right' | 'bottom';
type Transform = SpriteInstance['transform'];
type ResizeProjection = { rotationRad: number; scale: number };

export function stageSpriteResizeAmount(
  edge: StageSpriteResizeEdge,
  delta: { x: number; y: number },
  { rotationRad, scale }: ResizeProjection,
) {
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  const projected =
    edge === 'right' ? delta.x * cos + delta.y * sin : delta.y * cos - delta.x * sin;
  return projected / scale;
}

export function resizeStageSpriteTransform(
  origin: Transform,
  edge: StageSpriteResizeEdge,
  amount: number,
  { rotationRad, scale }: ResizeProjection,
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
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  // The rendered rotation and scale pivot around the center. Keep the opposite edge fixed.
  const xPx =
    origin.xPx + scale * (halfWidthChange * cos - halfHeightChange * sin) - halfWidthChange;
  const yPx =
    origin.yPx + scale * (halfWidthChange * sin + halfHeightChange * cos) - halfHeightChange;
  if (![widthPx, heightPx, xPx, yPx].every(Number.isFinite)) return;
  return { ...origin, xPx, yPx, widthPx, heightPx };
}
