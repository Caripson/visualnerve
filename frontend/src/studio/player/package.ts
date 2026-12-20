import { zipSync } from 'fflate';
import { getBehaviorLibrary } from '../../behaviors/document';
import { BoundedZip } from '../../imports/bounded-zip';
import { DEFAULT_IMPORT_LIMIT_BYTES } from '../../imports/limits';
import { getStudioProject } from '../document';
import { verifyStudioImageAssets } from '../images';
import { verifyStudioMediaAssets } from '../media-assets';
import { studioPhysicsAdapterVersion, studioPhysicsStepTicks } from '../physics-definition';
import { validateStudioPlayerContent, type StudioPlayerContent } from './document';

const runtimeName = 'runtime.json';
const manifestName = 'manifest.json';
const contentName = 'content.json';
const packageLimit = DEFAULT_IMPORT_LIMIT_BYTES;
const metadataLimit = 1024 * 1024;
const runtimeFileLimit = 512;
const utf8 = new TextDecoder('utf-8', { fatal: true });
const digestPattern = /^[a-f0-9]{64}$/;
const runtimePath = /^(?:index\.html|assets\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*)$/;

interface FileDescriptor {
  path: string;
  bytes: number;
  sha256: string;
}

export interface StudioPlayerRuntime {
  format: 'visual-nerve-player-runtime';
  formatVersion: 1;
  id: string;
  files: FileDescriptor[];
}

interface MediaDescriptor {
  id: string;
  mime: string;
  bytes: number;
  sha256: string;
}

interface StudioPlayerManifest {
  format: 'visual-nerve-player';
  formatVersion: 1;
  hostVersion: 1;
  studioSchemaVersion: 1;
  revision: { diagramId: string; version: number };
  languageVersions: number[];
  runtime: StudioPlayerRuntime;
  content: FileDescriptor;
  media: MediaDescriptor[];
  physics?: {
    engine: typeof studioPhysicsAdapterVersion;
    stepTicks: typeof studioPhysicsStepTicks;
  };
}

export interface StudioPlayerPackageIdentity {
  revision: number;
  contentSha256: string;
}

export interface OpenedStudioPlayerPackage {
  content: StudioPlayerContent;
  identity: StudioPlayerPackageIdentity;
}

function object(
  value: unknown,
  required: readonly string[],
  label: string,
  optional: readonly string[] = [],
) {
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype)
    throw new Error(`Invalid ${label}.`);
  const fields = value as Record<string, unknown>;
  if (
    required.some((key) => !Object.hasOwn(fields, key)) ||
    Object.keys(fields).some((key) => !required.includes(key) && !optional.includes(key))
  )
    throw new Error(`Invalid fields in ${label}.`);
  return fields;
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function assertPlayerBytes(bytes: number, limit: number, label: string) {
  if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error(`${label} has an invalid size.`);
  if (bytes > limit)
    throw new Error(`${label} exceeds the limit of ${limit.toLocaleString('en-US')} bytes.`);
}

function digest(value: unknown): value is string {
  return typeof value === 'string' && digestPattern.test(value);
}

function encode(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value));
}

async function sha256(bytes: Uint8Array) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes).buffer));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function decode(bytes: Uint8Array, label: string): unknown {
  try {
    return JSON.parse(utf8.decode(bytes));
  } catch {
    throw new Error(`The ${label} is unreadable.`);
  }
}

function readFile(value: unknown, label: string): FileDescriptor {
  const { path, bytes, sha256 } = object(value, ['path', 'bytes', 'sha256'], label);
  if (typeof path !== 'string' || !positive(bytes) || !digest(sha256))
    throw new Error(`Invalid file metadata in ${label}.`);
  return { path, bytes, sha256 };
}

export async function validateStudioPlayerRuntime(value: unknown): Promise<StudioPlayerRuntime> {
  const { format, formatVersion, id, files } = object(
    value,
    ['format', 'formatVersion', 'id', 'files'],
    'Player runtime descriptor',
  );
  if (format !== 'visual-nerve-player-runtime' || formatVersion !== 1)
    throw new Error('Unsupported Player runtime descriptor version.');
  if (!digest(id) || !Array.isArray(files) || files.length > runtimeFileLimit)
    throw new Error('Invalid Player runtime descriptor.');
  const items = files.map((item) => readFile(item, 'Player runtime descriptor'));
  let total = 0;
  for (const [index, item] of items.entries()) {
    if (
      !runtimePath.test(item.path) ||
      item.path.length > 255 ||
      (index > 0 && items[index - 1].path >= item.path)
    )
      throw new Error('Player runtime files must have unique, sorted package paths.');
    total += item.bytes;
    assertPlayerBytes(total, packageLimit, 'Player runtime');
  }
  if (!items.some(({ path }) => path === 'index.html') || (await sha256(encode(items))) !== id)
    throw new Error('The Player runtime identity does not match its files.');
  return { format, formatVersion, id, files: items };
}

