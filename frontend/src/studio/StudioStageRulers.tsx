import { ViewportPortal, useStore, useViewport } from '@xyflow/react';
import type { CSSProperties, ReactNode } from 'react';
import { canvasRulerSize, CanvasRulerLayer } from '../canvas/CanvasRulers';
import type { StagePrecision } from './stage-precision';
import './stage-rulers.css';

// The stroke is visible over artwork, but its hit area sits behind the sprites.
// Even far out on a zoomed Stage, a snapped handle must still own its next drag.
function GuideTargets({ children, precision }: { children: ReactNode; precision: StagePrecision }) {
  const { x, y, zoom } = useViewport();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  return (
    <ViewportPortal>
      <div
        className="canvas-ruler-layer studio-stage-guide-targets nopan"
        style={
          {
            width,
            height,
            transform: 'translate(' + -x / zoom + 'px,' + -y / zoom + 'px) scale(' + 1 / zoom + ')',
            '--canvas-ruler-size': (precision.rulers ? canvasRulerSize : 0) + 'px',
            '--guide-color': precision.guideColor,
          } as CSSProperties
        }
      >
        <div className="canvas-guide-area">{children}</div>
      </div>
    </ViewportPortal>
  );
}

export function StudioStageRulers({
  precision,
  change,
  drawing,
}: {
  precision: StagePrecision;
  change: (patch: Partial<StagePrecision>) => void;
  drawing: boolean;
}) {
  const { rulers, guidesVisible, guides, origin } = precision;
  if (!rulers && !guidesVisible) return null;
  return (
    <CanvasRulerLayer
      className="studio-stage-rulers"
      guideTargets={(buttons) =>
        guidesVisible && guides.length > 0 ? (
          <GuideTargets precision={precision}>{buttons}</GuideTargets>
        ) : null
      }
      key={`${rulers}/${guidesVisible}/${drawing}/${precision.locked}`}
      describe={(name, guide) =>
        `Stage ${name.charAt(0).toLowerCase()}${name.slice(1)}${guide ? ' px' : ''}`
      }
      drawing={drawing}
      rulers={rulers}
      locked={precision.locked}
      guideColor={precision.guideColor}
      guidesVisible={guidesVisible}
      guides={guides}
      origin={origin}
      changeOrigin={(origin) => change({ origin })}
      changeGuides={(_, edit) => change({ guides: edit(guides), guidesVisible: true })}
    />
  );
}
