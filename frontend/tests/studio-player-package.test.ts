import { Blob, File } from 'node:buffer';
import { createHash, webcrypto } from 'node:crypto';
import { unzipSync, zipSync } from 'fflate';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getStudioProject, type StudioEnvelope } from '../src/studio/document';
import { createStudioExploreExample } from '../src/studio/explore-examples';
import { importStudioImage, prepareStudioImage } from '../src/studio/images';
import {
  createStudioPlayerCapture,
  projectStudioPlayer,
  studioPlayerExposedScenarios,
  validateStudioPlayerContent,
} from '../src/studio/player/document';
import {
  buildStudioPlayerPackage,
  openEmbeddedStudioPlayer,
  openHostedStudioPlayer,
  openStudioPlayerPackage,
  validateStudioPlayerRuntime,
} from '../src/studio/player/package';
import { buildStudioPlayerHTML } from '../src/studio/player/html';
import queueFixture from './fixtures/studio/queue-behaviors.json?raw';

const base = new URL('https://static.example.test/project/');
const text = (value: string) => new TextEncoder().encode(value);
const json = (value: unknown) => text(JSON.stringify(value));
const load = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes));
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('Blob', Blob);
  vi.stubGlobal('File', File);
});
afterEach(() => vi.unstubAllGlobals());

