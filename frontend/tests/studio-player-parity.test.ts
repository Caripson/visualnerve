import { Blob, Buffer, File } from 'node:buffer';
import { createHash, webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import type { Graph } from '../src/model/types';
import type { StudioRunCapture, StudioWorkerCommand } from '../src/simulation/protocol';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import {
  evaluateStudioBehaviorTrial,
  studioBehaviorTraceTrialSeed,
} from '../src/studio/behavior-diagnostics';
import type { StudioClock } from '../src/studio/clock';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { studioBehaviorTrialCommand } from '../src/storage/studio-behavior-trial-command';
import { studioBehaviorBindingLimit } from '../src/studio/behavior-runtime';
import { getStudioProject, type StudioEnvelope } from '../src/studio/document';
import { createStudioExploreExample } from '../src/studio/explore-examples';
import { interactiveExample } from '../src/studio/interactive-example';
import { lapTrace } from './fixtures/studio/lap-trace';
import { branchExpected, branchLines, branchProbe } from './fixtures/studio/lingo-branches';
import { keyObservations, keyProbe, keyQueries } from './fixtures/studio/lingo-keys';
import { lingoNumberCases } from './fixtures/studio/lingo-numbers';
import { repeatExpected, repeatLines, repeatProbe } from './fixtures/studio/lingo-repeat';
import { timeoutObservations, timeoutProbe } from './fixtures/studio/lingo-timeout';
import { studioPhysicsLimits } from '../src/studio/physics-definition';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';
import {
  createStudioPlayerCapture,
  projectStudioPlayer,
  validateStudioPlayerContent,
  type StudioPlayerContent,
  type StudioPlayerRunOptions,
} from '../src/studio/player/document';
import {
  buildStudioPlayerPackage,
  openStudioPlayerPackage,
  validateStudioPlayerRuntime,
} from '../src/studio/player/package';
import { StudioPlayerRuntime } from '../src/studio/player/runtime';
import quizFixture from '../src/studio/template-fixtures/quiz.json?raw';
import checkoutFixture from './fixtures/studio/queue-behaviors.json?raw';

const encode = (value: string) => new TextEncoder().encode(value);
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function editorService() {
  vi.resetModules();
  vi.stubEnv('DEV', true);
  vi.stubEnv('VITE_VISUAL_NERVE_STUDIO_DEV', '1');
  vi.stubGlobal('location', new URL('http://127.0.0.1:5183/?studio=1'));
  vi.stubGlobal('crypto', webcrypto);
  const { getBehaviorLibrary } = await import('../src/behaviors/document');
  const { approveBehaviorSource, resetBehaviorTrust } = await import('../src/behaviors/trust');
  const ownership = vi.spyOn(await import('../src/simulation/run-ownership'), 'ownRun');
  const { SimulationService } = await import('../src/simulation/service');
  const { WorkspaceDatabase } = await import('../src/storage/database');
  const { Repository } = await import('../src/storage/repository');
  const captures: StudioRunCapture[] = [];
  const constructWorker = vi.fn();
  vi.stubGlobal(
    'Worker',
    class {
      constructor() {
        constructWorker();
      }
      postMessage(command: StudioWorkerCommand) {
        if (command.kind === 'studio-start') captures.push(structuredClone(command.capture));
      }
      terminate() {}
    },
  );
  const database = new WorkspaceDatabase(`studio-player-parity-${crypto.randomUUID()}`);
  const service = new SimulationService(database);
  return {
    database,
    repository: new Repository(database),
    service,
    captures,
    constructWorker,
    ownership,
    approve(graph: Graph) {
      resetBehaviorTrust(graph.diagram.id);
      for (const definition of getBehaviorLibrary(graph).definitions)
        approveBehaviorSource(graph.diagram.id, definition);
    },
    async dispose() {
      service.dispose();
      resetBehaviorTrust();
      ownership.mockRestore();
      await database.delete();
    },
  };
}

async function withStudioService<T>(
  exercise: (editor: Awaited<ReturnType<typeof editorService>>) => Promise<T>,
) {
  const editor = await editorService();
  try {
    await editor.database.initialize();
    await editor.database.settings.put({ key: 'storage-consent', value: true });
    return await exercise(editor);
  } finally {
    await editor.dispose();
  }
}

async function savedEditorCapture(graph: Graph, options: StudioPlayerRunOptions) {
  return withStudioService(async ({ database, repository, service, captures, approve }) => {
    const saved = await repository.importGraph(graph);
    const { id, version } = saved.diagram;
    approve(saved);
    const view = await service.startStudio(saved, { ...options, baseVersion: version });
    expect(view.diagramVersion).toBe(version);
    expect(await database.graph(id)).toEqual(saved);
    const [capture] = captures;
    if (!capture) throw new Error('Editor did not start a Studio worker.');
    expect(view.behaviorSources).toEqual(capture.behaviorSources);
    return { saved, capture };
  });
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
  const { content: reopened } = await openStudioPlayerPackage(
    new File(
      [Buffer.from(await archive.arrayBuffer())],
      'player.zip',
    ) as unknown as globalThis.File,
    runtime,
  );
  return reopened;
}

async function comparableRuns(
  graph: Graph,
  options: StudioPlayerRunOptions,
  sceneId: string,
  clock?: StudioClock,
) {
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
    editor: new StudioWorkerRun(capture, StudioPhysicsRuntime, clock),
    player: new StudioWorkerRun(playerCapture, StudioPhysicsRuntime, clock),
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

function activateSender(run: StudioWorkerRun, spriteId: string) {
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  through(run, 0);
  const tick = history.apply(run, {
    kind: 'studio-input',
    intent: { kind: 'sprite-activate', spriteId, input: 'keyboard' },
  });
  return { history, tick };
}

function verifyMessageReplay(history: StudioReplayHistory, run: StudioWorkerRun) {
  history.apply(run, { kind: 'studio-pause' });
  const replay = history.prepare(run);
  let verified = false;
  for (let i = 0; i < 40 && !verified; i++) verified = replay.advance();
  expect(verified).toBe(true);
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
}

it('replays each visit once and reproduces time, numbers and traced statements in captured trials and Player', async () => {
  const { graph, studio, block } = interactiveExample('First run', 'Opening', {
    widthPx: 320,
    heightPx: 240,
    background: '#fffbfb',
  });
  const sceneId = studio.scenes[0].id;
  block('Slate', '#ffeeee', 0, 0, 320, 120);
  const movie = {
    id: crypto.randomUUID(),
    name: 'Log',
    version: 4,
    source: `on startMovie
  the traceLogFile = "Visits.txt"
  the traceLoad = 2
  the trace = TRUE
end`,
  };
  const frame = {
    id: crypto.randomUUID(),
    name: 'Lap',
    version: 4,
    source: `global halfVisits as number = 0

function half(n as number) as decimal
  set divided to float(n) / 2
  showLocals
  put n
  return divided
end function
on frameEntered
  put the time
  put event.arrivalOrdinal
  halfVisits = event.arrivalOrdinal
  showGlobals
  put 7 / 2
  put float(7) / 2
  put half(7)
end
on exitFrame
  if event.arrivalOrdinal < 3 then
    go to the frame
  else
    the trace = FALSE
    the traceLogFile = EMPTY
  end if
end`,
  };
  const definitions = [movie, frame];
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  const binding = (definitionId: string) => ({
    id: crypto.randomUUID(),
    definitionId,
    enabled: true,
    parameters: {},
  });
  studio.movieBehaviors = [binding(movie.id)];
  studio.frameBehaviors = [{ ...binding(frame.id), sceneId, frame: 0 }];
  studio.cues = [
    { id: crypto.randomUUID(), sceneId, frame: 1, action: { kind: 'wait', signal: 'done' } },
  ];
  graph.diagram.settings.studio = studio;
  const { editor, player } = await comparableRuns(
    graph,
    { seed: 42, durationSeconds: 5 },
    sceneId,
    { epochMs: Date.UTC(2026, 1, 1, 10, 35), locale: 'sv-SE', timeZone: 'UTC' },
  );
  const observations = [];
  for (const run of [editor, player]) {
    const history = new StudioReplayHistory();
    try {
      history.apply(run, { kind: 'studio-play' });
      const state = through(run, 400);
      expect(state.behaviorFault).toBeUndefined();
      const { output, trace, traceSettings } = state.behaviors!;
      expect(traceSettings).toEqual({ trace: false, traceLoad: 2, traceLogFile: '' });
      expect(output?.filter((row) => row.category === 'load').map((row) => row.text)).toEqual([
        'Slate · Frame 0 · First run',
      ]);
      expect(
        output?.filter((row) => row.text === 'go to the frame').map((row) => row.arrivalOrdinal),
      ).toEqual([1, 2]);
      const visits = trace.filter(
        (row) => row.event.kind === 'frameEntered' && row.outcome === 'handled',
      );
      expect(visits).toHaveLength(3);
      for (const row of visits) {
        const { arrivalOrdinal } = row.event;
        const live = output!.filter(
          (item) => item.event === 'frameEntered' && item.arrivalOrdinal === arrivalOrdinal,
        );
        expect(live.filter((item) => !item.category).map((item) => item.text)).toEqual([
          '10:35',
          String(arrivalOrdinal),
          `halfVisits = ${arrivalOrdinal}`,
          '3.5',
          '3.5',
          'n = 7',
          'divided = 3.5',
          '7',
          '3.5',
        ]);
        const trial = evaluateStudioBehaviorTrial(
          studioBehaviorTraceTrialSeed(row, frame, 1, {}, definitions),
        );
        if (!trial.ok) throw Error(trial.diagnostic.message);
        expect(live).toHaveLength(trial.output!.length);
        expect(live).toMatchObject(trial.output!);
      }
      expect(output!.every((row) => row.logFile === 'Visits.txt')).toBe(true);
      observations.push(
        output!.map(({ text, category, line, tick, arrivalOrdinal }) => [
          text,
          category,
          line,
          tick,
          arrivalOrdinal,
        ]),
      );
      verifyMessageReplay(history, run);
      expect(run.state().behaviors?.output).toEqual(output);
      run.reset();
      run.play();
      const again = through(run, 0).behaviors!;
      expect(again.output?.[0]).toMatchObject({ sequence: 1, category: 'load', arrivalOrdinal: 1 });
      expect(again.output!.every((row) => row.arrivalOrdinal === 1)).toBe(true);
    } finally {
      run.dispose();
    }
  }
  expect(observations[0]).toEqual(observations[1]);
});

it('keeps Cast loads, statements and relay results in order through a restart and replay', async () => {
  const {
    envelope: { graph },
  } = lapTrace();
  const sceneId = getStudioProject(graph)!.scenes[0].id;
  const { editor, player, content } = await comparableRuns(
    graph,
    { seed: 1, durationSeconds: 60 },
    sceneId,
  );
  const spriteId = getStudioProject(content.graph)!.sprites.find(
    (s) => s.name === 'Stafettpinne – växla',
  )!.id;
  const observations = [];
  for (const run of [editor, player]) {
    try {
      const history = new StudioReplayHistory();
      history.apply(run, { kind: 'studio-play' });
      through(run, 0);
      for (let i = 0; i < 4; i++) {
        const tick = history.apply(run, {
          kind: 'studio-input',
          intent: { kind: 'sprite-activate', spriteId, input: 'keyboard' },
        });
        expect(through(run, tick + 200).behaviorFault).toBeUndefined();
      }
      const output = run.state().behaviors!.output!;
      const loads = output.filter((row) => row.category === 'load');
      expect(loads).toHaveLength(34);
      expect(loads.every((row) => row.logFile === undefined && row.arrivalOrdinal === 1)).toBe(
        true,
      );
      expect(output.filter((row) => row.logFile === 'Stafetten.txt')).toHaveLength(37);
      expect(
        output.filter((row) => row.text === 'go to the frame').map((row) => row.arrivalOrdinal),
      ).toEqual([1, 2]);
      expect(
        output
          .filter((row) => !row.category)
          .map((row) => [row.frame, row.arrivalOrdinal, row.text]),
      ).toEqual([
        [0, 1, 'Start för varv 1'],
        [0, 1, '1 av 3 varv    ·    3,5 km'],
        [0, 2, 'Start för varv 2'],
        [0, 2, '2 av 3 varv    ·    7,0 km'],
        [0, 3, 'Start för varv 3'],
        [0, 3, '3 av 3 varv    ·    10,5 km'],
        [0, 3, 'Laget är i mål!'],
        [0, 5, 'Start för varv 1'],
      ]);
      observations.push(output);
      verifyMessageReplay(history, run);
      expect(run.state().behaviors?.output).toEqual(output);
    } finally {
      run.dispose();
    }
  }
  expect(observations[0]).toEqual(observations[1]);
});

function movieProbeRuns(name: string, source: string) {
  const { graph, studio } = interactiveExample(name, 'First', {
    widthPx: 320,
    heightPx: 240,
    background: '#ffffff',
  });
  const id = crypto.randomUUID();
  graph.diagram.settings.behaviors = {
    definitions: [{ id, name, version: 4, source }],
    bindings: [],
  };
  studio.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId: id, enabled: true, parameters: {} },
  ];
  graph.diagram.settings.studio = studio;
  return comparableRuns(graph, { seed: 42, durationSeconds: 30 }, studio.scenes[0].id);
}

