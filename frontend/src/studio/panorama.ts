import type { StudioRunState } from '../simulation/protocol';
import type { StudioPanorama, StudioPanoramaHotspot, StudioPanoramaNode } from './document';

export type PanoramaAngles = { pan: number; tilt: number };
export type PanoramaView = PanoramaAngles & { nodeId: number; fieldOfView: number };
export interface StudioPanoramaRoute {
  states: ReadonlyMap<string, StudioPanoramaState>;
  send?: (input: StudioPanoramaIntent) => void;
}

export function studioPanoramaRoute(
  live: StudioRunState | undefined,
  send?: (input: StudioPanoramaIntent) => void,
): StudioPanoramaRoute | undefined {
  const states = live?.behaviors?.panoramas;
  if (!live || !states?.length || !live.score.started || live.preview) return;
  return {
    states: new Map(states.map((item) => [item.spriteId, item])),
    send: live.status === 'running' && !live.behaviorFault ? send : undefined,
  };
}

export interface StudioPanoramaState extends PanoramaView {
  spriteId: string;
  hotspotId: number;
  disabledHotspots: number[];
}

export type StudioPanoramaIntent = {
  kind: 'stage-panorama';
  spriteId: string;
  /** Observed view. A queued gesture must never follow a link on another node. */
  nodeId: number;
} & (
  | ({ action: 'view' } & Omit<PanoramaView, 'nodeId'>)
  | { action: 'hover' | 'click'; hotspotId: number }
);

export function isStudioPanoramaIntent(value: unknown): value is StudioPanoramaIntent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  const keys = Object.keys(data);
  const allowed = ['kind', 'spriteId', 'action', 'nodeId'];
  if (data.kind !== 'stage-panorama' || typeof data.spriteId !== 'string' || !data.spriteId.trim())
    return false;
  function inside(v: unknown, min: number, max: number): v is number {
    return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
  }
  if (!inside(data.nodeId, 1, 2147483647) || !Number.isInteger(data.nodeId)) return false;
  if (data.action === 'view') {
    allowed.push('pan', 'tilt', 'fieldOfView');
    if (
      !inside(data.pan, -180, 180) ||
      !inside(data.tilt, -90, 90) ||
      !inside(data.fieldOfView, 20, 110)
    )
      return false;
  } else if (data.action === 'hover' || data.action === 'click') {
    allowed.push('hotspotId');
    if (
      !inside(data.hotspotId, data.action === 'hover' ? 0 : 1, 2147483647) ||
      !Number.isInteger(data.hotspotId)
    )
      return false;
  } else return false;
  return keys.length === allowed.length && keys.every((name) => allowed.includes(name));
}

export type PanoramaSize = { width: number; height: number };
type Point = { x: number; y: number };

export const radians = Math.PI / 180;
export function wrapPan(pan: number) {
  return ((((pan + 180) % 360) + 360) % 360) - 180;
}

export function panoramaNode(content: StudioPanorama, id = content.startNodeId) {
  const node = content.nodes.find((node) => node.id === id);
  if (!node) throw new Error('Panorama view is missing.');
  return node;
}

export function panoramaView({ id, pan, tilt, fieldOfView }: StudioPanoramaNode): PanoramaView {
  return { nodeId: id, pan, tilt, fieldOfView };
}

export function movePanorama(
  view: PanoramaView,
  change: Partial<PanoramaAngles & { fieldOfView: number }>,
) {
  return {
    ...view,
    pan: wrapPan(change.pan ?? view.pan),
    tilt: Math.max(-90, Math.min(90, change.tilt ?? view.tilt)),
    fieldOfView: Math.max(20, Math.min(110, change.fieldOfView ?? view.fieldOfView)),
  };
}

// The viewing plane is one unit in front of the camera. All hit testing
// and drawing use this same inverse pinhole projection, including the seam.
export function panoramaLens(view: PanoramaView, { width, height }: PanoramaSize) {
  return {
    sin: Math.sin(view.tilt * radians),
    cos: Math.cos(view.tilt * radians),
    focal: height / (2 * Math.tan((view.fieldOfView * radians) / 2)),
    cx: width / 2,
    cy: height / 2,
  };
}

