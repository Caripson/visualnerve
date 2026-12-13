import { checkExportActive } from '../export/guard';
import type { SvgJobAuthority } from '../export/svg-job-types';
import { IMPORT_LIMIT_SETTING, importLimitMb } from '../imports/limits';
import { StorageError } from '../model/errors';
import {
  logicalJsonChunks,
  logicalJsonLimits,
  parseLogicalJson,
} from '../security/vault-logical-json';
import { assertStudioBridgeAccess, StudioBridgeCommandError } from '../studio/bridge-authority';
import { assertStudioBridgeVersion } from '../studio/bridge-commands';
import { decodeProjectTransfer, encodeProjectTransfer } from '../studio/transfer';
import type { CommandOptions, Repository } from './repository';

const chunkBytes = 4 * 1024 * 1024;
const retentionMs = 10 * 60_000;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

interface Transfer {
  id: string;
  bytes: number;
  authority: SvgJobAuthority;
  drop: () => void;
}

interface Upload extends Transfer {
  chunks: Blob[];
  nextOffset: number;
  committing: boolean;
}

interface Download extends Transfer {
  diagramId: string;
  baseVersion: number;
  file?: Blob;
}

const uploads = new Map<string, Upload>();
const downloads = new Map<string, Download>();

function retain<T extends Transfer>(entries: Map<string, T>, entry: Omit<T, 'drop'>) {
  entry.authority.guard.assertCurrent();
  if (entries.size)
    throw new StorageError(429, 'Finish or discard the current Studio transfer first.');
  const { id, authority } = entry;
  const drop = () => {
    entries.delete(id);
    clearTimeout(expiry);
    authority.guard.signal.removeEventListener('abort', drop);
    authority.dispose();
  };
  const expiry = setTimeout(drop, retentionMs);
  const retained = { ...entry, drop } as T;
  entries.set(id, retained);
  authority.guard.signal.addEventListener('abort', drop, { once: true });
  return retained;
}

function fields(value: unknown, keys: readonly string[]) {
  if (
    !value ||
    typeof value !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw new StorageError(422, 'Invalid Studio project transfer fields.');
  return value as Record<string, unknown>;
}

function integer(value: unknown, label: string, minimum = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum)
    throw new StorageError(422, `${label} must be a whole number of at least ${minimum}.`);
  return value;
}

function parameter(query: URLSearchParams, name: string, fallback: number) {
  const values = query.getAll(name);
  if (!values.length) return fallback;
  if (values.length > 1 || !/^\d+$/.test(values[0]))
    throw new StorageError(422, `Invalid Studio project result ${name}.`);
  return integer(Number(values[0]), name);
}

function decodeChunk(value: unknown) {
  if (typeof value !== 'string' || !value.length)
    throw new StorageError(422, 'Supply a nonempty base64 chunk.');
  if (value.length > 4 * Math.ceil(chunkBytes / 3))
    throw new StorageError(413, 'A Studio project transfer chunk can contain up to 4 MiB.');
  let binary: string;
  try {
    binary = atob(value);
    if (btoa(binary) !== value) throw new Error();
  } catch {
    throw new StorageError(422, 'Use canonical standard base64 with padding for each chunk.');
  }
  if (binary.length > chunkBytes)
    throw new StorageError(413, 'A Studio project transfer chunk can contain up to 4 MiB.');
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function encodeChunk(bytes: Uint8Array) {
  const blocks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 32_768)
    blocks.push(String.fromCharCode(...bytes.subarray(offset, offset + 32_768)));
  return btoa(blocks.join(''));
}

function uploadStatus({ id, bytes, nextOffset }: Upload) {
  return { id, bytes, nextOffset, chunkBytes };
}