it.each([
  { name: 'Loops', source: repeatProbe, values: repeatExpected, lines: repeatLines },
  { name: 'Branches', source: branchProbe, values: branchExpected, lines: branchLines },
])(
  'preserves Director $name output order and source lines in Studio, Player and replay',
  async ({ name, source, values, lines }) => {
    const { editor, player } = await movieProbeRuns(name, source);
    for (const [label, run] of Object.entries({ editor, player })) {
      try {
        const history = new StudioReplayHistory();
        history.apply(run, { kind: 'studio-play' });
        const state = through(run, 0);
        expect(state.behaviorFault).toBeUndefined();
        expect(
          state.behaviors?.output?.map(({ tick, line, text }) => [tick, line, text]),
          label,
        ).toEqual(values.map((value, i) => [0, lines[i], String(value)]));
        verifyMessageReplay(history, run);
      } finally {
        run.dispose();
      }
    }
  },
);

it('reports the same inactivity clock before, during and after a script pause in Studio and Player', async () => {
  const { editor, player } = await movieProbeRuns('Clock', timeoutProbe);
  for (const [label, run] of Object.entries({ editor, player })) {
    try {
      const history = new StudioReplayHistory();
      history.apply(run, { kind: 'studio-play' });
      for (const [tick, expected] of timeoutObservations) {
        const state = through(run, tick);
        expect(state.behaviorFault).toBeUndefined();
        const printed = state.behaviors?.output?.filter((row) => row.tick === tick);
        expect(
          printed?.map((row) => row.text),
          `${label}: tick ${tick}`,
        ).toEqual(expected.map(String));
      }
      verifyMessageReplay(history, run);
    } finally {
      run.dispose();
    }
  }
});

