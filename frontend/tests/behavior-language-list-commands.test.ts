import { expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import { STUDIO_COLLECTION_LIMIT } from '../src/behaviors/studio-values';

const frame = {
  kind: 'frameEntered',
  sceneId: 'intro',
  frame: 1,
  tick: 60,
  arrivalOrdinal: 1,
} as const;
const messages = (...texts: string[]) => texts.map((text) => ({ text }));
function compile(source: string, imports: Parameters<typeof compileStudioBehavior>[3] = []) {
  const built = compileStudioBehavior(source, 4, 'frame', imports);
  if (!built.ok) throw new Error(JSON.stringify(built.error));
  return built.program;
}

it('keeps script symbols distinct from hash comments and from strings', () => {
  const program = compile(`#start
on frameEntered #foo
  #blue
  labels = [#red, #green] #tail
  put #red #comment
  put #blue.symbolP
  put string(#Red)
  put ("Red").symbol
  put "Text #blue"
  put labels.getAt(2)
  put symbolP(labels[2])
  put stringP(labels[2])
  put #blue == #Blue
  put ilk(#Red)
  put ilk(labels, #linearList)
end #finish`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    output: messages(
      '#red',
      'true',
      'Red',
      '#Red',
      'Text #blue',
      '#green',
      'true',
      'false',
      'true',
      '#symbol',
      'true',
    ),
  });
});

it('recognizes symbols in compound conditions and comments following a variable named put', () => {
  const program = compile(`on frameEntered
  local put as number = 1
  if true and #blue == #Blue or #red == #green then
    put put #description
  end if
end`);
  expect(runBehavior(program, {}, frame)).toMatchObject({ ok: true, output: messages('1') });
});

it('preserves variable names and comments in VNS 1–3 while keeping list commands in Studio', () => {
  for (const version of [1, 2, 3]) {
    const source =
      'parameter symbol as text\non connectionAdded\n  rename event.target to symbol #comment\nend';
    expect(compileBehavior(source, version).ok).toBe(true);
    for (const statement of [
      'rename event.target to #color',
      'append labels, 4',
      'rename event.target to getLast([1,2])',
    ])
      expect(compileBehavior(`on connectionAdded\n  ${statement}\nend`, version).ok).toBe(false);
  }
});

it('distinguishes add body from appending to a list named body', () => {
  const program = compile(`on frameEntered
  body = [4,5]
  add body, 6
  add body "captured-ball"
  put body
end`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    actions: [{ kind: 'physics', command: { kind: 'add', bodyId: 'captured-ball' } }],
    output: messages('[4,5,6]'),
  });
});

it('supports command, method and bracket forms without changing aliases or caller values', () => {
  const program = compile(`function change(scores as list of number) as list of number
  set scores[1] to 0
  setAt scores, 2, 1
  return scores
end function
on frameEntered
  set scores = list(12, 4)
  previous = scores
  set copy = duplicate(scores)
  copy[2] = 9
  scores.addAt(2, 18)
  addAt scores, 2, 22
  scores.setAt(1, 2)
  scores.deleteOne(22)
  deleteAt scores, 2
  scores.append(5)
  append scores, 6
  put scores
  put previous
  put copy
  put change(previous)
  put previous
  put scores.duplicate().getLast()
end`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    actions: [],
    output: messages('[2,4,5,6]', '[12,4]', '[12,9]', '[0,1]', '[12,4]', '6'),
  });
});

it('infers the element type of an implicit empty list from its first write', () => {
  const program = compile(`on frameEntered
  names = []
  add names, #blue
  labels = []
  labels[1] = "red"
  ids = list()
  append ids, 1.0
  put names
  put labels
  put ids
  put names[1].symbolP
  put stringP(labels[1])
  put floatP(ids[1])
end`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    output: messages('[#blue]', '["red"]', '[1]', 'true', 'true', 'true'),
  });
  for (const statement of [
    'local names as list of number = []\nadd names, #red',
    'names = []\nadd names, #red\nadd names, "blue"',
  ])
    expect(compileStudioBehavior(`on frameEntered\n${statement}\nend`)).toMatchObject({
      ok: false,
      error: { code: 'type' },
    });
});

