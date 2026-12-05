import { assertExportActive, checkExportActive, waitForExport } from '../export/guard';
import { registerSvgJobsCleanup } from '../export/svg-job-lifecycle';
import type { SvgJobAuthority } from '../export/svg-job-types';
import { StorageError } from '../model/errors';
import type { StudioScorePosition } from './score-runtime';
import { renderStudioStageFrame, type StudioStageFrameExportSource } from './stage-frame-export';

export type StageFrameExportSourceSelection =
  | { kind: 'saved'; baseVersion: number; position?: StudioScorePosition }
  | { kind: 'run'; baseVersion: number; runId: string; snapshotId: number };

export const stageFrameExportLimits = {
  bytes: 32 * 1024 * 1024,
  active: 2,
  retained: 4,
  retainedBytes: 64 * 1024 * 1024,
  retentionMs: 10 * 60_000,
  deadlineMs: 90_000,
  resultChunkBytes: 786_432,
} as const;

const mimeTypes = { svg: 'image/svg+xml', png: 'image/png' } as const;
type Format = keyof typeof mimeTypes;

export interface StageFrameExportJobStatus {
  jobId: string;
  diagramId: string;
  source: StageFrameExportSourceSelection;
  format: Format;
  state: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  widthPx: number;
  heightPx: number;
  createdAt: string;
  updatedAt: string;
  bytes?: number;
  error?: { code: string; message: string };
}

interface Entry {
  status: StageFrameExportJobStatus;
  authority: SvgJobAuthority;
  render: AbortController;
  deadlineAt: number;
  expiresAt: number;
  drop(): void;
  deadline?: ReturnType<typeof setTimeout>;
  expiry?: ReturnType<typeof setTimeout>;
  result?: Blob;
}

type Authorization = () => Promise<void>;
type ErrorCode = 'NOT_FOUND' | 'NOT_READY' | 'BUSY' | 'LIMIT' | 'FAILED' | 'TIMEOUT';

function exportError(status: number, code: ErrorCode, message: string) {
  return Object.assign(new StorageError(status, message), { code: `STAGE_EXPORT_${code}` });
}

const missing = () =>
  exportError(404, 'NOT_FOUND', 'This Stage frame export is unavailable or expired.');
const timeout = () => exportError(422, 'TIMEOUT', 'Stage frame export exceeded 90 seconds.');
const active = (entry: Entry) =>
  entry.status.state === 'queued' || entry.status.state === 'running';

function base64(bytes: Uint8Array): string {
  const blocks: string[] = [];
  for (let start = 0; start < bytes.length; start += 32_768)
    blocks.push(String.fromCharCode(...bytes.subarray(start, start + 32_768)));
  return btoa(blocks.join(''));
}

class StageFrameExportJobs {
  private readonly entries = new Map<string, Entry>();

  start(
    diagramId: string,
    selection: StageFrameExportSourceSelection,
    format: Format,
    projection: StudioStageFrameExportSource,
    authority: SvgJobAuthority,
  ): StageFrameExportJobStatus {
    assertExportActive(authority.guard);
    if ([...this.entries.values()].filter(active).length >= stageFrameExportLimits.active)
      throw exportError(429, 'BUSY', 'Two Stage frame exports are already active.');
    const jobId = crypto.randomUUID();
    const now = Date.now();
    const createdAt = new Date(now).toISOString();
    const entry: Entry = {
      status: {
        jobId,
        diagramId,
        source: structuredClone(selection),
        format,
        state: 'queued',
        widthPx: projection.frame.widthPx,
        heightPx: projection.frame.heightPx,
        createdAt,
        updatedAt: createdAt,
      },
      authority,
      render: new AbortController(),
      deadlineAt: performance.now() + stageFrameExportLimits.deadlineMs,
      expiresAt: now + stageFrameExportLimits.retentionMs,
      drop: () => this.drop(jobId),
    };
    this.entries.set(jobId, entry);
    authority.guard.signal.addEventListener('abort', entry.drop, { once: true });
    entry.deadline = setTimeout(
      () => this.fail(entry, timeout()),
      stageFrameExportLimits.deadlineMs,
    );
    entry.expiry = setTimeout(entry.drop, stageFrameExportLimits.retentionMs);
    void this.run(entry, projection);
    return structuredClone(entry.status);
  }

  private async run(entry: Entry, projection: StudioStageFrameExportSource) {
    const original = entry.authority.guard;
    const guard = {
      signal: AbortSignal.any([original.signal, entry.render.signal]),
      assertCurrent: () => original.assertCurrent(),
      check: () => this.checkAuthority(entry),
    };
    try {
      await waitForExport(checkExportActive(guard), guard);
      this.assertCurrent(entry);
      if (performance.now() >= entry.deadlineAt) throw timeout();
      entry.status.state = 'running';
      entry.status.updatedAt = new Date().toISOString();
      const blob = await waitForExport(
        renderStudioStageFrame(entry.status.format, projection, guard),
        guard,
      );
      this.assertCurrent(entry);
      if (performance.now() >= entry.deadlineAt) throw timeout();
      if (blob.size > stageFrameExportLimits.bytes)
        throw exportError(422, 'LIMIT', 'Stage frame export exceeds the 32 MiB result limit.');
      if (!blob.size)
        throw exportError(422, 'FAILED', 'The Stage renderer returned an empty image.');
      clearTimeout(entry.deadline);
      entry.result = blob;
      entry.status.state = 'succeeded';
      entry.status.bytes = blob.size;
      entry.status.updatedAt = new Date().toISOString();
      this.trim();
    } catch (error) {
      if (this.entries.get(entry.status.jobId) !== entry || !active(entry)) return;
      try {
        assertExportActive(original);
      } catch {
        entry.drop();
        return;
      }
      this.fail(
        entry,
        error instanceof StorageError && 'code' in error && typeof error.code === 'string'
          ? { code: error.code, message: error.message }
          : exportError(
              422,
              'FAILED',
              error instanceof Error ? error.message : 'Stage frame rendering failed.',
            ),
      );
    }
  }

