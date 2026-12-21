import { expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import { LINGO_LIST_DEPTH, STUDIO_COLLECTION_LIMIT } from '../src/behaviors/studio-values';

const frame = {
  kind: 'frameEntered',
  sceneId: 'intro',
  frame: 1,
  tick: 60,
  arrivalOrdinal: 1,
} as const;
const messages = (...texts: string[]) => texts.map((text) => ({ text }));
function compile(source: string, imports: Parameters<typeof compileStudioBehavior>[3] = []) {
  const result = compileStudioBehavior(source, 4, 'frame', imports);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}
const run = (source: string) => runBehavior(compile(source), {}, frame);

it('reads nested entries and keeps values typed through mixed lists, property lists and aliases', () => {
  const result = run(`on frameEntered
  player = [#name:"Johan", #score:100, #rounds:[[1,"first"],[2,"second"]]]
  original = player
  player.score = player.score + 5
  set player[#rounds][1][2] to #win
  player["rounds"][2][1] = player.score
  put player.name
  put player[2]
  put player.rounds[1][2].symbolP
  put player.rounds[2][1]
  put player
  put original
end`);
  expect(result).toMatchObject({
    ok: true,
    actions: [],
    output: messages(
      'Johan',
      '105',
      'true',
      '105',
      '[#name:"Johan",#score:105,#rounds:[[1,#win],[105,"second"]]]',
      '[#name:"Johan",#score:100,#rounds:[[1,"first"],[2,"second"]]]',
    ),
  });
});

it('supports command and method forms with duplicate keys, strict reads and missing properties', () => {
  const result = run(`on frameEntered
  local record as propList = [:]
  addProp record, #Name, "one"
  record.addProp("name", "two")
  setProp record, #NAME, "first"
  record.setaProp(#score, 100)
  put record.getProp(#name)
  put getPropAt(record, 2)
  put getOne(record, "first")
  put record.findPos("Score")
  put record.getPos("two")
  put record.getaProp(#missing)
  put voidP(findPos(record, #missing))
  deleteProp record, #name
  setAProp record, #score, 99
  put record.getAProp(#score)
  put record.name
  put record
end`);
  expect(result).toMatchObject({
    ok: true,
    output: messages(
      'first',
      'name',
      '#Name',
      '3',
      '2',
      'VOID',
      'true',
      '99',
      'two',
      '["name":"two",#score:99]',
    ),
  });
});

it('can sort, insert, edit and delete in a nested list on a copy without touching the source', () => {
  const result = run(`on frameEntered
  rows = [#values:[3,1], #props:[#b:2,#a:1]]
  copy = duplicate(rows)
  copy.values.sort()
  add copy.values, 2
  deleteAt copy[#values], 1
  copy.props.sort()
  copy.props.addProp(#c, 3)
  setAt copy.props, 1, 42
  put copy.props.findPosNear(#b)
  put copy
  put rows
end`);
  expect(result).toMatchObject({
    ok: true,
    output: messages(
      '2',
      '[#values:[2,3],#props:[#a:42,#b:2,#c:3]]',
      '[#values:[3,1],#props:[#b:2,#a:1]]',
    ),
  });
});

it('carries dynamic local values and their current type through arithmetic and edits', () => {
  const result = run(`on frameEntered
  items = [#level:2, #tags:[#blue, "red"]]
  temp = items.level
  put temp + 1
  temp = items.tags
  temp[1] = #green
  append temp, point(3, 5)
  put temp
  put items.tags
  temp = items.getaProp(#missing)
  put voidP(temp)
  temp = [#amount:1.0]
  put floatP(temp.amount)
end`);
  expect(result).toMatchObject({
    ok: true,
    output: messages('3', '[#green,"red",point(3, 5)]', '[#blue,"red"]', 'true', 'true'),
  });
});

it('allows typed function parameters, return values and an explicitly heterogeneous list', () => {
  const result = run(`function addItem(data as propList, item as list) as propList
  data.values.append(item)
  return data
end function
on frameEntered
  data = [#values:[]]
  base = [1,2]
  local fields as list = base
  append fields, "extra"
  put addItem(data, base)
  put addItem(data, fields)
  put data
  put list(1, #two, 3.5, VOID)
  put ilk([:])
  put listP([#entry:true])
end`);
  expect(result).toMatchObject({
    ok: true,
    output: messages(
      '[#values:[[1,2]]]',
      '[#values:[[1,2,"extra"]]]',
      '[#values:[]]',
      '[1,#two,3.5,VOID]',
      '#propList',
      'true',
    ),
  });
});

it('permits viewer reads and fresh constructors while isolating invalid input and edits', () => {
  const program = compile(`parameter formula as text
on frameEntered
  player = [#name:"Johan", #scores:[2,4]]
  put value(formula)
  put player
end`);
  for (const [formula, expected] of [
    ['player.name', 'Johan'],
    ['player[#scores][2] + 1', '5'],
    ['getPropAt(player, 1)', '#name'],
    ['[1,"text",#ok]', '[1,"text",#ok]'],
    ['[#name:player.name,#other:[:]]', '[#name:"Johan",#other:[:]]'],
    ['player.scores.getAt(0)', 'VOID'],
    ['player.getProp(#missing)', 'VOID'],
    ['player.scores.append(6)', 'VOID'],
    ['player.setProp(#scores, [6])', 'VOID'],
    ['deleteProp player, #name', 'VOID'],
    ['player.name = "changed"', 'VOID'],
    ['[1:2]', 'VOID'],
    ['[#bad:]', 'VOID'],
    ['[#bad:1,2]', 'VOID'],
  ]) {
    expect(runBehavior(program, { formula }, frame), formula).toMatchObject({
      ok: true,
      actions: [],
      output: messages(expected, '[#name:"Johan",#scores:[2,4]]'),
    });
  }
});

it('retains the kind, key spelling, order and item types of persistent properties and globals', () => {
  const program = compile(`property player as propList = [#scores:[4,2],#name:"Johan"]
global journal as list = [#start, point(1, 2), VOID]
on frameEntered
  if journal.count == 3 then
    sort player
    player.scores.sort()
  end if
  player.scores.add(3)
  journal.append(player.name)
  put player
  put journal
end`);
  const start = runBehavior(program, {}, frame);
  expect(start).toMatchObject({
    ok: true,
    output: messages('[#name:"Johan",#scores:[2,3,4]]', '[#start,point(1, 2),VOID,"Johan"]'),
  });
  if (!start.ok) throw new Error(start.error.message);
  const snapshot = JSON.parse(JSON.stringify({ state: start.state, globals: start.globals }));
  const next = runBehavior(program, {}, frame, snapshot);
  expect(next).toMatchObject({
    ok: true,
    output: messages(
      '[#name:"Johan",#scores:[2,3,3,4]]',
      '[#start,point(1, 2),VOID,"Johan","Johan"]',
    ),
  });
  expect(snapshot).toEqual({ state: start.state, globals: start.globals });
  snapshot.state.player.entries[1].item.value.entries.reverse();
  expect(runBehavior(program, {}, frame, snapshot)).toMatchObject({
    ok: false,
    error: { code: 'binding' },
  });
});

it('resumes playback with intact sorted lists and separately typed dynamic locals', () => {
  const program = compile(`parameter target as text
on frameEntered
  record = [#scores:[3,1],#tag:#orange]
  record.scores.sort()
  scores = record.scores
  tag = record.tag
  missing = record.getaProp(#missing)
  play marker target
  scores.add(2)
  put scores
  put record
  put symbolP(tag)
  put voidP(missing)
end`);
  const bindings = { target: crypto.randomUUID() };
  const first = runBehavior(program, bindings, frame);
  if (!first.ok || !first.continuation) throw new Error('Expected a continuation.');
  const continuation = JSON.parse(JSON.stringify(first.continuation));
  expect(runBehavior(program, bindings, frame, { continuation })).toMatchObject({
    ok: true,
    output: messages('[1,2,3]', '[#scores:[1,3],#tag:#orange]', 'true', 'true'),
  });
});

it('rolls back earlier writes and actions if a strict property update or read fails', () => {
  for (const bad of [
    'player.setProp(#missing, 1)',
    'put player.missing',
    'put player.getProp(#missing)',
    'player.scores[1].bad = 2',
  ]) {
    const program = compile(`property player as propList = [#scores:[1,2]]
global journal as list = []
on frameEntered
  append journal, #started
  player.scores[1] = 9
  put player
  add body "ball"
  ${bad}
end`);
    const result = runBehavior(program, {}, frame);
    expect(result, bad).toMatchObject({ ok: false, error: { code: 'type', line: 8 } });
    for (const key of ['state', 'globals', 'actions', 'output'])
      expect(result).not.toHaveProperty(key);
  }
});

it('keeps new syntax in Studio and rejects malformed properties, readers and command targets', () => {
  for (const v of [1, 2, 3]) {
    expect(
      compileBehavior('on connectionAdded\n  rename event.target to [#name:"a"].name\nend', v).ok,
    ).toBe(false);
  }
  for (const statement of [
    'put [1:2]',
    'put [#key:]',
    'put [#key:1,2]',
    'put [1,#key:2]',
    'put getProp([#name:"test"], 1)',
    'put getPropAt([:], #name)',
    'put getProp([:])',
    'put [:].addProp(#name, 1)',
    'record = [:]\nappend record, 1',
    'local rows as list = []\naddProp rows, #x, 1',
  ])
    expect(compileStudioBehavior(`on frameEntered\n${statement}\nend`), statement).toMatchObject({
      ok: false,
    });
});

it('bounds whole trees across literals and repeated nested writes', () => {
  const tooDeep = '['.repeat(LINGO_LIST_DEPTH + 1) + '1' + ']'.repeat(LINGO_LIST_DEPTH + 1);
  const items = Array(STUDIO_COLLECTION_LIMIT).fill('1').join(',');
  for (const value of [tooDeep, `[[${items}]]`]) {
    expect(
      compileStudioBehavior(`property data as list = ${value}\non frameEntered\n  put data\nend`),
    ).toMatchObject({ ok: false, error: { code: 'limit' } });
  }
  const result = run(`property data as propList = [#rows:[${items.slice(2)}]]
on frameEntered
  put "before"
  data.rows.add(3)
end`);
  expect(result).toMatchObject({ ok: false, error: { code: 'limit' } });
  expect(result).not.toHaveProperty('output');
});

it('normalizes dynamic homogeneous lists before mutations while preserving the original values', () => {
  const result = run(`on frameEntered
  record = [#n:2,#s:"text"]
  numbers = [1,record.n]
  numbers.add(3)
  put numbers
  values = [1,record.s]
  values[2] = #two
  put values
  copy = value("[1,2]")
  copy[1] = 9
  put copy
  put record
end`);
  expect(result).toMatchObject({
    ok: true,
    output: messages('[1,2,3]', '[1,#two]', '[9,2]', '[#n:2,#s:"text"]'),
  });
});

it('isolates nested initializer values across imported parent instances', () => {
  const script = {
    id: 'team',
    version: 4,
    source: `parent
property members as propList = [#names:[]]
function joinTeam(name as text) as propList
  members.names.append(name)
  return members
end function`,
  };
  const program = compile(
    `instance leftTeam = new "team"(members = [#names:["Ada"]])
instance rightTeam = new "team"()
on frameEntered
  put leftTeam.joinTeam("Jo")
  put rightTeam.joinTeam("Lin")
end`,
    [script],
  );
  const first = runBehavior(program, {}, frame);
  expect(first).toMatchObject({
    ok: true,
    output: messages('[#names:["Ada","Jo"]]', '[#names:["Lin"]]'),
  });
  if (!first.ok) throw new Error(first.error.message);
  expect(runBehavior(program, {}, frame, { state: first.state })).toMatchObject({
    ok: true,
    output: messages('[#names:["Ada","Jo","Jo"]]', '[#names:["Lin","Lin"]]'),
  });
  expect(runBehavior(program, {}, frame)).toEqual(first);
});

it('distinguishes property names, dynamic text and collection reads', () => {
  expect(
    run(`on frameEntered
  game = [#log:[],#length:3,#name:"Siri"]
  game.log.append(game.length)
  name = game.name
  put "!" after name
  delete char 1 of name
  put name
  put "ready" into name
  put name
  put game.log
  put game.name
end`),
  ).toMatchObject({ ok: true, output: messages('iri!', 'ready', '[3]', 'Siri') });
  expect(
    run(`on frameEntered
  game = [#points:3]
  score = game.points
  put "!" after score
end`),
  ).toMatchObject({ ok: false, error: { code: 'type' } });
});

it('keeps scalar min and max overloads homogeneous while allowing explicit mixed lists', () => {
  for (const expression of ['max(1,"a",2)', 'min(1,VOID,2)', 'max([1,2],[3,4],[5,6])']) {
    expect(
      compileStudioBehavior('on frameEntered\nput ' + expression + '\nend', 4, 'movie'),
    ).toMatchObject({ ok: false, error: { code: 'type' } });
  }
  expect(run('on frameEntered\nput max(1,value("#a"),2)\nend')).toMatchObject({
    ok: false,
    error: { code: 'type' },
  });
  expect(
    run('on frameEntered\nput max([1,"a",2])\nput min(value("5"),value("4"))\nend'),
  ).toMatchObject({ ok: true, output: messages('a', '4') });
});