function readMedia(value: unknown): MediaDescriptor {
  const { id, mime, bytes, sha256 } = object(
    value,
    ['id', 'mime', 'bytes', 'sha256'],
    'Player media',
  );
  if (typeof id !== 'string' || typeof mime !== 'string' || !positive(bytes) || !digest(sha256))
    throw new Error('Invalid Player media metadata.');
  return { id, mime, bytes, sha256 };
}

async function readManifest(value: unknown): Promise<StudioPlayerManifest> {
  const manifest = object(
    value,
    [
      'format',
      'formatVersion',
      'hostVersion',
      'studioSchemaVersion',
      'revision',
      'languageVersions',
      'runtime',
      'content',
      'media',
    ],
    'Player manifest',
    ['physics'],
  );
  const { format, formatVersion, hostVersion, studioSchemaVersion, languageVersions, media } =
    manifest;
  if (
    format !== 'visual-nerve-player' ||
    formatVersion !== 1 ||
    hostVersion !== 1 ||
    studioSchemaVersion !== 1
  )
    throw new Error('Unsupported Player package or execution contract version.');
  if (
    !Array.isArray(languageVersions) ||
    languageVersions.length > 4 ||
    languageVersions.some(
      (version, index) =>
        !Number.isInteger(version) ||
        version < 1 ||
        version > 4 ||
        (index > 0 && languageVersions[index - 1] >= version),
    )
  )
    throw new Error('Unsupported Behavior language version in the Player package.');
  const { diagramId, version } = object(
    manifest.revision,
    ['diagramId', 'version'],
    'Player project revision',
  );
  if (typeof diagramId !== 'string' || !positive(version))
    throw new Error('Invalid Player project revision.');
  const content = readFile(manifest.content, 'Player content');
  if (content.path !== contentName) throw new Error('Invalid Player content path.');
  assertPlayerBytes(content.bytes, packageLimit, 'Player content');
  if (!Array.isArray(media)) throw new Error('Invalid Player media manifest.');
  const entries = media.map(readMedia);
  if (new Set(entries.map(({ id }) => id)).size !== entries.length)
    throw new Error('Duplicate Player media identity.');
  const runtime = await validateStudioPlayerRuntime(manifest.runtime);
  const physics = Object.hasOwn(manifest, 'physics')
    ? object(manifest.physics, ['engine', 'stepTicks'], 'Player physics contract')
    : undefined;
  if (
    physics &&
    (physics.engine !== studioPhysicsAdapterVersion || physics.stepTicks !== studioPhysicsStepTicks)
  )
    throw new Error('Unsupported Player physics contract.');
  return {
    format,
    formatVersion,
    hostVersion,
    studioSchemaVersion,
    revision: { diagramId, version },
    languageVersions,
    runtime,
    content,
    media: entries,
    ...(physics
      ? { physics: { engine: studioPhysicsAdapterVersion, stepTicks: studioPhysicsStepTicks } }
      : {}),
  };
}

function describeContent(content: StudioPlayerContent) {
  const { graph } = content;
  const project = getStudioProject(graph)!;
  const { id: diagramId, version } = graph.diagram;
  return {
    revision: { diagramId, version },
    languageVersions: [
      ...new Set(getBehaviorLibrary(graph).definitions.map(({ version }) => version)),
    ].sort(),
    media: [...project.assets, ...(project.mediaAssets ?? [])].map(
      ({ id, mime, byteLength: bytes, sha256 }) => ({
        id,
        mime,
        bytes,
        sha256: sha256.toLowerCase(),
      }),
    ),
    ...(project.physics && (project.bodies?.length || project.physicsScenarios?.length)
      ? {
          physics: {
            engine: studioPhysicsAdapterVersion,
            stepTicks: studioPhysicsStepTicks,
          } as const,
        }
      : {}),
  };
}

async function verifyFile(file: FileDescriptor, bytes: Uint8Array, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (bytes.length !== file.bytes || (await sha256(bytes)) !== file.sha256)
    throw new Error(`Player package file ${file.path} does not match its manifest.`);
  signal?.throwIfAborted();
}