  private fail(entry: Entry, error: { code: string; message: string }) {
    if (this.entries.get(entry.status.jobId) !== entry || !active(entry)) return;
    clearTimeout(entry.deadline);
    entry.render.abort();
    entry.status.state = 'failed';
    entry.status.error = { code: error.code, message: error.message };
    entry.status.updatedAt = new Date().toISOString();
    this.trim();
  }

  private trim() {
    const retained = [...this.entries.values()]
      .filter((entry) => !active(entry))
      .sort((a, b) => a.status.updatedAt.localeCompare(b.status.updatedAt));
    let bytes = retained.reduce((sum, entry) => sum + (entry.result?.size ?? 0), 0);
    while (
      retained.length > stageFrameExportLimits.retained ||
      bytes > stageFrameExportLimits.retainedBytes
    ) {
      const oldest = retained.shift()!;
      bytes -= oldest.result?.size ?? 0;
      oldest.drop();
    }
  }

  private assertCurrent(entry: Entry) {
    if (this.entries.get(entry.status.jobId) !== entry) throw missing();
    if (Date.now() >= entry.expiresAt) {
      entry.drop();
      throw missing();
    }
    try {
      assertExportActive(entry.authority.guard);
    } catch (error) {
      entry.drop();
      throw error;
    }
  }

  private async checkAuthority(entry: Entry) {
    try {
      const guard = entry.authority.guard;
      await waitForExport(checkExportActive(guard), guard);
    } catch (error) {
      entry.drop();
      throw error;
    }
  }

  private async authorize(entry: Entry, authorize: Authorization) {
    await this.checkAuthority(entry);
    await waitForExport(Promise.resolve().then(authorize), entry.authority.guard);
  }

  private entry(diagramId: string, jobId: string) {
    const entry = this.entries.get(jobId);
    if (entry?.status.diagramId !== diagramId) throw missing();
    return entry;
  }

  async status(diagramId: string, jobId: string, authorize: Authorization) {
    const entry = this.entry(diagramId, jobId);
    await this.authorize(entry, authorize);
    this.assertCurrent(entry);
    return structuredClone(entry.status);
  }

  async result(
    diagramId: string,
    jobId: string,
    authorize: Authorization,
    offset: number,
    limit: number,
  ) {
    if (!Number.isSafeInteger(offset) || offset < 0)
      throw exportError(422, 'LIMIT', 'Stage frame result offset must be a non-negative integer.');
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > stageFrameExportLimits.resultChunkBytes
    )
      throw exportError(
        422,
        'LIMIT',
        'Stage frame result limit must be between 1 and 786,432 bytes.',
      );
    const entry = this.entry(diagramId, jobId);
    await this.authorize(entry, authorize);
    this.assertCurrent(entry);
    const blob = entry.result;
    if (entry.status.state !== 'succeeded' || !blob)
      throw exportError(
        409,
        'NOT_READY',
        'The Stage frame result is not ready. Read its job status first.',
      );
    if (offset > blob.size)
      throw exportError(
        422,
        'LIMIT',
        'Stage frame result offset must be within the binary result.',
      );
    const nextOffset = Math.min(blob.size, offset + limit);
    const chunk = blob.slice(offset, nextOffset);
    let buffer: ArrayBuffer;
    try {
      buffer = await waitForExport(chunk.arrayBuffer(), entry.authority.guard);
    } catch {
      this.assertCurrent(entry);
      throw exportError(422, 'FAILED', 'Could not read the Stage frame result.');
    }
    const bytes = new Uint8Array(buffer);
    try {
      await this.authorize(entry, authorize);
      this.assertCurrent(entry);
      return {
        jobId,
        format: entry.status.format,
        mimeType: mimeTypes[entry.status.format],
        encoding: 'base64' as const,
        offset,
        nextOffset,
        totalBytes: blob.size,
        data: base64(bytes),
        complete: nextOffset === blob.size,
      };
    } finally {
      bytes.fill(0);
    }
  }

  async cancel(diagramId: string, jobId: string, authorize: Authorization) {
    const entry = this.entry(diagramId, jobId);
    await this.authorize(entry, authorize);
    this.assertCurrent(entry);
    const status = structuredClone(entry.status);
    status.state = 'cancelled';
    status.updatedAt = new Date().toISOString();
    delete status.bytes;
    delete status.error;
    entry.drop();
    return status;
  }

  private drop(jobId: string) {
    const entry = this.entries.get(jobId);
    if (!entry) return;
    this.entries.delete(jobId);
    clearTimeout(entry.deadline);
    clearTimeout(entry.expiry);
    entry.authority.guard.signal.removeEventListener('abort', entry.drop);
    entry.render.abort();
    entry.result = undefined;
    entry.authority.dispose();
  }

  clear() {
    for (const entry of this.entries.values()) entry.drop();
  }
}

export const stageFrameExportJobs = new StageFrameExportJobs();
registerSvgJobsCleanup(() => stageFrameExportJobs.clear());
