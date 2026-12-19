import { useLayoutEffect, useRef } from 'react';
import type { StageInkLayer } from './stage-frame-export';

/** The renderer returns a cropped bitmap in Stage space. Keep the native
 * transformed element directly above it for focus, hit tests and editing. */
export function StageInkCanvas({
  layer,
  spriteId,
  zIndex,
}: {
  layer: StageInkLayer;
  spriteId: string;
  zIndex?: number;
}) {
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const target = host.current!;
    target.replaceChildren(layer.canvas);
    return () => {
      target.replaceChildren();
    };
  }, [layer]);
  return (
    <span
      aria-hidden="true"
      ref={host}
      data-stage-ink-layer={spriteId}
      style={{
        position: 'absolute',
        left: layer.x,
        top: layer.y,
        width: layer.canvas.width,
        height: layer.canvas.height,
        pointerEvents: 'none',
        lineHeight: 0,
        zIndex,
      }}
    />
  );
}
