import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  isStudioFieldValue,
  runBehavior,
} from '../src/behaviors/language';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';

const spriteId = '006ab259-4ce3-4a0a-bf03-7c7c89384503';
const step = {
  kind: 'spriteStep',
  spriteId,
  spanId: 'span',
  sceneId: 'intro',
  frame: 2,
  tick: 40,
  arrivalOrdinal: 1,
} as const;
const value = { spriteId, text: 'Notes', start: 0, end: 0 };
const fields = { focus: spriteId, values: [value] };
const layout = { lineTops: [0, 14, 39], height: 30, maxTop: 27, lastLineHeight: 18 };
const handler = (expression: string) => `property result as number = 0
on spriteStep
  set result to ${expression}
end`;
function compile(
  source: string,
  definitions: { id: string; version: number; source: string }[] = [],
) {
  const result = compileStudioBehavior(source, 4, undefined, definitions);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}

it.each([
  ['lineCount(event.spriteId)', 3, 0],
  ['pageHeight(event.spriteId)', 30, 0],
  ['lineHeight(event.spriteId, 2)', 25, 0],
  ['lineHeight(event.spriteId, 3)', 18, 0],
  ['linePosToLocV(event.spriteId, 3)', 39, -1],
  ['locVToLinePos(event.spriteId, 38)', 2, 0],
  ['locVToLinePos(event.spriteId, 39)', 3, 0],
  ['locVToLinePos(event.spriteId, 57)', 0, 0],
  ['locVToLinePos(event.spriteId, -8000000)', 0, 0],
  ['linePosToLocV(event.spriteId, 0)', -1, -1],
  ['lineHeight(event.spriteId, 8000000)', 0, 0],
] as const)(
  'reads %s from a captured placement with a stable fallback',
  (expression, measured, missing) => {
    const program = compile(handler(expression));
    expect(program).toMatchObject({
      usesFields: true,
      usesFieldScroll: true,
      fieldReaderEvents: ['spriteStep'],
    });
    const snapshot = { ...fields, values: [{ ...value, scrollTop: 16, layout }] };
    expect(runBehavior(program, {}, step, { fields: snapshot })).toMatchObject({
      ok: true,
      state: { result: measured },
    });
    expect(runBehavior(program, {}, step, { fields })).toMatchObject({
      ok: true,
      state: { result: missing },
    });
    expect(runBehavior(program, {}, step)).toMatchObject({ ok: false, error: { code: 'binding' } });
  },
);

it('samples live layout once per accessed placement, before any text updates take effect', () => {
  const program = compile(`property position as number = 0
on spriteStep
  set fieldText of sprite to "A"
  set position to linePosToLocV(fieldFocus(), lineCount(event.spriteId)) + lineHeight(event.spriteId, 3)
end`);
  const onReadField = vi.fn();
  const fieldLayout = vi.fn(() => layout);
  const snapshot = {
    ...fields,
    values: [{ ...value, layout: { lineTops: [0], height: 20, maxTop: 0 } }],
  };
  expect(
    runBehavior(program, {}, step, { fields: snapshot, fieldLayout, onReadField }),
  ).toMatchObject({
    ok: true,
    state: { position: 57 },
    actions: [{ kind: 'setFieldText', spriteId, text: 'A' }],
  });
  expect(onReadField.mock.calls).toEqual([[spriteId]]);
  expect(fieldLayout.mock.calls).toEqual([[spriteId]]);
  expect(
    runBehavior(compile(handler('fieldEnd(event.spriteId)')), {}, step, { fields, fieldLayout }).ok,
  ).toBe(true);
  expect(fieldLayout).toHaveBeenCalledTimes(1);
});

