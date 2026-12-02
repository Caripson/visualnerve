import type {
  RunOptions,
  SimulationModel,
  SimulationReserveClose,
  SimulationResult,
  SimulationState,
} from './types';

export type SimulationSpeed = 1 | 10 | 100 | 'max';
export type ExecutionOptions = RunOptions & {
  durationSeconds: number;
  seed: number;
  speed?: SimulationSpeed;
  animated?: boolean;
  startPaused?: boolean;
};
export type WorkerCommand =
  | { kind: 'start'; model: SimulationModel; options: ExecutionOptions }
  | { kind: 'pause' | 'resume' | 'stop' }
  | { kind: 'speed'; speed: SimulationSpeed }
  | { kind: 'closeReserve'; nodeId: string; requestId: string }
  | {
      kind: 'seek';
      timeSeconds: number;
      terminal?: { status: 'stopped' | 'completed' | 'failed'; processedEvents: number };
      reserveCloses?: SimulationReserveClose[];
    };
export type WorkerUpdate =
  | {
      kind: 'state';
      state: SimulationState;
      result?: SimulationResult;
      reserveClose?: { requestId: string; command?: SimulationReserveClose };
    }
  | { kind: 'error'; message: string };
