import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import { ArrowUpRight, Compass } from 'lucide-react';
import type { StudioPanorama, StudioAssetV1 } from './document';
import {
  movePanorama,
  panoramaHotspotAt,
  panoramaHotspotRect,
  panoramaLens,
  panoramaNode,
  panoramaView,
  radians,
  type PanoramaView,
} from './panorama';
import { paintPanorama, panoramaTexture } from './panorama-render';
import type { StageActivationInput } from './StudioStageSprites';
import './panorama.css';

type Drag = {
  pointer: number;
  startX: number;
  startY: number;
  view: PanoramaView;
  moving: boolean;
  spot: number;
};

export default function StudioPanoramaView({
  content,
  assets,
  spriteId,
  label,
  width,
  height,
  enabled,
  onView,
  onActivate,
}: {
  content: StudioPanorama;
  assets: ReadonlyMap<string, StudioAssetV1>;
  spriteId: string;
  label: string;
  width: number;
  height: number;
  enabled: boolean;
  onView: (spriteId: string, view?: PanoramaView) => void;
  onActivate?: (input: StageActivationInput) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [camera, setCamera] = useState<PanoramaView>();
  const view = useMemo(
    () =>
      camera && content.nodes.some((n) => n.id === camera.nodeId)
        ? camera
        : panoramaView(panoramaNode(content)),
    [content, camera],
  );
  const node = panoramaNode(content, view.nodeId);
  const asset = assets.get(node.assetId);
  const size = useMemo(() => ({ width, height }), [width, height]);
  const drag = useRef<Drag>(undefined);
  const [moving, setMoving] = useState(false);
  const [active, setActive] = useState(0);
  const [error, setError] = useState(false);
  const [ready, setReady] = useState<StudioAssetV1>();
  const texture = useRef<ImageData>(undefined);
  const events = useCallback(
    (
      name: string,
      view: PanoramaView,
      extra: { hotspotId?: number; targetNodeId?: number } = {},
      cancelable = false,
    ) =>
      canvas.current?.dispatchEvent(
        new CustomEvent('vn-panorama:' + name, {
          bubbles: true,
          cancelable,
          detail: { spriteId, ...view, ...extra },
        }),
      ),
    [spriteId],
  );
  const available = enabled && !!asset && ready === asset && !error;
  const hover = useRef(0);
  function highlight(id: number) {
    if (hover.current === id) return;
    if (hover.current) events('hotspot-exit', view, { hotspotId: hover.current });
    hover.current = id;
    setActive(id);
    if (id) events('hotspot-enter', view, { hotspotId: id });
  }
  const hotspots = useMemo(
    () =>
      available
        ? node.hotspots.flatMap((h) => {
            if (h.disabled) return [];
            const rect = panoramaHotspotRect(node, h.id, view, size);
            if (rect.right <= rect.left) return [];
            return [{ ...h, rect }];
          })
        : [],
    [available, node, view, size],
  );

  useLayoutEffect(() => {
    texture.current = undefined;
    setReady(undefined);
    setError(!asset);
    if (!asset) return;
    let live = true;
    panoramaTexture(asset).then(
      (img) => {
        if (!live) return;
        texture.current = img;
        setReady(asset);
      },
      () => {
        if (live) setError(true);
      },
    );
    return () => {
      live = false;
    };
  }, [asset]);

  useLayoutEffect(() => {
    const target = canvas.current;
    if (!target || !asset || ready !== asset || !texture.current) return;
    try {
      paintPanorama(target, texture.current, view, width, height, moving ? 560 : 2048);
    } catch {
      setError(true);
    }
  }, [ready, asset, view, width, height, moving]);

  useLayoutEffect(() => {
    if (camera) onView(spriteId, view);
  }, [spriteId, view, camera, onView]);
  useLayoutEffect(() => () => onView(spriteId), [spriteId, onView]);

  // Expose transitions on the sprite canvas. A host may cancel a trigger or
  // node exit before the current camera or its focused link is disturbed.
  function activate(id: number, input: StageActivationInput) {
    if (!available) return;
    const h = node.hotspots.find((spot) => spot.id === id && !spot.disabled);
    if (h) {
      const targetNodeId = h.targetNodeId;
      if (
        !events('trigger', view, { hotspotId: id, targetNodeId }, true) ||
        !events('node-exit', view, { targetNodeId }, true)
      )
        return;
      highlight(0);
      const next = panoramaView(panoramaNode(content, targetNodeId));
      setCamera(next);
      canvas.current?.focus({ preventScroll: true });
      events('node-enter', next);
    }
    onActivate?.(input);
  }
  function local(event: PointerEvent<HTMLCanvasElement>) {
    const target = event.currentTarget;
    return {
      x: (event.nativeEvent.offsetX * width) / target.clientWidth,
      y: (event.nativeEvent.offsetY * height) / target.clientHeight,
    };
  }
  // A small angular target can be thinner than its visible arrow. Keep
  // the entire marker usable, while a drag starting on it still pans.
  function hit(point: { x: number; y: number }) {
    const sx = (canvas.current?.clientWidth || width) / width;
    const sy = (canvas.current?.clientHeight || height) / height;
    for (let i = hotspots.length - 1; i >= 0; i--) {
      const { id, rect } = hotspots[i];
      if (
        Math.hypot(
          (point.x - (rect.left + rect.right) / 2) * sx,
          (point.y - (rect.top + rect.bottom) / 2) * sy,
        ) <= 16
      )
        return id;
    }
    return panoramaHotspotAt(node, view, size, point);
  }
  function down(event: PointerEvent<HTMLCanvasElement>) {
    if (!available || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    const { x, y } = local(event);
    const spot = hit({ x, y });
    drag.current = { pointer: event.pointerId, startX: x, startY: y, view, moving: false, spot };
    highlight(spot);
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!available || !event.isPrimary) return;
    const point = local(event);
    const start = drag.current;
    if (!start) {
      highlight(hit(point));
      return;
    }
    if (event.pointerId !== start.pointer) return;
    const x = point.x - start.startX,
      y = point.y - start.startY;
    if (!start.moving && Math.hypot(x, y) < 3) return;
    start.moving = true;
    setMoving(true);
    highlight(0);
    const { focal } = panoramaLens(start.view, size);
    setCamera(
      movePanorama(start.view, {
        pan: start.view.pan - x / focal / radians,
        tilt: start.view.tilt + y / focal / radians,
      }),
    );
  }
  function cancel() {
    drag.current = undefined;
    setMoving(false);
    highlight(0);
  }
  function up(event: PointerEvent<HTMLCanvasElement>) {
    const start = drag.current;
    if (!start || start.pointer !== event.pointerId) return;
    drag.current = undefined;
    setMoving(false);
    const spot = hit(local(event));
    if (!start.moving && start.spot === spot)
      activate(spot, event.pointerType === 'touch' ? 'touch' : 'pointer');
    if (event.pointerType === 'touch') highlight(0);
  }
  useEffect(() => {
    const target = canvas.current;
    if (!target || !available) return;
    function wheel(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey || !event.deltaY) return;
      event.stopPropagation();
      event.preventDefault();
      const fov = view.fieldOfView + Math.sign(event.deltaY) * 5;
      const next = movePanorama(view, { fieldOfView: fov });
      const point = {
        x: (event.offsetX * width) / target!.clientWidth,
        y: (event.offsetY * height) / target!.clientHeight,
      };
      highlight(panoramaHotspotAt(node, next, size, point));
      setCamera(next);
    }
    target.addEventListener('wheel', wheel, { passive: false });
    return () => target.removeEventListener('wheel', wheel);
  });
  const title = hotspots.find((h) => h.id === active)?.name;
  return (
    <div
      className="studio-panorama nopan nowheel nodrag"
      data-panorama-node={node.id}
      data-pan={view.pan}
      data-tilt={view.tilt}
      data-fov={view.fieldOfView}
      data-panorama-ready={(ready === asset && !!asset && !error) || undefined}
      data-panorama-live={available || undefined}
    >
      <canvas
        ref={canvas}
        role="group"
        aria-label={label + ' · ' + node.name}
        aria-description={
          enabled
            ? 'Drag or use arrow keys to look around. Use + or − to zoom, Home to reset, Tab to choose a link and Enter to open it.'
            : undefined
        }
        style={{
          // A hidden canvas loses keyboard focus while the next texture decodes.
          opacity: ready !== asset ? 0 : undefined,
          cursor: moving ? 'grabbing' : active ? 'pointer' : 'grab',
        }}
        tabIndex={enabled ? 0 : undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerLeave={() => {
          if (!drag.current) highlight(0);
        }}
        onPointerUp={up}
        onLostPointerCapture={() => {
          if (drag.current) cancel();
        }}
        onPointerCancel={cancel}
        onKeyDown={(e) => {
          if (!enabled || error || e.altKey || e.ctrlKey || e.metaKey) return;
          const step = e.shiftKey ? 30 : 5;
          let next;
          switch (e.key) {
            case 'Home':
              next = panoramaView(node);
              break;
            case 'ArrowLeft':
              next = movePanorama(view, { pan: view.pan - step });
              break;
            case 'ArrowRight':
              next = movePanorama(view, { pan: view.pan + step });
              break;
            case 'ArrowDown':
              next = movePanorama(view, { tilt: view.tilt - step });
              break;
            case 'ArrowUp':
              next = movePanorama(view, { tilt: view.tilt + step });
              break;
            case '+':
            case '=':
              next = movePanorama(view, { fieldOfView: view.fieldOfView - 5 });
              break;
            case '-':
              next = movePanorama(view, { fieldOfView: view.fieldOfView + 5 });
              break;
            case 'Enter':
            case ' ':
              activate(
                panoramaHotspotAt(node, view, size, { x: width / 2, y: height / 2 }),
                'keyboard',
              );
              break;
            default:
              return;
          }
          e.preventDefault();
          e.stopPropagation();
          if (next) {
            highlight(0);
            setCamera(next);
          }
        }}
      />
      {error && <span role="alert">Cannot display this panorama.</span>}
      {hotspots.map(({ id, name, rect }) => (
        <button
          type="button"
          className="panorama-link"
          key={node.id + ':' + id}
          data-hotspot={id}
          data-active={active === id || undefined}
          aria-label={name}
          style={{
            left: ((rect.left + rect.right) * 50) / width + '%',
            top: ((rect.top + rect.bottom) * 50) / height + '%',
          }}
          onFocus={() => highlight(id)}
          onBlur={() => highlight(0)}
          onClick={() => activate(id, 'keyboard')}
        >
          <ArrowUpRight size={17} aria-hidden="true" />
        </button>
      ))}
      {available && (
        <span className="panorama-location" aria-live="polite">
          <Compass size={15} aria-hidden="true" />
          {title || node.name}
        </span>
      )}
    </div>
  );
}
