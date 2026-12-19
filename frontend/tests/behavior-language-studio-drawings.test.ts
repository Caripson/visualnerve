import { expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import { studioBehaviorLanguageContract } from '../src/behaviors/language-contract';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';
import { isWorkflowAction } from '../src/behaviors/workflow-host';

const start = {
  kind: 'movieStarted',
  frame: 0,
  tick: 0,
  arrivalOrdinal: 1,
  sceneId: 'intro',
} as const;
const body = (command: string) => `On startmovie\n  ${command}\nEnd startMovie`;
function movie(source: string) {
  const result = compileStudioBehavior(source, 4, 'movie');
  if (!result.ok) throw Error(JSON.stringify(result.error));
  return result.program;
}

it('treats the Director startMovie spellings as exactly one movieStarted event', () => {
  for (const [head, end] of [
    ['on startMovie', 'end'],
    ['On startmovie', 'End'],
    ['ON STARTMOVIE', 'END startmovie'],
    ['on movieStarted', 'end startMovie'],
  ]) {
    const source = `${head} # launch\n  signal score "ready"\n${end}`;
    const program = movie(source);
    expect(program.handlers).toMatchObject([{ kind: 'movieStarted' }]);
    expect(runBehavior(program, {}, start)).toMatchObject({
      ok: true,
      actions: [{ kind: 'signalScore', signal: 'ready' }],
    });
    expect(compileStudioBehavior(source, 4, 'sprite').ok).toBe(false);
    expect(compileBehavior(source, 3).ok).toBe(false);
  }
  for (const source of [
    'on movieStarted\nend\nOn startMovie\nend',
    'On startMovie\nEnd frameEntered',
    'on frameEntered\nend startMovie',
    'On startMovie\nif true then\nEnd startMovie\nend',
    'module\nOn startMovie\nend',
  ])
    expect(compileStudioBehavior(source).ok, source).toBe(false);
});

it('evaluates typed Stage drawings in source order without generating graph edits', () => {
  const program = movie(`parameter ink as text
parameter width as number
On StartMovie
  local x as number = event.frame + 5
  draw rectangle "panel" at x, -10 size width * 2, 20 color ink
  draw ellipse concat("p", "ip") at x + 3, 5 size 10, 10 color "#fF8800"
  draw line "guide" from -1000000, x to 1000000, x + width width 128 color ink
  erase drawing concat("gu", "ide")
End startmovie`);
  const result = runBehavior(program, { ink: '#ABCDEF', width: 50000 }, start);
  if (!result.ok) throw Error(result.error.message);
  expect(result.actions).toEqual([
    {
      kind: 'drawRectangle',
      name: 'panel',
      x: 5,
      y: -10,
      width: 100000,
      height: 20,
      color: '#abcdef',
      line: 5,
      column: 3,
    },
    {
      kind: 'drawEllipse',
      name: 'pip',
      x: 8,
      y: 5,
      width: 10,
      height: 10,
      color: '#ff8800',
      line: 6,
      column: 3,
    },
    {
      kind: 'drawLine',
      name: 'guide',
      x: -1000000,
      y: 5,
      x2: 1000000,
      y2: 50005,
      width: 128,
      color: '#abcdef',
      line: 7,
      column: 3,
    },
    { kind: 'eraseDrawing', name: 'guide', line: 8, column: 3 },
  ]);
  expect(result.actions.filter(isWorkflowAction)).toEqual([]);
});

it('admits Stage drawing in every Studio event and keeps v3 workflow syntax separate', () => {
  const commands = `draw rectangle "panel" at 0, 0 size 1, 1 color "#abcDEF"
  draw ellipse "pip" at 5, 6 size 12, 12 color "#123456"
  draw line "guide" from 0, 0 to 8, 8 width 1 color "#333333"
  erase drawing "guide"`;
  for (const event of Object.keys(studioBehaviorLanguageContract().events))
    expect(compileStudioBehavior(`on ${event}\n  ${commands}\nend`).ok, event).toBe(true);
  expect(compileBehavior(`on run\n  ${commands}\nend`, 3).ok).toBe(false);
  const workflow = 'draw rectangle from 1 1 to 4 5 color "#abcDEF" width 2';
  expect(compileStudioBehavior(body(workflow)).ok).toBe(false);
  expect(compileBehavior(`on run\n  ${workflow}\nend`, 3).ok).toBe(true);
});

it('validates literals with diagnostics at the invalid drawing argument', () => {
  const long = '😀'.repeat(40);
  expect(compileStudioBehavior(body(`erase drawing "${long}"`)).ok).toBe(true);
  for (const [command, invalid] of [
    ['erase drawing " "', '" "'],
    ['erase drawing "a\\nb"', '"a'],
    ['erase drawing "a\u0080b"', '"a'],
    [`erase drawing "${long}b"`, '"'],
    ['draw rectangle 10 at 0, 0 size 3, 4 color "#111111"', '10'],
    ['draw ellipse "A" at 1.5, 0 size 3, 4 color "#111111"', '1.5'],
    ['draw ellipse "A" at 0, 0 size 3, 100001 color "#111111"', '100001'],
    ['draw rectangle "A" at 0, 0 size -1, 10 color "#111111"', '-1'],
    ['draw line "A" from 0, 0 to 1, -1000001 width 1 color "#111111"', '-1000001'],
    ['draw line "A" from 0, 0 to 1, 2 width 129 color "#111111"', '129'],
    ['draw line "A" from 0, 0 to 1, 2 width 2 color "#fff"', '"#fff"'],
    ['draw polygon "A"', 'polygon'],
    ['draw ellipse "A" at 0 2 size 9, 8 color "#111111"', '2'],
  ])
    expect(compileStudioBehavior(body(command)), command).toMatchObject({
      ok: false,
      error: { line: 2, column: command.indexOf(invalid) + 3 },
    });
});

it('rejects invalid computed arguments before publishing any proposals', () => {
  const program = movie(`parameter n as number
parameter id as text
parameter ink as text
on startMovie
  signal score "ready"
  draw ellipse id at n, 0 size 12, n color ink
  draw line "x" from n, 0 to 1, 2 width n color ink
end`);
  const defaults = { n: 3, id: 'a', ink: '#223344' };
  for (const [bindings, line] of [
    [{ id: ' ' }, 6],
    [{ n: 1000001 }, 6],
    [{ n: 0 }, 6],
    [{ ink: 'red' }, 6],
    [{ n: 129 }, 7],
  ] as const) {
    const result = runBehavior(program, { ...defaults, ...bindings }, start);
    expect(result).toMatchObject({ ok: false, error: { line } });
    expect(result).not.toHaveProperty('actions');
  }
});

it('recognizes startMovie and drawing clauses without reserving user variables', () => {
  const complete = (source: string) =>
    behaviorCompletions(source, 4, source.length, 'movie').map(({ label }) => label);
  const header = 'parameter width as number\nparameter color as text\nOn startmovie\n  ';
  expect(complete('On sta')).toEqual(['startMovie']);
  expect(complete(header)).toEqual(
    expect.arrayContaining(['draw ellipse', 'draw rectangle', 'draw line', 'erase drawing']),
  );
  expect(complete(header + 'draw ellipse "dot" at 1, ')).toContain('width');
  expect(complete(header + 'draw ellipse "dot" at 1, ')).not.toContain('color');
  expect(complete(header + 'draw line "a" from 1, 2 to 3, 4 width width color ')).toContain(
    'color',
  );
  expect(complete(header + 'End ')).toEqual(['startMovie']);
  expect(complete(header + 'End startMovie\n')).not.toContain('draw line');
  const lines = highlightBehaviorSource(
    header + 'draw line "a" from 1, 2 to 3, 4 width width color color\nEnd StartMovie',
    4,
  );
  expect(lines[2]).toContainEqual({ kind: 'event', text: 'startmovie' });
  expect(
    lines[3].filter((token) => 'kind' in token && token.kind === 'keyword').map(({ text }) => text),
  ).toEqual(['draw', 'line', 'from', 'to', 'width', 'color']);
  expect(lines[4]).toContainEqual({ kind: 'event', text: 'StartMovie' });
});
