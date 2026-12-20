import type { BehaviorRunOptions, StudioPanoramaAction } from '../behaviors/language';
import { rect } from '../behaviors/geometry-values';
import type { SpriteQuad, StudioPanorama, StudioPanoramaNode, StudioProjectV1 } from './document';
import {
  panoramaHotspotAt,
  panoramaHotspotRect,
  panoramaNode,
  panoramaView,
  type PanoramaView,
  type StudioPanoramaState,
  type PanoramaSize,
  type StudioPanoramaIntent,
} from './panorama';
import { inverseQuad, projectQuad, spriteCorners } from './sprite-quad';
import { registeredTransform, spriteRegistration } from './sprite-registration';
import type { StudioSpriteLayout } from './behavior-sprite-geometry';

type Project = Pick<StudioProjectV1, 'sprites' | 'cast'>;
export type StudioPanoramaSample = StudioPanoramaState & {
  width: number;
  height: number;
  stageQuad: number[];
};

function source(project: Project, spriteId: string) {
  const sprite = project.sprites.find((item) => item.id === spriteId);
  const content = project.cast.find((member) => member.id === sprite?.castId)?.content;
  if (sprite && content?.kind === 'panorama') return { sprite, content };
}

function disabled(node: StudioPanoramaNode) {
  return node.hotspots.filter((spot) => spot.disabled).map((spot) => spot.id);
}

function initial(spriteId: string, node: StudioPanoramaNode): StudioPanoramaState {
  return { spriteId, ...panoramaView(node), hotspotId: 0, disabledHotspots: disabled(node) };
}

/** Capture angles and geometry together so a later trial uses the original
 * camera and transform even after navigation, physics or Score motion. */
export function samplePanoramaLayout(
  state: StudioPanoramaState,
  { transform, scale }: StudioSpriteLayout,
): StudioPanoramaSample {
  return {
    ...state,
    disabledHotspots: [...state.disabledHotspots],
    width: transform.widthPx,
    height: transform.heightPx,
    stageQuad: spriteCorners(transform, scale).flatMap(({ x, y }) => [x, y]),
  };
}
export function panoramaSample(
  project: Project,
  spriteId: string,
  viewOverride?: PanoramaView & { hotspotId: number },
): StudioPanoramaSample | undefined {
  const target = source(project, spriteId);
  if (!target) return;
  const { sprite, content } = target;
  const node = panoramaNode(content, viewOverride?.nodeId);
  const state = initial(spriteId, node);
  if (viewOverride) {
    const { pan, tilt, fieldOfView, hotspotId } = viewOverride;
    Object.assign(state, { pan, tilt, fieldOfView });
    if (node.hotspots.some((spot) => spot.id === hotspotId && !spot.disabled))
      state.hotspotId = hotspotId;
  }
  const transform = registeredTransform(sprite.transform, 1, spriteRegistration(sprite, content));
  return samplePanoramaLayout(state, { transform, scale: 1 });
}

export function panoramaNodeSample(
  project: Project,
  sample: StudioPanoramaSample,
  nodeId: number,
): StudioPanoramaSample {
  const target = source(project, sample.spriteId);
  if (!target) throw new Error('Choose a panorama sprite.');
  return { ...sample, ...initial(sample.spriteId, panoramaNode(target.content, nodeId)) };
}

export function checkPanoramaAction(
  project: Project,
  action: StudioPanoramaAction,
  sample?: StudioPanoramaSample,
) {
  if (action.kind === 'cancelNavigation') return;
  const target = source(project, action.spriteId);
  if (!target) throw new Error('Choose a panorama sprite.');
  if (action.kind === 'setPanoramaNode') panoramaNode(target.content, action.value);
  if (action.kind === 'enableHotspot') {
    const node = panoramaNode(target.content, sample?.nodeId);
    if (!node.hotspots.some((h) => h.id === action.hotspotId))
      throw new Error('Choose a hotspot in the current panorama node.');
  }
}

