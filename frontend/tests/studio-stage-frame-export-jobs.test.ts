// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { clearSvgJobsIfLoaded } from '../src/export/svg-job-lifecycle';
import { StorageError } from '../src/model/errors';
import { emptyStudioProject } from '../src/studio/document';
import {
  stageFrameExportJobs,
  stageFrameExportLimits,
  type StageFrameExportSourceSelection,
} from '../src/studio/stage-frame-export-jobs';
import { renderStudioStageFrame } from '../src/studio/stage-frame-export';
import { captureStudioStageTheme } from '../src/studio/stage-projection';

vi.mock('../src/studio/stage-frame-export', () => ({ renderStudioStageFrame: vi.fn() }));

const render = vi.mocked(renderStudioStageFrame);
const diagram = 'diagram';
const authorize = async () => {};
const selection: StageFrameExportSourceSelection = {
  kind: 'saved',
  baseVersion: 4,
  position: { sceneId: 'scene', frame: 15 },
};
const projection = {
  frame: { widthPx: 500, heightPx: 320, background: 'transparent' as const },
  project: emptyStudioProject(),
  chart: { diagramName: 'Stage export', nodeTitles: new Map() },
  theme: captureStudioStageTheme(),
};

function authority() {
  const controller = new AbortController();
  return {
    guard: {
      signal: controller.signal,
      assertCurrent: () => controller.signal.throwIfAborted(),
      check: async () => controller.signal.throwIfAborted(),
    },
    revoke: () => controller.abort(),
    dispose: vi.fn(() => controller.abort()),
  };
}

function start(format: 'svg' | 'png' = 'svg', owner = authority()) {
  return stageFrameExportJobs.start(diagram, selection, format, projection, owner);
}

function status(id: string) {
  return stageFrameExportJobs.status(diagram, id, authorize);
}

async function complete(blob: Blob, format: 'svg' | 'png' = 'svg') {
  render.mockResolvedValueOnce(blob);
  const job = start(format);
  await vi.waitFor(async () =>
    expect(await status(job.jobId)).toMatchObject({ state: 'succeeded' }),
  );
  return job;
}

afterEach(() => {
  stageFrameExportJobs.clear();
  render.mockReset();
  vi.useRealTimers();
});

it('retains the selected frame and delivers individually encoded, authorized byte slices', async () => {
  const payload = '<svg>Grön</svg>';
  const blob = new Blob([payload], { type: 'image/svg+xml;charset=utf-8' });
  let finish!: (value: Blob) => void;
  render.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  const job = start();
  const { jobId } = job;
  expect(job).toMatchObject({
    source: selection,
    format: 'svg',
    state: 'queued',
    widthPx: 500,
    heightPx: 320,
  });
  await expect(
    stageFrameExportJobs.status('other-diagram', jobId, authorize),
  ).rejects.toMatchObject({
    status: 404,
    code: 'STAGE_EXPORT_NOT_FOUND',
  });
  await expect(stageFrameExportJobs.result(diagram, jobId, authorize, 0, 3)).rejects.toMatchObject({
    status: 409,
    code: 'STAGE_EXPORT_NOT_READY',
  });
  finish(blob);
  await vi.waitFor(async () =>
    expect(await status(jobId)).toMatchObject({ state: 'succeeded', bytes: blob.size }),
  );
  expect(render).toHaveBeenCalledWith(
    'svg',
    projection,
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );

  const parts: Buffer[] = [];
  for (let offset = 0; offset < blob.size; ) {
    const reply = await stageFrameExportJobs.result(diagram, jobId, authorize, offset, 3);
    expect(reply).toMatchObject({
      jobId,
      format: 'svg',
      mimeType: 'image/svg+xml',
      encoding: 'base64',
      offset,
      nextOffset: Math.min(offset + 3, blob.size),
      totalBytes: blob.size,
      complete: offset + 3 >= blob.size,
    });
    parts.push(Buffer.from(reply.data, 'base64'));
    offset = reply.nextOffset;
  }
  expect(Buffer.concat(parts).toString('utf8')).toBe(payload);
  await expect(
    stageFrameExportJobs.result(diagram, jobId, authorize, blob.size + 1, 3),
  ).rejects.toMatchObject({
    status: 422,
    code: 'STAGE_EXPORT_LIMIT',
  });
  await expect(
    stageFrameExportJobs.result(
      diagram,
      jobId,
      authorize,
      0,
      stageFrameExportLimits.resultChunkBytes + 1,
    ),
  ).rejects.toMatchObject({ status: 422, code: 'STAGE_EXPORT_LIMIT' });

  const request = vi
    .fn<() => Promise<void>>()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new StorageError(403, 'Request grant revoked.'));
  await expect(stageFrameExportJobs.result(diagram, jobId, request, 0, 3)).rejects.toMatchObject({
    status: 403,
    message: 'Request grant revoked.',
  });
  expect((await status(jobId)).state).toBe('succeeded');
});