async function prepareDownload(
  repo: Repository,
  payload: unknown,
  authority: SvgJobAuthority,
  authorize: () => Promise<void>,
) {
  const { diagramId, baseVersion } = fields(payload, ['diagramId', 'baseVersion']);
  if (typeof diagramId !== 'string' || !uuid.test(diagramId))
    throw new StorageError(422, 'Choose a saved Studio diagram UUID.');
  if (baseVersion === undefined)
    throw new StudioBridgeCommandError(
      428,
      'VERSION_REQUIRED',
      'baseVersion',
      'Read the saved Studio revision before exporting the project.',
    );
  const revision = integer(baseVersion, 'Base version', 1);
  const check = () => {
    authority.guard.assertCurrent();
    assertStudioBridgeAccess(diagramId);
  };
  check();
  const entry = retain(downloads, {
    id: crypto.randomUUID(),
    diagramId,
    baseVersion: revision,
    bytes: 0,
    authority,
  });
  try {
    const graph = await repo.getGraph(diagramId);
    assertStudioBridgeVersion(graph, revision);
    const envelope = encodeProjectTransfer(graph);
    if (envelope.format !== 'visual-nerve-studio')
      throw new StorageError(422, 'Choose a diagram with saved Studio project data.');
    const parts: BlobPart[] = [];
    const budget = { bytes: 0, values: 0 };
    try {
      for (const chunk of logicalJsonChunks(envelope, {
        chunkBytes: logicalJsonLimits.chunkBytes,
        budget,
      })) {
        parts.push(new Blob([new Uint8Array(chunk)]));
        if (parts.length % 8 === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0));
          check();
        }
      }
    } catch (error) {
      check();
      if ((error as { code?: string }).code === 'LIMIT_EXCEEDED')
        throw new StorageError(413, 'This Studio project exceeds the native JSON transfer limit.');
      throw error;
    }
    await authorize();
    await checkExportActive(authority.guard);
    check();
    const file = new Blob(parts, { type: 'application/json' });
    entry.file = file;
    entry.bytes = file.size;
    return { id: entry.id, diagramId, baseVersion: revision, bytes: file.size, chunkBytes };
  } catch (error) {
    entry.drop();
    throw error;
  }
}

async function readDownload(entry: Download, url: URL, check: () => Promise<void>) {
  if (!entry.file) throw new StorageError(409, 'Wait for the Studio project export to finish.');
  if ([...url.searchParams.keys()].some((key) => key !== 'offset' && key !== 'limit'))
    throw new StorageError(422, 'Studio project downloads accept only offset and limit.');
  const offset = parameter(url.searchParams, 'offset', 0);
  const limit = parameter(url.searchParams, 'limit', chunkBytes);
  if (offset > entry.bytes || limit < 1 || limit > chunkBytes)
    throw new StorageError(422, 'Choose an offset within the file and a limit of 1 byte to 4 MiB.');
  const nextOffset = Math.min(entry.bytes, offset + limit);
  const bytes = new Uint8Array(await entry.file.slice(offset, nextOffset).arrayBuffer());
  try {
    await check();
    return {
      id: entry.id,
      encoding: 'base64',
      offset,
      nextOffset,
      totalBytes: entry.bytes,
      data: encodeChunk(bytes),
      complete: nextOffset === entry.bytes,
    };
  } finally {
    bytes.fill(0);
  }
}

async function importUpload(
  repo: Repository,
  entry: Upload,
  check: () => Promise<void>,
  options: CommandOptions,
) {
  if (entry.committing)
    throw new StorageError(409, 'This Studio project import is already saving.');
  if (entry.nextOffset !== entry.bytes)
    throw new StorageError(409, 'Send the remaining Studio project chunks before importing.');
  entry.committing = true;
  try {
    let value: unknown;
    try {
      const decoder = new TextDecoder('utf-8', { fatal: true });
      const parts: string[] = [];
      for (const chunk of entry.chunks) {
        parts.push(decoder.decode(await chunk.arrayBuffer(), { stream: true }));
        entry.authority.guard.assertCurrent();
      }
      parts.push(decoder.decode());
      await check();
      value = parseLogicalJson(parts.join(''), { bytes: entry.bytes, values: 0 });
    } catch {
      await check();
      throw new StorageError(422, 'Choose a valid Visual Nerve Studio project JSON file.');
    }
    if ((value as { format?: string } | null)?.format !== 'visual-nerve-studio')
      throw new StorageError(422, 'Choose a Visual Nerve Studio project file.');
    const graph = decodeProjectTransfer(value);
    const sourceId = graph.diagram.id;
    assertStudioBridgeAccess(sourceId);
    const saved = await repo.importGraph(
      graph,
      async (scope) => {
        await options.beforeWrite?.(scope);
        const byteLimit =
          importLimitMb((await scope.settings.get(IMPORT_LIMIT_SETTING))?.value) * 1024 * 1024;
        if (entry.bytes > byteLimit)
          throw new StorageError(
            413,
            'The Studio file exceeds the current workspace import limit.',
          );
        options.signal?.throwIfAborted();
        entry.authority.guard.assertCurrent();
        assertStudioBridgeAccess(sourceId);
      },
      entry.authority.guard.signal,
    );
    entry.drop();
    return {
      diagramId: saved.diagram.id,
      baseVersion: saved.diagram.version,
      name: saved.diagram.name,
    };
  } finally {
    entry.committing = false;
  }
}

