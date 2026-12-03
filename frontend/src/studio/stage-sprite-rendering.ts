import type { CastContent, SpriteInstance, StudioStageFrame } from './document';

export const stageButtonFontWeight = 600;

export function stageSpritePaint(
  content: CastContent,
  width: number,
  height: number,
  animatedFill?: string,
) {
  const shape = content.kind === 'shape' ? content.style : undefined;
  const maximumStroke = Math.min(width, height) / 2;
  const strokeWidthPx =
    shape?.strokeWidthPx === undefined ? undefined : Math.min(shape.strokeWidthPx, maximumStroke);
  return {
    fill: animatedFill ?? shape?.fill,
    stroke: shape?.stroke,
    strokeWidthPx,
    paddingPx: strokeWidthPx === undefined ? undefined : Math.min(8, maximumStroke - strokeWidthPx),
    textStyle: content.kind === 'text' ? content.style : undefined,
  };
}

export function stageSpriteIntersectsFrame(
  frame: Pick<StudioStageFrame, 'widthPx' | 'heightPx'>,
  { xPx, yPx, widthPx, heightPx, rotationRad }: SpriteInstance['transform'],
  scale: number,
) {
  const frameX = frame.widthPx / 2;
  const frameY = frame.heightPx / 2;
  const spriteX = (widthPx * scale) / 2;
  const spriteY = (heightPx * scale) / 2;
  if (spriteX <= 0 || spriteY <= 0) return false;
  const dx = xPx + widthPx / 2 - frameX;
  const dy = yPx + heightPx / 2 - frameY;
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  const absCos = Math.abs(cos);
  const absSin = Math.abs(sin);

  // Test for separation along both frame axes and both rotated sprite axes.
  return (
    Math.abs(dx) < frameX + spriteX * absCos + spriteY * absSin &&
    Math.abs(dy) < frameY + spriteX * absSin + spriteY * absCos &&
    Math.abs(dx * cos + dy * sin) < spriteX + frameX * absCos + frameY * absSin &&
    Math.abs(-dx * sin + dy * cos) < spriteY + frameX * absSin + frameY * absCos
  );
}