it('bounds active jobs and aborts their rendering on cancellation, grant revocation and lock', async () => {
  render.mockImplementation(() => new Promise<Blob>(() => {}));
  const firstOwner = authority();
  const secondOwner = authority();
  const first = start('png', firstOwner);
  const second = start('png', secondOwner);
  expect(() => start()).toThrow(
    expect.objectContaining({ status: 429, code: 'STAGE_EXPORT_BUSY' }),
  );
  await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(2));
  const [firstGuard, secondGuard] = render.mock.calls.map(([, , guard]) => guard!);

  expect(await stageFrameExportJobs.cancel(diagram, first.jobId, authorize)).toMatchObject({
    state: 'cancelled',
  });
  expect(firstGuard.signal.aborted).toBe(true);
  expect(firstOwner.dispose).toHaveBeenCalledOnce();
  await expect(status(first.jobId)).rejects.toMatchObject({ status: 404 });

  secondOwner.revoke();
  expect(secondGuard.signal.aborted).toBe(true);
  expect(secondOwner.dispose).toHaveBeenCalledOnce();
  await expect(status(second.jobId)).rejects.toMatchObject({ status: 404 });
  const completed = await complete(new Blob(['PNG']), 'png');
  expect(
    await stageFrameExportJobs.result(diagram, completed.jobId, authorize, 0, 8),
  ).toMatchObject({
    mimeType: 'image/png',
    complete: true,
  });
  clearSvgJobsIfLoaded();
  await expect(status(completed.jobId)).rejects.toMatchObject({ status: 404 });
});

it('discards an in-flight result chunk when its originating authority is revoked', async () => {
  const blob = new Blob(['private']);
  const chunk = blob.slice(0, 3);
  let finish!: (value: ArrayBuffer) => void;
  const reading = vi
    .spyOn(chunk, 'arrayBuffer')
    .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  vi.spyOn(blob, 'slice').mockReturnValueOnce(chunk);
  render.mockResolvedValueOnce(blob);
  const owner = authority();
  const job = start('svg', owner);
  await vi.waitFor(async () =>
    expect(await status(job.jobId)).toMatchObject({ state: 'succeeded' }),
  );
  const result = stageFrameExportJobs.result(diagram, job.jobId, authorize, 0, 3);
  const unavailable = expect(result).rejects.toMatchObject({
    status: 404,
    code: 'STAGE_EXPORT_NOT_FOUND',
  });
  await vi.waitFor(() => expect(reading).toHaveBeenCalledOnce());
  owner.revoke();
  finish(new Uint8Array([112, 114, 105]).buffer);
  await unavailable;
  expect(owner.dispose).toHaveBeenCalledOnce();
});

it('retains timeout status while releasing image work, then expires the job and its authority', async () => {
  vi.useFakeTimers();
  render.mockImplementation(() => new Promise<Blob>(() => {}));
  const owner = authority();
  const job = start('png', owner);
  await vi.advanceTimersByTimeAsync(stageFrameExportLimits.deadlineMs);
  expect(render.mock.calls[0][2]!.signal.aborted).toBe(true);
  expect(await status(job.jobId)).toMatchObject({
    state: 'failed',
    error: { code: 'STAGE_EXPORT_TIMEOUT' },
  });
  await expect(
    stageFrameExportJobs.result(diagram, job.jobId, authorize, 0, 1),
  ).rejects.toMatchObject({
    status: 409,
    code: 'STAGE_EXPORT_NOT_READY',
  });
  await vi.advanceTimersByTimeAsync(
    stageFrameExportLimits.retentionMs - stageFrameExportLimits.deadlineMs,
  );
  expect(owner.dispose).toHaveBeenCalledOnce();
  await expect(status(job.jobId)).rejects.toMatchObject({ status: 404 });
});

it('rejects oversized renderer output and evicts old results at the retained byte and count limits', async () => {
  const maximum = new Blob([new Uint8Array(stageFrameExportLimits.bytes)]);
  render.mockResolvedValueOnce(new Blob([maximum, 'x']));
  const tooLarge = start();
  await vi.waitFor(async () =>
    expect(await status(tooLarge.jobId)).toMatchObject({
      state: 'failed',
      error: { code: 'STAGE_EXPORT_LIMIT' },
    }),
  );
  const first = await complete(maximum);
  const second = await complete(maximum);
  const latest = await complete(new Blob(['x']));
  await expect(status(first.jobId)).rejects.toMatchObject({ status: 404 });
  expect((await status(second.jobId)).bytes).toBe(maximum.size);
  expect((await status(latest.jobId)).bytes).toBe(1);

  for (let index = 0; index < stageFrameExportLimits.retained; index++)
    await complete(new Blob(['x']));
  await expect(status(tooLarge.jobId)).rejects.toMatchObject({ status: 404 });
  await expect(status(second.jobId)).rejects.toMatchObject({ status: 404 });
  await expect(status(latest.jobId)).rejects.toMatchObject({ status: 404 });
});