function serve(files: Record<string, Uint8Array>) {
  const fetch = vi.fn(async (url: URL, options: RequestInit) => {
    expect(url.origin).toBe(base.origin);
    expect(options).toMatchObject({ credentials: 'omit', redirect: 'error' });
    const file = files[url.pathname.slice(base.pathname.length)];
    return file ? new Response(Uint8Array.from(file).buffer) : new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function displayRuntime(style?: string) {
  const files = {
    'assets/player-a1.js': text('const playerVersion = 1;'),
    ...(style ? { 'assets/style.css': text(style) } : {}),
    'index.html': text('<main>Player</main>'),
  };
  const entries = Object.entries(files).map(([path, bytes]) => ({
    path,
    bytes: bytes.length,
    sha256: sha(bytes),
  }));
  const descriptor = {
    format: 'visual-nerve-player-runtime',
    formatVersion: 1,
    id: sha(json(entries)),
    files: entries,
  };
  return { descriptor, files: { ...files, 'runtime.json': json(descriptor) } };
}

async function bundle(graph = createStudioExploreExample('redundancy')) {
  const project = getStudioProject(graph)!;
  const { content } = projectStudioPlayer(
    graph,
    {
      sceneIds: [],
      explainStepIds: [],
      controlIds: [project.exploreControls![0].id],
    },
    { seed: 42, durationSeconds: 30 },
  );
  const { files, descriptor } = displayRuntime();
  serve(files);
  const { archive } = await buildStudioPlayerPackage(content, base);
  const bytes = new Uint8Array(await archive.arrayBuffer());
  const runtime = await validateStudioPlayerRuntime(descriptor);
  return { content, runtime, bytes, entries: unzipSync(bytes) };
}

function file(entries: Record<string, Uint8Array>) {
  return new File([zipSync(entries)], 'player.zip') as unknown as globalThis.File;
}

it('round-trips an image used only by a movie script in the offline Player ZIP', async () => {
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
    'base64',
  );
  const image = await prepareStudioImage(
    new File([png], 'Badge.png') as unknown as globalThis.File,
  );
  const { graph, assetId, castId } = importStudioImage(
    createStudioExploreExample('redundancy'),
    image,
    { name: 'Badge' },
  );
  const definition = {
    id: crypto.randomUUID(),
    name: 'Start',
    version: 4,
    source: 'on startMovie\n  place sprite 1 from member "Badge" at 40, 50 size 60, 60\nend',
  };
  graph.diagram.settings.behaviors = { bindings: [], definitions: [definition] };
  getStudioProject(graph)!.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  const { runtime, entries } = await bundle(graph);
  expect(load(entries['manifest.json']).media).toEqual([
    { id: assetId, mime: 'image/png', bytes: png.length, sha256: sha(png) },
  ]);
  const { content } = await openStudioPlayerPackage(file(entries), runtime);
  const capture = createStudioPlayerCapture(content, crypto.randomUUID());
  expect(capture.project.cast).toMatchObject([{ id: castId, name: 'Badge' }]);
  expect(capture.project.assets[0].data).toEqual(png.toString('base64'));
  expect(capture.behaviorSources).toEqual([definition]);
});

it('pins the runtime and saved revision in a runnable static bundle and locally opens only its data', async () => {
  const { content, runtime, entries } = await bundle();
  expect(Object.keys(entries).sort()).toEqual([
    'assets/player-a1.js',
    'content.json',
    'index.html',
    'manifest.json',
    'runtime.json',
  ]);
  expect(load(entries['manifest.json'])).toMatchObject({
    format: 'visual-nerve-player',
    hostVersion: 1,
    runtime: { id: runtime.id },
    revision: { diagramId: content.graph.diagram.id, version: content.graph.diagram.version },
    content: { sha256: sha(entries['content.json']) },
  });
  const fetch = serve(entries);
  const opened = {
    content,
    identity: {
      revision: content.graph.diagram.version,
      contentSha256: sha(entries['content.json']),
    },
  };
  expect(await openHostedStudioPlayer(base, runtime)).toEqual(opened);
  const hostedLoads = fetch.mock.calls.length;
  expect(await openStudioPlayerPackage(file(entries), runtime)).toEqual(opened);
  expect(fetch).toHaveBeenCalledTimes(hostedLoads);
});

it('preserves original model scenario choices when opening a legacy v1 archive', async () => {
  const graph = createStudioExploreExample('queue');
  const project = getStudioProject(graph)!;
  const sceneId = crypto.randomUUID();
  const markerId = crypto.randomUUID();
  const stepId = crypto.randomUUID();
  project.scenes = [{ id: sceneId, name: 'Opening', frameCount: 30 }];
  project.markers = [{ id: markerId, sceneId, name: 'Guided', frame: 12 }];
  project.explainSteps = [
    {
      id: stepId,
      title: 'Guided',
      instruction: '',
      nodeIds: [],
      edgeIds: [],
      score: { markerId, mode: 'reset', scenarioId: 'guided' },
      pauseForExperiment: true,
    },
  ];
  const guided = { id: 'guided', name: 'Guided', overrides: {} };
  const additional = { id: 'extra', name: 'Alternative', overrides: {} };
  graph.simulation!.scenarios = [guided, additional];
  const selection = { sceneIds: [sceneId], explainStepIds: [stepId], controlIds: [] };
  const options = { seed: 42, durationSeconds: 2 };
  const { content, dependencies } = projectStudioPlayer(graph, selection, options);
  expect(content.exposedScenarioIds).toEqual([]);
  expect(dependencies).toMatchObject({ scenarioIds: ['guided'], exposedScenarioIds: [] });
  expect(studioPlayerExposedScenarios(content)).toEqual([]);

  const { files, descriptor } = displayRuntime();
  serve(files);
  const { archive } = await buildStudioPlayerPackage(content, base);
  const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  const oldContent = structuredClone(content);
  delete oldContent.exposedScenarioIds;
  const oldBytes = json(oldContent);
  const manifest = load(entries['manifest.json']);
  const legacy = {
    ...entries,
    'content.json': oldBytes,
    'manifest.json': json({
      ...manifest,
      content: { ...manifest.content, bytes: oldBytes.byteLength, sha256: sha(oldBytes) },
    }),
  };
  const runtime = await validateStudioPlayerRuntime(descriptor);
  const opened = await openStudioPlayerPackage(file(legacy), runtime);
  expect(opened.content).toEqual(oldContent);
  expect(studioPlayerExposedScenarios(opened.content)).toEqual([guided]);
  serve(legacy);
  await expect(openHostedStudioPlayer(base, runtime)).resolves.toEqual(opened);

  const projected = projectStudioPlayer(graph, { ...selection, scenarioIds: ['extra'] }, options);
  expect(studioPlayerExposedScenarios(projected.content)).toEqual([additional]);
  delete projected.content.exposedScenarioIds;
  expect(() => validateStudioPlayerContent(projected.content)).toThrow('unpublished scenarios');
});

it('omits editor-only Chart state from new archives and still opens older v1 archives', async () => {
  const graph = createStudioExploreExample('redundancy');
  const editorSettings = {
    spatialView: {
      version: 1,
      mode: '3d',
      camera: { position: { x: 1, y: 2, z: 3 }, target: { x: 0, y: 0, z: 0 } },
    },
    timelineScale: 'quarter',
  } as const;
  Object.assign(graph.diagram.settings, editorSettings);
  const editorNodeState = {
    status: 'Private deployment gate',
    startDate: '2026-02-01',
    endDate: '2026-02-02',
    dueDate: '2026-02-03',
    collapsed: true,
  };
  const node = graph.nodes[0];
  Object.assign(node, editorNodeState, { description: 'Public Chart note' });

  const { content, entries, runtime } = await bundle(graph);
  const packaged = load(entries['content.json']) as typeof content;
  const packagedNode = packaged.graph.nodes.find(({ id }) => id === node.id)!;
  expect(packagedNode).toMatchObject({
    title: node.title,
    description: node.description,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    collapsed: false,
  });
  for (const key of ['status', 'startDate', 'endDate', 'dueDate'])
    expect(packagedNode).not.toHaveProperty(key);
  for (const key of Object.keys(editorSettings))
    expect(packaged.graph.diagram.settings).not.toHaveProperty(key);
  expect(node).toMatchObject(editorNodeState);
  expect(graph.diagram.settings).toMatchObject(editorSettings);
  expect((await openStudioPlayerPackage(file(entries), runtime)).content).toEqual(packaged);

  Object.assign(packaged.graph.diagram.settings, editorSettings);
  Object.assign(packagedNode, editorNodeState);
  const legacyBytes = json(packaged);
  const manifest = load(entries['manifest.json']);
  const legacyEntries = {
    ...entries,
    'content.json': legacyBytes,
    'manifest.json': json({
      ...manifest,
      content: { ...manifest.content, bytes: legacyBytes.byteLength, sha256: sha(legacyBytes) },
    }),
  };
  const opened = await openStudioPlayerPackage(file(legacyEntries), runtime);
  expect(opened.content).toEqual(packaged);
  expect(opened.identity).toEqual({
    revision: packaged.graph.diagram.version,
    contentSha256: sha(legacyBytes),
  });
  expect(createStudioPlayerCapture(opened.content, 'archive')).toEqual(
    createStudioPlayerCapture(content, 'archive'),
  );
  serve(legacyEntries);
  await expect(openHostedStudioPlayer(base, runtime)).resolves.toEqual(opened);
});

it('rejects a package with a playable but unsupported Base reserve-closing scenario on review and import', async () => {
  const { graph } = JSON.parse(queueFixture) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const { id: workId } = graph.simulation!.nodes.find(({ type }) => type === 'work')!;
  const { bindings } = graph.diagram.settings.behaviors!;
  const scenario = {
    id: 'with-watchers',
    name: 'With watchers',
    overrides: { behaviors: Object.fromEntries(bindings.map(({ id }) => [id, { enabled: true }])) },
  };
  graph.simulation!.scenarios = [scenario];
  for (const binding of bindings) binding.enabled = false;
  const selection = { sceneIds: [project.scenes[0].id], explainStepIds: [], controlIds: [] };
  const options = {
    seed: 42,
    durationSeconds: 8,
    scenarioId: scenario.id,
    useModelBehaviors: true,
    queueSignals: { upper: 20, lower: 10, upSignal: 'rush', downSignal: 'normal' },
  };
  const closure = {
    ...options,
    queueSignals: { ...options.queueSignals, closeReserveNodeId: workId },
  };
  const diagnostic = 'Player reserve closing needs enabled native Behaviors for “Base scenario”.';
  expect(() => projectStudioPlayer(graph, selection, closure)).toThrow(diagnostic);

  const { content } = projectStudioPlayer(graph, selection, options);
  const { files, descriptor } = displayRuntime();
  serve(files);
  const { archive, manifest } = await buildStudioPlayerPackage(content, base);
  const runtime = await validateStudioPlayerRuntime(descriptor);
  const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  expect((await openStudioPlayerPackage(file(entries), runtime)).content).toEqual(content);

  const invalid = json({
    ...content,
    options: { ...content.options, queueSignals: closure.queueSignals },
  });
  const altered = {
    ...entries,
    'content.json': invalid,
    'manifest.json': json({
      ...manifest,
      content: { ...manifest.content, bytes: invalid.byteLength, sha256: sha(invalid) },
    }),
  };
  await expect(openStudioPlayerPackage(file(altered), runtime)).rejects.toThrow(diagnostic);
});

it('declares the solver in an archive with a published empty physics world', async () => {
  const graph = createStudioExploreExample('redundancy');
  const project = getStudioProject(graph)!;
  const scenario = { id: crypto.randomUUID(), name: 'Empty world', initialBodyIds: [] };
  project.physics = { id: crypto.randomUUID(), gravityMps2: 0, pixelsPerMetre: 100 };
  project.bodies = [];
  project.physicsScenarios = [scenario];
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [], explainStepIds: [], controlIds: [project.exploreControls![0].id] },
    { seed: 42, durationSeconds: 30, physicsScenarioId: scenario.id },
  );
  const { files, descriptor } = displayRuntime();
  serve(files);
  const { archive, manifest } = await buildStudioPlayerPackage(content, base);
  expect(manifest.physics).toEqual({ engine: 'planck@1.4.2', stepTicks: 50 });
  const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  const runtime = await validateStudioPlayerRuntime(descriptor);
  expect((await openStudioPlayerPackage(file(entries), runtime)).content).toEqual(content);

  const { physics: _missing, ...incomplete } = manifest;
  await expect(
    openStudioPlayerPackage(file({ ...entries, 'manifest.json': json(incomplete) }), runtime),
  ).rejects.toThrow('manifest does not describe this content');
});

