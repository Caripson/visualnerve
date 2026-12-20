import {
  ControlButton,
  Controls,
  getViewportForBounds,
  ReactFlow,
  ViewportPortal,
  useReactFlow,
  useStore,
  type Viewport,
} from '@xyflow/react';
import { Maximize } from 'lucide-react';
import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react';
import { spriteCorners } from './sprite-quad';
import { resizedCanvasViewport } from '../canvas/navigation';
import {
  isSpriteEdgeOn,
  registeredTransform,
  spriteRegistration,
  spriteMatrix,
} from './sprite-registration';
import type { CastMember, SpriteInstance, StudioStageFrame } from './document';
import type { StudioStageCollider } from './stage-projection';
import { useStagePointers, type StagePointerRoute } from './stage-pointer';
import { StudioStageMotionPath, type StudioStageMotionPathProps } from './StudioStageMotionPath';
import './stage-viewport.css';

export type StudioStageCoordinates = (point: { x: number; y: number }) => {
  x: number;
  y: number;
};

type StageSize = { width: number; height: number; inset?: number };
export type StudioStageBounds = Pick<
  SpriteInstance['transform'],
  'xPx' | 'yPx' | 'widthPx' | 'heightPx'
>;
type StageCamera = {
  automatic: boolean;
  size?: StageSize;
  frame?: StageSize;
  preview?: Viewport;
  beforeDraftFit?: Viewport;
  draftSize?: StageSize;
};

const emptySprites: readonly SpriteInstance[] = [];
const stageMinZoom = 0.02;
const framedStageMinZoom = 0.001;
const colliderStageMinZoom = 1e-8;

