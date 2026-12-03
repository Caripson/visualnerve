import type { SimulationModel } from '../simulation/types';
import type { StudioTrackProperty } from './document';
import type { StudioPhysicsBody } from './physics-definition';

export const studioWorkBindingMetrics = [
  'queueLength',
  'busy',
  'capacity',
  'utilization',
  'completed',
] as const;
export const studioBodyBindingMetrics = [
  'xM',
  'yM',
  'rotationRad',
  'xMps',
  'yMps',
  'angularRadps',
  'speedMps',
] as const;

export type StudioPropertyBindingSource =
  | { kind: 'work'; nodeId: string; metric: (typeof studioWorkBindingMetrics)[number] }
  | { kind: 'body'; bodyId: string; metric: (typeof studioBodyBindingMetrics)[number] };

type Position = { xPx: number; yPx: number };
export type StudioPropertyBindingTarget =
  | { kind: 'position'; from: Position; to: Position }
  | { kind: 'color'; from: string; to: string }
  | { kind: Exclude<StudioTrackProperty, 'position' | 'color'>; from: number; to: number };

export interface StudioPropertyBinding {
  id: string;
  spriteId: string;
  source: StudioPropertyBindingSource;
  min: number;
  max: number;
  target: StudioPropertyBindingTarget;
}

export function hasStudioPropertyBindingSource(
  source: StudioPropertyBindingSource,
  model: SimulationModel | undefined,
  bodies: readonly StudioPhysicsBody[] | undefined,
): boolean {
  return source.kind === 'work'
    ? !!model?.nodes.some(({ id, type }) => id === source.nodeId && type === 'work')
    : !!bodies?.some(({ id }) => id === source.bodyId);
}
