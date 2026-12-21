import { expect, it, vi } from 'vitest';
import type { StudioSimulationView } from '../src/simulation/service';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { compileStudioBehaviorPlan } from '../src/studio/behavior-runtime';
import { getStudioProject } from '../src/studio/document';
import { createMessageConsole, MESSAGE_COMMAND_LIMIT } from '../src/studio/message-console';
import { captureStudioStageChart } from '../src/studio/stage-projection';
import { lapTrace } from './fixtures/studio/lap-trace';

function session() {
  const console = createMessageConsole();
  return {
    ...console,
    lines(command: string, run?: StudioSimulationView) {
      const result = console.execute(command, run);
      if (!result.ok) throw Error(JSON.stringify(result.error));
      return result.output.map((row) => row.text);
    },
  };
}

it('keeps only successful console variables, preferences and random draws between submissions', () => {
  const c = session();
  expect(c.lines('2 + 3')).toEqual(['5']);
  expect(c.lines('varv = 0\nrepeat 3\n  varv = varv + 1\nend repeat\nput varv')).toEqual(['3']);
  expect(
    c.lines('the floatPrecision = 1\nthe randomSeed = 42\nset the itemDelimiter to "|"'),
  ).toEqual([]);
  expect(c.lines('km = varv * (float(7) / 2)\nput km')).toEqual(['10.5']);
  expect(c.lines('showGlobals')).toEqual(['varv = 3', 'km = 10.5']);
  expect(c.lines('the itemDelimiter')).toEqual(['|']);
  expect(c.lines('random(6)')).toEqual(['4']);
  const before = c.lines('the randomSeed');
  expect(c.execute('varv = 0\nthe floatPrecision = 0\nput random(6)\nput 1 / 0')).toMatchObject({
    ok: false,
    error: { code: 'type', line: 4, column: 9 },
  });
  expect(c.lines('the randomSeed')).toEqual(before);
  expect(c.lines('random(6)')).toEqual(['3']);
  expect(c.lines('varv')).toEqual(['3']);
  expect(c.lines('float(7) / 2')).toEqual(['3.5']);
  expect(c.execute('varv = 1\n' + ' '.repeat(MESSAGE_COMMAND_LIMIT))).toMatchObject({
    ok: false,
    error: { code: 'limit' },
  });
  expect(c.lines('varv')).toEqual(['3']);
  expect(session().lines('showGlobals')).toEqual([]);
  c.reset();
  expect(c.lines('showGlobals')).toEqual([]);
  expect(c.lines('the itemDelimiter')).toEqual([',']);
});

it('isolates trace settings, timer and proposed effects, and never saves a suspended command', () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
  try {
    const c = session();
    c.lines('the trace = TRUE');
    expect(c.lines('put 3')).toEqual(['put 3', '3']);
    expect(c.lines('the trace = FALSE')).toEqual(['the trace = FALSE']);
    now.mockReturnValue(2500);
    expect(c.lines('the timer')).toEqual(['90']);
    c.lines('startTimer');
    now.mockReturnValue(3500);
    expect(c.lines('the timer')).toEqual(['60']);
    expect(c.execute('draw ellipse "Prov" at 20, 40 size 80, 80 color "#ee3322"')).toMatchObject({
      ok: true,
      effects: ['drawEllipse · Line 1:1'],
    });
    expect(
      c.execute('tmp = 1\nplay marker "00000000-0000-4000-8000-000000000022"\nput tmp'),
    ).toMatchObject({
      ok: false,
      error: { line: 2 },
    });
    expect(c.lines('showGlobals')).toEqual([]);
  } finally {
    now.mockRestore();
  }
});

it('samples live globals, field text, visit and paused time without changing the relay or replay', () => {
  const {
    envelope: { graph },
    definitions,
  } = lapTrace();
  const project = getStudioProject(graph)!;
  const { globals } = compileStudioBehaviorPlan(project, definitions);
  const c = session();
  const model = createEmptySimulationModel();
  const options = { seed: 42, durationSeconds: 60, runId: 'test' };
  const clock = { epochMs: Date.UTC(2026, 1, 1, 10, 35), locale: 'sv-SE', timeZone: 'UTC' };
  const worker = new StudioWorkerRun(
    { project, model, options, behaviorSources: definitions },
    undefined,
    clock,
  );
  const view = (): StudioSimulationView => ({
    id: 'run',
    diagramId: graph.diagram.id,
    diagramVersion: graph.diagram.version,
    snapshotId: 1,
    opening: { seed: options.seed, durationSeconds: options.durationSeconds },
    stageChart: captureStudioStageChart(graph, project),
    resetRevision: 1,
    project,
    options,
    model,
    state: worker.state(),
    globalDeclarations: globals,
    openingClock: clock,
  });
  const button = project.sprites.find(({ name }) => name === 'Stafettpinne – växla')!.id;
  try {
    expect(c.lines('varv = 95')).toEqual([]);
    worker.play();
    worker.advance(0);
    expect(c.lines('varv', view())).toEqual(['0']);
    const tick = worker.input({ kind: 'sprite-activate', spriteId: button, input: 'keyboard' });
    worker.advance(tick + 300);
    worker.pause();
    const snapshot = view();
    const original = structuredClone(snapshot);
    const replay = structuredClone(worker.replayProjection());
    expect(c.lines('showGlobals', snapshot)).toEqual(['varv = 1']);
    expect(c.lines('put the frame\nput event.arrivalOrdinal\nput the time', snapshot)).toEqual([
      '0',
      '2',
      '10:35',
    ]);
    expect(c.lines('fieldText("' + button + '")', snapshot)).toEqual(['Växla till Sam']);
    expect(c.execute('varv = 200', snapshot)).toMatchObject({
      ok: false,
      error: { code: 'context' },
    });
    expect(c.lines('rest = (3 - varv) * 3.5\nput rest', snapshot)).toEqual(['7.0']);
    expect(c.lines('the floatPrecision = 0\nput rest', snapshot)).toEqual(['7']);
    expect(c.lines('showGlobals', snapshot)).toEqual(['varv = 1', 'rest = 7']);
    expect(c.lines('varv')).toEqual(['95']);
    expect(c.lines('clearGlobals\nshowGlobals', snapshot)).toEqual(['varv = 1']);
    expect(c.lines('showGlobals')).toEqual([]);
    expect(snapshot).toEqual(original);
    expect(worker.replayProjection()).toEqual(replay);
  } finally {
    worker.dispose();
  }
});
