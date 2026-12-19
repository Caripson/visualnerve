import type { CastContent } from './document';
import { stageSpritePaint } from './stage-sprite-rendering';

/** Draw a Cast shape inside its local Stage box, including the inset outline. */
export function StudioCastFrameShape({
  content,
  width,
  height,
  color,
  matte,
}: {
  content: Extract<CastContent, { kind: 'shape' }>;
  width: number;
  height: number;
  color?: string;
  matte?: boolean;
}) {
  const paint = stageSpritePaint(content, width, height, color);
  const strokeWidth = paint.strokeWidthPx ?? 1;
  const style = {
    strokeWidth,
    stroke: paint.stroke ?? 'var(--border)',
    fill: paint.fill ?? 'var(--surface)',
  };
  const w = Math.max(0, width - strokeWidth),
    h = Math.max(0, height - strokeWidth);
  return content.shape === 'ellipse' ? (
    <ellipse cx={width / 2} cy={height / 2} rx={w / 2} ry={h / 2} {...style} />
  ) : (
    <rect
      x={strokeWidth / 2}
      y={strokeWidth / 2}
      width={w}
      height={h}
      rx={matte ? 0 : 5}
      {...style}
    />
  );
}
