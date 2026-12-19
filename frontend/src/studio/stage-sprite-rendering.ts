import { quadMatrix3d, spriteCorners } from './sprite-quad';
import { hasSpriteOrientation, isSpriteEdgeOn, spriteMatrix } from './sprite-registration';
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

/** CSS and SVG use the same linear transform around the registered box center.
 * Unoriented sprites keep their existing rotate/scale transforms. */
export function stageSpriteMatrix(transform: SpriteInstance['transform'], scale: number) {
  if (transform.quad) return quadMatrix3d(transform, scale);
  if (!hasSpriteOrientation(transform)) return;
  const { a, b, c, d } = spriteMatrix(transform, scale);
  return `matrix(${a}, ${b}, ${c}, ${d}, 0, 0)`;
}

export function stageSpriteIntersectsFrame(
  frame: Pick<StudioStageFrame, 'widthPx' | 'heightPx'>,
  transform: SpriteInstance['transform'],
  scale: number,
) {
  const { xPx, yPx, widthPx, heightPx } = transform;
  const frameX = frame.widthPx / 2;
  const frameY = frame.heightPx / 2;
  const spriteX = (widthPx * scale) / 2;
  const spriteY = (heightPx * scale) / 2;
  if (spriteX <= 0 || spriteY <= 0 || isSpriteEdgeOn(transform)) return false;
  if (transform.quad) {
    // Test the frame axes first, then the four projected edge normals.
    const corners = spriteCorners(transform, scale);
    if (
      corners.every((p) => p.x <= 0) ||
      corners.every((p) => p.x >= frame.widthPx) ||
      corners.every((p) => p.y <= 0) ||
      corners.every((p) => p.y >= frame.heightPx)
    )
      return false;
    return corners.every((p, i) => {
      const q = corners[(i + 1) % 4];
      const nx = q.y - p.y,
        ny = p.x - q.x;
      const extent = frameX * Math.abs(nx) + frameY * Math.abs(ny);
      const offsets = corners.map((v) => (v.x - frameX) * nx + (v.y - frameY) * ny);
      return Math.min(...offsets) < extent && Math.max(...offsets) > -extent;
    });
  }
  const dx = xPx + widthPx / 2 - frameX;
  const dy = yPx + heightPx / 2 - frameY;
  const { a, b, c, d } = spriteMatrix(transform);
  const det = Math.abs(a * d - b * c);

  // Test the two frame axes and the normals of the two sprite edges.
  // The normals no longer coincide with the other edge when skewed.
  return (
    Math.abs(dx) < frameX + spriteX * Math.abs(a) + spriteY * Math.abs(c) &&
    Math.abs(dy) < frameY + spriteX * Math.abs(b) + spriteY * Math.abs(d) &&
    Math.abs(dx * d - dy * c) < spriteX * det + frameX * Math.abs(d) + frameY * Math.abs(c) &&
    Math.abs(dy * a - dx * b) < spriteY * det + frameX * Math.abs(b) + frameY * Math.abs(a)
  );
}