it('preserves older measurements and rejects inconsistent field snapshots', () => {
  const program = compile(handler('lineHeight(event.spriteId, lineCount(event.spriteId))'));
  for (const [height, maxTop, result] of [
    [30, 27, 18],
    [64, 0, 0],
  ]) {
    const sample = { ...value, layout: { lineTops: [0, 14, 39], height, maxTop } };
    expect(isStudioFieldValue(sample)).toBe(true);
    expect(
      runBehavior(program, {}, step, {
        fields: { ...fields, values: [sample] },
        fieldLayout: () => undefined,
      }),
    ).toMatchObject({ ok: true, state: { result } });
  }
  for (const invalid of [
    { layout: undefined },
    { layout: { ...layout, lineTops: [1, 10] } },
    { layout: { ...layout, lineTops: [0, 14, 14] } },
    { scrollTop: 28 },
    { scrollMeasured: false },
    { text: 'A' },
  ])
    expect(isStudioFieldValue({ ...value, layout, ...invalid })).toBe(false);
});

it('validates argument types, constant bounds and calculated positions even without a measurement', () => {
  for (const expression of [
    'lineCount(2)',
    'lineCount("score")',
    'lineHeight(event.spriteId)',
    'lineHeight(event.spriteId, 2.5)',
    'lineHeight(event.spriteId, 8000001)',
    'pageHeight(event.spriteId, 2)',
    'linePosToLocV(event.spriteId, "1")',
    'locVToLinePos(event.spriteId, -8000001)',
  ])
    expect(compileStudioBehavior(handler(expression)).ok, expression).toBe(false);
  for (const version of [1, 2, 3])
    expect(
      compileBehavior(`on run\n local n as number = lineCount("${spriteId}")\nend`, version).ok,
    ).toBe(false);
  const program = compile(handler('lineHeight(event.spriteId, 8000000 + event.frame)'));
  expect(runBehavior(program, {}, step, { fields })).toMatchObject({
    ok: false,
    error: { code: 'limit', line: 3 },
  });
});

it('propagates layout through imports and inherited callbacks without claiming shadowed functions', () => {
  const definitions = [
    {
      id: 'lookup',
      version: 4,
      source: `module
function first() as number
  return lineHeight("${spriteId}", 1)
end function`,
    },
    {
      id: 'base',
      version: 4,
      source: `parent
use "lookup" as Lookup
function tick() as number
  return Lookup.first()
end function`,
    },
    { id: 'child', version: 4, source: 'parent extends "base"' },
  ];
  const program = compile(
    `instance box = new "child"
on startMovie
  start timer "tick" every 10 ms to instance box handler "tick"
end`,
    definitions,
  );
  expect(program.usesFieldScroll).toBe(true);
  const shadowed = compile(`function lineHeight(n as number) as number
  return n
end function
${handler('lineHeight(4)')}`);
  expect(shadowed.usesFieldScroll).toBeUndefined();
  expect(runBehavior(shadowed, {}, step)).toMatchObject({ ok: true, state: { result: 4 } });
});

it('offers one-based line numbers and zero-based pixel offsets with a field target', () => {
  function options(expression: string) {
    const source = 'on spriteStep\n  local n as number = ' + expression;
    return behaviorCompletions(source, 4, source.length, 'sprite').map(({ label }) => label);
  }
  const names = ['lineCount', 'lineHeight', 'pageHeight', 'linePosToLocV', 'locVToLinePos'];
  expect(options('')).toEqual(expect.arrayContaining(names.map((name) => name + '()')));
  for (const name of names) {
    expect(options(name + '(')).toEqual(expect.arrayContaining(['event.spriteId', 'fieldFocus()']));
    expect(highlightBehaviorSource(handler(name + '(event.spriteId)'), 4)[2]).toContainEqual({
      kind: 'function',
      text: name,
    });
  }
  for (const name of ['lineHeight', 'linePosToLocV']) {
    expect(options(name + '(event.spriteId, ')).toContain('1');
    expect(options(name + '(event.spriteId, ')).not.toContain('0');
  }
  expect(options('locVToLinePos(event.spriteId, ')).toContain('0');
});
