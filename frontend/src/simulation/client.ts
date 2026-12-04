import type {
  ExecutionOptions,
  StudioRunCapture,
  StudioWorkerViewUpdate,
  WorkerCommand,
  WorkerUpdate,
} from './protocol';
import { createStudioSimulationClient as createStudioTransport } from './studio-client';
import type { SimulationModel } from './types';

const openWorker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

export class SimulationClient {
  private worker: Worker;
  constructor(
    model: SimulationModel,
    options: ExecutionOptions,
    update: (value: WorkerUpdate) => void,
  ) {
    this.worker = openWorker();
    this.worker.onmessage = ({ data }: MessageEvent<WorkerUpdate>) => update(data);
    this.worker.onerror = (event) =>
      update({ kind: 'error', message: event.message || 'Simulation worker failed.' });
    try {
      this.send({ kind: 'start', model, options });
    } catch (error) {
      this.worker.terminate();
      throw error;
    }
  }
  send(command: WorkerCommand) {
    this.worker.postMessage(command);
  }
  dispose() {
    this.worker.terminate();
  }
}

export function createStudioSimulationClient(
  capture: StudioRunCapture,
  update: (value: StudioWorkerViewUpdate) => void,
  createWorker = openWorker,
) {
  return createStudioTransport(capture, update, createWorker, true);
}
