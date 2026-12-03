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
import { useImperativeHandle, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';
import { resizedCanvasViewport } from '../canvas/navigation';
import type { SpriteInstance } from './document';

export type StudioStageCoordinates = (point: { x: number; y: number }) => {
  x: number;
  y: number;
};

type StageSize = { width: number; height: number };
type StageCamera = {
  automatic: boolean;
  size?: StageSize;
  fullscreen?: { viewport: Viewport; size?: StageSize };
};

const emptySprites: readonly SpriteInstance[] = [];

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

function fittedStageViewport(sprites: readonly SpriteInstance[], size: StageSize): Viewport {
  const bounds = spriteBounds(sprites);
  return bounds
    ? getViewportForBounds(bounds, size.width, size.height, 0.02, 1, 0.12)
    : { x: 0, y: 0, zoom: 1 };
}

export function StudioStageViewport({
  coordinates,
  sprites = emptySprites,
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
  const camera = useRef<StageCamera>({ automatic: true });
  const authoredSprites = useRef(sprites);

  useImperativeHandle(
    coordinates,
    () => (point) => flow.screenToFlowPosition(point, { snapToGrid: false }),
    [flow],
  );

  useLayoutEffect(() => {
    authoredSprites.current = sprites;
  }, [sprites]);

  useLayoutEffect(() => {
    if (!width || !height || !flow.viewportInitialized) return;
    const state = camera.current;
    const nextSize = { width, height };
    const restored = stageOnly ? undefined : state.fullscreen;
    if (restored) {
      state.fullscreen = undefined;
      state.size = restored.size;
      if (drawing) void flow.setViewport(restored.viewport);
    }
    if (drawing) return;

    if (stageOnly && !state.fullscreen) {
      state.fullscreen = { viewport: flow.getViewport(), size: state.size };
      state.size = undefined;
    }
    const previousSize = state.size;
    const resized = previousSize?.width !== width || previousSize.height !== height;
    if (!resized && !restored) return;

    const previous = restored?.viewport;
    let viewport: Viewport;
    if (previous && !resized) viewport = previous;
    else if (stageOnly || state.automatic || !previousSize)
      viewport = fittedStageViewport(authoredSprites.current, nextSize);
    else viewport = resizedCanvasViewport(previous ?? flow.getViewport(), previousSize, nextSize);

    state.size = nextSize;
    void flow.setViewport(viewport);
  }, [drawing, flow, height, stageOnly, width]);

  const fit = () => {
    if (!width || !height || !flow.viewportInitialized) return;
    const size = { width, height };
    camera.current.automatic = true;
    camera.current.size = size;
    void flow.setViewport(fittedStageViewport(sprites, size));
  };

  const useManualCamera = () => {
    camera.current.automatic = false;
  };

  return (
    <ReactFlow
      className="studio-stage-viewport"
      minZoom={0.02}
      maxZoom={4}
      onMove={(event) => {
        if (event && !stageOnly) useManualCamera();
      }}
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
        <Controls
          position="bottom-right"
          showFitView={false}
          showInteractive={false}
          onZoomIn={useManualCamera}
          onZoomOut={useManualCamera}
        >
          <ControlButton onClick={fit} title="Fit Stage" aria-label="Fit Stage">
            <Maximize aria-hidden="true" />
          </ControlButton>
        </Controls>
      )}
    </ReactFlow>
  );
}
