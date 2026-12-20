import { afterEach, expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import { prepareStudioImage, importStudioImage } from '../src/studio/images';
import { prepareConvertedImage } from '../src/studio/convert-image';
import { indexedBytes } from './studio-e2e/indexed-png-fixture';
import {
  applyStudioBridgeCommands,
  prepareStudioBridgeConversions,
  studioBridgeOriginalRequests,
} from '../src/studio/bridge-commands';
import type { ConversionResult } from '../src/studio/bitmap-conversion-worker';

const id = () => crypto.randomUUID();
const colors = ['#ffe9b0', '#081831'];
const options = { depth: 1 as const, dither: true, trimWhite: false };
afterEach(() => vi.unstubAllGlobals());

async function fixture() {
  const graph = blankGraph('Imports');
  const studio = emptyStudioProject();
  const paletteCastId = id();
  studio.paletteCastId = paletteCastId;
  studio.cast.push({
    id: paletteCastId,
    name: 'Dawn',
    content: { kind: 'palette', colors: [...colors] },
  });
  graph.diagram.settings.studio = studio;
  const bytes = indexedBytes(2, 1, new Uint8Array([0, 1]), colors);
  const file = new File([bytes], 'Dawn.png');
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer });
  vi.stubGlobal('createImageBitmap', async () => ({ width: 2, height: 1, close() {} }));
  const image = await prepareStudioImage(file);
  const source = importStudioImage(graph, image);
  const command = {
    type: 'cast.image.convert',
    sourceCastId: source.castId,
    name: 'Copy',
    castId: id(),
    ...options,
  };
  const batch = { baseVersion: source.graph.diagram.version, actions: [command] };
  return {
    graph: source.graph,
    source: getStudioProject(source.graph)!.assets[0],
    command,
    batch,
    bytes,
  };
}

function worker(response?: ConversionResult) {
  const terminate = vi.fn();
  const send = vi.fn();
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (event: { data: ConversionResult }) => void;
      terminate = terminate;
      postMessage(job: unknown) {
        send(job);
        if (response) queueMicrotask(() => this.onmessage?.({ data: response }));
      }
    },
  );
  return { terminate, send };
}

it('terminates the current worker and refuses to start another when canceled', async () => {
  const { source } = await fixture();
  const { terminate, send } = worker();
  const abort = new AbortController();
  const result = prepareConvertedImage(source, options, colors, abort.signal);
  abort.abort();
  await expect(result).rejects.toBe(abort.signal.reason);
  await expect(prepareConvertedImage(source, options, colors, abort.signal)).rejects.toBe(
    abort.signal.reason,
  );
  expect(terminate).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledOnce();
});

it('carries size errors through the worker and bridge with the correct action index', async () => {
  const { graph, batch } = await fixture();
  const { terminate } = worker({ status: 413, error: 'PNG exceeds 2 MiB.' });
  await expect(
    prepareStudioBridgeConversions(graph, batch, new Map(), new AbortController().signal),
  ).rejects.toMatchObject({
    status: 413,
    issues: [{ path: 'actions.0', message: 'PNG exceeds 2 MiB.' }],
  });
  expect(terminate).toHaveBeenCalledOnce();
  expect(getStudioProject(graph)!.cast).toHaveLength(2);
});

it('checks conversion settings and the reviewed movie palette when committing an ordered batch', async () => {
  const { graph, batch, command, bytes } = await fixture();
  // A browser File exposes arrayBuffer. Use the actual verification code in jsdom too.
  vi.stubGlobal(
    'File',
    class extends File {
      override async arrayBuffer() {
        return bytes.buffer;
      }
    },
  );
  const { terminate, send } = worker([
    {
      bytes,
      width: 2,
      height: 1,
      left: 0,
      top: 0,
      paletteIndices: [0, 1],
    },
  ]);
  const converted = await prepareStudioBridgeConversions(
    graph,
    batch,
    new Map(),
    new AbortController().signal,
  );
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ options, palette: colors }));
  expect(terminate).toHaveBeenCalledOnce();
  const commit = (next = graph, action = command) =>
    applyStudioBridgeCommands(next, { ...batch, actions: [action] }, undefined, converted);
  const saved = getStudioProject(commit().graph)!;
  expect(saved.assets).toHaveLength(1);
  expect(saved.assets[0]).not.toHaveProperty('paletteIndices');
  expect(saved.cast.at(-1)).toMatchObject({
    id: command.castId,
    content: { kind: 'asset', paletteIndices: [0, 1] },
  });
  expect(() => commit(graph, { ...command, dither: false })).toThrow('Prepare this conversion');
  expect(() => commit(graph, { ...command, trimWhite: true })).toThrow('Prepare this conversion');
  const changed = structuredClone(graph);
  const palette = getStudioProject(changed)!.cast[0].content;
  if (palette.kind !== 'palette') throw new Error('Missing palette');
  palette.colors.reverse();
  expect(() => commit(changed)).toThrow('Prepare this conversion');
  expect(() => applyStudioBridgeCommands(graph, batch)).toThrow('Prepare this conversion');
  expect(getStudioProject(graph)!.cast).toHaveLength(2);
});

it('validates exclusive image sources, depth and booleans before running a worker', async () => {
  const { graph, command, batch } = await fixture();
  const { sourceCastId: _, ...other } = command;
  for (const action of [other, { ...command, data: 'AAAA' }])
    expect(() => studioBridgeOriginalRequests([action])).toThrow('exactly one');
  for (const changes of [
    { depth: 3 },
    { depth: 'rgba', dither: true },
    { trimWhite: 1 },
    { sourceCastId: id() },
    { unexpected: true },
  ]) {
    expect(() =>
      applyStudioBridgeCommands(graph, { ...batch, actions: [{ ...command, ...changes }] }),
    ).toThrow();
  }
});