it('preserves Director keys on an alternate layout in Studio and the reopened Player', async () => {
  const { editor, player } = await movieProbeRuns('Keys', keyProbe);
  for (const [label, run] of Object.entries({ editor, player })) {
    try {
      const history = new StudioReplayHistory();
      history.apply(run, { kind: 'studio-play' });
      for (const [phase, code, key, expected] of keyObservations) {
        const tick =
          phase === 'start'
            ? 0
            : history.apply(run, {
                kind: 'studio-input',
                intent: {
                  kind: 'stage-key',
                  phase,
                  code,
                  key,
                  spriteId: '',
                  shift: false,
                  ctrl: false,
                  meta: false,
                  alt: false,
                  repeat: false,
                },
              });
        const state = through(run, tick);
        expect(state.behaviorFault).toBeUndefined();
        const printed = state.behaviors?.output?.slice(-keyQueries.length);
        expect(
          printed?.map((row) => row.text),
          `${label}: ${phase} ${code}`,
        ).toEqual(expected.map(String));
      }
      verifyMessageReplay(history, run);
    } finally {
      run.dispose();
    }
  }
});

it.each(lingoNumberCases)(
  'plays the same $title in Studio and the reopened Player',
  async ({ rows }) => {
    const { graph, studio } = interactiveExample('Numbers', 'First', {
      widthPx: 320,
      heightPx: 240,
      background: '#ffffff',
    });
    const id = crypto.randomUUID();
    const lines = rows.map(([, source, text]) => '  ' + (text === null ? '' : 'put ') + source);
    graph.diagram.settings.behaviors = {
      definitions: [
        { id, name: 'Examples', version: 4, source: ['on startMovie', ...lines, 'end'].join('\n') },
      ],
      bindings: [],
    };
    studio.movieBehaviors = [
      { id: crypto.randomUUID(), definitionId: id, enabled: true, parameters: {} },
    ];
    graph.diagram.settings.studio = studio;
    const { editor, player } = await comparableRuns(
      graph,
      { seed: 42, durationSeconds: 5 },
      studio.scenes[0].id,
    );
    for (const [label, run] of Object.entries({ editor, player })) {
      try {
        run.play();
        const state = through(run, 0);
        expect(state.behaviorFault).toBeUndefined();
        const output = state.behaviors?.output ?? [];
        expect(output).toHaveLength(rows.filter(([, , text]) => text !== null).length);
        rows.forEach(([page, source, text], i) => {
          const printed = output.find((row) => row.line === i + 2);
          expect(printed?.text, `${label}, p. ${page}, ${source}`).toBe(text ?? undefined);
        });
      } finally {
        run.dispose();
      }
    }
  },
);

it('retains the second group recipient and delivers its delayed payload in the reopened Player', async () => {
  const { graph } = JSON.parse(quizFixture) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const [send, left, right] = project.behaviorInstances!;
  const definitions = graph.diagram.settings.behaviors!.definitions;
  const sender = definitions.find(({ id }) => id === send.definitionId)!;
  const recipient = definitions.find(({ id }) => id === left.definitionId)!;
  sender.source = `parameter left as text
parameter right as text
on spriteActivated
  send "show" to sprites [left, right] with 42 after 10 ticks
end`;
  recipient.source = `on spriteMessage
  set opacity of sprite to event.numberValue
end`;
  send.parameters = { left: left.spriteId, right: right.spriteId };
  left.parameters = {};
  right.definitionId = recipient.id;
  // Only the second recipient can bring this otherwise unselected scene into the package.
  const sceneId = crypto.randomUUID();
  const channelId = crypto.randomUUID();
  const markerId = crypto.randomUUID();
  project.scenes.push({ id: sceneId, name: 'Results', frameCount: 20 });
  project.channels.push({ id: channelId, sceneId, name: 'Results' });
  project.markers = [{ id: markerId, name: 'Results', sceneId, frame: 0 }];
  project.spans.push({
    id: crypto.randomUUID(),
    channelId,
    spriteId: right.spriteId,
    firstFrame: 0,
    endFrame: 20,
  });
  const { editor, player, content } = await comparableRuns(
    graph,
    { seed: 1, durationSeconds: 1 },
    project.scenes[0].id,
  );
  expect(getStudioProject(content.graph)?.scenes).toEqual(project.scenes);
  for (const run of [editor, player]) {
    const { history, tick } = activateSender(run, send.spriteId);
    through(run, tick);
    history.apply(run, { kind: 'studio-input', intent: { kind: 'goto', markerId } });
    expect(through(run, tick + 9).behaviors?.spriteOpacity).toEqual([]);
    const state = through(run, tick + 10);
    expect(state.behaviors?.spriteOpacity).toMatchObject([
      { spriteId: left.spriteId, percent: 42 },
      { spriteId: right.spriteId, percent: 42 },
    ]);
    verifyMessageReplay(history, run);
  }
  expect(player.state().behaviors).toEqual(editor.state().behaviors);
});

