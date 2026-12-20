import { ViewportPortal, useStore, useViewport } from '@xyflow/react';
import type { StagePrecision } from './stage-precision';

// Avoid subpixel moiré when zoomed out. Every displayed line remains an
// exact multiple of the configured spacing, including outside the frame.
function period(size: number, zoom: number) {
  const step = size * zoom;
  return step * 2 ** Math.max(0, Math.ceil(Math.log2(5 / step)));
}

export function StudioStageGrid({ precision }: { precision: StagePrecision }) {
  const { x, y, zoom } = useViewport();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  if (!width || !height || !(zoom > 0)) return null;
  const w = period(precision.gridSize, zoom);
  const h = period(precision.gridHeight ?? precision.gridSize, zoom);
  const dots = precision.gridStyle === 'dots';
  const line = 'currentColor 0 1px, transparent 1px';
  return (
    <ViewportPortal>
      <div
        aria-hidden="true"
        className="studio-stage-grid"
        style={{
          position: 'absolute',
          pointerEvents: 'none',
          zIndex: -3,
          width,
          height,
          transformOrigin: '0 0',
          transform: 'translate(' + -x / zoom + 'px,' + -y / zoom + 'px) scale(' + 1 / zoom + ')',
          color: precision.gridColor ?? '#526d62',
          opacity: dots ? 0.48 : 0.18,
          backgroundImage: dots
            ? 'radial-gradient(circle at center, currentColor 1.15px, transparent 1.4px)'
            : 'linear-gradient(90deg, ' + line + '), linear-gradient(180deg, ' + line + ')',
          backgroundSize: w + 'px ' + h + 'px',
          backgroundPosition: x - (dots ? w / 2 : 0.5) + 'px ' + (y - (dots ? h / 2 : 0.5)) + 'px',
        }}
      />
    </ViewportPortal>
  );
}