it('keeps sorted properties, globals and symbol names across events and JSON restoration', () => {
  const program = compile(`property bids as list of number = [6, 2, 4]
global ranks as list of symbol = [#Bronze, #Gold]
property name as symbol = #Alfa
on frameEntered
  if bids.count == 3 then
    sort bids
    ranks.sort()
  end if
  bids.add(3)
  add ranks, #Blue
  put bids
  put ranks
  put bids.findPosNear(5)
  put getPos(ranks, #gold)
  put name
end`);
  const first = runBehavior(program, {}, frame);
  expect(first).toMatchObject({
    ok: true,
    state: { bids: { sorted: [2, 3, 4, 6] }, name: 'Alfa' },
    globals: { ranks: { sorted: ['Blue', 'Bronze', 'Gold'] } },
    output: messages('[2,3,4,6]', '[#Blue,#Bronze,#Gold]', '4', '3', '#Alfa'),
  });
  if (!first.ok) throw new Error(first.error.message);
  const snapshot = JSON.parse(JSON.stringify({ state: first.state, globals: first.globals }));
  const next = runBehavior(program, {}, frame, snapshot);
  expect(next).toMatchObject({
    ok: true,
    output: messages('[2,3,3,4,6]', '[#Blue,#Blue,#Bronze,#Gold]', '5', '4', '#Alfa'),
  });
  expect(snapshot).toEqual({ state: first.state, globals: first.globals });
  for (const options of [
    { state: { bids: { sorted: [3, 2, 1] }, name: 'Alfa' } },
    { state: { bids: [1, 2], name: 'bad name' } },
    { globals: { ranks: { sorted: ['invalid symbol'] } } },
  ])
    expect(runBehavior(program, {}, frame, options)).toMatchObject({
      ok: false,
      error: { code: 'binding' },
    });
});

it('preserves the sorted state of a local list over a play marker continuation', () => {
  const program = compile(`parameter target as text
on frameEntered
  scores = [5,1]
  scores.sort()
  play marker target
  add scores, 3
  put scores
end`);
  const bindings = { target: crypto.randomUUID() };
  const first = runBehavior(program, bindings, frame);
  if (!first.ok || !first.continuation) throw new Error('Expected a continuation.');
  const continuation = JSON.parse(JSON.stringify(first.continuation));
  expect(runBehavior(program, bindings, frame, { continuation })).toMatchObject({
    ok: true,
    output: messages('[1,3,5]'),
  });
});

it('isolates sorted lists and symbol initializers between parent instances', () => {
  const script = {
    id: 'ledger',
    version: 4,
    source: `parent
property marker as symbol = #Stop
property ledger as list of symbol = [#Final]
function take() as list of symbol
  add ledger, marker
  sort ledger
  return ledger
end function`,
  };
  const program = compile(
    `instance leftBox = new "ledger"(marker = #Apple)
instance rightBox = new "ledger"(marker = #Pear)
on frameEntered
  put leftBox.take()
  put rightBox.take()
end`,
    [script],
  );
  const first = runBehavior(program, {}, frame);
  expect(first).toMatchObject({ ok: true, output: messages('[#Apple,#Final]', '[#Final,#Pear]') });
  if (!first.ok) throw new Error(first.error.message);
  expect(runBehavior(program, {}, frame, { state: first.state })).toMatchObject({
    ok: true,
    output: messages('[#Apple,#Apple,#Final]', '[#Final,#Pear,#Pear]'),
  });
});

it('allows user functions to shadow new names without exposing them to viewer expressions', () => {
  const program = compile(`function symbol(x as number) as number
  return x + 1
end function
function list(x as text) as text
  return upper(x)
end function
function getAt(x as text) as text
  return x & "?"
end function
on frameEntered
  local symbol as number = 6
  put symbol(symbol)
  put list("ok")
  put getAt("hey")
  put value("list(1,2)")
  put value("getAt([1,2], 2)")
  put value("symbol(" & QUOTE & "red" & QUOTE & ")")
end`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    output: messages('7', 'OK', 'hey?', '[1,2]', '2', '#red'),
  });
});

it('reads positions and extrema through list, method, and variadic calls', () => {
  const program = compile(`on frameEntered
  scores = [2,3,7]
  put min(scores)
  put scores.max()
  put min(4,3,2,1)
  put max("Cat","Dog","Fox")
  put min(["abc","abd","a"])
  put max([1.0,2.5])
  put floatP([3.5, 2.0].min())
  put getOne(scores,4)
  put getPos(scores,2)
  put scores.count
  put getLast(scores)
  put at(scores,3)
  put count(scores)
end`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    output: messages('2', '7', '1', 'Fox', 'a', '2.5', 'true', '0', '1', '3', '7', '7', '3'),
  });
});