it('broadcasts typed arguments to selected active spans then untimed sprites without publishing other scenes', async () => {
  const { graph } = JSON.parse(quizFixture) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const [send, untimed, timed] = project.behaviorInstances!;
  const definitions = graph.diagram.settings.behaviors!.definitions;
  const sender = definitions.find(({ id }) => id === send.definitionId)!;
  const listener = definitions.find(({ id }) => id === untimed.definitionId)!;
  const hidden = definitions.find(({ id }) => id === timed.definitionId)!;
  sender.source = `property heard as boolean = false
on spriteActivated
  send "show" to all sprites with 42, "hello", true after 10 ticks into heard
end`;
  listener.source = `on spriteMessage
  if event.argumentCount == 3 and textArgument(2) == "hello" and booleanArgument(3) then
    set opacity of sprite to numberArgument(1)
  end if
end`;
  hidden.source = 'on spriteMessage\n  set opacity of sprite to 1\nend';
  send.parameters = {};
  untimed.parameters = {};
  timed.definitionId = listener.id;
  const [selected] = project.scenes;
  const omitted = { id: crypto.randomUUID(), name: 'Private scene', frameCount: 20 };
  project.scenes.push(omitted);
  const extra = { ...project.sprites[0], id: crypto.randomUUID(), name: 'Private sprite' };
  project.sprites.push(extra);
  function place(sceneId: string, spriteId: string) {
    const channelId = crypto.randomUUID();
    const id = crypto.randomUUID();
    project.channels.push({ id: channelId, sceneId, name: id });
    project.spans.push({ id, channelId, spriteId, firstFrame: 0, endFrame: 20 });
    return id;
  }
  timed.spanId = place(selected.id, timed.spriteId);
  // The omitted scene has both a second span on a published sprite and its own sprite.
  for (const spriteId of [timed.spriteId, extra.id]) {
    const spanId = place(omitted.id, spriteId);
    project.behaviorInstances!.push({
      ...timed,
      id: crypto.randomUUID(),
      spriteId,
      spanId,
      definitionId: hidden.id,
    });
  }
  const { editor, player, content } = await comparableRuns(
    graph,
    { seed: 1, durationSeconds: 1 },
    selected.id,
  );
  const published = getStudioProject(content.graph)!;
  expect(published.scenes).toEqual([selected]);
  expect(published.sprites).not.toContainEqual(extra);
  expect(published.spans.map(({ id }) => id)).toEqual([timed.spanId]);
  expect(content.graph.diagram.settings.behaviors!.definitions.map(({ id }) => id)).toEqual(
    definitions.filter(({ id }) => id !== hidden.id).map(({ id }) => id),
  );
  const args = [
    { type: 'number', value: 42 },
    { type: 'text', value: 'hello' },
    { type: 'boolean', value: true },
  ];
  for (const run of [editor, player]) {
    const { history, tick } = activateSender(run, send.spriteId);
    const queued = through(run, tick).behaviors!;
    expect(queued.instanceProperties).toMatchObject([
      { instanceId: send.id, values: { heard: true } },
    ]);
    expect(queued.trace.filter(({ message }) => message?.outcome === 'queued')).toMatchObject(
      [timed, untimed].map(({ spriteId }) => ({ message: { recipientSpriteId: spriteId, args } })),
    );
    expect(through(run, tick + 9).behaviors?.spriteOpacity).toEqual([]);
    const delivered = through(run, tick + 10).behaviors!;
    expect(delivered.spriteOpacity).toMatchObject(
      [timed, untimed].map(({ spriteId }) => ({ spriteId, percent: 42 })),
    );
    verifyMessageReplay(history, run);
  }
  expect(player.state().behaviors).toEqual(editor.state().behaviors);
});

it('shares Cast state across timed and untimed placements through the reopened Player message chain', async () => {
  const { graph } = JSON.parse(quizFixture) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const [send] = project.behaviorInstances!;
  const [sender, member, frame] = graph.diagram.settings.behaviors!.definitions;
  const [scene] = project.scenes;
  const [untimed, timed] = [project.sprites[2], project.sprites[3]];
  untimed.castId = timed.castId;
  const channelId = crypto.randomUUID();
  project.channels.push({ id: channelId, sceneId: scene.id, name: 'Timed' });
  project.spans.push({
    id: crypto.randomUUID(),
    channelId,
    spriteId: timed.id,
    firstFrame: 0,
    endFrame: 20,
  });
  sender.source = 'on spriteActivated\n  send "show" to all sprites with 10, "points"\nend';
  member.source = `property total as number = 0
on castMessage
  if event.castId == "${timed.castId}" and textArgument(2) == "points" then
    set total to total + numberArgument(1)
    set opacity of sprite to total
    pass
  end if
end`;
  frame.source = `property visits as number = 0
on frameMessage
  if event.castId == "${timed.castId}" then
    set visits to visits + 1
  end if
end`;
  const binding = (definitionId: string) => ({
    id: crypto.randomUUID(),
    definitionId,
    enabled: true,
    parameters: {},
  });
  const shared = { ...binding(member.id), castId: timed.castId };
  const forwarded = { ...binding(frame.id), sceneId: scene.id, frame: 0 };
  project.behaviorInstances = [{ ...send, parameters: {} }];
  project.castBehaviors = [shared];
  project.frameBehaviors = [forwarded];
  const { editor, player, content } = await comparableRuns(
    graph,
    { seed: 1, durationSeconds: 1 },
    scene.id,
  );
  expect(getStudioProject(content.graph)?.castBehaviors).toEqual([shared]);
  for (const run of [editor, player]) {
    const { history, tick } = activateSender(run, send.spriteId);
    const delivered = through(run, tick + 1).behaviors!;
    expect(delivered.spriteOpacity).toMatchObject([
      { spriteId: timed.id, percent: 10 },
      { spriteId: untimed.id, percent: 20 },
    ]);
    expect(delivered.instanceProperties).toEqual([
      { instanceId: forwarded.id, values: { visits: 2 } },
      { instanceId: shared.id, values: { total: 20 } },
    ]);
    verifyMessageReplay(history, run);
  }
  expect(player.state().behaviors).toEqual(editor.state().behaviors);
});

it('replays Stage background and sprite activity on the same ticks in Studio and the Player ZIP', async () => {
  const { graph } = JSON.parse(quizFixture) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const [send] = project.behaviorInstances!;
  const definitionId = crypto.randomUUID();
  graph.diagram.settings.behaviors!.definitions.push({
    id: definitionId,
    name: 'Idle',
    version: 4,
    source: `on movieStarted
  set timeout to 100 ms using both
end
on timeOut
  cancel timeout
end`,
  });
  project.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId, enabled: true, parameters: {} },
  ];
  const { editor, player } = await comparableRuns(
    graph,
    { seed: 1, durationSeconds: 2 },
    project.scenes[0].id,
  );
  const intents = [
    { kind: 'stage-activity', input: 'pointer' },
    { kind: 'stage-activity', input: 'keyboard' },
    { kind: 'sprite-activate', spriteId: send.spriteId, input: 'touch' },
  ] as const;
  for (const run of [editor, player]) {
    const history = new StudioReplayHistory();
    const pointer = { kind: 'studio-input', intent: intents[0] } as const;
    expect(() => history.apply(run, pointer)).toThrow(/inactivity/);
    history.apply(run, { kind: 'studio-play' });
    expect(through(run, 0).behaviors?.inactivity?.dueTick).toBe(300);
    for (const [index, intent] of intents.entries()) {
      const deadline = 300 * (index + 1);
      through(run, deadline - 1);
      expect(history.apply(run, { kind: 'studio-input', intent })).toBe(deadline);
      if (index === 0) expect(() => history.apply(run, pointer)).toThrow(/already queued/);
      expect(through(run, deadline).behaviors?.inactivity?.dueTick).toBe(deadline + 300);
    }
    const finished = through(run, 1200);
    expect(finished.inputs).toEqual(
      intents.map((intent, i) => ({
        tick: (i + 1) * 300,
        sequence: i + 1,
        intent,
      })),
    );
    expect(finished.behaviors?.inactivity).toBeUndefined();
    expect(() => history.apply(run, pointer)).toThrow(/inactivity/);
    verifyMessageReplay(history, run);
    expect(history.prepare(run).verification).toMatchObject({ commandCount: 5, inputCount: 3 });
  }
  expect(player.state().behaviors).toEqual(editor.state().behaviors);
});