it('rejects missing or changed files, another runtime, and future versions before playback', async () => {
  const { runtime, entries } = await bundle();
  const missing = { ...entries };
  delete missing['assets/player-a1.js'];
  await expect(openStudioPlayerPackage(file(missing), runtime)).rejects.toThrow('declared files');
  await expect(
    openStudioPlayerPackage(file({ ...entries, 'assets/player-a1.js': text('altered') }), runtime),
  ).rejects.toThrow('does not match its manifest');
  await expect(
    openStudioPlayerPackage(file(entries), { ...runtime, id: 'a'.repeat(64) }),
  ).rejects.toThrow('included Player runtime');
  const manifest = load(entries['manifest.json']);
  await expect(
    openStudioPlayerPackage(
      file({ ...entries, 'manifest.json': json({ ...manifest, formatVersion: 9 }) }),
      runtime,
    ),
  ).rejects.toThrow('Unsupported Player package');
  serve({ ...entries, 'content.json': text('{}') });
  await expect(openHostedStudioPlayer(base, runtime)).rejects.toThrow();
});

it('rejects unrelated paths and unauthenticated runtime metadata', async () => {
  const { descriptor } = displayRuntime();
  const files = [{ ...descriptor.files[0], path: 'assets/../index.html' }, descriptor.files[1]];
  await expect(
    validateStudioPlayerRuntime({ ...descriptor, id: sha(json(files)), files }),
  ).rejects.toThrow('package paths');
  await expect(validateStudioPlayerRuntime({ ...descriptor, id: 'b'.repeat(64) })).rejects.toThrow(
    'runtime identity',
  );
});

