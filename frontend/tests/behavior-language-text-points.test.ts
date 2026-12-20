import { it, expect, vi } from 'vitest';
import {
  compileStudioBehavior,
  runBehavior,
  isStudioFieldValue,
  type StudioFieldValue,
} from '../src/behaviors/language';
import { isStudioFieldLayout } from '../src/behaviors/field-layout';
import { projectQuad } from '../src/studio/sprite-quad';

const layout = {
  lineTops: [0, 20, 40],
  height: 20,
  maxTop: 40,
  lastLineHeight: 20,
  box: [80, 30, 1, 1, 78, 28],
  glyphs: [
    0, 4, 5, 16, 22, 3, 4, 25, 12, 42, 4, 12, 25, 20, 42, 5, 20, 25, 28, 42, 6, 28, 25, 36, 42, 7,
    36, 25, 44, 42, 9, 4, 45, 12, 62,
  ],
};
const field: StudioFieldValue = {
  spriteId: 'a',
  text: '🌊\nA|B C\nD',
  runs: [{ start: 5, end: 8, link: 'Chapter 2' }],
  start: 0,
  end: 0,
  layout,
  scrollTop: 20,
  stageQuad: [130, 30, 130, 110, 100, 110, 100, 30],
};
const event = {
  kind: 'frameEntered',
  sceneId: 'intro',
  frame: 1,
  tick: 1,
  arrivalOrdinal: 1,
} as const;
function compile(source: string) {
  const built = compileStudioBehavior(source);
  if (!built.ok) throw Error(JSON.stringify(built.error));
  return built.program;
}
const sample = (reader: string, x: number, y: number, value = field) => {
  const type =
    reader === 'pointInHyperlink' ? 'boolean' : reader === 'pointToLink' ? 'text' : 'number';
  const program =
    compile(`property found as ${type} = ${type === 'boolean' ? 'false' : type === 'text' ? '""' : '0'}
on frameEntered
 set found to ${reader}("a", point(${x},${y}))
end`);
  const out = runBehavior(program, {}, event, {
    fields: { focus: 'score', values: [value] },
    itemDelimiter: '|',
  });
  if (!out.ok) throw Error(JSON.stringify(out.error));
  return out.state?.found;
};

it('reads rotated Stage hits, local positions, links and explicit paragraphs without a mouse sample', () => {
  for (const [name, value] of Object.entries({
    pointToChar: 6,
    pointToWord: 2,
    pointToLine: 2,
    pointToParagraph: 2,
    pointToItem: 2,
    pointInHyperlink: true,
    pointToLink: 'Chapter 2',
  })) {
    expect(sample(name, 118, 54)).toBe(value);
    expect(sample(name, 118, 96)).toBe(
      typeof value === 'number' ? -1 : typeof value === 'boolean' ? false : '',
    );
  }
  expect(sample('pointToChar', 118, 62)).toBe(-1);
  expect(sample('pointInHyperlink', 118, 62)).toBe(true);
  expect(sample('pointToItem', 118, 46)).toBe(-1);
  expect(sample('locToCharPos', 66, 12)).toBe(8);
  expect(sample('locToCharPos', 26, 12)).toBe(6);
  expect(sample('locToCharPos', 80, 12)).toBe(-1);
  expect(sample('locToCharPos', 8, 12, { ...field, scrollTop: 0 })).toBe(1);
  expect(sample('locToCharPos', 8, 12, { ...field, scrollTop: 40 })).toBe(10);
  expect(sample('pointToChar', 101, 38)).toBe(-1);
  const { stageQuad: _, ...localOnly } = field;
  expect(sample('pointToChar', 118, 54, localOnly)).toBe(-1);
  expect(sample('locToCharPos', 26, 12, localOnly)).toBe(6);
  expect(sample('pointToChar', 118, 54, { spriteId: 'a', text: 'hello', start: 0, end: 0 })).toBe(
    -1,
  );
});
it('inverts the current flipped and distorted sprite projection', () => {
  const quad = [
    { x: 190, y: 12 },
    { x: 30, y: 31 },
    { x: 16, y: 95 },
    { x: 179, y: 87 },
  ] as const;
  const { x, y } = projectQuad([...quad], { x: 24 / 80, y: 12 / 30 });
  expect(
    sample('pointToChar', Math.round(x), Math.round(y), {
      ...field,
      stageQuad: quad.flatMap((p) => [p.x, p.y]),
    }),
  ).toBe(6);
});
it('opts in from a local function, uses the current item delimiter and samples one placement once', () => {
  const program = compile(`property yes as boolean = false
function pick(id as text,p as point) as number
 return pointToItem(id,p)
end function
on frameEntered
 local p as point = point(118,54)
 local a as number = pick("a",p)
 set itemDelimiter to "|"
 set yes to a == 1 and pick("a",p) == 2 and pointInHyperlink("a",p)
end`);
  expect(program).toMatchObject({ usesTextPoints: true, usesFieldScroll: true, usesFields: true });
  expect(program.usesPointer).toBeUndefined();
  const textPointSample = vi.fn(() => field);
  expect(runBehavior(program, {}, event, { textPointSample })).toMatchObject({
    ok: true,
    state: { yes: true },
  });
  expect(textPointSample).toHaveBeenCalledTimes(1);
  expect(
    compile('on frameEntered\n local row as number = lineCount("a")\nend').usesTextPoints,
  ).toBeUndefined();
});
it('rejects invalid coordinates, unordered offsets, non-glyphs, surrogate tails and invalid projections', () => {
  expect(isStudioFieldValue(field)).toBe(true);
  for (const bad of [
    { glyphs: [0, 0, 0, 1] },
    { glyphs: [0, 1, 0, 1, 2] },
    { glyphs: [0, 1, 2, 3, 4, 0, 1, 2, 3, 4] },
    { glyphs: [0, 0, 0, 1.1, 2] },
    { glyphs: [0, 0, 0, NaN, 2] },
    { glyphs: [0, 0, 0, 3, 8000001] },
    { box: undefined },
    { glyphs: undefined },
    { box: [50, 20, 0, 0, 90, 120] },
  ])
    expect(isStudioFieldLayout({ ...layout, ...bad })).toBe(false);
  for (const start of [1, 2, 8, 10])
    expect(
      isStudioFieldValue({ ...field, layout: { ...layout, glyphs: [start, 0, 0, 1, 2] } }),
    ).toBe(false);
  for (const stageQuad of [[], [1, 2, 3, 4, 5, 6, 7, 8], [0, 0, 1, 1, 1, 0, 0, 1]])
    expect(isStudioFieldValue({ ...field, stageQuad })).toBe(false);
});
it('finds unscrolled glyph positions, including a line end, using the original 1-based offset', () => {
  const program = compile(`property check as boolean = false
on frameEntered
 set check to charPosToLoc("a",1) == point(4,22) and charPosToLoc("a",3) == point(16,22)
 set check to check and charPosToLoc("a",6) == point(20,42) and charPosToLoc("a",999) == point(12,62)
 set check to check and charPosToLoc("a",0) == point(-1,-1) and charPosToLoc("a",2) == point(-1,-1)
end`);
  for (const scrollTop of [0, 20, 40]) {
    const result = runBehavior(program, {}, event, {
      fields: { focus: 'score', values: [{ ...field, scrollTop }] },
    });
    expect(result).toMatchObject({ ok: true, state: { check: true } });
  }
});
it('rejects non-point arguments at compile time', () => {
  expect(
    compileStudioBehavior('on frameEntered\n local row as number = pointToLine("a", 3)\nend'),
  ).toMatchObject({ ok: false, error: { code: 'type' } });
});