function sharedScriptFixture() {
  const { graph } = JSON.parse(quizFixture) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const sceneId = project.scenes[0].id;
  const spriteId = project.behaviorInstances![0].spriteId;
  const script = (name: string, source: string) => ({
    id: crypto.randomUUID(),
    name,
    version: 4,
    source,
  });
  const leaf = {
    ...script(
      'Increment',
      `module
function score(value as number) as number
  return value + 1
end function`,
    ),
    draftSource: 'private draft',
  };
  const shared = script(
    'Bonus',
    `module
use "${leaf.id}" as MathLib
function bonus(value as number) as number
  return MathLib.score(value) * 2
end function`,
  );
  const base = script(
    'Points counter',
    `parent
use "${shared.id}" as Points
global pointsAwarded as number = 1
property total as number = 0
function increase(value as number) as number
  set total to Points.bonus(total + value)
  set pointsAwarded to pointsAwarded + total
  return total
end function`,
  );
  const parent = script(
    'Click counter',
    `parent extends "${base.id}"
function bump(value as number) as number
  return increase(value)
end function`,
  );
  const sprite = script(
    'Count clicks',
    `instance left = new "${parent.id}"
on spriteActivated
  set opacity of sprite to left.bump(1)
end`,
  );
  const scene = script(
    'Opening score',
    `use "${shared.id}" as Points
global pointsAwarded as number = 1
property initial as number = 0
on sceneEntered
  set initial to Points.bonus(2)
  set pointsAwarded to initial
end`,
  );
  const unused = script('Unpublished library', leaf.source);
  const disabled = script(
    'Disabled movie',
    `use "${unused.id}" as Hidden
on movieStarted
  local test as number = Hidden.score(1)
end`,
  );
  graph.diagram.settings.behaviors = {
    definitions: [sprite, disabled, leaf, parent, unused, shared, scene, base],
    bindings: [],
  };
  const binding = (definitionId: string) => ({
    id: crypto.randomUUID(),
    definitionId,
    parameters: {},
    enabled: true,
  });
  project.behaviorInstances = [{ ...binding(sprite.id), spriteId }];
  project.sceneBehaviors = [{ ...binding(scene.id), sceneId }];
  project.movieBehaviors = [{ ...binding(disabled.id), enabled: false }];
  return {
    graph,
    sceneId,
    spriteId,
    leaf,
    scene,
    options: { seed: 1, durationSeconds: 1 },
    required: [sprite, leaf, parent, shared, scene, base],
  };
}

it('uses only captured dependencies for trace trials and the saved ones for fresh trials', async () => {
  const { graph, leaf, options } = sharedScriptFixture();
  await withStudioService(async ({ repository, service, captures, approve }) => {
    const saved = await repository.importGraph(graph);
    approve(saved);
    const view = await service.startStudio(saved, options);
    const run = new StudioWorkerRun(captures[0]);
    new StudioReplayHistory().apply(run, { kind: 'studio-play' });
    const state = through(run, 0);
    const trace = state.behaviors!.trace;
    const traceIndex = trace.findIndex((row) => row.event.kind === 'sceneEntered');
    const { definitionId, event } = trace[traceIndex];
    service.stopStudio(saved.diagram.id, view.id);
    const edit = structuredClone(saved);
    const module = edit.diagram.settings.behaviors!.definitions.find(({ id }) => id === leaf.id)!;
    module.source = module.source.replace('value + 1', 'value + 3');
    const updated = await repository.saveGraph(edit, saved.diagram.version);
    const captured = {
      source: { kind: 'captured', runId: view.id, snapshotId: view.snapshotId, traceIndex },
    };
    const fresh = {
      source: { kind: 'saved', baseVersion: updated.diagram.version, scope: 'scene', definitionId },
      event,
    };
    expect(studioBehaviorTrialCommand(updated, fresh, () => undefined).result).toMatchObject({
      ok: true,
      properties: { initial: 10 },
      initialGlobals: { pointsAwarded: 1 },
      globals: { pointsAwarded: 10 },
    });
    expect(
      studioBehaviorTrialCommand(updated, captured, () => ({ ...view, state })).result,
    ).toMatchObject({
      ok: true,
      properties: { initial: 6 },
      initialGlobals: { pointsAwarded: 1 },
      globals: { pointsAwarded: 6 },
    });
    expect(
      studioBehaviorTrialCommand(updated, captured, () => ({
        ...view,
        state,
        behaviorSources: view.behaviorSources!.filter(({ id }) => id !== leaf.id),
      })).result,
    ).toMatchObject({ ok: false, stage: 'compile' });
    run.dispose();
  });
});

it('rejects conflicting parent and scene globals before starting a Worker or publishing a Player', async () => {
  const { graph, scene, sceneId, options } = sharedScriptFixture();
  scene.source = scene.source.replace('pointsAwarded as number = 1', 'pointsAwarded as number = 2');
  await withStudioService(async ({ repository, service, approve, constructWorker }) => {
    const saved = await repository.importGraph(graph);
    approve(saved);
    const conflict = expect.objectContaining({
      code: 'STUDIO_BEHAVIOR_INVALID_SOURCE',
      definitionId: scene.id,
      diagnostic: expect.objectContaining({
        code: 'binding',
        line: 2,
        message: expect.stringContaining('pointsAwarded'),
      }),
    });
    await expect(service.startStudio(saved, options)).rejects.toThrow(conflict);
    expect(constructWorker).not.toHaveBeenCalled();
    expect(() =>
      projectStudioPlayer(
        saved,
        { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
        options,
      ),
    ).toThrow(conflict);
  });
});

it('pins indirect saved source revisions, requires review and observes revocation at every depth', async () => {
  const { graph, leaf, required, spriteId, options } = sharedScriptFixture();
  await withStudioService(async ({ repository, service, captures }) => {
    const { approveBehaviorSource, resetBehaviorTrust, revokeBehaviorSource } =
      await import('../src/behaviors/trust');
    const saved = await repository.importGraph(graph);
    const { id, version } = saved.diagram;
    resetBehaviorTrust(id);
    for (const source of required) if (source.id !== leaf.id) approveBehaviorSource(id, source);
    const denied = { status: 403, code: 'SIMULATION_BEHAVIOR_NOT_APPROVED' };
    await expect(service.startStudio(saved, options)).rejects.toMatchObject(denied);
    expect(captures).toEqual([]);
    approveBehaviorSource(id, leaf);
    const view = await service.startStudio(saved, options);
    expect(view.spriteActivationIds?.has(spriteId)).toBe(true);
    expect(view.behaviorSources?.map((item) => item.id)).toEqual(required.map((item) => item.id));
    expect(captures[0].behaviorSources).toEqual(view.behaviorSources);
    expect(captures[0].behaviorSources![1]).not.toHaveProperty('draftSource');
    service.stopStudio(id, view.id);
    const edited = structuredClone(saved);
    const revision = edited.diagram.settings.behaviors!.definitions.find(
      (item) => item.id === leaf.id,
    )!;
    revision.source = revision.source.replace('value + 1', 'value + 2');
    const updated = await repository.saveGraph(edited, version);
    await expect(service.startStudio(saved, options)).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('saved Studio Behavior changed'),
    });
    await expect(service.startStudio(updated, options)).rejects.toMatchObject(denied);
    expect(captures).toHaveLength(1);
    approveBehaviorSource(id, revision);
    await service.startStudio(updated, options);
    expect(captures[0].behaviorSources![1].source).toBe(leaf.source);
    expect(captures[1].behaviorSources![1].source).toBe(revision.source);
    revokeBehaviorSource(id, leaf.id);
    expect(service.studioView(id)).toBeUndefined();
  });
});