async function verifyMedia(content: StudioPlayerContent, signal?: AbortSignal) {
  const project = getStudioProject(content.graph)!;
  await verifyStudioImageAssets(project.assets, signal);
  if (project.mediaAssets?.length) await verifyStudioMediaAssets(project.mediaAssets, signal);
}

async function readContent(
  manifest: StudioPlayerManifest,
  bytes: Uint8Array,
  signal?: AbortSignal,
): Promise<OpenedStudioPlayerPackage> {
  await verifyFile(manifest.content, bytes, signal);
  const content = validateStudioPlayerContent(decode(bytes, 'Player content'));
  const { revision, languageVersions, media, physics } = describeContent(content);
  if (
    revision.diagramId !== manifest.revision.diagramId ||
    revision.version !== manifest.revision.version ||
    JSON.stringify(languageVersions) !== JSON.stringify(manifest.languageVersions) ||
    JSON.stringify(media) !== JSON.stringify(manifest.media) ||
    JSON.stringify(physics) !== JSON.stringify(manifest.physics)
  )
    throw new Error('The Player manifest does not describe this content.');
  await verifyMedia(content, signal);
  return {
    content,
    identity: { revision: manifest.revision.version, contentSha256: manifest.content.sha256 },
  };
}

function matchRuntime(manifest: StudioPlayerManifest, installed: StudioPlayerRuntime) {
  if (manifest.runtime.id !== installed.id)
    throw new Error(
      'This package needs its included Player runtime. Open the extracted package on a static host.',
    );
}

async function responseBytes(response: Response, limit: number, label: string) {
  if (!response.ok || !response.body) throw new Error(`The ${label} is missing.`);
  const length = response.headers.get('content-length');
  if (length !== null && !response.headers.has('content-encoding'))
    assertPlayerBytes(Number(length), limit, label);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      assertPlayerBytes(size, limit, label);
      chunks.push(value);
    }
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

function request(base: URL, path: string, signal?: AbortSignal) {
  return fetch(new URL(path, base), { signal, redirect: 'error', credentials: 'omit' });
}

async function installedRuntime(base: URL, signal?: AbortSignal) {
  const bytes = await responseBytes(
    await request(base, runtimeName, signal),
    metadataLimit,
    'Player runtime descriptor',
  );
  return {
    bytes,
    runtime: await validateStudioPlayerRuntime(decode(bytes, 'Player runtime descriptor')),
  };
}

export async function loadStudioPlayerRuntime(base: URL, signal?: AbortSignal) {
  return (await installedRuntime(base, signal)).runtime;
}

async function readRuntimeFiles(base: URL, runtime: StudioPlayerRuntime, signal?: AbortSignal) {
  const files: Record<string, Uint8Array> = {};
  for (const file of runtime.files) {
    const bytes = await responseBytes(
      await request(base, file.path, signal),
      file.bytes,
      file.path,
    );
    await verifyFile(file, bytes, signal);
    files[file.path] = bytes;
  }
  return files;
}

// Only archives assembled here contain executable files from the installed Player.
// An imported ZIP is data, even when it passes every package validation check.
const authoredPackages = new WeakSet<Blob>();

export async function buildStudioPlayerPackage(
  content: StudioPlayerContent,
  base: URL,
  signal?: AbortSignal,
) {
  const checked = validateStudioPlayerContent(content);
  const data = encode(checked);
  assertPlayerBytes(data.length, packageLimit, 'Player content');
  const { runtime, bytes: runtimeBytes } = await installedRuntime(base, signal);
  const manifest: StudioPlayerManifest = {
    format: 'visual-nerve-player',
    formatVersion: 1,
    hostVersion: 1,
    studioSchemaVersion: 1,
    ...describeContent(checked),
    runtime,
    content: { path: contentName, bytes: data.length, sha256: await sha256(data) },
  };
  const manifestBytes = encode(manifest);
  assertPlayerBytes(manifestBytes.length, metadataLimit, 'Player manifest');
  const total =
    data.length +
    manifestBytes.length +
    runtimeBytes.length +
    runtime.files.reduce((sum, file) => sum + file.bytes, 0);
  assertPlayerBytes(total, packageLimit, 'Player package');
  await verifyMedia(checked, signal);
  const files = await readRuntimeFiles(base, runtime, signal);
  signal?.throwIfAborted();
  const zip = zipSync(
    { ...files, [runtimeName]: runtimeBytes, [manifestName]: manifestBytes, [contentName]: data },
    { level: 0 },
  );
  assertPlayerBytes(zip.length, packageLimit, 'Player package');
  const archive = new Blob([Uint8Array.from(zip).buffer], { type: 'application/zip' });
  authoredPackages.add(archive);
  return { archive, manifest };
}

