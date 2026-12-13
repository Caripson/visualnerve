import { File } from 'node:buffer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blankGraph, type Graph } from '../src/model/types';
import type { WorkspaceStorage } from '../src/storage/contracts';
import { studioCommand } from '../src/storage/studio-commands';
import { revokeStudioBridgeGrant } from '../src/studio/bridge-authority';
import { studioAssetLimits } from '../src/studio/document';

vi.mock(import('../src/studio/feature'), async (original) => ({
  ...(await original()),
  studioDevEnabled: true,
}));

const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

afterEach(() => vi.unstubAllGlobals());

function commandFixture() {
  const graph = blankGraph('Bridge image');
  graph.diagram.version = 7;
  let saved = graph;
  const scope = {
    settings: { get: async () => ({ key: 'mcp-access', value: 'write' }) },
  } as unknown as WorkspaceStorage;
  const castId = crypto.randomUUID();
  const mutate = vi.fn(
    async (
      change: (graph: Graph) => Graph,
      authorize: (scope: WorkspaceStorage) => Promise<void>,
    ) => {
      await authorize(scope);
      const current = saved;
      const next = change(current);
      if (current !== next)
        saved = { ...next, diagram: { ...next.diagram, version: current.diagram.version + 1 } };
      return saved;
    },
  );
  const repo = {
    transact: vi.fn(),
    inspect: async <Result>(
      inspect: (graph: Graph) => Result,
      authorize: (scope: WorkspaceStorage) => Promise<void>,
    ) => {
      await authorize(scope);
      return inspect(saved);
    },
    mutate,
  };
  return {
    mutate,
    saved: () => saved,
    advanceVersion: () => {
      saved = { ...saved, diagram: { ...saved.diagram, version: saved.diagram.version + 1 } };
    },
    send: (data: string, suffix = '/commands') =>
      studioCommand(
        { db: scope, getGraph: async () => saved, importGraph: vi.fn() },
        graph.diagram.id,
        new URL(`/diagrams/${graph.diagram.id}/studio${suffix}`, 'http://browser.local'),
        'POST',
        { baseVersion: 7, actions: [{ type: 'cast.image.import', castId, name: 'Image', data }] },
        {},
        repo,
      ),
  };
}

function delayedDecode() {
  vi.stubGlobal('File', File);
  const bitmap = { width: 1, height: 1, close: vi.fn() };
  let finish!: (image: typeof bitmap) => void;
  const decode = vi.fn(() => new Promise<typeof bitmap>((resolve) => (finish = resolve)));
  vi.stubGlobal('createImageBitmap', decode);
  return {
    started: () => expect.poll(() => decode.mock.calls.length).toBe(1),
    finish: () => finish(bitmap),
    close: bitmap.close,
  };
}

describe('Studio bridge media admission', () => {
  it('rejects non-canonical input and a decoded image one byte over the cap before decoding', async () => {
    const { send, mutate, saved } = commandFixture();
    const decode = vi.fn();
    vi.stubGlobal('createImageBitmap', decode);
    for (const data of ['', 'AA', 'AB==', 'AA=\n', `data:image/png;base64,${png}`]) {
      await expect(send(data)).rejects.toMatchObject({
        status: 422,
        code: 'STUDIO_INVALID_INPUT',
        issues: [{ path: 'actions.0.data' }],
      });
    }
    const oversized = btoa('\0'.repeat(studioAssetLimits.assetBytes + 1));
    expect(oversized.length).toBe(4 * Math.ceil(studioAssetLimits.assetBytes / 3));
    await expect(send(oversized, '/commands/validate')).rejects.toMatchObject({
      status: 413,
      code: 'STUDIO_IMAGE_TOO_LARGE',
      issues: [{ path: 'actions.0.data' }],
    });
    expect(decode).not.toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
    expect(saved().diagram.version).toBe(7);
  });

  it('cancels the media preparation before the transaction when its originating grant is revoked', async () => {
    const { send, mutate, saved } = commandFixture();
    const decode = delayedDecode();
    const outcome = expect(send(png)).rejects.toMatchObject({ status: 403 });
    await decode.started();
    revokeStudioBridgeGrant();
    await outcome;
    decode.finish();
    await expect.poll(() => decode.close.mock.calls.length).toBe(1);
    expect(mutate).not.toHaveBeenCalled();
    expect(saved().diagram.version).toBe(7);
  });

  it('checks the saved revision again after image preparation', async () => {
    const { send, advanceVersion, saved } = commandFixture();
    const decode = delayedDecode();
    const outcome = expect(send(png)).rejects.toMatchObject({
      status: 409,
      code: 'VERSION_CONFLICT',
    });
    await decode.started();
    advanceVersion();
    const changed = saved();
    decode.finish();
    await outcome;
    expect(saved()).toBe(changed);
    expect(saved().diagram.settings.studio).toBeUndefined();
  });
});
