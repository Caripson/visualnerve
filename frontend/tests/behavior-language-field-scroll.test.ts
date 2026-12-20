import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  isStudioFieldValue,
  runBehavior,
} from '../src/behaviors/language';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';

const spriteId = '006ab259-4ce3-4a0a-bf03-7c7c89384503';
const other = '1c974563-95d8-468c-8922-6afc9df57df4';
const step = {
  kind: 'spriteStep',
  spriteId,
  spanId: 'span',
  sceneId: 'intro',
  frame: 2,
  tick: 40,
  arrivalOrdinal: 1,
} as const;
const value = { spriteId, text: 'Notes', start: 1, end: 3 };
const fields = {
  focus: spriteId,
  values: [
    { ...value, scrollTop: 16, scrollRevision: 2, scrollMeasured: true },
    { ...value, spriteId: other },
  ],
};
const handler = (body: string) => `on spriteStep\n  ${body}\nend`;
function compile(
  source: string,
  definitions: { id: string; version: number; source: string }[] = [],
) {
  const result = compileStudioBehavior(source, 4, undefined, definitions);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}

it('reads each placement at entry, even after writes, and records only accessed fields', () => {
  const program = compile(`parameter sprite as text
property position as number = 0
on spriteStep
  scrollByLine event.spriteId, -2
  scrollByPage sprite, 1
  set scrollTop of fieldFocus() to scrollTop(event.spriteId) + 24
  set position to scrollTop(fieldFocus()) + scrollTop(sprite)
end`);
  expect(program).toMatchObject({
    usesFieldScroll: true,
    usesFields: true,
    fieldReaderEvents: ['spriteStep'],
  });
  const onReadField = vi.fn();
  const onReadFieldFocus = vi.fn();
  expect(
    runBehavior(program, { sprite: other }, step, { fields, onReadField, onReadFieldFocus }),
  ).toEqual({
    ok: true,
    state: { position: 16 },
    actions: [
      { kind: 'scrollByLine', spriteId, amount: -2, line: 4, column: 3 },
      { kind: 'scrollByPage', spriteId: other, amount: 1, line: 5, column: 3 },
      { kind: 'setScrollTop', spriteId, amount: 40, line: 6, column: 3 },
    ],
  });
  expect(onReadField.mock.calls).toEqual([[spriteId], [other]]);
  expect(onReadFieldFocus).toHaveBeenCalledTimes(1);
});

it.each([
  ['scrollByLine sprite, -8000000', 'scrollByLine', -8000000],
  ['scrollByPage sprite, 8000000', 'scrollByPage', 8000000],
  ['set scrollTop of sprite to -1', 'setScrollTop', -1],
] as const)('records the field for a command without a reader, %s', (body, kind, amount) => {
  const program = compile(handler(body));
  expect(program).toMatchObject({ usesFieldScroll: true, fieldReaderEvents: ['spriteStep'] });
  const onReadField = vi.fn();
  expect(runBehavior(program, {}, step, { fields, onReadField })).toMatchObject({
    ok: true,
    actions: [{ kind, spriteId, amount }],
  });
  expect(onReadField.mock.calls).toEqual([[spriteId]]);
});

it('checks field snapshots without requiring scroll data from older runs', () => {
  expect(isStudioFieldValue(value)).toBe(true);
  expect(
    isStudioFieldValue({
      ...value,
      scrollTop: 8000000,
      scrollRevision: Number.MAX_SAFE_INTEGER,
      scrollMeasured: false,
    }),
  ).toBe(true);
  for (const bad of [
    { scrollTop: -1 },
    { scrollTop: 8000001 },
    { scrollTop: 0.1 },
    { scrollTop: '1' },
    { scrollRevision: -1 },
    { scrollRevision: Number.MAX_SAFE_INTEGER + 1 },
    { scrollRevision: 1.5 },
    { scrollMeasured: 0 },
    { scrollMeasured: undefined },
  ])
    expect(isStudioFieldValue({ ...value, ...bad })).toBe(false);
});

it('validates required fields and amounts before returning any effects', () => {
  const program = compile(`parameter amount as number
on spriteStep
  set fieldFocus to "score"
  scrollByLine sprite, amount
end`);
  for (const amount of [-8000001, 8000001]) {
    const result = runBehavior(program, { amount }, step, { fields });
    expect(result).toMatchObject({ ok: false, error: { code: 'limit', line: 4 } });
    expect(result).not.toHaveProperty('actions');
  }
  for (const body of ['scrollByLine sprite, 1', 'local y as number = scrollTop(event.spriteId)']) {
    const result = runBehavior(compile(handler(body)), {}, step, {
      fields: { focus: 'score', values: [] },
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'binding', line: 2 } });
  }
});