function toQuad(coords: number[]): SpriteQuad {
  const point = (i: number) => ({ x: coords[i], y: coords[i + 1] });
  return [point(0), point(2), point(4), point(6)];
}

export function panoramaReader(
  project: Project,
  read?: (spriteId: string) => StudioPanoramaSample | undefined,
): NonNullable<BehaviorRunOptions['panorama']> {
  return (reader, spriteId, arg) => {
    const sample = read ? read(spriteId) : panoramaSample(project, spriteId);
    if (!sample) throw new Error('Choose an active panorama sprite.');
    if (reader === 'panoramaNode') return sample.nodeId;
    if (reader === 'pan' || reader === 'tilt' || reader === 'fieldOfView') return sample[reader];
    const target = source(project, spriteId);
    if (!target) throw new Error('Choose a panorama sprite.');
    const node = panoramaNode(target.content, sample.nodeId);
    const quad = toQuad(sample.stageQuad);
    if (reader === 'ptToHotSpotID' && typeof arg === 'object') {
      const p = inverseQuad(quad, arg);
      if (!p) return 0;
      const hotspots = node.hotspots.map((h) => ({
        ...h,
        disabled: sample.disabledHotspots.includes(h.id),
      }));
      return panoramaHotspotAt({ ...node, hotspots }, sample, sample, {
        x: p.x * sample.width,
        y: p.y * sample.height,
      });
    }
    if (reader === 'getHotSpotRect' && typeof arg === 'number') {
      // A sprite viewed edge-on has no projected area on the Stage.
      if (!inverseQuad(quad, quad[0])) return rect(0, 0, 0, 0);
      const bounds = panoramaHotspotRect(node, arg, sample, sample);
      if (bounds.right <= bounds.left || bounds.bottom <= bounds.top) return rect(0, 0, 0, 0);
      const xs: number[] = [],
        ys: number[] = [];
      for (const x of [bounds.left, bounds.right])
        for (const y of [bounds.top, bounds.bottom]) {
          const point = projectQuad(quad, { x: x / sample.width, y: y / sample.height });
          xs.push(Math.round(point.x));
          ys.push(Math.round(point.y));
        }
      return rect(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    }
    throw new Error('Choose a panorama camera or hotspot reader.');
  };
}

export const spritePanoramaKinds = {
  hotspotEnter: 'spriteHotspotEnter',
  hotspotExit: 'spriteHotspotExit',
  hotspotClick: 'spriteHotspotClick',
  nodeExit: 'spriteNodeExit',
  nodeEnter: 'spriteNodeEnter',
} as const;
export type PanoramaCallback = (
  kind: keyof typeof spritePanoramaKinds,
  hotspotId: number,
  targetNodeId: number,
) => boolean;

/** Mutable state belongs to this placement, never to the shared Cast member.
 * Keep node-specific enable flags even while visiting another view. */
export class BehaviorPanorama {
  private readonly overrides = new Map<number, number[]>();
  private entered = false;
  state: StudioPanoramaState;
  constructor(
    readonly spriteId: string,
    readonly content: StudioPanorama,
  ) {
    this.state = initial(spriteId, panoramaNode(content));
  }

  replay() {
    if (!this.overrides.size) return;
    return {
      spriteId: this.spriteId,
      overrides: [...this.overrides].map(([nodeId, disabledHotspots]) => ({
        nodeId,
        disabledHotspots: [...disabledHotspots],
      })),
    };
  }

  private node() {
    return panoramaNode(this.content, this.state.nodeId);
  }
  private spot(id: number) {
    return this.node().hotspots.find((s) => s.id === id);
  }

  get needsEntry() {
    return !this.entered;
  }
  arrive(send: PanoramaCallback) {
    if (this.entered) return;
    this.entered = true;
    send('nodeEnter', 0, this.state.nodeId);
  }

  private leave(send: PanoramaCallback) {
    const from = this.state;
    const link = this.spot(from.hotspotId);
    if (!link) return true;
    from.hotspotId = 0;
    return send('hotspotExit', link.id, link.targetNodeId) && this.state === from;
  }

  private navigate(nodeId: number, hotspotId: number, send: PanoramaCallback) {
    const from = this.state;
    const destination = panoramaNode(this.content, nodeId);
    if (nodeId === from.nodeId) return 'Already in panorama node ' + nodeId + '.';
    // Each callback may itself switch nodes or retire this placement. An
    // earlier proposal must never overwrite that handler's new camera.
    if (!send('nodeExit', hotspotId, nodeId) || this.state !== from || !this.leave(send))
      return 'Panorama navigation cancelled.';
    this.state = initial(this.spriteId, destination);
    this.state.disabledHotspots = this.overrides.get(nodeId) ?? this.state.disabledHotspots;
    this.entered = true;
    send('nodeEnter', 0, nodeId);
    return 'Entered panorama node ' + nodeId + '.';
  }

  private visible(id: number, size: PanoramaSize) {
    return (
      !this.state.disabledHotspots.includes(id) &&
      panoramaHotspotRect(this.node(), id, this.state, size).right > 0
    );
  }
  private adjust(
    view: Pick<PanoramaView, 'pan' | 'tilt' | 'fieldOfView'>,
    size: PanoramaSize,
    send: PanoramaCallback,
  ) {
    const state = this.state;
    state.pan = view.pan + 0;
    state.tilt = view.tilt + 0;
    state.fieldOfView = view.fieldOfView;
    if (state.hotspotId && !this.visible(state.hotspotId, size)) this.leave(send);
  }

  input(intent: StudioPanoramaIntent, size: PanoramaSize, send: PanoramaCallback) {
    const from = this.state;
    if (intent.nodeId !== from.nodeId) return;
    if (intent.action === 'view') return this.adjust(intent, size, send);
    const id = intent.hotspotId;
    if (!id) {
      this.leave(send);
      return;
    }
    const link = this.spot(id);
    if (!link || !this.visible(id, size)) return;
    if (intent.action === 'hover') {
      if (from.hotspotId === id || !this.leave(send) || !this.visible(id, size)) return;
      from.hotspotId = id;
      send('hotspotEnter', id, link.targetNodeId);
      return;
    }
    if (
      send('hotspotClick', id, link.targetNodeId) &&
      from === this.state &&
      this.visible(id, size)
    )
      this.navigate(link.targetNodeId, id, send);
  }

  control(
    action: Exclude<StudioPanoramaAction, { kind: 'cancelNavigation' }>,
    size: PanoramaSize,
    send: PanoramaCallback,
  ) {
    const state = this.state;
    if (action.kind === 'setPanoramaNode') return this.navigate(action.value, 0, send);
    if (action.kind === 'enableHotspot') {
      const id = action.hotspotId;
      if (!this.spot(id)) throw new Error('Choose a hotspot in the current panorama node.');
      const next = new Set(state.disabledHotspots);
      if (action.enabled) next.delete(id);
      else next.add(id);
      const node = this.node();
      state.disabledHotspots = node.hotspots.filter((h) => next.has(h.id)).map((h) => h.id);
      if (node.hotspots.some((h) => !!h.disabled !== next.has(h.id)))
        this.overrides.set(node.id, state.disabledHotspots);
      else this.overrides.delete(node.id);
      if (!action.enabled && id === state.hotspotId) this.leave(send);
      return (action.enabled ? 'Enabled' : 'Disabled') + ' panorama hotspot ' + id + '.';
    }
    const field =
      action.kind === 'setPan' ? 'pan' : action.kind === 'setTilt' ? 'tilt' : 'fieldOfView';
    this.adjust({ ...state, [field]: action.value }, size, send);
    return 'Set ' + field + ' to ' + action.value + '°.';
  }
}