function editingBounds(
  sprites: readonly SpriteInstance[],
  frame?: StageSize,
  collider?: StudioStageCollider,
  cast?: readonly CastMember[],
) {
  if (!sprites.length && !frame && !collider) return undefined;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const include = (
    x: number,
    y: number,
    width: number,
    height: number,
    matrix = spriteMatrix({ rotationRad: 0 }),
  ) => {
    const { a, b, c, d } = matrix;
    const halfWidth = (width * Math.abs(a) + height * Math.abs(c)) / 2;
    const halfHeight = (width * Math.abs(b) + height * Math.abs(d)) / 2;
    left = Math.min(left, x - halfWidth);
    top = Math.min(top, y - halfHeight);
    right = Math.max(right, x + halfWidth);
    bottom = Math.max(bottom, y + halfHeight);
  };
  const members = new Map(cast?.map((m) => [m.id, m.content]));
  for (const sprite of sprites) {
    if (isSpriteEdgeOn(sprite.transform)) continue;
    const transform = registeredTransform(
      sprite.transform,
      1,
      spriteRegistration(sprite, members.get(sprite.castId)),
    );
    if (transform.quad) {
      for (const { x, y } of spriteCorners(transform)) include(x, y, 0, 0);
      continue;
    }
    const { xPx, yPx, widthPx, heightPx } = transform;
    include(xPx + widthPx / 2, yPx + heightPx / 2, widthPx, heightPx, spriteMatrix(transform));
  }
  if (frame) include(frame.width / 2, frame.height / 2, frame.width, frame.height);
  if (collider)
    include(
      collider.centerX,
      collider.centerY,
      collider.width,
      collider.height,
      spriteMatrix({ rotationRad: collider.kind === 'circle' ? 0 : collider.rotationRad }),
    );
  if (left === Infinity) return undefined;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function fittedStageViewport(
  sprites: readonly SpriteInstance[],
  size: StageSize,
  frame?: StageSize,
  collider?: StudioStageCollider,
  cast?: readonly CastMember[],
): Viewport {
  const bounds = editingBounds(sprites, frame, collider, cast);
  const inset = size.inset ?? 0;
  if (!bounds) return { x: inset, y: inset, zoom: 1 };
  const fit = getViewportForBounds(
    bounds,
    Math.max(1, size.width - inset),
    Math.max(1, size.height - inset),
    collider ? colliderStageMinZoom : frame ? framedStageMinZoom : stageMinZoom,
    1,
    0.12,
  );
  return { ...fit, x: fit.x + inset, y: fit.y + inset };
}

function containedStageViewport(frame: StageSize, size: StageSize): Viewport {
  const zoom = Math.min(size.width / frame.width, size.height / frame.height);
  return {
    x: (size.width - frame.width * zoom) / 2,
    y: (size.height - frame.height * zoom) / 2,
    zoom,
  };
}

function containStageBounds(
  current: Viewport,
  { width, height, inset = 0 }: StageSize,
  { xPx, yPx, widthPx, heightPx }: StudioStageBounds,
): Viewport {
  const left = current.x + xPx * current.zoom;
  const top = current.y + yPx * current.zoom;
  if (
    left >= inset &&
    top >= inset &&
    left + widthPx * current.zoom <= width &&
    top + heightPx * current.zoom <= height
  )
    return current;

  const usableWidth = Math.max(1, width - inset);
  const usableHeight = Math.max(1, height - inset);
  const zoom = Math.min(current.zoom, usableWidth / widthPx, usableHeight / heightPx);
  const paddingX = Math.max(0, Math.min(8, (usableWidth - widthPx * zoom) / 2));
  const paddingY = Math.max(0, Math.min(8, (usableHeight - heightPx * zoom) / 2));
  return {
    x: Math.min(
      Math.max(current.x, inset + paddingX - xPx * zoom),
      width - paddingX - (xPx + widthPx) * zoom,
    ),
    y: Math.min(
      Math.max(current.y, inset + paddingY - yPx * zoom),
      height - paddingY - (yPx + heightPx) * zoom,
    ),
    zoom,
  };
}

function StageFrameSurface({ background }: Pick<StudioStageFrame, 'background'>) {
  const zoom = useStore((state) => state.transform[2]);
  return (
    <ViewportPortal>
      <div
        className="studio-stage-frame"
        data-stage-frame=""
        aria-hidden="true"
        style={{ backgroundColor: background, outlineWidth: 1.5 / zoom }}
      />
    </ViewportPortal>
  );
}

export function StudioStageViewport({
  coordinates,
  rulerInset = 0,
  pointers,
  sprites = emptySprites,
  cast,
  focusSprite,
  stageOnly,
  drawing,
  draftBounds,
  frame,
  collider,
  presentation = false,
  motionPath,
  children,
}: {
  coordinates: Ref<StudioStageCoordinates>;
  rulerInset?: number;
  pointers?: StagePointerRoute;
  sprites?: readonly SpriteInstance[];
  cast?: readonly CastMember[];
  focusSprite?: { spriteId: string };
  stageOnly: boolean;
  drawing: boolean;
  draftBounds?: StudioStageBounds;
  frame?: StudioStageFrame;
  collider?: StudioStageCollider;
  presentation?: boolean;
  motionPath?: StudioStageMotionPathProps;
  children?: ReactNode;
}) {
  const flow = useReactFlow();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const stage = useRef<HTMLDivElement>(null);
  const focused = useRef<typeof focusSprite>(undefined);
  const camera = useRef<StageCamera>({ automatic: true });
  const fitTargets = useRef({ sprites, collider, cast });
  const frameWidth = frame?.widthPx;
  const frameHeight = frame?.heightPx;
  const audience = !!frame && (presentation || stageOnly);
  const fixedCamera = audience || stageOnly;
  const authoring = drawing || !!draftBounds;
  const background = pointers?.targets.has('');
  useStagePointers(stage, pointers, (point) =>
    flow.screenToFlowPosition(point, { snapToGrid: false }),
  );

  useImperativeHandle(
    coordinates,
    () => (point) => flow.screenToFlowPosition(point, { snapToGrid: false }),
    [flow],
  );

  useLayoutEffect(() => {
    fitTargets.current = { sprites, collider, cast };
  }, [sprites, collider, cast]);

  useLayoutEffect(() => {
    if (!width || !height || !flow.viewportInitialized) return;
    const state = camera.current;
    const nextSize = { width, height, inset: rulerInset };
    const targets = fitTargets.current;
    const frameSize =
      frameWidth && frameHeight ? { width: frameWidth, height: frameHeight } : undefined;
    if (fixedCamera) {
      state.preview ??= flow.getViewport();
      void flow.setViewport(
        audience && frameSize
          ? containedStageViewport(frameSize, nextSize)
          : fittedStageViewport(targets.sprites, nextSize, undefined, undefined, targets.cast),
      );
      return;
    }

    const preview = state.preview;
    state.preview = undefined;
    if (draftBounds) {
      const current = flow.getViewport();
      const resized = state.draftSize?.width !== width || state.draftSize.height !== height;
      const preferred = resized ? (state.beforeDraftFit ?? preview ?? current) : current;
      const viewport = containStageBounds(preferred, nextSize, draftBounds);
      state.draftSize = nextSize;
      if (resized) state.beforeDraftFit = viewport === preferred ? undefined : preferred;
      else if (viewport !== current) state.beforeDraftFit ??= current;
      if (viewport.x !== current.x || viewport.y !== current.y || viewport.zoom !== current.zoom)
        void flow.setViewport(viewport);
      return;
    }

    // A placed shape keeps its tool active. Keep the fitted view available for the next shape.
    if (drawing) {
      if (preview) void flow.setViewport(preview);
      return;
    }
    state.draftSize = undefined;
    const restored = state.beforeDraftFit ?? preview;
    state.beforeDraftFit = undefined;
    const previousSize = state.size;
    const resized = previousSize?.width !== width || previousSize.height !== height;
    const frameChanged = state.frame?.width !== frameWidth || state.frame?.height !== frameHeight;
    const refit = state.automatic && (frameChanged || previousSize?.inset !== rulerInset);
    state.frame = frameSize;
    if (!resized && !restored && !refit) return;

    let viewport: Viewport;
    if (restored && !resized && !refit) viewport = restored;
    else if (state.automatic || !previousSize)
      viewport = fittedStageViewport(
        targets.sprites,
        nextSize,
        frameSize,
        targets.collider,
        targets.cast,
      );
    else viewport = resizedCanvasViewport(restored ?? flow.getViewport(), previousSize, nextSize);

    state.size = nextSize;
    void flow.setViewport(viewport);
  }, [
    audience,
    draftBounds,
    drawing,
    fixedCamera,
    flow,
    frameHeight,
    frameWidth,
    height,
    width,
    rulerInset,
  ]);

  useLayoutEffect(() => {
    if (!focusSprite || focusSprite === focused.current) return;
    if (fixedCamera || authoring) {
      focused.current = focusSprite;
      return;
    }
    if (!width || !height || !flow.viewportInitialized) return;
    const frame = requestAnimationFrame(() => {
      const viewport = stage.current;
      // Reopening Stage can transiently give it the width of the previous dock layout.
      if (viewport?.offsetWidth !== width || viewport.offsetHeight !== height) return;
      focused.current = focusSprite;
      const sprite = viewport?.querySelector<HTMLElement>(
        `[data-sprite-id="${CSS.escape(focusSprite.spriteId)}"]`,
      );
      const artwork = sprite?.closest('.react-flow__viewport');
      if (!sprite || !artwork || viewport.closest('[inert]')) return;
      const origin = artwork.getBoundingClientRect();
      const zoom = new DOMMatrixReadOnly(getComputedStyle(artwork).transform).a;
      const { left, top, right, bottom } = sprite.getBoundingClientRect();
      const current = flow.getViewport();
      const next = containStageBounds(
        current,
        { width, height, inset: rulerInset },
        {
          xPx: (left - origin.left) / zoom,
          yPx: (top - origin.top) / zoom,
          widthPx: (right - left) / zoom,
          heightPx: (bottom - top) / zoom,
        },
      );
      if (next !== current) {
        camera.current.automatic = false;
        void flow.setViewport(next);
      }
      sprite
        .querySelector<HTMLElement>('.studio-stage-sprite-control')
        ?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [authoring, fixedCamera, flow, focusSprite, height, width, rulerInset]);

  const fit = () => {
    if (!width || !height || !flow.viewportInitialized) return;
    const size = { width, height, inset: rulerInset };
    const frameSize = frame && { width: frame.widthPx, height: frame.heightPx };
    camera.current.automatic = true;
    camera.current.size = size;
    camera.current.frame = frameSize;
    void flow.setViewport(fittedStageViewport(sprites, size, frameSize, collider, cast));
  };

  const useManualCamera = () => {
    camera.current.automatic = false;
  };

  return (
    <ReactFlow
      ref={stage}
      className="studio-stage-viewport"
      data-stage-pointer-background={background || undefined}
      data-stage-frame-mode={frame ? (audience ? 'presentation' : 'build') : undefined}
      style={
        frame &&
        ({
          '--studio-stage-frame-width': `${frame.widthPx}px`,
          '--studio-stage-frame-height': `${frame.heightPx}px`,
        } as CSSProperties)
      }
      minZoom={
        collider && !fixedCamera ? colliderStageMinZoom : frame ? framedStageMinZoom : stageMinZoom
      }
      maxZoom={4}
      onMove={(event) => {
        if (event && !fixedCamera) useManualCamera();
      }}
      panOnDrag={!fixedCamera && !background}
      panActivationKeyCode={audience ? null : undefined}
      zoomOnScroll={!fixedCamera}
      zoomOnPinch={!audience}
      zoomActivationKeyCode={audience ? null : undefined}
      zoomOnDoubleClick={false}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      disableKeyboardA11y
      preventScrolling={false}
      proOptions={{ hideAttribution: true }}
    >
      {frame && <StageFrameSurface background={frame.background} />}
      {children}
      {motionPath && !presentation && !authoring && !stageOnly && (
        <StudioStageMotionPath key={motionPath.track.id} {...motionPath} />
      )}
      {!fixedCamera && !authoring && (
        <Controls
          className="studio-stage-zoom"
          aria-label="Stage zoom"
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