it('publishes the reviewed revision as one offline page without executing imported archives', async () => {
  const { content } = await bundle();
  const { files } = displayRuntime('body { background: white; }');
  const fetch = serve(files);
  const review = await buildStudioPlayerPackage(content, base);
  fetch.mockClear();
  const html = await buildStudioPlayerHTML(review);
  expect(html.type).toContain('text/html');
  const page = await html.text();
  expect(fetch).not.toHaveBeenCalled();
  const dom = new DOMParser().parseFromString(page, 'text/html');
  expect(dom.querySelector('script[src], link[rel="stylesheet"]')).toBeNull();
  const source = dom.querySelector('script[type="module"]')!.textContent!;
  const digest = createHash('sha256').update(source).digest('base64');
  expect(dom.querySelector('meta[http-equiv]')?.getAttribute('content')).toContain(
    "script-src 'sha256-" + digest + "'",
  );
  const manifest = dom.getElementById('visual-nerve-manifest')!.textContent!;
  const data = dom.getElementById('visual-nerve-content')!.textContent!;
  const opened = await openEmbeddedStudioPlayer(manifest, data);
  expect(opened.content).toEqual(content);
  expect(opened.identity.contentSha256).toBe(review.manifest.content.sha256);
  expect(fetch).not.toHaveBeenCalled();
  await expect(openEmbeddedStudioPlayer(manifest, data.slice(4))).rejects.toThrow(/incomplete/);
  await expect(openEmbeddedStudioPlayer(manifest, 'AAA' + data.slice(3))).rejects.toThrow();
  await expect(
    buildStudioPlayerHTML({ ...review, archive: review.archive.slice() }),
  ).rejects.toThrow(/Review/);
  const controller = new AbortController();
  controller.abort();
  await expect(buildStudioPlayerHTML(review, controller.signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
});
