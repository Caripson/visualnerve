import { Blob as NodeBlob } from 'node:buffer';
import { BroadcastChannel } from 'node:worker_threads';
import { expect, it, vi } from 'vitest';
import { openStudioPlayerPreview, receiveStudioPlayerPreview } from '../src/studio/player/preview';

it('cancels the verified receiver when the final creator check fails with a live signal', async () => {
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('BroadcastChannel', BroadcastChannel);
  const creator = new AbortController();
  const viewer = new AbortController();
  const guard = vi
    .fn<() => Promise<void>>()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('The saved review is no longer active.'));
  const install = vi.fn(async () => {});
  let receiver: Promise<void> | undefined;
  const open = vi.spyOn(window, 'open').mockImplementation((url) => {
    const id = new URL(String(url)).hash.slice('#preview='.length);
    receiver = receiveStudioPlayerPreview(
      id,
      viewer.signal,
      async () => {},
      async (received) => received.text(),
      install,
    );
    void receiver.catch(() => {});
    return null;
  });
  try {
    const archive = new Blob(['The exact reviewed data'], { type: 'application/zip' });
    await expect(openStudioPlayerPreview(archive, guard, creator.signal)).rejects.toThrow(
      'The saved review is no longer active.',
    );
    await expect(receiver).rejects.toThrow('Studio canceled this audience preview.');
    expect(guard).toHaveBeenCalledTimes(2);
    expect(install).not.toHaveBeenCalled();
    expect(creator.signal.aborted).toBe(false);
  } finally {
    creator.abort();
    viewer.abort();
    open.mockRestore();
    vi.unstubAllGlobals();
  }
});
