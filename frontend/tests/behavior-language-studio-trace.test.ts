import { expect, it } from 'vitest';
import type { StudioScriptSource } from '../src/behaviors/studio-scripts';
import { compileStudioBehavior, runBehavior, compileBehavior } from '../src/behaviors/language';
import {
  STUDIO_DEFAULT_TRACE_SETTINGS,
  isStudioTraceSettings,
} from '../src/behaviors/language-contract';

const event = {
  kind: 'movieStarted',
  sceneId: 'first',
  frame: 0,
  tick: 0,
  arrivalOrdinal: 1,
} as const;
function compile(source: string, defs: StudioScriptSource[] = []) {
  const built = compileStudioBehavior(source, 4, 'movie', defs);
  if (!built.ok) throw Error(JSON.stringify(built.error));
  return built.program;
}

it('prints only executed statements and samples the original settings once', () => {
  const samples: unknown[] = [];
  const program = compile(`on startMovie
  the traceLogFile = "Run.txt"
  set the trace to TRUE
  # The debugger does not execute this comment.
  if the trace then
    put 7
  else
    put 8
  end if
  the trace = FALSE
  put the traceLogFile
  the traceLogFile = EMPTY
  put the trace
end`);
  const result = runBehavior(program, {}, event, {
    onReadTraceSettings: (settings) => samples.push(settings),
  });
  expect(samples).toEqual([STUDIO_DEFAULT_TRACE_SETTINGS]);
  expect(result).toEqual({
    ok: true,
    actions: [],
    nextTraceSettings: STUDIO_DEFAULT_TRACE_SETTINGS,
    output: [
      { category: 'statement', logFile: 'Run.txt', line: 5, column: 3, text: 'if the trace then' },
      { category: 'statement', logFile: 'Run.txt', line: 6, column: 5, text: 'put 7' },
      { logFile: 'Run.txt', line: 6, column: 5, text: '7' },
      { category: 'statement', logFile: 'Run.txt', line: 10, column: 3, text: 'the trace = FALSE' },
      { logFile: 'Run.txt', line: 11, column: 3, text: 'Run.txt' },
      { line: 13, column: 3, text: 'false' },
    ],
  });
});

it('identifies nested helper and imported source locations and restores the caller', () => {
  const def = {
    id: 'math',
    version: 4,
    source: `module
function inc(n as number) as number
  put n
  return n + 1
end function
function twice(n as number) as number
  return inc(inc(n))
end function`,
  };
  const program = compile(
    `use "math" as helper
on startMovie
  put helper.twice(7)
  put 10
end`,
    [def],
  );
  const result = runBehavior(program, {}, event, {
    traceSettings: { trace: true, traceLoad: 0, traceLogFile: 'calc' },
  });
  if (!result.ok) throw Error(result.error.message);
  expect(
    result.output?.map((x) => [x.functionName ?? '', x.sourceId ?? '', x.line, x.text]),
  ).toEqual([
    ['', '', 3, 'put helper.twice(7)'],
    ['twice', 'math', 7, 'return inc(inc(n))'],
    ...['7', '8'].flatMap((n) => [
      ['inc', 'math', 3, 'put n'],
      ['inc', 'math', 3, n],
      ['inc', 'math', 4, 'return n + 1'],
    ]),
    ['', '', 3, '9'],
    ['', '', 4, 'put 10'],
    ['', '', 4, '10'],
  ]);
  expect(result.output?.every((row) => row.logFile === 'calc')).toBe(true);
});

it('stages helper writes and leaves formulas read-only', () => {
  const program = compile(`function choose(n as number) as number
  set the traceLoad to n
  set the traceLogFile to "steps"
  the trace = TRUE
  return n
end function
on startMovie
  put choose(2)
  put value("the traceLoad")
  put value("the trace = FALSE")
  put the trace
end`);
  const result = runBehavior(program, {}, event);
  if (!result.ok) throw Error(result.error.message);
  expect(result.nextTraceSettings).toEqual({ trace: true, traceLoad: 2, traceLogFile: 'steps' });
  expect(result.output?.filter((row) => !row.category).map((row) => row.text)).toEqual([
    '2',
    '2',
    'VOID',
    'true',
  ]);
  expect(result.output?.[0]).toMatchObject({
    text: 'return n',
    functionName: 'choose',
    category: 'statement',
    logFile: 'steps',
  });
});

it('bounds statement output separately and evaluates the rest of the script after clipping', () => {
  const program = compile(`on startMovie
  the trace = TRUE
  repeat 32
    put 123
  end repeat
  the trace = FALSE
  the traceLoad = 1
end`);
  const result = runBehavior(program, {}, event);
  if (!result.ok) throw Error(result.error.message);
  expect(result.outputTruncated).toBe(true);
  expect(result.output?.filter((x) => x.category)).toHaveLength(32);
  expect(result.output?.filter((x) => !x.category)).toHaveLength(32);
  expect(result.nextTraceSettings).toEqual({ trace: false, traceLoad: 1, traceLogFile: '' });
});

it('rolls back put values, trace lines, settings and effects on an invalid assignment', () => {
  const traceSettings = { ...STUDIO_DEFAULT_TRACE_SETTINGS, trace: true };
  const program = compile(`on startMovie
  the traceLogFile = "pending"
  put 42
  signal score "pending"
  the traceLoad = 2 + 1
end`);
  expect(runBehavior(program, {}, event, { traceSettings })).toEqual({
    ok: false,
    error: { code: 'type', line: 5, column: 19, message: 'Use 0, 1 or 2 for the traceLoad.' },
  });
  expect(traceSettings).toEqual({ trace: true, traceLoad: 0, traceLogFile: '' });
});

it('rejects malformed, inherited and accessor-backed samples without evaluating them', () => {
  const settings = STUDIO_DEFAULT_TRACE_SETTINGS;
  const program = compile('on startMovie\n  put the trace\nend');
  let calls = 0;
  for (const sample of [
    { ...settings, trace: 1 },
    { ...settings, traceLoad: 1.5 },
    { ...settings, traceLoad: -1 },
    { ...settings, traceLogFile: 'a\nb' },
    { ...settings, traceLogFile: 'x'.repeat(129) },
    { ...settings, extra: true },
    Object.create(settings),
    {
      ...settings,
      get trace() {
        calls++;
        return true;
      },
    },
  ]) {
    expect(isStudioTraceSettings(sample)).toBe(false);
    expect(runBehavior(program, {}, event, { traceSettings: sample })).toMatchObject({
      ok: false,
      error: { code: 'type' },
    });
  }
  expect(calls).toBe(0);
});

it('requires valid Studio property assignments and keeps older language versions unchanged', () => {
  for (const bad of [
    'the traceLoad = 3',
    'the trace = 1',
    'the traceLogFile = 0',
    'set the traceLoad to "1"',
    'the traceLogFile = "' + 'x'.repeat(129) + '"',
  ])
    expect(compileStudioBehavior('on startMovie\n' + bad + '\nend')).toMatchObject({
      ok: false,
      error: { line: 2, code: 'type' },
    });
  for (const version of [1, 2, 3])
    expect(compileBehavior('on connectionAdded\nthe trace = TRUE\nend', version).ok).toBe(false);
});
