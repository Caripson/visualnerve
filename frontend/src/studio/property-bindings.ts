import type { SimulationModel, SimulationState } from '../simulation/types';
import type { StudioKeyframeValue } from './document';
import { interpolateStudioColor, interpolateStudioNumber } from './keyframes';
import type { StudioPhysicsBody } from './physics-definition';
import type { StudioPhysicsBodyState, StudioPhysicsSnapshot } from './physics-runtime';
import {
  studioBodyBindingMetrics,
  studioWorkBindingMetrics,
  type StudioPropertyBinding,
  type StudioPropertyBindingSource,
} from './property-binding-definition';

type BoundValue<Value> = { id: string; value: Value };

export interface StudioBoundSpriteProperties {
  position?: BoundValue<{ xPx: number; yPx: number }>;
  scale?: BoundValue<number>;
  rotation?: BoundValue<number>;
  color?: BoundValue<string>;
  opacity?: BoundValue<number>;
}

interface StudioPropertyBindingReadback {
  input: number;
  output: StudioKeyframeValue;
}

const noBindings = {
  sprites: new Map<string, StudioBoundSpriteProperties>(),
  readbacks: new Map<string, StudioPropertyBindingReadback>(),
};

function readSource(
  source: StudioPropertyBindingSource,
  model: SimulationState | undefined,
  bodies: ReadonlyMap<string, StudioPhysicsBodyState>,
): number | undefined {
  if (source.kind === 'work') {
    const node = model?.nodes[source.nodeId];
    if (node?.type !== 'work') return;
    if (source.metric === 'queueLength') return node.queue.current;
    if (source.metric === 'utilization') return node.currentUtilization;
    return node[source.metric];
  }
  const body = bodies.get(source.bodyId);
  if (!body) return;
  const metric = source.metric;
  if (metric === 'speedMps') return Math.hypot(body.velocity.xMps, body.velocity.yMps);
  if (metric === 'xM' || metric === 'yM' || metric === 'rotationRad') return body.pose[metric];
  return body.velocity[metric];
}

function inputProgress(value: number, min: number, max: number): number {
  if (value <= min) return 0;
  if (value >= max) return 1;
  const span = max - min;
  return Number.isFinite(span) ? (value - min) / span : (value / 2 - min / 2) / (max / 2 - min / 2);
}

/** Sample only already published values. This projection has no scheduler or model effects. */
export function projectStudioPropertyBindings(
  bindings: readonly StudioPropertyBinding[] | undefined,
  model?: SimulationState,
  physics?: StudioPhysicsSnapshot,
) {
  if (!bindings?.length || (!model && !physics)) return noBindings;
  const bodies = new Map(physics?.bodies.map((body) => [body.id, body]));
  const sprites = new Map<string, StudioBoundSpriteProperties>();
  const readbacks = new Map<string, StudioPropertyBindingReadback>();
  for (const { id, spriteId, source, min, max, target } of bindings) {
    const input = readSource(source, model, bodies);
    if (input === undefined || !Number.isFinite(input)) continue;
    const progress = inputProgress(input, min, max);
    const projected = sprites.get(spriteId) ?? {};
    let output: StudioKeyframeValue;
    switch (target.kind) {
      case 'position':
        output = {
          xPx: interpolateStudioNumber(target.from.xPx, target.to.xPx, progress),
          yPx: interpolateStudioNumber(target.from.yPx, target.to.yPx, progress),
        };
        projected.position = { id, value: output };
        break;
      case 'color':
        output = interpolateStudioColor(target.from, target.to, progress);
        projected.color = { id, value: output };
        break;
      default:
        output = interpolateStudioNumber(target.from, target.to, progress);
        projected[target.kind] = { id, value: output };
    }
    sprites.set(spriteId, projected);
    readbacks.set(id, { input, output });
  }
  return { sprites, readbacks };
}

const workLabels: Record<(typeof studioWorkBindingMetrics)[number], string> = {
  queueLength: 'Queue length',
  busy: 'Busy slots',
  capacity: 'Capacity',
  utilization: 'Utilization (0–1)',
  completed: 'Completed items',
};
const bodyLabels: Record<(typeof studioBodyBindingMetrics)[number], string> = {
  xM: 'X (m)',
  yM: 'Y (m)',
  rotationRad: 'Rotation (rad)',
  xMps: 'X velocity (m/s)',
  yMps: 'Y velocity (m/s)',
  angularRadps: 'Angular velocity (rad/s)',
  speedMps: 'Speed (m/s)',
};

export function studioPropertyBindingMetricLabel(source: StudioPropertyBindingSource): string {
  return source.kind === 'work' ? workLabels[source.metric] : bodyLabels[source.metric];
}

export function studioPropertyBindingSourceOptions(
  model: SimulationModel | undefined,
  bodies: readonly StudioPhysicsBody[] | undefined,
  bodyName: (body: StudioPhysicsBody) => string,
): { source: StudioPropertyBindingSource; label: string }[] {
  return [
    ...(model?.nodes.flatMap((node) =>
      node.type === 'work'
        ? studioWorkBindingMetrics.map((metric) => {
            const source = { kind: 'work', nodeId: node.id, metric } as const;
            return { source, label: `${node.name} · ${studioPropertyBindingMetricLabel(source)}` };
          })
        : [],
    ) ?? []),
    ...(bodies?.flatMap((body) =>
      studioBodyBindingMetrics.map((metric) => {
        const source = { kind: 'body', bodyId: body.id, metric } as const;
        return { source, label: `${bodyName(body)} · ${studioPropertyBindingMetricLabel(source)}` };
      }),
    ) ?? []),
  ];
}