export async function studioProjectTransfer(
  repo: Repository,
  url: URL,
  method: string,
  payload: unknown,
  options: CommandOptions,
) {
  const path = /^\/studio\/project-(imports|exports)(?:\/([\da-fA-F-]{36})(\/commit)?)?$/.exec(
    url.pathname,
  );
  if (!path || url.hash || (path[2] && !uuid.test(path[2])))
    throw new StorageError(404, 'Unknown Studio project transfer endpoint.');
  const [, kind, id, commit] = path;
  const upload = kind === 'imports';
  if ((commit && !upload) || (url.search && (upload || method !== 'GET' || !id)))
    throw new StorageError(404, 'Unknown Studio project transfer endpoint.');
  const allowed = !id || commit ? ['POST'] : upload ? ['GET', 'PUT', 'DELETE'] : ['GET', 'DELETE'];
  if (!allowed.includes(method))
    throw new StorageError(405, `Use ${allowed.join(' or ')} for this Studio project transfer.`);
  const { beforeRequest, externalJobAuthority } = options;
  if (!beforeRequest || !options.beforeWrite || !externalJobAuthority)
    throw new StorageError(403, 'Use Studio project transfer through a connected Studio bridge.');
  const authorize = async () => {
    options.signal?.throwIfAborted();
    await beforeRequest();
    options.signal?.throwIfAborted();
  };
  await authorize();
  if (!id) {
    const authority = await externalJobAuthority();
    try {
      if (!upload) return await prepareDownload(repo, payload, authority, authorize);
      const { bytes: size } = fields(payload, ['bytes']);
      const bytes = integer(size, 'File size', 1);
      const limit =
        importLimitMb((await repo.db.settings.get(IMPORT_LIMIT_SETTING))?.value) * 1024 * 1024;
      if (bytes > limit)
        throw new StorageError(413, 'The Studio file exceeds the workspace import limit.');
      await authorize();
      return uploadStatus(
        retain(uploads, {
          id: crypto.randomUUID(),
          bytes,
          authority,
          chunks: [],
          nextOffset: 0,
          committing: false,
        }),
      );
    } catch (error) {
      authority.dispose();
      throw error;
    }
  }

  const entry = upload ? uploads.get(id) : downloads.get(id);
  if (!entry)
    throw new StorageError(404, 'This Studio project transfer is unavailable or expired.');
  const check = async () => {
    await authorize();
    await checkExportActive(entry.authority.guard);
    if ('diagramId' in entry) assertStudioBridgeAccess(entry.diagramId);
  };
  await check();
  if (commit || (method !== 'PUT' && payload !== undefined && payload !== null))
    fields(payload, []);
  if (method === 'DELETE') {
    if ('committing' in entry && entry.committing)
      throw new StorageError(409, 'Wait for the Studio project import to finish.');
    entry.drop();
    return;
  }
  if ('diagramId' in entry) return readDownload(entry, url, check);
  if (commit) return importUpload(repo, entry, check, options);
  if (method === 'GET') return uploadStatus(entry);
  const { offset: inputOffset, data } = fields(payload, ['offset', 'data']);
  const offset = integer(inputOffset, 'Upload offset');
  if (offset !== entry.nextOffset)
    throw new StorageError(409, 'Read the Studio upload status and resume at nextOffset.');
  const chunk = decodeChunk(data);
  if (offset + chunk.byteLength > entry.bytes)
    throw new StorageError(413, 'This chunk exceeds the declared Studio file size.');
  entry.chunks.push(new Blob([chunk]));
  entry.nextOffset += chunk.byteLength;
  return uploadStatus(entry);
}
