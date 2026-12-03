import { checkExportActive, type ExportGuard } from '../../export/guard';
import { StorageError } from '../../model/errors';
import type { ReviewedStudioPlayerPackage } from './review';

export interface StudioPlayerPackageSummary {
  readonly id: string;
  readonly diagramId: string;
  readonly baseVersion: number;
  readonly archiveBytes: number;
  readonly runtimeId: string;
}

export interface PreparedStudioPlayerPackage {
  readonly summary: StudioPlayerPackageSummary;
  readonly reviewed: ReviewedStudioPlayerPackage;
  readonly signal: AbortSignal;
  check(): Promise<void>;
}

interface Authority {
  guard: ExportGuard;
  dispose(): void;
}

type Slot = { value: PreparedStudioPlayerPackage; dispose(): void };

let slot: Slot | undefined;
let preparing: { signal: AbortSignal } | undefined;
const listeners = new Set<() => void>();

export function getPreparedStudioPlayerPackage() {
  return slot?.value;
}

export function subscribePreparedStudioPlayerPackage(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function discardPreparedStudioPlayerPackage(id: string) {
  if (slot?.value.summary.id !== id) return false;
  replaceSlot(undefined);
  return true;
}

function replaceSlot(next: Slot | undefined) {
  const previous = slot;
  slot = next;
  previous?.dispose();
  listeners.forEach((listener) => listener());
}

class StudioPlayerPreparationBusy extends StorageError {
  readonly code = 'STUDIO_PLAYER_PREPARATION_BUSY';
  constructor() {
    super(409, 'Wait for the current Player package preparation to finish.');
  }
}

/** Hold one reviewable archive in this tab with its original vault and grant authority. */
export async function stageStudioPlayerPackage(
  createAuthority: () => Promise<Authority>,
  grant: AbortSignal,
  requestSignal: AbortSignal | undefined,
  work: (guard: ExportGuard) => Promise<ReviewedStudioPlayerPackage>,
): Promise<StudioPlayerPackageSummary> {
  const signal = requestSignal ? AbortSignal.any([grant, requestSignal]) : grant;
  signal.throwIfAborted();
  if (preparing && !preparing.signal.aborted) throw new StudioPlayerPreparationBusy();
  const job = { signal };
  preparing = job;
  let authority: Authority | undefined;
  try {
    const retained = await createAuthority();
    authority = retained;
    const inProgress = {
      ...retained.guard,
      signal: AbortSignal.any([signal, retained.guard.signal]),
    };
    await checkExportActive(inProgress);
    const reviewed = await work(inProgress);
    await checkExportActive(inProgress);

    const { manifest, archive } = reviewed;
    const summary = Object.freeze({
      id: crypto.randomUUID(),
      diagramId: manifest.revision.diagramId,
      baseVersion: manifest.revision.version,
      archiveBytes: archive.size,
      runtimeId: manifest.runtime.id,
    });
    const controller = new AbortController();
    const readySignal = AbortSignal.any([grant, retained.guard.signal, controller.signal]);
    const ready = { ...retained.guard, signal: readySignal };
    const discard = () => discardPreparedStudioPlayerPackage(summary.id);
    readySignal.addEventListener('abort', discard, { once: true });
    const value = { summary, reviewed, signal: readySignal, check: () => checkExportActive(ready) };
    authority = undefined;
    replaceSlot({
      value,
      dispose: () => {
        readySignal.removeEventListener('abort', discard);
        controller.abort();
        retained.dispose();
      },
    });
    return summary;
  } finally {
    authority?.dispose();
    if (preparing === job) preparing = undefined;
  }
}
