import type {
  ExecutionOptions,
  StudioRunCapture,
  StudioWorkerCommand,
  StudioWorkerUpdate,
  WorkerCommand,
  WorkerUpdate,
} from './protocol';
import type { SimulationModel } from './types';

function openWorker<Update>(update: (value: Update) => void, failed: (message: string) => void) {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<Update>) => update(event.data);
  worker.onerror = (event) => failed(event.message || 'Simulation worker failed.');
  return worker;
}

export class SimulationClient {
  private worker: Worker;
  constructor(
    model: SimulationModel,
    options: ExecutionOptions,
    update: (value: WorkerUpdate) => void,
  ) {
    this.worker = openWorker(update, (message) => update({ kind: 'error', message }));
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
  update: (value: StudioWorkerUpdate) => void,
) {
  const worker = openWorker(update, (message) => update({ kind: 'error', message }));
  const send = (command: StudioWorkerCommand) => worker.postMessage(command);
  try {
    send({ kind: 'studio-start', capture });
  } catch (error) {
    worker.terminate();
    throw error;
  }
  return { send, dispose: () => worker.terminate() };
}
