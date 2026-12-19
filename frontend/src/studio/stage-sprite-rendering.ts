import { spriteRotation } from './sprite-registration';
import { topicInk } from '../ui/colors';
import type { CastContent, SpriteInstance, StudioStageFrame } from './document';

export const stageButtonFontWeight = 600;
export const stageSpriteHighlightStrokePx = 2;

export function stageSpritePaint(
  content: CastContent,
  width: number,
  height: number,
  animatedFill?: string,
) {
  const shape = content.kind === 'shape' ? content.style : undefined;
  const authoredText = content.kind === 'text' ? content.style : undefined;
  const fill =
    animatedFill ??
    shape?.fill ??
    authoredText?.background ??
    (authoredText?.color ? topicInk(authoredText.color) : undefined);
  const hasText =
    content.kind === 'text' || content.kind === 'button' || content.kind === 'chartNode';
  const textStyle =
    hasText && !authoredText?.color && fill && /^#[\da-f]{6}$/i.test(fill)
      ? { ...authoredText, color: topicInk(fill) }
      : authoredText;
  const maximumStroke = Math.min(width, height) / 2;
  const strokeWidthPx =
    shape?.strokeWidthPx === undefined ? undefined : Math.min(shape.strokeWidthPx, maximumStroke);
  return {
    fill,
    stroke: authoredText?.background === 'transparent' ? 'transparent' : shape?.stroke,
    strokeWidthPx,
    paddingPx: strokeWidthPx === undefined ? undefined : Math.min(8, maximumStroke - strokeWidthPx),
    textStyle,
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
  const { cos, sin } = spriteRotation(rotationRad);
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