it('rejects missing, unused and unreviewed modules in detached Player content', async () => {
  const { graph, leaf, sceneId, spriteId, options } = sharedScriptFixture();
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
    options,
  );
  const included = content.graph.diagram.settings.behaviors!.definitions;
  const index = included.findIndex((item) => item.id === leaf.id);
  const [saved] = included.splice(index, 1);
  expect(() => validateStudioPlayerContent(content)).toThrow(leaf.id);
  included.splice(index, 0, saved);
  included.push({ ...saved, id: crypto.randomUUID(), name: 'Unreferenced' });
  expect(() => validateStudioPlayerContent(content)).toThrow('unused Behavior');
  included.pop();
  const open = vi.fn(() => {
    throw new Error('Unreviewed source was passed to a worker.');
  });
  const runtime = new StudioPlayerRuntime(content, open);
  expect(runtime.spriteActivationIds.has(spriteId)).toBe(true);
  for (const source of runtime.sources)
    if (source.id !== leaf.id) runtime.approve(source.id, source.version, source.source);
  await expect(runtime.play()).rejects.toThrow('Review and allow');
  expect(() => runtime.approve(leaf.id, leaf.version, leaf.draftSource)).toThrow('exact');
  runtime.approve(leaf.id, leaf.version, leaf.source);
  saved.source += '\n';
  await expect(runtime.play()).rejects.toThrow('Review and allow');
  expect(open).not.toHaveBeenCalled();
});

