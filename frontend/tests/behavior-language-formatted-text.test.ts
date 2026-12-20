import { expect, it, vi } from 'vitest';
import {
  BEHAVIOR_LIMITS,
  compileBehavior,
  compileStudioBehavior,
  runBehavior,
} from '../src/behaviors/language';
import { studioTextRunLimit } from '../src/behaviors/text-runs';

const spriteId = 'note';
const step = {
  kind: 'spriteStep',
  spriteId,
  spanId: 'span',
  sceneId: 'intro',
  frame: 2,
  tick: 40,
  arrivalOrdinal: 1,
} as const;
const value = { spriteId, text: 'Å😀\nx', start: 1, end: 3 };
const handler = (body: string) => `on spriteStep\n  ${body}\nend`;
function compile(source: string) {
  const result = compileStudioBehavior(source, 4);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}

for (const { name, bold, plain, broken } of [
  { name: 'fieldHTML', bold: '<b>A</b><br>B', plain: 'A<br>B', broken: '<b>A' },
  {
    name: 'fieldRTF',
    bold: '{\\rtf1{\\b A}\\line B}',
    plain: '{\\rtf1 A\\line B}',
    broken: '{\\rtf1 A',
  },
]) {
  const command = `set ${name} of sprite to `;
  const read = `${name}(event.spriteId)`;
  it(`round-trips explicit appearance and internal links via ${name} from handler entry`, () => {
    const program = compile(`property markup as text = ""
function encode(target as text) as text
  return ${name}(target)
end function
on spriteStep
  set fieldText of sprite to "plain"
  set markup to encode(event.spriteId)
  ${command}markup
  set fieldSelection of sprite to 1, 3
  set selectedText of sprite to "!"
end`);
    expect(program.fieldReaderEvents).toEqual(['spriteStep']);
    const style = { color: '#41688a', fontSizePx: 15.6, fontStyle: 'italic' } as const;
    const run = {
      start: 1,
      end: 3,
      link: 'Start · “Å & 😀”',
      fontWeight: 'bold',
      fontStyle: 'normal',
    } as const;
    const fields = { focus: 'score', values: [{ ...value, style, runs: [run] }] };
    const original = structuredClone(fields);
    const base = { ...style, fontSizePx: 16 };
    const onReadField = vi.fn();
    expect(runBehavior(program, {}, step, { fields, onReadField })).toEqual({
      ok: true,
      state: { markup: expect.stringMatching(name === 'fieldHTML' ? /^<div / : /^\{\\rtf1/) },
      actions: [
        { kind: 'setFieldText', spriteId, text: 'plain', line: 6, column: 3 },
        {
          kind: 'setFieldText',
          spriteId,
          text: value.text,
          line: 8,
          column: 3,
          runs: [
            { start: 0, end: 1, ...base },
            { ...base, ...run },
            { start: 3, end: 5, ...base },
          ],
        },
        { kind: 'setFieldSelection', spriteId, start: 1, end: 3, line: 9, column: 3 },
        { kind: 'setSelectedText', spriteId, text: '!', line: 10, column: 3 },
      ],
    });
    expect(onReadField.mock.calls).toEqual([[spriteId]]);
    expect(fields).toEqual(original);
  });

  it(`decodes ${name} writes without a field snapshot or redundant formatting metadata`, () => {
    const program = compile(
      handler(command + JSON.stringify(bold) + '\n  ' + command + JSON.stringify(plain)),
    );
    expect(program.usesFields).toBeUndefined();
    expect(runBehavior(program, {}, step)).toEqual({
      ok: true,
      actions: [
        {
          kind: 'setFieldText',
          spriteId,
          text: 'A\nB',
          runs: [{ start: 0, end: 1, fontWeight: 'bold' }],
          line: 2,
          column: 3,
        },
        { kind: 'setFieldText', spriteId, text: 'A\nB', line: 3, column: 3 },
      ],
    });
  });

  it(`checks ${name} types and rejects invalid literals or computed markup atomically`, () => {
    expect(compileStudioBehavior(handler(command + JSON.stringify(broken)))).toMatchObject({
      ok: false,
      error: { code: 'type', line: 2, column: 3 + command.length },
    });
    for (const body of [
      command + '7',
      command + name + '(3)',
      command + name + '()',
      command + name + '("disabled")',
    ])
      expect(compileStudioBehavior(handler(body)).ok, body).toBe(false);
    for (const version of [1, 2, 3])
      expect(
        compileBehavior(`on run\n  local sample as text = ${name}("note")\nend`, version).ok,
      ).toBe(false);
    const write = compile(`parameter markup as text
on spriteStep
  set fieldText of sprite to "temporary"
  ${command}markup
end`);
    const result = runBehavior(write, { markup: broken }, step);
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'type', line: 4, column: 3 + command.length },
    });
    expect(result).not.toHaveProperty('actions');
    expect(
      runBehavior(write, { markup: 'x'.repeat(BEHAVIOR_LIMITS.sourceLength + 1) }, step),
    ).toMatchObject({ ok: false, error: { code: 'limit' } });
  });

  it(`bounds ${name} output size, effective ranges, and calls`, () => {
    const program = compile(handler(command + read));
    expect(runBehavior(program, {}, step)).toMatchObject({
      ok: false,
      error: { code: 'binding', line: 2 },
    });
    const runs = Array.from({ length: studioTextRunLimit }, (_, i) => ({
      start: 2 * i,
      end: 2 * i + 1,
      link: 'entry',
    }));
    for (const field of [
      { ...value, text: 'x'.repeat(BEHAVIOR_LIMITS.sourceLength) },
      { ...value, text: 'xy'.repeat(studioTextRunLimit), style: { color: '#005599' }, runs },
    ]) {
      expect(
        runBehavior(program, {}, step, { fields: { focus: 'score', values: [field] } }),
      ).toMatchObject({
        ok: false,
        error: { code: 'limit', line: 2, column: 3 + command.length },
      });
    }
    const loop = compile(
      handler(`repeat 32
    local markup as text = ${read}
  end repeat
  ${command}${read}`),
    );
    expect(
      runBehavior(loop, {}, step, { fields: { focus: 'score', values: [value] } }),
    ).toMatchObject({
      ok: false,
      error: { code: 'limit', line: 5 },
    });
  });
}