export async function reviewedHTMLFiles(
  { archive, manifest }: { archive: Blob; manifest: StudioPlayerManifest },
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  if (!authoredPackages.has(archive)) throw new Error('Review this project before exporting HTML.');
  const bytes = new Uint8Array(await archive.arrayBuffer());
  signal?.throwIfAborted();
  const zip = new BoundedZip(bytes, {
    label: 'Player',
    fileBytes: packageLimit,
    expandedBytes: packageLimit,
    entries: runtimeFileLimit + 3,
  });
  const captured = await readManifest(decode(zip.read(manifestName), 'Player manifest'));
  matchRuntime(captured, manifest.runtime);
  if (captured.content.sha256 !== manifest.content.sha256)
    throw new Error('Player content changed. Review the project again.');
  const files = captured.runtime.files;
  const js = files.find((item) => item.path.endsWith('.js'));
  const css = files.find((item) => item.path.endsWith('.css'));
  if (!js || !css || files.length !== 3)
    throw new Error('This Player runtime cannot be embedded. Download the ZIP package instead.');
  const script = zip.read(js.path);
  const style = zip.read(css.path);
  const data = zip.read(contentName);
  await verifyFile(js, script, signal);
  await verifyFile(css, style, signal);
  await verifyFile(captured.content, data, signal);
  return { script: utf8.decode(script), style: utf8.decode(style), data, manifest: captured };
}

export async function openEmbeddedStudioPlayer(
  manifestJSON: string,
  encoded: string,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  assertPlayerBytes(manifestJSON.length, metadataLimit * 6, 'Player manifest');
  const manifest = await readManifest(JSON.parse(manifestJSON));
  assertPlayerBytes(manifest.content.bytes, packageLimit, 'Player content');
  if (encoded.length !== Math.ceil(manifest.content.bytes / 3) * 4)
    throw new Error('The embedded Player content is incomplete.');
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return readContent(manifest, bytes, signal);
}

/** Read only validated data from the ZIP. Playback uses the Player already loaded in the page. */
export async function openStudioPlayerPackage(
  file: Blob,
  installed: StudioPlayerRuntime,
  signal?: AbortSignal,
) {
  assertPlayerBytes(file.size, packageLimit, 'Player package');
  signal?.throwIfAborted();
  const bytes = new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  const zip = new BoundedZip(bytes, {
    label: 'Player',
    fileBytes: packageLimit,
    expandedBytes: packageLimit,
    entries: runtimeFileLimit + 3,
  });
  const manifestBytes = zip.read(manifestName);
  assertPlayerBytes(manifestBytes.length, metadataLimit, 'Player manifest');
  const manifest = await readManifest(decode(manifestBytes, 'Player manifest'));
  matchRuntime(manifest, installed);
  const expected = new Set([
    runtimeName,
    manifestName,
    contentName,
    ...installed.files.map(({ path }) => path),
  ]);
  if (zip.names().length !== expected.size || zip.names().some((name) => !expected.has(name)))
    throw new Error('Player package does not contain its declared files.');
  const runtimeBytes = zip.read(runtimeName);
  assertPlayerBytes(runtimeBytes.length, metadataLimit, 'Player runtime descriptor');
  const runtime = await validateStudioPlayerRuntime(
    decode(runtimeBytes, 'Player runtime descriptor'),
  );
  matchRuntime(manifest, runtime);
  for (const descriptor of runtime.files)
    await verifyFile(descriptor, zip.read(descriptor.path), signal);
  return readContent(manifest, zip.read(contentName), signal);
}

/** Load a published artifact from this static directory, with no external runtime lookup. */
export async function openHostedStudioPlayer(
  base: URL,
  installed: StudioPlayerRuntime,
  signal?: AbortSignal,
) {
  const response = await request(base, manifestName, signal);
  if (response.status === 404) return;
  const bytes = await responseBytes(response, metadataLimit, 'Player manifest');
  const manifest = await readManifest(decode(bytes, 'Player manifest'));
  matchRuntime(manifest, installed);
  await readRuntimeFiles(base, manifest.runtime, signal);
  return readContent(
    manifest,
    await responseBytes(
      await request(base, contentName, signal),
      manifest.content.bytes,
      'Player content',
    ),
    signal,
  );
}
