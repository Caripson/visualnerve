import {
  ControlButton,
  Controls,
  getViewportForBounds,
  ReactFlow,
  useReactFlow,
  useStore,
  type Viewport,
} from '@xyflow/react';
import { Maximize } from 'lucide-react';
import { useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react';
import type { SpriteInstance } from './document';

export type StudioStageCoordinates = (point: { x: number; y: number }) => {
  x: number;
  y: number;
};

function spriteBounds(sprites: readonly SpriteInstance[]) {
  if (!sprites.length) return undefined;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const { transform } of sprites) {
    const { xPx, yPx, widthPx, heightPx, rotationRad } = transform;
    const cos = Math.abs(Math.cos(rotationRad));
    const sin = Math.abs(Math.sin(rotationRad));
    const x = xPx + widthPx / 2;
    const y = yPx + heightPx / 2;
    const halfWidth = (widthPx * cos + heightPx * sin) / 2;
    const halfHeight = (heightPx * cos + widthPx * sin) / 2;
    left = Math.min(left, x - halfWidth);
    top = Math.min(top, y - halfHeight);
    right = Math.max(right, x + halfWidth);
    bottom = Math.max(bottom, y + halfHeight);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function StudioStageViewport({
  coordinates,
  sprites = [],
  stageOnly,
  drawing,
  children,
}: {
  coordinates: Ref<StudioStageCoordinates>;
  sprites?: readonly SpriteInstance[];
  stageOnly: boolean;
  drawing: boolean;
  children?: ReactNode;
}) {
  const flow = useReactFlow();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const initialFit = useRef(false);
  const savedViewport = useRef<Viewport>(undefined);
  const bounds = spriteBounds(sprites);

  useImperativeHandle(
    coordinates,
    () => (point) => flow.screenToFlowPosition(point, { snapToGrid: false }),
    [flow],
  );

  function fit() {
    if (!width || !height || !flow.viewportInitialized) return false;
    const viewport = bounds
      ? getViewportForBounds(bounds, width, height, 0.02, 1, 0.12)
      : { x: 0, y: 0, zoom: 1 };
    void flow.setViewport(viewport);
    return true;
  }

  useEffect(() => {
    if (!initialFit.current && fit()) initialFit.current = true;
    if (stageOnly && !savedViewport.current) {
      const current = flow.getViewport();
      if (fit()) savedViewport.current = current;
    } else if (!stageOnly && savedViewport.current) {
      void flow.setViewport(savedViewport.current);
      savedViewport.current = undefined;
    }
  });

  return (
    <ReactFlow
      className="studio-stage-viewport"
      minZoom={0.02}
      maxZoom={4}
      panOnDrag={!stageOnly}
      zoomOnScroll={!stageOnly}
      zoomOnDoubleClick={false}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      disableKeyboardA11y
      preventScrolling={false}
      proOptions={{ hideAttribution: true }}
    >
      {children}
      {!stageOnly && !drawing && (
        <Controls position="bottom-right" showFitView={false} showInteractive={false}>
          <ControlButton onClick={fit} title="Fit Stage" aria-label="Fit Stage">
            <Maximize aria-hidden="true" />
          </ControlButton>
        </Controls>
      )}
    </ReactFlow>
  );
}