it('ships the selected script closure once and replays shared parent state from the Player ZIP', async () => {
  const { graph, required, sceneId, spriteId, options } = sharedScriptFixture();
  const { saved, capture } = await savedEditorCapture(graph, options);
  const { content, dependencies } = projectStudioPlayer(
    saved,
    { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
    options,
  );
  expect(dependencies.behaviorDefinitionIds).toEqual(required.map((item) => item.id));
  const reopened = await reopenPlayer(content);
  const playerCapture = createStudioPlayerCapture(reopened, 'offline');
  expect(playerCapture.behaviorSources).toEqual(capture.behaviorSources);

  for (const source of [capture, playerCapture]) {
    const run = new StudioWorkerRun(source);
    const initial = run.state();
    expect(initial.behaviors?.globals).toEqual({ pointsAwarded: 1 });
    const history = new StudioReplayHistory();
    history.apply(run, { kind: 'studio-play' });
    expect(through(run, 0).behaviors?.instanceProperties).toContainEqual(
      expect.objectContaining({ values: { initial: 6 } }),
    );
    for (const [percent, pointsAwarded] of [
      [4, 10],
      [12, 22],
    ]) {
      const tick = history.apply(run, {
        kind: 'studio-input',
        intent: { kind: 'sprite-activate', spriteId, input: 'pointer' },
      });
      expect(through(run, tick).behaviors).toMatchObject({
        spriteOpacity: [{ spriteId, percent }],
        globals: { pointsAwarded },
      });
    }
    history.apply(run, { kind: 'studio-pause' });
    const replay = history.prepare(run);
    let verified = false;
    for (let i = 0; i < 100 && !verified; i++) verified = replay.advance();
    expect(verified).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
    run.reset();
    expect(run.state()).toEqual(initial);
  }
});

function studioAdmissionFixture() {
  const { graph } = JSON.parse(checkoutFixture) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const library = graph.diagram.settings.behaviors!;
  const { id: sceneId } = project.scenes[0];
  const { id: workId } = graph.simulation!.nodes.find(({ type }) => type === 'work')!;
  const legacySource = library.definitions.find(({ version }) => version === 1)!;
  const legacy = {
    id: crypto.randomUUID(),
    spriteId: project.sprites[0].id,
    definitionId: legacySource.id,
    enabled: false,
    parameters: {},
  };
  const scenarioId = 'studio-admission-proof';
  graph.simulation!.scenarios = [
    {
      id: scenarioId,
      name: 'Two staffed slots',
      overrides: { nodes: { [workId]: { work: { capacity: 2 } } } },
    },
  ];
  return {
    graph,
    project,
    legacy,
    library,
    workId,
    options: { scenarioId, start: { sceneId, frame: 30 }, durationSeconds: 2, seed: 138 },
  };
}

it.each([
  {
    kind: 'required parameter',
    code: 'STUDIO_BEHAVIOR_INVALID_PARAMETERS',
    path: 'parameters',
    diagnostic: 'binding',
    line: 1,
  },
  {
    kind: 'target scope',
    code: 'STUDIO_BEHAVIOR_INVALID_SOURCE',
    path: 'definitionId',
    diagnostic: 'context',
    line: 2,
  },
])(
  'rejects an imported enabled binding with an invalid $kind before claiming a worker',
  async (failure) => {
    const { graph, project, legacy, workId, options } = studioAdmissionFixture();
    const [binding] = project.behaviorInstances!;
    const correctedBinding = { ...binding };
    binding.parameters = {};
    if (failure.kind === 'target scope')
      binding.definitionId = project.frameBehaviors![0].definitionId;
    project.behaviorInstances!.push(legacy);

    await withStudioService(
      async ({ database, repository, service, captures, approve, ownership, constructWorker }) => {
        const saved = await repository.importGraph(graph);
        const { id, version } = saved.diagram;
        expect(getStudioProject(saved)?.behaviorInstances).toEqual(project.behaviorInstances);
        approve(saved);
        const beforeWrite = vi.fn(async () => {});

        await expect(
          service.startStudio(saved, { ...options, baseVersion: version, beforeWrite }),
        ).rejects.toMatchObject({
          status: 422,
          code: failure.code,
          bindingId: binding.id,
          definitionId: binding.definitionId,
          target: { scope: 'sprite', spriteId: binding.spriteId },
          diagnostic: { code: failure.diagnostic, line: failure.line },
          issues: [
            {
              code: failure.code,
              path: `diagram.settings.studio.behaviorInstances.0.${failure.path}`,
              line: failure.line,
            },
          ],
        });
        expect(ownership).not.toHaveBeenCalled();
        expect(beforeWrite).not.toHaveBeenCalled();
        expect(constructWorker).not.toHaveBeenCalled();
        expect(captures).toEqual([]);
        expect(service.studioView(id)).toBeUndefined();
        expect(await database.graph(id)).toEqual(saved);

        const repair = structuredClone(saved);
        getStudioProject(repair)!.behaviorInstances![0] = correctedBinding;
        const corrected = await repository.saveGraph(repair, version);
        const run = await service.startStudio(corrected, {
          ...options,
          baseVersion: corrected.diagram.version,
          beforeWrite,
        });
        expect(run.diagramVersion).toBe(corrected.diagram.version);
        expect(ownership).toHaveBeenCalledExactlyOnceWith(`studio:${id}`, true);
        expect(beforeWrite).toHaveBeenCalledOnce();
        expect(constructWorker).toHaveBeenCalledOnce();
        expect(captures).toHaveLength(1);
        const [capture] = captures;
        expect(capture.options.scenarioId).toBe(options.scenarioId);
        expect(capture.project.behaviorInstances).toContainEqual(legacy);
        expect(capture.behaviorSources?.some(({ id }) => id === legacy.definitionId)).toBe(false);
        const worker = new StudioWorkerRun(capture, StudioPhysicsRuntime);
        worker.play();
        const initial = through(worker, 0);
        expect(initial.model.nodes[workId].capacity).toBe(2);
        expect(initial.behaviors?.spriteOpacity).toContainEqual(
          expect.objectContaining({ instanceId: binding.id, percent: 25 }),
        );
        expect(await database.graph(id)).toEqual(corrected);
      },
    );
  },
);

it.each([
  {
    failure: 'missing body',
    target: 'missing',
    amount: 1,
    field: 'target',
    message: 'missing physics body',
  },
  {
    failure: 'wrong body type',
    target: 'static',
    amount: 1,
    field: 'target',
    message: 'requires a dynamic body',
  },
  {
    failure: 'out-of-range impulse',
    target: 'dynamic',
    amount: studioPhysicsLimits.impulseNs[1] + 1,
    field: 'amount',
    message: 'Physics x component',
  },
] as const)(
  'rejects a static $failure before Studio ownership or retained Player publication',
  async (failure) => {
    const graph = createStudioPhysicsExample('bounce');
    const project = getStudioProject(graph)!;
    const [opening] = project.scenes;
    const other = { ...opening, id: crypto.randomUUID(), name: 'Separate scene' };
    project.scenes.push(other);
    const definition = {
      id: crypto.randomUUID(),
      name: 'Apply the bound impulse',
      version: 4,
      source:
        'parameter amount as number\nparameter target as text\non frameEntered\n  apply impulse amount 0 to body target\nend',
    };
    graph.diagram.settings.behaviors!.definitions.push(definition);
    const target =
      failure.target === 'missing'
        ? '00000000-0000-4000-8000-000000000001'
        : project.bodies!.find(({ type }) => type === failure.target)!.id;
    const binding = {
      id: crypto.randomUUID(),
      definitionId: definition.id,
      sceneId: other.id,
      frame: 0,
      enabled: true,
      parameters: { target, amount: failure.amount },
    };
    project.frameBehaviors = [binding];
    const options = { seed: 138, durationSeconds: 2, start: { sceneId: opening.id, frame: 0 } };
    const diagnostic = {
      status: 422,
      code: 'STUDIO_BEHAVIOR_INVALID_PARAMETERS',
      bindingId: binding.id,
      definitionId: definition.id,
      target: { scope: 'frame', sceneId: other.id, frame: 0 },
      diagnostic: { code: 'binding', line: 4, message: expect.stringContaining(failure.message) },
      issues: [
        expect.objectContaining({
          path: `diagram.settings.studio.frameBehaviors.0.parameters.${failure.field}`,
          line: 4,
        }),
      ],
    };

    await withStudioService(
      async ({ database, repository, service, captures, approve, ownership, constructWorker }) => {
        const saved = await repository.importGraph(graph);
        const { id, version } = saved.diagram;
        approve(saved);
        const beforeWrite = vi.fn(async () => {});
        await expect(
          service.startStudio(saved, { ...options, baseVersion: version, beforeWrite }),
        ).rejects.toMatchObject(diagnostic);
        expect(ownership).not.toHaveBeenCalled();
        expect(constructWorker).not.toHaveBeenCalled();
        expect(beforeWrite).not.toHaveBeenCalled();
        expect(captures).toEqual([]);
        expect(service.studioView(id)).toBeUndefined();
        expect(await database.graph(id)).toEqual(saved);

        const selected = { sceneIds: [opening.id], explainStepIds: [], controlIds: [] };
        await expect(
          Promise.resolve().then(() =>
            projectStudioPlayer(saved, { ...selected, sceneIds: [opening.id, other.id] }, options),
          ),
        ).rejects.toMatchObject(diagnostic);
        const { content, dependencies } = projectStudioPlayer(saved, selected, options);
        expect(dependencies.behaviorDefinitionIds).not.toContain(definition.id);
        expect(getStudioProject(content.graph)?.frameBehaviors ?? []).toEqual([]);
      },
    );
  },
);

it('can add a statically valid captured body that starts absent in both editor and Player ZIP', async () => {
  const graph = createStudioPhysicsExample('membership');
  const project = getStudioProject(graph)!;
  const ball = project.bodies!.find((body) => body.type === 'dynamic')!;
  const [scene] = project.scenes;
  const scenario = { id: crypto.randomUUID(), name: 'Empty at start', initialBodyIds: [] };
  const definition = {
    id: crypto.randomUUID(),
    name: 'Create the captured body',
    version: 4,
    source: 'parameter target as text\non frameEntered\n  add body target\nend',
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  project.behaviorInstances = [];
  project.physicsScenarios = [scenario];
  project.frameBehaviors = [
    {
      id: crypto.randomUUID(),
      definitionId: definition.id,
      sceneId: scene.id,
      frame: 0,
      enabled: true,
      parameters: { target: ball.id },
    },
  ];
  const { editor, player, content } = await comparableRuns(
    graph,
    { seed: 138, durationSeconds: 2, physicsScenarioId: scenario.id },
    scene.id,
  );
  expect(getStudioProject(content.graph)?.bodies).toEqual([ball]);
  for (const run of [editor, player]) {
    expect(run.state().physics?.bodies).toEqual([]);
    run.play();
    expect(through(run, 49).physics?.bodies).toEqual([]);
    expect(through(run, 50).physics).toMatchObject({
      bodies: [{ id: ball.id, pose: ball.pose, velocity: ball.velocity }],
      commands: [{ tick: 50, source: 'behavior', command: { kind: 'add', bodyId: ball.id } }],
    });
  }
  expect(player.state()).toEqual(editor.state());
});

it('applies the combined startup cap to enabled sprite and frame bindings without changing saved data', async () => {
  const { graph, project, legacy, library, workId, options } = studioAdmissionFixture();
  const spriteSource = {
    id: crypto.randomUUID(),
    version: 4,
    name: 'Sprite activation',
    source: 'on spriteActivated\nend',
  };
  const frameSource = {
    id: crypto.randomUUID(),
    version: 4,
    name: 'Frame entry',
    source: 'on frameEntered\nend',
  };
  library.definitions.push(spriteSource, frameSource);
  const spriteCount = Math.floor(studioBehaviorBindingLimit / 2);
  project.behaviorInstances = Array.from({ length: spriteCount }, () => ({
    id: crypto.randomUUID(),
    spriteId: project.sprites[0].id,
    definitionId: spriteSource.id,
    enabled: true,
    parameters: {},
  }));
  project.behaviorInstances.push(legacy, {
    ...legacy,
    id: crypto.randomUUID(),
    definitionId: frameSource.id,
  });
  project.frameBehaviors = Array.from(
    { length: studioBehaviorBindingLimit - spriteCount + 1 },
    (_, index) => ({
      id: crypto.randomUUID(),
      sceneId: options.start.sceneId,
      frame: 60 + (index % 60),
      definitionId: frameSource.id,
      enabled: true,
      parameters: {},
    }),
  );
  const overLimit = project.frameBehaviors.at(-1)!;

  await withStudioService(
    async ({ database, repository, service, captures, approve, ownership, constructWorker }) => {
      const saved = await repository.importGraph(graph);
      const { id, version } = saved.diagram;
      expect(getStudioProject(saved)).toEqual(project);
      approve(saved);
      await expect(
        service.startStudio(saved, { ...options, baseVersion: version }),
      ).rejects.toMatchObject({
        status: 422,
        code: 'STUDIO_BEHAVIOR_BINDING_LIMIT',
        bindingId: overLimit.id,
        target: { scope: 'frame', sceneId: overLimit.sceneId, frame: overLimit.frame },
        issues: [
          { path: `diagram.settings.studio.frameBehaviors.${project.frameBehaviors!.length - 1}` },
        ],
      });
      expect(ownership).not.toHaveBeenCalled();
      expect(constructWorker).not.toHaveBeenCalled();
      expect(captures).toEqual([]);
      expect(service.studioView(id)).toBeUndefined();
      expect(await database.graph(id)).toEqual(saved);

      const repair = structuredClone(saved);
      getStudioProject(repair)!.frameBehaviors!.at(-1)!.enabled = false;
      const corrected = await repository.saveGraph(repair, version);
      await service.startStudio(corrected, { ...options, baseVersion: corrected.diagram.version });
      expect(ownership).toHaveBeenCalledExactlyOnceWith(`studio:${id}`, true);
      expect(constructWorker).toHaveBeenCalledOnce();
      expect(captures).toHaveLength(1);
      const [capture] = captures;
      expect(capture.project).toEqual(getStudioProject(corrected));
      expect(capture.project.behaviorInstances).toContainEqual(legacy);
      expect(capture.project.frameBehaviors).toContainEqual({ ...overLimit, enabled: false });
      const worker = new StudioWorkerRun(capture, StudioPhysicsRuntime);
      worker.play();
      expect(through(worker, 0).model.nodes[workId].capacity).toBe(2);
      expect(await database.graph(id)).toEqual(corrected);
    },
  );
});

it('preserves lifecycle order and effects at a nonzero start in the saved editor and Player ZIP', async () => {
  const { graph, project, library, options } = studioAdmissionFixture();
  const { sceneId, frame } = options.start;
  const bind = (name: string, source: string) => {
    const definitionId = crypto.randomUUID();
    library.definitions.push({ id: definitionId, name, version: 4, source });
    return { id: crypto.randomUUID(), definitionId, enabled: true, parameters: {} };
  };
  project.movieBehaviors = [
    bind(
      'Open checkout',
      `property visits as number = 0
on moviePrepared
  set visits to visits + 1
end
on movieStarted
  signal score "normal"
end
on movieStopped
  set visits to visits + 1
end`,
    ),
  ];
  project.sceneBehaviors = [
    {
      ...bind('Watch scene', 'on scenePrepared\nend\non sceneEntered\nend\non sceneExited\nend'),
      sceneId,
    },
  ];
  project.frameBehaviors = [
    {
      ...bind('Watch frame', 'on framePrepared\nend\non frameEntered\nend\non frameExited\nend'),
      sceneId,
      frame,
    },
  ];
  project.behaviorInstances = [
    {
      ...bind('Step', 'on spriteStep\n  set opacity of sprite to 75\nend'),
      spriteId: project.spans[0].spriteId,
    },
  ];
  const { editor, player } = await comparableRuns(graph, options, sceneId);
  editor.play();
  player.play();
  const opening = through(player, 0);
  expect(opening).toEqual(through(editor, 0));
  expect(opening.score.position).toEqual({ sceneId, frame: 0 });
  expect(opening.behaviors?.spriteOpacity).toMatchObject([{ percent: 75 }]);
  const final = through(player, player.horizonTick);
  expect(final).toEqual(through(editor, editor.horizonTick));
  expect(final.behaviors?.instanceProperties).toMatchObject([{ values: { visits: 2 } }]);
  expect(
    final.behaviors?.trace.filter((row) => row.outcome === 'handled').map((row) => row.event.kind),
  ).toEqual([
    'moviePrepared',
    'movieStarted',
    'scenePrepared',
    'sceneEntered',
    'framePrepared',
    'frameEntered',
    'frameExited',
    'spriteStep',
    'sceneExited',
    'movieStopped',
  ]);
});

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

it('replays the same markerless network failover in the editor and from its Player package', async () => {
  const graph = createStudioExploreExample('redundancy');
  const options = { seed: 138, durationSeconds: 12 };
  const { saved, capture } = await savedEditorCapture(graph, options);
  const controls = getStudioProject(saved)!.exploreControls!;
  const primary = controls.find(({ label }) => label === 'Primary route')!;
  const reserve = controls.find(({ label }) => label === 'Reserve route')!;
  const { content } = projectStudioPlayer(
    saved,
    { sceneIds: [], explainStepIds: [], controlIds: controls.map(({ id }) => id) },
    options,
  );
  const reopened = await reopenPlayer(content);
  expect(getStudioProject(reopened.graph)?.scenes).toEqual([]);
  const playerCapture = createStudioPlayerCapture(reopened, 'package-network');

  const reproduce = (runtimeCapture: StudioRunCapture) => {
    const run = new StudioWorkerRun(runtimeCapture, StudioPhysicsRuntime);
    const history = new StudioReplayHistory();
    const setRoute = (controlId: string, value: boolean) =>
      history.apply(run, {
        kind: 'studio-input',
        intent: { kind: 'explore-set', controlId, value },
      });
    history.apply(run, { kind: 'studio-play' });
    through(run, 6_000);
    setRoute(primary.id, false);
    const reserveOpen = through(run, 12_000);
    setRoute(reserve.id, false);
    const outage = through(run, 18_000);
    expect(outage.model.metrics.failed).toBeGreaterThan(reserveOpen.model.metrics.failed);
    setRoute(reserve.id, true);
    const recovered = through(run, 24_000);
    expect(recovered.model.metrics.completed).toBeGreaterThan(outage.model.metrics.completed);
    history.apply(run, { kind: 'studio-pause' });
    const paused = run.replayProjection();
    const replay = history.prepare(run);
    let verified = false;
    for (let slice = 0; slice < 100 && !verified; slice++) verified = replay.advance();
    expect(verified).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(paused);
    expect(replay.verification).toEqual({
      version: 1,
      tick: 24_000,
      commandCount: 5,
      inputCount: 3,
    });
    return paused;
  };

  expect(reproduce(playerCapture)).toEqual(reproduce(capture));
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