it('rejects invalid types, IDs and literal bounds and keeps the commands in Studio', () => {
  for (const body of [
    'scrollByLine 1, 1',
    'scrollByPage event.spriteId, "1"',
    'set scrollTop of sprite to true',
    'scrollByLine sprite, 1.25',
    'scrollByPage sprite, -8000001',
    'set scrollTop of sprite to 8000001',
    'scrollByLine "score", 1',
    'local y as number = scrollTop()',
    'local y as number = scrollTop(false)',
    'local y as number = scrollTop("disabled")',
    'local y as text = scrollTop(event.spriteId)',
  ])
    expect(compileStudioBehavior(handler(body)).ok, body).toBe(false);
  expect(compileStudioBehavior('on startMovie\n  scrollByPage sprite, 1\nend')).toMatchObject({
    ok: false,
    error: { code: 'context' },
  });
  for (const body of [
    `scrollByLine "${spriteId}", 1`,
    `scrollByPage "${spriteId}", 1`,
    `set scrollTop of "${spriteId}" to 0`,
    `local y as number = scrollTop("${spriteId}")`,
  ])
    expect(compileBehavior(`on run\n  ${body}\nend`, 3).ok).toBe(false);
});

it('propagates scroll reads through imported functions, instances and timer methods', () => {
  const definitions = [
    {
      id: 'lookup',
      version: 4,
      source: `module
function offset() as number
  return scrollTop("${spriteId}")
end function`,
    },
    {
      id: 'child',
      version: 4,
      source: `parent
use "lookup" as Lookup
function check() as number
  return Lookup.offset()
end function`,
    },
  ];
  const program = compile(
    `instance box = new "child"
use "lookup" as Lookup
function current() as number
  return Lookup.offset()
end function
on spriteEntered
  set itemDelimiter to "|"
end
on spriteStep
  local n as number = current()
end
on spriteExited
  call "check", box
end`,
    definitions,
  );
  expect(program).toMatchObject({
    usesFieldScroll: true,
    fieldReaderEvents: ['spriteStep', 'spriteExited'],
  });
  const onReadField = vi.fn();
  for (const event of [step, { ...step, kind: 'spriteExited' }] as const)
    expect(runBehavior(program, {}, event, { fields, onReadField }).ok).toBe(true);
  expect(onReadField.mock.calls).toEqual([[spriteId], [spriteId]]);
  const timed = compile(
    `instance box = new "child"
on startMovie
  start timer "tick" after 1 ms to instance box handler "check"
end`,
    definitions,
  );
  expect(timed.usesFieldScroll).toBe(true);
  expect(timed.imports?.[0].program.functions?.[0]).toMatchObject({
    usesFieldScroll: true,
    usesFields: true,
  });
  const unused = compile(
    `use "lookup" as Lookup
function unused() as number
  return Lookup.offset()
end function
on spriteStep
  set itemDelimiter to "|"
end`,
    definitions,
  );
  expect(unused.usesFieldScroll).toBeUndefined();
});

it('respects local declarations that shadow the new reader', () => {
  const program = compile(`property scrollTop as number = 0
function scrollTop(n as number) as number
  return n
end function
on spriteStep
  set scrollTop to scrollTop(4)
end`);
  expect(program.usesFieldScroll).toBeUndefined();
  expect(program.usesFields).toBeUndefined();
  expect(runBehavior(program, {}, step)).toEqual({
    ok: true,
    state: { scrollTop: 4 },
    actions: [],
  });
});

it('offers scoped targets and typed scroll expressions', () => {
  function options(body: string) {
    const source = 'on spriteStep\n  ' + body;
    return behaviorCompletions(source, 4, source.length, 'sprite').map(({ label }) => label);
  }
  expect(options('')).toEqual(
    expect.arrayContaining(['scrollByLine', 'scrollByPage', 'set scrollTop of']),
  );
  expect(options('scrollByLine ')).toEqual(
    expect.arrayContaining(['sprite', 'event.spriteId', 'fieldFocus()']),
  );
  expect(options('scrollByPage event.spriteId, ')).toEqual(
    expect.arrayContaining(['-1', '1', 'scrollTop()']),
  );
  expect(options('set scrollTop of sprite to ')).toContain('scrollTop()');
  expect(options('local y as number = ')).toContain('scrollTop()');
  expect(highlightBehaviorSource(handler('scrollByLine sprite, 1'), 4)[1]).toContainEqual({
    kind: 'keyword',
    text: 'scrollByLine',
  });
});
