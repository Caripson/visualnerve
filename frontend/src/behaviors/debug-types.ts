/** Authoring-session diagnostics only. None of these types belongs in a saved movie or replay. */
export interface DebugVariable {
  name: string;
  type: string;
  value: string;
}

export interface BehaviorDebugFrame {
  sourceId?: string;
  functionName?: string;
  line: number;
  column: number;
  locals: DebugVariable[];
  parameters: DebugVariable[];
  properties: DebugVariable[];
  globals: DebugVariable[];
}

export type BehaviorDebugHook = (
  position: { sourceId?: string; line: number; column: number; depth: number },
  inspect: () => BehaviorDebugFrame[],
  evaluate: (frameIndex: number, expression: string) => DebugVariable,
) => void;

export const studioBreakpointLimit = 64;
export const studioWatchLimit = 16;
export const studioWatchLength = 256;
export interface StudioBreakpoint {
  sourceId: string;
  source: string;
  line: number;
}

export type StudioDebugAction = 'continue' | 'into' | 'over' | 'out' | 'cancel';

export interface StudioDebugPause {
  pauseId: number;
  reason: 'breakpoint' | 'step';
  definitionId: string;
  instanceId: string;
  event: string;
  tick: number;
  frame: number;
  arrivalOrdinal?: number;
  eventFields: DebugVariable[];
  watches?: { frameIndex: number; values: DebugVariable[] };
  /** Active frame first, then callers. Unspecified sourceId means definitionId. */
  frames: BehaviorDebugFrame[];
}