export function panoramaAngles(view: PanoramaView, size: PanoramaSize, point: Point) {
  const { sin, cos, focal, cx, cy } = panoramaLens(view, size);
  const x = point.x - cx,
    y = cy - point.y;
  const z = focal * cos - y * sin;
  return {
    pan: wrapPan(view.pan + Math.atan2(x, z) / radians),
    tilt: Math.atan2(focal * sin + y * cos, Math.hypot(x, z)) / radians,
  };
}

function inside(h: StudioPanoramaHotspot, point: PanoramaAngles) {
  return (
    Math.abs(wrapPan(point.pan - h.pan)) <= h.width / 2 &&
    Math.abs(point.tilt - h.tilt) <= h.height / 2
  );
}

export function panoramaHotspotAt(
  node: StudioPanoramaNode,
  view: PanoramaView,
  size: PanoramaSize,
  point: Point,
) {
  if (point.x < 0 || point.x >= size.width || point.y < 0 || point.y >= size.height) return 0;
  const angles = panoramaAngles(view, size, point);
  return node.hotspots.find((h) => !h.disabled && inside(h, angles))?.id ?? 0;
}

// Clip the spherical rectangle's four arcs to the viewing frustum. Include
// viewport corners inside the rectangle even if its entire boundary is offscreen.
export function panoramaHotspotRect(
  node: StudioPanoramaNode,
  id: number,
  view: PanoramaView,
  size: PanoramaSize,
) {
  const h = node.hotspots.find((spot) => spot.id === id);
  const empty = { left: 0, top: 0, right: 0, bottom: 0 };
  if (!h) return empty;
  const { sin, cos, focal, cx, cy } = panoramaLens(view, size);
  const { width, height } = size;
  let left = width,
    top = height,
    right = 0,
    bottom = 0;
  function add(x: number, y: number) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  for (const x of [0, width])
    for (const y of [0, height]) if (inside(h, panoramaAngles(view, size, { x, y }))) add(x, y);
  function ray(pan: number, tilt: number) {
    const a = (pan - view.pan) * radians,
      b = tilt * radians;
    const y = Math.sin(b),
      z = Math.cos(b) * Math.cos(a);
    return {
      x: focal * Math.cos(b) * Math.sin(a),
      y: focal * (sin * z - cos * y),
      z: cos * z + sin * y,
    };
  }
  type Ray = ReturnType<typeof ray>;
  function clip(a: Ray, b: Ray) {
    let lo = 0,
      hi = 1;
    function plane(s: number, t: number) {
      if (s < 0 && t < 0) return false;
      if (s < 0) lo = Math.max(lo, s / (s - t));
      if (t < 0) hi = Math.min(hi, s / (s - t));
      return lo <= hi;
    }
    if (
      !plane(cx * a.z + a.x, cx * b.z + b.x) ||
      !plane(cx * a.z - a.x, cx * b.z - b.x) ||
      !plane(cy * a.z + a.y, cy * b.z + b.y) ||
      !plane(cy * a.z - a.y, cy * b.z - b.y)
    )
      return;
    for (const f of [lo, hi]) {
      const z = a.z + f * (b.z - a.z);
      if (z > 0) add(cx + (a.x + f * (b.x - a.x)) / z, cy + (a.y + f * (b.y - a.y)) / z);
    }
  }
  const x = h.pan - h.width / 2,
    y = Math.max(-90, h.tilt - h.height / 2),
    y2 = Math.min(90, h.tilt + h.height / 2);
  function arc(x: number, y: number, w: number, h: number) {
    const n = Math.ceil(Math.max(w, h));
    let last = ray(x, y);
    for (let i = 1; i <= n; i++) {
      const point = ray(x + (w * i) / n, y + (h * i) / n);
      clip(last, point);
      last = point;
    }
  }
  arc(x, y, h.width, 0);
  arc(x, y2, h.width, 0);
  arc(x, y, 0, y2 - y);
  arc(x + h.width, y, 0, y2 - y);
  return right <= left || bottom <= top
    ? empty
    : {
        left: Math.max(0, left),
        top: Math.max(0, top),
        right: Math.min(width, right),
        bottom: Math.min(height, bottom),
      };
}
