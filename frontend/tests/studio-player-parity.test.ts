import { Blob, Buffer, File } from 'node:buffer';
import { createHash, webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import type { Graph } from '../src/model/types';
import type { StudioRunCapture, StudioWorkerCommand } from '../src/simulation/protocol';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { getStudioProject, type StudioEnvelope } from '../src/studio/document';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';
import {
  createStudioPlayerCapture,
  projectStudioPlayer,
  type StudioPlayerContent,
  type StudioPlayerRunOptions,
} from '../src/studio/player/document';
import {
  buildStudioPlayerPackage,
  openStudioPlayerPackage,
  validateStudioPlayerRuntime,
} from '../src/studio/player/package';
import checkoutFixture from './fixtures/studio/queue-behaviors.json?raw';

const encode = (value: string) => new TextEncoder().encode(value);
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function savedEditorCapture(graph: Graph, options: StudioPlayerRunOptions) {
  vi.resetModules();
  vi.stubEnv('DEV', true);
  vi.stubEnv('VITE_VISUAL_NERVE_STUDIO_DEV', '1');
  vi.stubGlobal('location', new URL('http://127.0.0.1:5183/?studio=1'));
  vi.stubGlobal('crypto', webcrypto);
  const { getBehaviorLibrary } = await import('../src/behaviors/document');
  const { approveBehaviorSource, resetBehaviorTrust } = await import('../src/behaviors/trust');
  const { SimulationService } = await import('../src/simulation/service');
  const { WorkspaceDatabase } = await import('../src/storage/database');
  const { Repository } = await import('../src/storage/repository');
  let capture: StudioRunCapture | undefined;
  vi.stubGlobal(
    'Worker',
    class {
      postMessage(command: StudioWorkerCommand) {
        if (command.kind === 'studio-start') capture = structuredClone(command.capture);
      }
      terminate() {}
    },
  );
  const database = new WorkspaceDatabase(`studio-player-parity-${crypto.randomUUID()}`);
  const service = new SimulationService(database);
  try {
    await database.initialize();
    await database.settings.put({ key: 'storage-consent', value: true });
    const saved = await new Repository(database).importGraph(graph);
    const { id, version } = saved.diagram;
    resetBehaviorTrust(id);
    for (const definition of getBehaviorLibrary(saved).definitions)
      approveBehaviorSource(id, definition);
    const view = await service.startStudio(saved, { ...options, baseVersion: version });
    expect(view.diagramVersion).toBe(version);
    expect(await database.graph(id)).toEqual(saved);
    if (!capture) throw new Error('Editor did not start a Studio worker.');
    expect(view.behaviorSources).toEqual(capture.behaviorSources);
    return { saved, capture };
  } finally {
    service.dispose();
    resetBehaviorTrust();
    await database.delete();
  }
}

async function reopenPlayer(content: StudioPlayerContent) {
  // The byte codec is real. Only the installed static runtime descriptor and its
  // build assets are represented by a minimal same-origin response fixture.
  vi.stubGlobal('Blob', Blob);
  vi.stubGlobal('File', File);
  const base = new URL('https://static.example.test/player-runtime/');
  const html = encode('<main>Player runtime fixture</main>');
  const files = [{ path: 'index.html', bytes: html.length, sha256: hash(html) }];
  const descriptor = {
    format: 'visual-nerve-player-runtime',
    formatVersion: 1,
    id: hash(encode(JSON.stringify(files))),
    files,
  };
  const fixture = new Map([
    [new URL('index.html', base).href, html],
    [new URL('runtime.json', base).href, encode(JSON.stringify(descriptor))],
  ]);
  vi.stubGlobal('fetch', async (url: URL) => {
    const bytes = fixture.get(url.href);
    return bytes
      ? new Response(Uint8Array.from(bytes).buffer)
      : new Response(null, { status: 404 });
  });
  const { archive } = await buildStudioPlayerPackage(content, base);
  const runtime = await validateStudioPlayerRuntime(descriptor);
  return openStudioPlayerPackage(
    new File(
      [Buffer.from(await archive.arrayBuffer())],
      'player.zip',
    ) as unknown as globalThis.File,
    runtime,
  );
}

async function comparableRuns(graph: Graph, options: StudioPlayerRunOptions, sceneId: string) {
  const { saved, capture } = await savedEditorCapture(graph, options);
  const { content } = projectStudioPlayer(
    saved,
    { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
    options,
  );
  const reopened = await reopenPlayer(content);
  expect(reopened.graph.diagram.version).toBe(saved.diagram.version);
  const playerCapture = createStudioPlayerCapture(reopened, 'package-run');
  expect(playerCapture.options).toMatchObject({
    seed: capture.options.seed,
    durationSeconds: capture.options.durationSeconds,
  });
  return {
    editor: new StudioWorkerRun(capture, StudioPhysicsRuntime),
    player: new StudioWorkerRun(playerCapture, StudioPhysicsRuntime),
    content: reopened,
  };
}

function through(run: StudioWorkerRun, tick: number) {
  for (let slice = 0; slice < 100; slice++) {
    if (!run.advance(tick)) continue;
    const state = run.state();
    expect(state.status).not.toBe('failed');
    expect(state.tick).toBe(tick);
    return state;
  }
  throw new Error(`Studio did not complete tick ${tick} within the expected slices.`);
}

it('matches saved editor queue, reserve, and Score Behavior traces after the Player ZIP round trip', async () => {
  const { graph } = JSON.parse(checkoutFixture) as StudioEnvelope;
  const { id: sceneId } = getStudioProject(graph)!.scenes[0];
  const { id: checkoutId } = graph.simulation!.nodes.find(({ type }) => type === 'work')!;
  const [watcher] = graph.diagram.settings.behaviors!.bindings;
  const scenarioId = 'early-reserve';
  graph.simulation!.scenarios = [
    {
      id: scenarioId,
      name: 'Early reserve',
      overrides: { behaviors: { [watcher.id]: { parameters: { threshold: 18 } } } },
    },
  ];
  const { editor, player } = await comparableRuns(
    graph,
    {
      seed: 138,
      durationSeconds: 8,
      scenarioId,
      start: { sceneId, frame: 0 },
      useModelBehaviors: true,
      queueSignals: {
        upper: 20,
        lower: 10,
        upSignal: 'rush',
        downSignal: 'normal',
        closeReserveNodeId: checkoutId,
      },
    },
    sceneId,
  );
  editor.play();
  player.play();
  const rush = through(player, 0);
  expect(rush).toEqual(through(editor, 0));
  expect(rush.score.position).toEqual({ sceneId, frame: 30 });
  expect(rush.behaviors?.spriteOpacity.map(({ percent }) => percent)).toEqual([25, 75]);
  expect(rush.model.reserveSlots?.[checkoutId].status).toBe('open');
  const sent = rush.model.behaviorTrace!.find(({ kind }) => kind === 'send');
  expect(sent).toMatchObject({ bindingId: watcher.id, message: 'add staff' });
  expect(rush.model.behaviorTrace).toContainEqual(
    expect.objectContaining({
      kind: 'queueChanged',
      eventSequence: sent!.eventSequence,
      previousLength: 18,
      length: 19,
    }),
  );
  const finished = through(player, 24_000);
  expect(finished).toEqual(through(editor, 24_000));
  expect(finished.status).toBe('completed');
  expect(finished.score.position).toEqual({ sceneId, frame: 0 });
  expect(finished.model.metrics).toMatchObject({ created: 24, completed: 24, failed: 0 });
  expect(finished.model.behaviorTrace?.filter(({ kind }) => kind === 'reserve')).toMatchObject([
    { decision: 'opened-and-allocated' },
    { decision: 'closing-after-current' },
    { decision: 'closed' },
  ]);
  expect(finished.trace.filter(({ kind }) => kind === 'signal')).toMatchObject([
    { signal: 'rush', outcome: 'matched' },
    { signal: 'present-rush', outcome: 'matched' },
    { signal: 'normal', outcome: 'matched' },
  ]);
});

it('matches the editor’s fixed-step bounce, collision ordering, and Score outcome from a pinned package', async () => {
  const graph = createStudioPhysicsExample('bounce');
  const project = getStudioProject(graph)!;
  const sceneId = project.scenes[0].id;
  const ball = project.bodies!.find(({ type }) => type === 'dynamic')!;
  const { editor, player, content } = await comparableRuns(
    graph,
    { seed: 981, durationSeconds: 3, start: { sceneId, frame: 0 } },
    sceneId,
  );
  expect(getStudioProject(content.graph)?.bodies).toEqual(project.bodies);
  for (const run of [editor, player]) {
    expect(
      run.input({
        kind: 'physics-command',
        command: { kind: 'impulse', bodyId: ball.id, x: 0.4, y: 0 },
      }),
    ).toBe(50);
    run.play();
  }

  for (const tick of [49, 50, 1_750, 2_150, 3_800, 9_000]) {
    const authorState = through(editor, tick);
    const viewerState = through(player, tick);
    expect(viewerState.trace).toEqual(authorState.trace);
    expect(viewerState.behaviors).toEqual(authorState.behaviors);
    expect(viewerState.inputs).toEqual(authorState.inputs);
    const { bodies, contacts, ...engine } = viewerState.physics!;
    const {
      bodies: authorBodies,
      contacts: authorContacts,
      ...authorEngine
    } = authorState.physics!;
    expect(engine).toEqual(authorEngine);
    expect(engine).toMatchObject({ engine: 'planck@1.4.2', stepTicks: 50 });
    expect(bodies.map(({ id }) => id)).toEqual(authorBodies.map(({ id }) => id));
    bodies.forEach(({ pose, velocity }, index) => {
      const { pose: authorPose, velocity: authorVelocity } = authorBodies[index];
      expect(pose.xM).toBeCloseTo(authorPose.xM, 9);
      expect(pose.yM).toBeCloseTo(authorPose.yM, 9);
      expect(pose.rotationRad).toBeCloseTo(authorPose.rotationRad, 9);
      expect(velocity.xMps).toBeCloseTo(authorVelocity.xMps, 9);
      expect(velocity.yMps).toBeCloseTo(authorVelocity.yMps, 9);
      expect(velocity.angularRadps).toBeCloseTo(authorVelocity.angularRadps, 9);
    });
    expect(contacts).toHaveLength(authorContacts.length);
    contacts.forEach(({ normalImpulseNs, ...contact }, index) => {
      const { normalImpulseNs: authorImpulse, ...authorContact } = authorContacts[index];
      expect(contact).toEqual(authorContact);
      if (authorImpulse === undefined) expect(normalImpulseNs).toBeUndefined();
      else expect(normalImpulseNs).toBeCloseTo(authorImpulse, 9);
    });
    const currentBall = bodies.find(({ id }) => id === ball.id)!;
    if (tick === 49) {
      expect(engine.tick).toBe(0);
      expect(currentBall.pose).toEqual(ball.pose);
    } else if (tick === 50) {
      expect(engine.tick).toBe(50);
      expect(currentBall.velocity.xMps).toBeCloseTo(0.4, 9);
      expect(currentBall.velocity.yMps).toBeCloseTo(-9.81 / 60, 9);
    } else if (tick === 2_150) {
      expect(currentBall.velocity.yMps).toBeGreaterThan(0);
      expect(contacts.slice(0, 3).map(({ kind }) => kind)).toEqual(['begin', 'impact', 'end']);
      expect(viewerState.score.position.frame).toBeGreaterThanOrEqual(24);
      expect(viewerState.behaviors?.instanceProperties[0].values.hits).toBe(1);
    }
  }
});