it('lets value read symbols and lists, returning VOID on edits, invalid positions and wrong types', () => {
  const program = compile(`on frameEntered
  labels = [#red, #green]
  indices = [1, 2, 3]
  sort labels
  put value("#ok")
  put value("labels.getPos(#Green)")
  put value("labels[1]")
  put value("labels.findPosNear(#blue)")
  put value("labels.sort()")
  put value("labels.append(#bad)")
  put value("labels[2] = #bad")
  put value("deleteOne labels, #red")
  put value("labels.getAt(0)")
  put value("indices[4]")
  put value("symbol(#red)")
  put labels
end`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    actions: [],
    output: messages('#ok', '1', '#green', '1', ...Array(7).fill('VOID'), '[#green,#red]'),
  });
});

it('supports typed dynamic writes and detects VOID for empty reads and invalid symbols', () => {
  const program = compile(`on frameEntered
  labels = [#red, #green]
  add labels, value("#blue")
  put labels
  put getLast([])
  put min([])
  put max([])
  put symbolP(VOID)
  put ilk(VOID)
  put ilk(VOID, #void)
  put voidP(duplicate([]).getLast())
  put value("symbol(" & QUOTE & "not valid" & QUOTE & ")")
  put value("labels.getPos(" & QUOTE & "red" & QUOTE & ")")
end`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    output: messages(
      '[#red,#green,#blue]',
      'VOID',
      'VOID',
      'VOID',
      'false',
      '#void',
      'true',
      'true',
      'VOID',
      'VOID',
    ),
  });
  for (const [list, formula] of [
    ['[#red]', 'QUOTE & "blue" & QUOTE'],
    ['["red"]', '"#blue"'],
    ['[1]', '"1.0"'],
  ]) {
    const mismatched = compile(
      `on frameEntered\n  labels = ${list}\n  append labels, value(${formula})\nend`,
    );
    expect(runBehavior(mismatched, {}, frame)).toMatchObject({
      ok: false,
      error: { code: 'type', line: 3 },
    });
  }
});

it('rejects invalid command targets, argument types, reader arities and mutations in expressions', () => {
  for (const statement of [
    'append scores, "a"',
    'add scores, 0.1',
    'deleteAt scores, 3.5',
    'set scores[2] to #red',
    'scores.add(1,2)',
    'sort [1,2]',
    'deleteAt [1,2], 1',
    'scores[true] = 1',
    'put scores.getAt(1,2)',
    'put getLast(1)',
    'put getAt("abc",1)',
    'put getAt(scores,"2")',
    'put scores.append(2)',
    'put scores.sort()',
    'put getPos(labels,"green")',
    'put getOne(names,#red)',
    'append labels, "blue"',
    'add names, #red',
    'put ilk(labels,"linearList")',
  ]) {
    const source = `on frameEntered
  scores = [2,5]
  labels = [#green]
  names = ["red"]
  ${statement}
end`;
    expect(compileStudioBehavior(source), statement).toMatchObject({
      ok: false,
      error: { line: 5 },
    });
  }
});

it('rolls back earlier writes, actions and output if a later command fails', () => {
  const program = compile(`property bids as list of number = [2,3]
global tags as list of symbol = [#First]
on frameEntered
  sort bids
  bids.add(1)
  append tags, #blue
  put tags
  add body "ball"
  deleteAt bids, 99
end`);
  const input = { state: { bids: [2, 3] }, globals: { tags: ['First'] } };
  const result = runBehavior(program, {}, frame, input);
  expect(result).toMatchObject({ ok: false, error: { line: 9 } });
  for (const key of ['state', 'globals', 'actions', 'output'])
    expect(result).not.toHaveProperty(key);
  expect(input).toEqual({ state: { bids: [2, 3] }, globals: { tags: ['First'] } });
});

it('enforces element, call and instruction budgets, including work inside loops', () => {
  const full = Array(STUDIO_COLLECTION_LIMIT).fill('1').join(',');
  for (const body of [
    `bids = [${full}]\n  add bids, 2`,
    'bids = [1]\n  setAt bids, 99999999, 2',
    'local bids as list of number = []\n  repeat 32\n    sort bids\n  end repeat\n  sort bids',
    'local bids as list of number = []\n  repeat 20\n    append bids, 1\n  end repeat',
    'put at([1],0)',
  ]) {
    const program = compile(`on frameEntered\n  put "before"\n  ${body}\nend`);
    const result = runBehavior(program, {}, frame);
    expect(result, body).toMatchObject({ ok: false, error: { code: 'limit' } });
    expect(result).not.toHaveProperty('output');
  }
  expect(runBehavior(compile('on frameEntered\n  put getAt([1],0)\nend'), {}, frame)).toMatchObject(
    { ok: false, error: { code: 'type' } },
  );
});
