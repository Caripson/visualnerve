import { describe, expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior } from '../src/behaviors/language';
import {
  behaviorCompletions,
  behaviorSourceOffset,
  highlightBehaviorSource,
} from '../src/behaviors/source-tools';
import { scanBehaviorLine } from '../src/behaviors/source-lexer';

function suggestions(source: string, version = 2) {
  return behaviorCompletions(source, version, source.length).map(({ label }) => label);
}

describe('Behavior source tools', () => {
  it('offers typed case labels, grouped matches and a single final otherwise', () => {
    const body = 'property lives as number = 2\non movieKey\n  ';
    const choices = (line: string) => suggestions(body + line, 4);
    expect(choices('cas')).toContain('case');
    expect(choices('case ')).toEqual(expect.arrayContaining(['event.key', 'the keyCode', 'lives']));
    expect(choices('case (the keyCode) ')).toEqual(['of']);
    expect(choices('case max(lives, 2) ')).toEqual(['of']);
    expect(choices('case the keyCode of ')).toEqual([]);
    const select = 'case (the keyCode) of\n    ';
    expect(choices(select)).toEqual(expect.arrayContaining(['123', 'lives']));
    for (const command of ['put', 'end case', 'otherwise:', 'event.key']) {
      expect(choices(select)).not.toContain(command);
    }
    expect(choices(select + '123 ')).toEqual([':', ',']);
    expect(choices(select + '123, ')).toContain('lives');
    expect(choices(select + '123, max(1, lives) ')).toEqual([':', ',']);
    expect(choices(select + '123, 124: ')).toContain('put');
    expect(choices(select + '123, 124: ')).not.toContain('end case');
    expect(choices(select + '123:\n      ')).toContain('put');
    expect(choices(select + '123:\n      ')).not.toContain('end case');
    expect(choices(select + '123:\n      ')).not.toContain('otherwise:');
    const after = select + '123, 124: put event.key\n    ';
    expect(choices(after)).toEqual(expect.arrayContaining(['otherwise:', 'end case', 'lives']));
    expect(choices(after)).not.toContain('put');
    expect(choices(after + 'otherwise ')).toEqual(expect.arrayContaining([':', 'put']));
    expect(choices(after + 'otherwise: put 0\n  ')).toEqual(['end case']);
    expect(choices(after + 'otherwise put 0\n  end ')).toEqual(['case']);
    expect(choices(after + 'otherwise\n    put 0\n  ')).not.toContain('otherwise:');
    expect(choices(after + 'end case\n  ')).toContain('end');
    expect(choices(after + 'end case\n  ')).not.toContain('end case');
    const alternate = 'case the key\n    ';
    expect(choices(alternate)).toEqual(['of']);
    expect(choices(alternate + 'of ')).toEqual(expect.arrayContaining(['"a"', 'event.key']));
    expect(choices(alternate + 'of "a", "b" ')).toEqual([':', ',']);
    const draft = body + select + '123, 124: put event.key\n    otherw';
    const [option] = behaviorCompletions(draft, 4, draft.length);
    const completed = draft.slice(0, option.from) + option.label + ' put lives\n  end case\nend';
    expect(compileStudioBehavior(completed, 4, 'movie')).toMatchObject({ ok: true });
  });

  it('offers Score jumps in each keyboard handler, including inline case and if commands', () => {
    for (const event of ['primaryKey', 'spriteKey', 'castKey', 'frameKey', 'movieKey']) {
      const source = `on ${event}\n  `;
      const key = source + 'case event.key of\n    ';
      expect(suggestions(key, 4)).toContain('"ArrowLeft"');
      const label = key + '"ArrowLeft": ';
      expect(suggestions(label + 'go', 4)).toEqual(
        expect.arrayContaining([
          'go to frame',
          'go to the frame',
          'go the frame',
          'go loop',
          'go to marker',
        ]),
      );
      expect(suggestions(label + 'play ', 4)).not.toContain('marker');
      expect(suggestions(source + 'if the keyCode = 123 then go to the ', 4)).toEqual(['frame']);
      expect(highlightBehaviorSource(label + 'go to marker "Left"', 4)[2]).toContainEqual({
        kind: 'keyword',
        text: 'marker',
      });
    }
    expect(suggestions('on startMovie\n  if true then go', 4)).toEqual([]);
  });

  it('isolates branch locals while completing commands inside nested case and repeat blocks', () => {
    const body = `on startMovie
  repeat with i = 1 to 5
    case i of
      1:
        local info as propList = [#name:"a:b", #items:[1, 2]]
        `;
    const choices = (line: string) => suggestions(body + line, 4);
    expect(choices('put ')).toContain('info');
    expect(choices('if (i = 1) ')).toContain('then');
    expect(choices('case (i) ')).toContain('of');
    expect(choices('put [#name:')).toContain('i');
    expect(choices('put [#name:')).not.toContain('exit repeat');
    expect(choices('2: put ')).toContain('i');
    expect(choices('2: put ')).not.toContain('info');
    expect(choices('2: ')).toContain('next repeat');
    expect(choices('2: next ')).toEqual(['repeat']);
    expect(choices('2: if i = 2 then ')).toContain('exit repeat');
    expect(choices('2:\n    put ')).not.toContain('info');
    expect(choices('otherwise: put ')).not.toContain('info');
    expect(
      choices('otherwise:\n    case i of\n      1: exit repeat\n    end case\n    end '),
    ).toEqual(['case']);
    expect(choices('end case\n    end ')).toEqual(['repeat']);
    expect(choices('end case\n  end repeat\n  ')).not.toContain('exit repeat');
    expect(choices('end case\n  put ')).not.toContain('info');
  });

  it('limits play done to final case branches and treats sibling labels as separate paths', () => {
    const body = 'on spriteActivated\n  case event.frame of\n    1: play ';
    const sibling = '\n    2: put 1\n    otherwise:\n      if true then put 2\n  end case\n  ';
    const choices = (tail: string) =>
      behaviorCompletions(body + sibling + tail, 4, body.length).map(({ label }) => label);
    expect(choices('end')).toContain('done');
    expect(choices('put 3\nend')).not.toContain('done');
    expect(suggestions(body + 'done' + sibling, 4)).toEqual(['end']);
    expect(suggestions(body + 'done\n    otherwise: play ', 4)).toContain('done');
  });

  it('completes inline commands, next-line else and else-if chains with one end if', () => {
    const body = 'on movieKey\n  ';
    const choices = (line: string) => suggestions(body + line, 4);
    expect(choices('if event.repeat then ')).toEqual(
      expect.arrayContaining(['pass', 'put', 'hold score']),
    );
    expect(choices('if event.repeat then ')).not.toContain('exit repeat');
    expect(choices('if event.repeat then ')).not.toContain('end');
    expect(choices('if event.repeat then put event.ke')).toContain('event.key');
    expect(choices('if event.repeat then put "a" el')).toEqual(['else']);
    expect(choices('if event.repeat then if the key = "a" then put "a" else put "b" el')).toEqual([
      'else',
    ]);
    expect(
      choices('if event.repeat then if the key = "a" then put "a" else put "b" else put event.ke'),
    ).toContain('event.key');
    expect(choices('if event.repeat then put "a" else put the keyC')).toContain('keyCode');
    expect(choices('if event.repeat then put "a" else put "b"\n  ')).not.toContain('end if');
    expect(choices('if event.repeat then pass\n  ')).toContain('else');
    expect(choices('if event.repeat then pass\n  else put event.key\n  ')).toEqual(['end if']);
    const chain = 'if event.repeat then\n    name = "first"\n  else if ';
    expect(choices(chain)).toContain('event.repeat');
    expect(choices(chain)).not.toContain('name');
    expect(choices(chain + 'the key = "a" ')).toContain('then');
    expect(choices(chain + 'the key = "a" then\n    put ')).not.toContain('name');
    expect(choices(chain + 'the key = "a" then put 1\n  ')).toEqual(['end if', 'else']);
    expect(choices(chain + 'the key = "a" then put 1\n  else\n    put 2\n  end if\n  ')).toContain(
      'end',
    );
  });

  it('colors label syntax and inline commands without reserving case, of or otherwise', () => {
    const source = `on exitFrame
  case = 1
  of = 2
  otherwise = 3
  case case of
    1: if true then put #yes else put #no
    otherwise: go to the frame
  end case
  case #north
    of #east, #north: put "ok"
  end case
  case #south of
    #south: put #ready
    # this remains a comment
  end case
end`;
    const lines = highlightBehaviorSource(source, 4);
    const keywords = (i: number) =>
      lines[i].filter((word) => 'kind' in word && word.kind === 'keyword').map(({ text }) => text);
    expect(compileStudioBehavior(source, 4, 'frame')).toMatchObject({ ok: true });
    for (const i of [1, 2, 3]) expect(keywords(i)).toEqual([]);
    expect(keywords(4)).toEqual(['case', 'of']);
    expect(keywords(5)).toEqual(['if', 'true', 'then', 'put', 'else', 'put']);
    expect(keywords(6)).toEqual(['otherwise', 'go', 'to', 'the', 'frame']);
    expect(keywords(7)).toEqual(['end', 'case']);
    expect(keywords(9)).toEqual(['of', 'put']);
    expect(lines[12]).toContainEqual({ kind: 'string', text: '#south' });
    expect(lines[12]).toContainEqual({ kind: 'string', text: '#ready' });
    expect(lines[13].at(-1)).toMatchObject({ kind: 'comment' });
    for (const version of [1, 2, 3]) {
      const old = 'on nodeAdded\n  ';
      expect(suggestions(old + 'cas', version)).toEqual([]);
      expect(highlightBehaviorSource(old + 'case 1 of', version)[1]).toContainEqual({
        kind: 'word',
        text: 'case',
      });
    }
  });

  it('guides Studio authors through ranges, list iteration and while predicates', () => {
    const body = `parameter maxStep as number
property step as number = 1
on startMovie
  local ready as boolean = false
  local names as list of text = ["A","B"]
  local labels as propList = [#start:"A"]
  `;
    const choices = (line: string) => suggestions(body + line, 4);
    expect(choices('rep')).toEqual(
      expect.arrayContaining(['repeat', 'repeat with', 'repeat while']),
    );
    expect(choices('repeat ')).toEqual(
      expect.arrayContaining(['step', 'maxStep', 'with', 'while']),
    );
    expect(choices('repeat with ')).toEqual(expect.arrayContaining(['i', 'step']));
    expect(choices('repeat with ')).not.toContain('maxStep');
    expect(choices('repeat with i ')).toEqual(['=', 'in']);
    expect(choices('repeat with step = ')).toContain('maxStep');
    expect(choices('repeat with step = ')).not.toContain('ready');
    expect(choices('repeat with i = max(1, step) + 1 ')).toEqual(['to', 'down to']);
    expect(choices('repeat with i = maxStep down ')).toEqual(['to']);
    expect(choices('repeat with i = maxStep down to ')).toContain('step');
    expect(choices('repeat with i = 1 to ')).toContain('maxStep');
    expect(choices('repeat with item in ')).toEqual(
      expect.arrayContaining(['names', 'labels', '[]', '[:]', 'list()']),
    );
    expect(choices('repeat with item in ')).not.toContain('ready');
    expect(choices('repeat with step in ')).not.toContain('names');
    expect(choices('repeat with item in [1, ')).toContain('step');
    expect(choices('repeat while ')).toEqual(expect.arrayContaining(['ready', 'not', 'step']));
    expect(choices('repeat while step < ')).toContain('maxStep');
    expect(choices('repeat while step < ')).not.toContain('ready');
    expect(choices('repeat while not (ready or step = 1) ')).toEqual([
      '=',
      '==',
      '!=',
      'and',
      'or',
    ]);
    expect(choices('if step = 1 ')).toContain('then');
    const partial = body + 'repeat with i = maxStep do';
    const [option] = behaviorCompletions(partial, 4, partial.length);
    const completed =
      partial.slice(0, option.from) + option.label + ' 1\n    put i\n  end repeat\nend';
    expect(compileStudioBehavior(completed, 4, 'movie')).toMatchObject({ ok: true });
  });

  it('scopes repeat counters in the enclosing block and controls in the innermost loop', () => {
    const body = 'function find(items as list of text) as number\n  ';
    const loop = body + 'repeat with i = 1 to count(items)\n    ';
    const inline = loop + 'if i = 2 then next repeat\n    ';
    const inner = inline + 'repeat with item in items\n      local temp as text = item\n      ';
    const choices = (source: string) => suggestions(source, 4);
    expect(choices(body)).not.toContain('exit repeat');
    expect(choices(loop)).toEqual(
      expect.arrayContaining(['next repeat', 'exit repeat', 'end repeat']),
    );
    expect(choices(loop + 'if i = 1 then ')).toEqual(
      expect.arrayContaining(['next repeat', 'exit repeat', 'put', 'return']),
    );
    expect(choices(loop + 'if i = 1 then exit ')).toEqual(['repeat']);
    expect(choices(loop + 'if i = 1 then exit repeat ')).toEqual(['else']);
    expect(choices(inline)).toContain('else');
    expect(choices(inline + 'else put i\n    end if\n    end ')).toEqual(['repeat']);
    const guarded =
      loop +
      'if true then\n      if i = 1 then exit repeat\n    else\n      put i\n    end if\n    ';
    expect(choices(guarded + 'end ')).toEqual(['repeat']);
    expect(choices(inline + 'end ')).toEqual(['repeat']);
    expect(choices(inner + 'set temp to ')).toContain('item');
    expect(choices(inner + 'set temp to ')).not.toContain('i');
    expect(choices(inner + 'if true then\n        next ')).toEqual(['repeat']);
    const outer = inner + 'end repeat\n    ';
    expect(choices(outer + 'put ')).toContain('item');
    expect(choices(outer + 'put ')).not.toContain('temp');
    const after = outer + 'end repeat\n  ';
    expect(choices(after + 'return ')).toContain('i');
    expect(choices(after + 'set ')).not.toContain('item');
    expect(choices(after)).not.toContain('next repeat');
    expect(choices(after)).toContain('end function');
    expect(choices(after + 'return i\nend function\non startMovie\n  put ')).not.toContain('i');
  });

  it('infers the type of repeat counters without assuming a common type for mixed values', () => {
    for (const [source, detail] of [
      ['[1, 2, 3]', 'number'],
      ['["one","two"]', 'text'],
      ['[false,true]', 'boolean'],
      ['[1,#red,"blue"]', 'dynamic'],
      ['[#level:2,#player:"A"]', 'dynamic'],
    ]) {
      const body = 'on startMovie\n  repeat with entry in ' + source + '\n    put ent';
      expect(behaviorCompletions(body, 4, body.length)).toContainEqual(
        expect.objectContaining({ label: 'entry', detail }),
      );
    }
    const numbers = 'on startMovie\n  repeat with entry in [1,2]\n  end repeat\n  ';
    const texts = numbers + 'repeat with entry in ["A","B"]\n    put ent';
    expect(behaviorCompletions(texts, 4, texts.length)).toContainEqual(
      expect.objectContaining({ label: 'entry', detail: 'text' }),
    );
  });

  it('highlights only contextual loop words and leaves legacy repeat counts intact', () => {
    const body = `on startMovie
  local while as number = 1
  local with as number = 2
  repeat while + with
    repeat with item in [1,2]
      if item = 1 then next repeat
    end repeat
    repeat with i = with down to while
      exit repeat
    end repeat
  end repeat
end
on movieStopped
  repeat while not false or true
    exit repeat
  end repeat
end`;
    expect(compileStudioBehavior(body, 4, 'movie')).toMatchObject({ ok: true });
    const lines = highlightBehaviorSource(body, 4);
    const keywords = (line: number) =>
      lines[line]
        .filter((word) => 'kind' in word && word.kind === 'keyword')
        .map((word) => word.text);
    expect(keywords(3)).toEqual(['repeat']);
    expect(keywords(4)).toEqual(['repeat', 'with', 'in']);
    expect(keywords(5)).toEqual(['if', 'then', 'next', 'repeat']);
    expect(keywords(7)).toEqual(['repeat', 'with', 'down', 'to']);
    expect(keywords(8)).toEqual(['exit', 'repeat']);
    expect(keywords(13)).toEqual(['repeat', 'while', 'not', 'false', 'or', 'true']);
    const counts = body.split('repeat while +')[0];
    expect(suggestions(counts, 4)).not.toContain('repeat while');
    expect(highlightBehaviorSource(counts + 'repeat with mod 2', 4)[3]).toContainEqual({
      text: 'with',
      kind: 'word',
    });
    for (const version of [2, 3]) {
      const handler = 'on connectionAdded\n  ';
      expect(suggestions(handler + 'rep', version)).toEqual(['repeat']);
      expect(suggestions(handler + 'repeat ', version)).not.toContain('with');
      expect(suggestions(handler + 'repeat 2\n    ', version)).not.toContain('next repeat');
    }
  });

  it('distinguishes Studio put statements from map calls and suggests expressions', () => {
    const source = 'on startMovie\n  local hits as number = 4\n  ';
    expect(suggestions(source + 'pu', 4)).toContain('put');
    expect(suggestions('on connectionAdded\n  pu', 3)).not.toContain('put');
    expect(suggestions(source + 'put ', 4)).toEqual(
      expect.arrayContaining(['event.frame', 'hits', 'not']),
    );
    expect(suggestions(source + 'put poi', 4)).toContain('point()');
    expect(suggestions(source + 'put (event.', 4)).toContain('event.tick');
    const line = highlightBehaviorSource('put put(data, "key", 2)', 4)[0];
    expect(line.filter(({ text }) => text === 'put')).toEqual([
      { kind: 'keyword', text: 'put' },
      { kind: 'function', text: 'put' },
    ]);
  });

  it('uses the registered fields and actions only in the matching handler and version', () => {
    expect(suggestions('on ')).toEqual(['connectionAdded', 'queueChanged', '"message name"']);
    expect(suggestions('on connectionAdded\n  ')).toContain('set status of');
    expect(suggestions('on connectionAdded\n  ', 1)).not.toContain('set status of');
    expect(suggestions('on connectionAdded\n  ')).not.toContain('send');
    expect(suggestions('on queueChanged\n  ')).toContain('open reserve slot using resource');
    expect(suggestions('on queueChanged\n  ')).not.toContain('set status of');
    expect(suggestions('on queueChanged\n  on ')).toEqual([]);
    expect(suggestions('on connectionAdded\n  set status of event.')).toEqual([
      'event.source',
      'event.target',
    ]);
    expect(suggestions('on queueChanged\n  if queue.')).toEqual([
      'queue.previousLength',
      'queue.length',
    ]);
    expect(suggestions('on "done"\n  send "forward" to node event.target ')).toEqual(['after']);
    expect(suggestions('on "done"\n  send "forward" to node event.target ', 1)).toEqual([]);
    expect(suggestions('on ', 99)).toEqual([]);
  });

  it('filters declared types, block scope and simulation properties', () => {
    expect(suggestions('parameter name as ')).toEqual([
      'text',
      'number',
      'boolean',
      'node',
      'resource',
    ]);
    expect(suggestions('property state as ')).toEqual(['text', 'number', 'boolean']);
    expect(suggestions('property state as ', 1)).toEqual([]);
    const source = `parameter setting as text = "Yes"
property seen as number = 0

on queueChanged
  if queue.length > 10 then
    local branch as number = 1
`;
    expect(suggestions(source + '    set ')).toEqual(['seen', 'branch']);
    expect(suggestions(source + '  else\n    set ')).toEqual(['seen']);
    expect(suggestions(source + '  end if\n  set ')).toEqual(['seen']);
    expect(suggestions('property seen as number = 0\non connectionAdded\n  set ')).toEqual([
      'status',
    ]);
  });

  it('suggests the settings and newly created node in a v3 workflow', () => {
    const source = `parameter anchor as node
on run
  create node "note" named "Follow up" at 240 180 as card
`;
    expect(suggestions('on ', 3)).toContain('run');
    expect(suggestions(source + '  set diagram ', 3)).toEqual([
      '"grid"',
      '"snap"',
      '"rulers"',
      '""',
    ]);
    expect(suggestions(source + '  connect ', 3)).toEqual(['anchor', 'card']);
    expect(suggestions(source + '  connect card to ', 3)).toEqual(['anchor', 'card']);
    expect(suggestions(source + 'end\non connectionAdded\n  connect ', 3)).not.toContain('card');
  });

  it('completes Score authoring only in on run and recalls scene and placement literals', () => {
    const body = `parameter scene as text
on run
  create node "note" named "Card" at 0 0 as card
  create scene "Launch" frames 90
  `;
    const choices = (command: string) => suggestions(body + command, 3);
    expect(choices('create ')).toEqual(['node', 'scene']);
    expect(choices('create scene scene ')).toEqual(['frames']);
    expect(choices('create scene scene frames ')).toEqual(['30']);
    expect(choices('place node ')).toEqual(['card']);
    expect(choices('place node card in scene ')).toEqual(['"Launch"', 'scene', '""']);
    const placed =
      'place node card in scene "Launch" from 10 for 60 frames at 120 160 as "Fly in"\n  ';
    expect(choices(placed + 'keyframe ')).toEqual(['"Fly in"', 'scene', '""']);
    expect(choices(placed + 'keyframe "Fly in" at 1 + 2 ')).toEqual(['position']);
    expect(suggestions('on connectionAdded\n  create ', 3)).toEqual(['node']);
    expect(suggestions('on connectionAdded\n  place ', 3)).toEqual([]);
    expect(suggestions('on frameEntered\n  place ', 4)).not.toContain('node');
    const lines = highlightBehaviorSource(
      body + placed + 'keyframe "Fly in" at 0 position 120 160',
      3,
    );
    expect(lines[0]).toContainEqual({ kind: 'word', text: 'scene' });
    expect(lines[3]).toContainEqual({ kind: 'keyword', text: 'scene' });
    for (const text of ['place', 'in', 'scene', 'for', 'frames'])
      expect(lines[4]).toContainEqual({ kind: 'keyword', text });
    expect(lines[5]).toContainEqual({ kind: 'keyword', text: 'position' });
  });

  it('suggests and highlights v4 decimal Explore operands without reserving the identifier', () => {
    const source = `parameter target as text
parameter decimal as decimal = 0.25
on frameEntered
`;
    expect(suggestions('on ', 4)).toContain('frameEntered');
    expect(suggestions('parameter rate as ', 4)).toContain('decimal');
    expect(suggestions('parameter rate as ', 3)).not.toContain('decimal');
    expect(suggestions(source + '  set control target to ', 4)).toEqual([
      'event.frame',
      'event.tick',
      'event.arrivalOrdinal',
      '0',
      'decimal',
      '0.5',
      'true',
      'false',
      'TRUE',
      'FALSE',
    ]);
    expect(suggestions(source + '  if decimal > ', 4)).toEqual(['decimal', '0.5']);
    for (const operator of ['+', '-', '*', '/']) {
      const options = suggestions(source + '  set control target to decimal ' + operator + ' ', 4);
      expect(options).toEqual(expect.arrayContaining(['event.frame', 'decimal', '0.5']));
      expect(options).not.toContain('true');
    }
    expect(suggestions(source + '  set control target to decimal % ', 4)).toEqual([
      'decimal',
      '0.5',
    ]);
    const lines = highlightBehaviorSource(source + '  set control target to 0.5', 4);
    expect(lines[1]).toContainEqual({ kind: 'word', text: 'decimal' });
    expect(lines[1]).toContainEqual({ kind: 'type', text: 'decimal' });
    expect(lines[3]).toContainEqual({ kind: 'keyword', text: 'control' });
    expect(lines[3]).toContainEqual({ kind: 'number', text: '0.5' });
  });

  it('offers typed decimal properties and globals with literal defaults only in Studio', () => {
    for (const kind of ['property', 'global']) {
      const declaration = kind + ' amount as ';
      expect(suggestions(declaration, 4)).toContain('decimal');
      expect(suggestions(declaration + 'decimal = ', 4)).toEqual(['0.5', 'PI']);
      for (const version of [1, 2, 3]) {
        expect(suggestions(declaration, version)).not.toContain('decimal');
        expect(suggestions(declaration + 'decimal = ', version)).toEqual([]);
      }
    }
    const body =
      'property balance as decimal = -1.25\nglobal rate as decimal = PI\non startMovie\n  ';
    const choices = (expression: string) => suggestions(body + expression, 4);
    expect(choices('set bal')).toEqual(['balance']);
    expect(choices('set rate to bal')).toEqual(['balance']);
    expect(choices('set balance to ')).toEqual(expect.arrayContaining(['rate', '0.5']));
    expect(choices('set balance to ')).not.toContain('event.frame');
    expect(choices('local n as decimal = ra')).toContain('rate');
    expect(choices('local n as number = ba')).not.toContain('balance');
    const [property, global] = highlightBehaviorSource(body, 4);
    for (const line of [property, global])
      expect(line).toContainEqual({ kind: 'type', text: 'decimal' });
    expect(property).toContainEqual({ kind: 'number', text: '-1.25' });
    expect(global).toContainEqual({ kind: 'keyword', text: 'PI' });
  });

  it('follows VNS4 boolean groups, comparisons and logical operators at the current depth', () => {
    const source = `parameter active as boolean
on spriteKey
  `;
    const options = (expression: string) => suggestions(source + 'if ' + expression, 4);
    expect(options('n')).toContain('not');
    expect(options('not ')).toContain('(');
    expect(options('active == (event.repeat ')).toContain('or');
    expect(options('active o')).toEqual(['or']);
    expect(options('active or not ')).toEqual(
      expect.arrayContaining(['active', 'event.repeat', 'event.frame']),
    );
    expect(options('not event.phase == ')).toEqual(expect.arrayContaining(['"down"', '"up"']));
    expect(options('event.frame > 1 or not (event.repeat ')).toEqual(
      expect.arrayContaining(['and', 'or', ')']),
    );
    expect(options('event.frame > 1 or not (event.repeat ')).not.toContain('then');
    expect(options('not (event.frame > 2 and (event.repeat or active)) ')).toEqual(
      expect.arrayContaining(['then', 'and', 'or']),
    );
    expect(options('not (event.frame + 2) ')).toContain('>');
    expect(options('active or not keyPressed(')).toContain('"Space"');
    expect(options('active or not keyPressed(event.code) ')).toContain('then');
    expect(options('event.repeat or max(event.frame, 3) > ')).not.toContain('event.repeat');
    expect(options('event.repeat or (event.frame + 1) > ')).toContain('event.frame');
  });

  it('offers typed operators outside if and carries boolean argument types past commas', () => {
    const helper = `function verify(flag as boolean, n as number) as boolean
  `;
    expect(suggestions(helper + 'return ', 4)).toContain('not');
    expect(suggestions(helper + 'return not flag or (n < 3 ', 4)).toContain(')');
    expect(suggestions(helper + 'return flag ', 4)).not.toContain('then');
    const source =
      'property enabled as boolean = false\n' +
      helper +
      `return flag
end function
on spriteKey
  `;
    const options = (body: string) => suggestions(source + body, 4);
    for (const start of [
      'local ok as boolean = ',
      'set enabled to ',
      'set editable of sprite to ',
      'set editShortCutsEnabled to ',
      'puppetSprite 2, ',
      'local ok as boolean = verify(',
    ]) {
      expect(options(start), start).toContain('not');
      expect(options(start + 'event.repeat '), start).toContain('or');
      expect(options(start + 'event.repeat '), start).not.toContain('then');
    }
    expect(
      options('local checks as list of boolean = []\n  set checks to append(checks, '),
    ).toContain('not');
    expect(options('local checks as list of boolean = []\n  if at(checks, 1) ')).toContain('or');
    expect(options('if verify(not event.repeat ')).toContain(',');
    expect(options('if verify(not event.repeat ')).not.toContain('then');
    expect(options('if verify(event.repeat or event.frame > 1, ')).toContain('event.frame');
    expect(options('if verify(event.repeat or event.frame > 1, ')).not.toContain('not');
    expect(options('if verify(event.repeat or event.frame > 1, 2) ')).toContain('then');
    expect(options('local label as text = ')).not.toContain('not');
    expect(options('local numberValue as number = ')).not.toContain('not');
    const methods = [
      {
        id: 'helper',
        version: 4,
        source: 'parent\nfunction check(flag as boolean) as boolean\n  return flag\nend function',
      },
    ];
    const draft =
      'instance box = new "helper"\non spriteKey\n  call "check", box, not event.repeat ';
    expect(
      behaviorCompletions(draft, 4, draft.length, 'sprite', methods).map(({ label }) => label),
    ).toContain('or');
  });

  it('recognizes logical words without reserving variables or functions named or and not', () => {
    const source = `parameter or as boolean
on spriteStep
  if not (or or not or) then
    local not as boolean = or
    set not to not or or
  end if
  if not or then
  end if
end`;
    const impulse =
      'property or as number = 17\non frameEntered\n  apply impulse 1 or to body "track"';
    expect(highlightBehaviorSource(impulse, 4)[2]).toContainEqual({ kind: 'word', text: 'or' });
    const lines = highlightBehaviorSource(source, 4);
    const logical = (line: number) =>
      lines[line]
        .filter(({ text }) => text === 'not' || text === 'or')
        .map((token) => ('kind' in token ? token.kind : ''));
    expect(logical(0)).toEqual(['word']);
    expect(logical(2)).toEqual(['keyword', 'word', 'keyword', 'keyword', 'word']);
    expect(logical(3)).toEqual(['word', 'word']);
    expect(logical(4)).toEqual(['word', 'word', 'keyword', 'word']);
    expect(logical(6)).toEqual(['keyword', 'word']);
    const local = source.slice(0, source.indexOf('    set not'));
    expect(suggestions(local + '    if not ', 4)).toContain('then');
    const functions = `function not(value as boolean) as boolean
  return value
end function
function or(value as boolean) as boolean
  return not(value)
end function
on spriteKey
  if or(event.repeat) or not(false) then`;
    expect(
      highlightBehaviorSource(functions, 4)
        .at(-1)
        ?.filter(({ text }) => text === 'or' || text === 'not'),
    ).toEqual([
      { kind: 'function', text: 'or' },
      { kind: 'keyword', text: 'or' },
      { kind: 'function', text: 'not' },
    ]);
    const handler = functions.slice(0, functions.lastIndexOf('  if'));
    expect(suggestions(handler + '  if not(event.repeat) ', 4)).toContain('or');
    expect(suggestions(handler + '  if or(event.repeat) ', 4)).toContain('then');
  });

  it('keeps VNS1 through 3 conditions unchanged', () => {
    for (const version of [1, 2, 3]) {
      const source = 'on queueChanged\n  if ';
      expect(suggestions(source, version)).not.toContain('not');
      expect(suggestions(source + 'true ', version)).not.toContain('or');
      const highlighted = highlightBehaviorSource(source + 'not true or false then', version)[1];
      for (const text of ['not', 'or']) expect(highlighted).toContainEqual({ kind: 'word', text });
    }
  });

  it('completes fractional physics components including optional angular velocity', () => {
    const source = `parameter target as text
parameter strength as decimal = 0.25
on frameEntered
`;
    expect(suggestions(source + '  apply impulse ', 4)).toContain('strength');
    expect(suggestions(source + '  apply force strength ', 4)).toContain('0.5');
    expect(suggestions(source + '  set velocity 0.5 strength ', 4)).toEqual(['of', 'angular']);
    expect(suggestions(source + '  set velocity 0.5 strength angular ', 4)).toContain('0.5');
    expect(suggestions(source + '  set velocity 0.5 strength angular -0.25 ', 4)).toEqual(['of']);
  });

  it('scopes Studio function arguments and local assignments to the function body', () => {
    const source = `parameter maxPoints as number = 20
property scores as list of number = []
function bonus(value as number, amount as number) as number
  local total as number = (value + amount) * 2
`;
    expect(suggestions('', 4)).toContain('function');
    expect(suggestions('', 3)).not.toContain('function');
    expect(suggestions('function bonus(value as ', 4)).toContain('number');
    expect(suggestions('function bonus(value as number) ', 4)).toEqual(['as']);
    expect(suggestions(source + '  set ', 4)).toEqual(['the', 'value', 'amount', 'total']);
    expect(suggestions(source + '  ', 4)).toContain('return');
    expect(suggestions(source + '  ', 4)).not.toContain('signal score');
    expect(suggestions(source + '  return am', 4)).toEqual(['amount']);
    expect(suggestions(source + '  return maxP', 4)).toEqual([]);
    expect(suggestions(source + '  return event.', 4)).toEqual([]);
    expect(suggestions(source + '  end ', 4)).toEqual(['function']);
    const handler = source + '  return total\nend function\non frameEntered\n';
    expect(suggestions(handler + '  set ', 4)).toContain('scores');
    expect(suggestions(handler + '  set ', 4)).not.toContain('total');
    expect(suggestions(handler + '  set scores to sorted(append(scores, bo', 4)).toEqual([
      'bonus()',
      'bottom()',
    ]);
    expect(suggestions(handler + '  local answer as number = bonus(2, maxP', 4)).toEqual([
      'maxPoints',
    ]);
    expect(suggestions(handler + '  local answer as number = (event.frame - 1) * maxP', 4)).toEqual(
      ['maxPoints'],
    );
    expect(suggestions(handler + '  local label as text = bo', 4)).toEqual([]);
  });

  it('completes typed collection declarations and built-in arguments in a Studio draft', () => {
    expect(suggestions('property scores as ', 4)).toContain('list of');
    expect(suggestions('property scores as list of ', 4)).toContain('decimal');
    expect(suggestions('property scores as list of number = ', 4)).toEqual(['[]']);
    expect(suggestions('property scores as map of text = ', 4)).toEqual(['{}']);
    expect(suggestions('parameter scores as ', 4)).not.toContain('map of');
    expect(suggestions('property scores as ', 2)).not.toContain('list of');
    const source = `property scores as map of number = {}
on frameEntered
  local names as list of text = keys(scores)
`;
    expect(suggestions(source + '  set scores to pu', 4)).toEqual(['put()']);
    expect(suggestions(source + '  set scores to put(sc', 4)).toEqual(['scores']);
    expect(suggestions(source + '  set scores to put(scores, event.', 4)).toEqual([
      'event.sceneId',
    ]);
    expect(suggestions(source + '  set scores to put(scores, at(names, 1), event.', 4)).toContain(
      'event.tick',
    );
    expect(suggestions(source + '  set names to app', 4)).toEqual(['append()']);
    expect(suggestions(source + '  set names to append(na', 4)).toEqual(['names']);
    expect(suggestions(source + '  set names to append(names, sam', 4)).toEqual([]);
    expect(suggestions(source + '  local n as number = co', 4)).toEqual(['count()']);
    expect(suggestions(source + '  set names to append(names, "co', 4)).toEqual([]);
  });

  it('distinguishes Studio symbols from comments, types and similarly named variables', () => {
    const body = 'property status as symbol = #Ready\non startMovie\n  ';
    const choices = (line: string) => suggestions(body + line, 4);
    for (const prefix of [
      'property status as ',
      'global status as ',
      'function pick(tag as ',
      body + 'local state as ',
      'property states as list of ',
      'global flags as map of ',
    ])
      expect(suggestions(prefix, 4)).toContain('symbol');
    expect(suggestions('parameter status as ', 4)).not.toContain('symbol');
    expect(suggestions('property state as symbol = ', 4)).toContain('#ready');
    expect(suggestions('property tags as list of symbol = [', 4)).toContain('#ready');
    expect(choices('local state as symbol = sy')).toEqual(['symbol()']);
    expect(choices('put symbol(')).toContain('""');
    expect(choices('put symbol(')).not.toContain('status');
    expect(choices('put symbolP(')).toEqual(expect.arrayContaining(['status', 'VOID']));
    expect(choices('put "hello".sym')).toContain('symbol');
    expect(choices('put #Ready.sym')).toEqual(['symbolP']);
    expect(choices('put status.il')).toEqual(['ilk']);
    expect(choices('if status == #R')).toContain('#Ready');
    expect(choices('put ilk(status, #s')).toEqual(expect.arrayContaining(['#string', '#symbol']));
    expect(choices('if ilk(status, #symbol) ')).toContain('then');
    expect(choices('if status.symbolP ')).toContain('then');
    expect(choices('put status #comment')).toEqual([]);
    const source = body + '#comment\n  local symbol as symbol = #Åska\n  put symbol.symbolP #ok';
    const lines = highlightBehaviorSource(source, 4);
    expect(lines.map((line) => line.map(({ text }) => text).join('')).join('\n')).toBe(source);
    expect(lines[2]).toContainEqual({ kind: 'comment', text: '#comment' });
    expect(lines[3]).toContainEqual({ kind: 'word', text: 'symbol' });
    expect(lines[3]).toContainEqual({ kind: 'type', text: 'symbol' });
    expect(lines[3]).toContainEqual({ kind: 'string', text: '#Åska' });
    expect(lines[4]).toContainEqual({ kind: 'function', text: 'symbolP' });
    expect(lines[4]).toContainEqual({ kind: 'comment', text: '#ok' });
  });

  it('infers set-to locals and their list keys exactly like set with an equals sign', () => {
    const body = (separator: string) => `on startMovie
  set person ${separator} [#name:"Ada",#score:8]
  set points ${separator} person.score
  set winners ${separator} list("Ada","Jo")
  set mode ${separator} #Active
  set level ${separator} the traceLoad
  `;
    const choices = (line: string) => suggestions(body('to') + line, 4);
    for (const line of [
      'put person.',
      'put winners.',
      'put ',
      'set ',
      'set points to ',
      'append winners, ',
    ]) {
      expect(choices(line), line).toEqual(suggestions(body('=') + line, 4));
    }
    expect(choices('put person.')).toEqual(expect.arrayContaining(['name', 'score']));
    expect(choices('put winners.')).toContain('getLast');
    expect(choices('local n as number = ')).toEqual(expect.arrayContaining(['level', 'points']));
    expect(choices('local tag as symbol = ')).toContain('mode');
    expect(choices('set another to poi')).toContain('points');
    expect(choices('set another to [#n: ')).toContain('points');
    expect(highlightBehaviorSource(body('to') + 'put person.score', 4).at(-1)).toEqual(
      expect.arrayContaining([
        { kind: 'word', text: 'person' },
        { kind: 'word', text: 'score' },
      ]),
    );
  });

  it('keeps new set-to variables in their function or handler block and out of older versions', () => {
    const helper = 'function twice(n as number) as number\n  set doubled to n + n\n  ';
    expect(suggestions(helper + 'return dou', 4)).toEqual(['doubled']);
    const handler = helper + 'return doubled\nend function\non frameEntered\n  ';
    expect(suggestions(handler + 'put dou', 4)).not.toContain('doubled');
    const block = handler + 'if true then\n    set temporary to event.frame\n    ';
    expect(suggestions(block + 'put temp', 4)).toContain('temporary');
    expect(suggestions(block + 'else\n  put temp', 4)).not.toContain('temporary');
    expect(suggestions(block + 'end if\n  put temp', 4)).not.toContain('temporary');
    for (const version of [1, 2, 3]) {
      const source = 'on connectionAdded\n  set fresh to 1\n  set fr';
      expect(suggestions(source, version)).not.toContain('fresh');
    }
  });

  it('keeps Studio command targets out of implicit set-to declarations', () => {
    const body = `on startMovie
  set mouseDownScript to "tap"
  set mouseUpScript to "release"
  set keyDownScript to "press"
  set keyUpScript to "release"
  set fieldFocus to "score"
  set editShortCutsEnabled to FALSE
  set itemDelimiter to "|"
  set timeout to 1000 ms using keyboard
  set the floatPrecision to 2
  set the trace to TRUE
  set control "speed" to 4
  `;
    const reads = suggestions(body + 'put ', 4);
    for (const name of [
      'mouseDownScript',
      'mouseUpScript',
      'keyDownScript',
      'keyUpScript',
      'fieldFocus',
      'editShortCutsEnabled',
      'itemDelimiter',
      'timeout',
      'the',
      'control',
    ])
      expect(reads, name).not.toContain(name);
    const existing = 'on startMovie\n  local fieldFocus as number = 2\n  set fieldFocus to 4\n  ';
    expect(suggestions(existing + 'local n as number = field', 4)).toContain('fieldFocus');
    expect(suggestions(existing + 'local title as text = field', 4)).not.toContain('fieldFocus');
  });

  it('keeps movie declarations out of functions while preserving argument and local types', () => {
    const body = `property balance as number = 0
global rate as number = 1
parameter input as number
function compute(amount as number) as number
  set balance to 4
  set rate to 6
  set input to 9
  set timeout to 10
  set itemDelimiter to "|"
  set keyUpScript to "release"
  set fieldFocus to "score"
  set editShortCutsEnabled to FALSE
  local mouseDownScript as number = 1
  set mouseDownScript to 2
  set total to amount + mouseDownScript
  `;
    const assignable = suggestions(body + 'set ', 4);
    expect(assignable.sort()).toEqual(['amount', 'mouseDownScript', 'the', 'total']);
    const reads = suggestions(body + 'return ', 4);
    expect(reads).toEqual(expect.arrayContaining(['mouseDownScript', 'total', 'amount']));
    for (const name of ['balance', 'rate', 'input', 'timeout']) expect(reads).not.toContain(name);
  });

  it('does not infer set-to locals for globals in linked parent scripts', () => {
    const definitions = [
      { id: 'Base', version: 4, source: 'parent\nglobal log as text = ""' },
      { id: 'Child', version: 4, source: 'parent extends "Base"' },
    ];
    const labels = (source: string, kind: 'movie' | 'parent') =>
      behaviorCompletions(source, 4, source.length, kind, definitions).map(({ label }) => label);
    const parent = 'parent extends "Child"\nfunction readLog() as text\n  ';
    expect(labels(parent + 'set log to "missing"\n  return lo', 'parent')).not.toContain('log');
    const instance = 'instance child = new "Child"\n';
    const handler = instance + 'on startMovie\n  ';
    expect(labels(handler + 'set log to "missing"\n  put lo', 'movie')).not.toContain('log');
    for (const assignment of [
      'log = ""',
      'set log = ""',
      'local log as text = ""\n  set log to "ok"',
    ])
      expect(labels(handler + assignment + '\n  put lo', 'movie')).toContain('log');
    expect(
      labels(instance + 'global log as text = ""\non startMovie\n  put lo', 'movie'),
    ).toContain('log');
  });

  it('offers typed readers, one-based indices and assignments for linear lists', () => {
    const body = `property scores as list of number = []
global modes as list of symbol = [#fast,#slow]
on startMovie
  selected = #fast
  set names = list("Bee","Ant")
  chosen = modes[1]
  local pos as number = 1
  `;
    const choices = (line: string) => suggestions(body + line, 4);
    expect(choices('scores = li')).toContain('list()');
    expect(choices('local flags as list of symbol = li')).toContain('list()');
    expect(choices('local flags as list of symbol = [#fast, ')).toContain('selected');
    expect(choices('set scores to [')).not.toContain('selected');
    expect(choices('put list(#fast, ')).toContain('selected');
    expect(choices('put list(#fast, ')).not.toContain('pos');
    expect(choices('put scores.')).toEqual(
      expect.arrayContaining([
        'getLast',
        'getAt()',
        'getPos()',
        'getOne()',
        'count',
        'duplicate()',
        'findPosNear()',
        'max',
        'min()',
      ]),
    );
    expect(choices('put modes.')).not.toContain('max');
    expect(choices('put scores.')).not.toContain('deleteAt()');
    expect(choices('put names.')).toContain('getLast');
    expect(choices('put [1,2].ge')).toContain('getOne()');
    expect(choices('put list(1,2).co')).toContain('count');
    for (const expr of ['getAt(modes, ', 'modes.getAt(', 'modes[']) {
      expect(choices('put ' + expr)).toEqual(expect.arrayContaining(['pos', '1']));
      expect(choices('put ' + expr)).not.toContain('0');
    }
    expect(choices('put modes[pos ')).toEqual([']']);
    expect(choices('put modes.getPos(')).toEqual(expect.arrayContaining(['selected', 'chosen']));
    expect(choices('put modes.getPos(')).not.toContain('pos');
    expect(choices('put getOne([#fast,#slow], ')).toContain('selected');
    expect(choices('if modes[1] == ')).toContain('selected');
    expect(choices('if modes.getLast == ')).toContain('selected');
    expect(choices('if modes.getAt(2).symbolP ')).toContain('then');
    expect(choices('if scores.count ')).toContain('>');
    expect(choices('if scores.max() ')).toContain('>');
    expect(choices('if scores.min ')).toContain('>');
    expect(choices('put min(1, 2, ')).toContain('pos');
    expect(choices('put min(1, 2, ')).not.toContain('selected');
    const partial = body + 'put scores.ge';
    const source = partial + 'X(2)';
    const fix = behaviorCompletions(source, 4, partial.length).find(
      ({ label }) => label === 'getAt',
    )!;
    expect(source.slice(0, fix.from) + fix.label + source.slice(fix.to)).toBe(
      body + 'put scores.getAt(2)',
    );
  });

  it('offers mixed and property lists only in Studio declarations that can store them', () => {
    for (const prefix of [
      'property player as ',
      'global player as ',
      'on startMovie\n  local player as ',
    ]) {
      expect(suggestions(prefix, 4)).toEqual(
        expect.arrayContaining(['list', 'list of', 'propList']),
      );
    }
    expect(suggestions('parameter player as ', 4)).not.toContain('propList');
    for (const version of [1, 2, 3]) {
      expect(suggestions('property player as ', version)).not.toContain('propList');
      expect(suggestions('on startMovie\n  put getP', version)).not.toContain('getProp()');
    }
    expect(suggestions('global players as list = ', 4)).toEqual(['[]']);
    expect(suggestions('property player as propList = ', 4)).toEqual(['[:]']);
    expect(suggestions('property player as propList = [', 4)).toEqual(['#ready', '""']);
    expect(suggestions('property player as propList = [#name ', 4)).toEqual([':']);
    expect(suggestions('property player as propList = [#stats:', 4)).toEqual(
      expect.arrayContaining(['[]', '[:]', '#ready', '""', '0']),
    );
    const body = 'on startMovie\n  pos = 4\n  local items as list = [#red, ';
    expect(suggestions(body, 4)).toEqual(expect.arrayContaining(['pos', '""', '[:]']));
  });

  it('follows property keys through mixed, nested and indexed Studio lists', () => {
    const body = `property player as propList = [#name:"Johan", #score:100, #stats:[[#amount:3]], "full name":"Johan"]
on startMovie
  person = [#age:4]
  mixed = [1,#red,"blue"]
  pos = 3
  `;
    const choices = (line: string) => suggestions(body + line, 4);
    expect(choices('put player.')).toEqual(
      expect.arrayContaining([
        'name',
        'score',
        'stats',
        'getProp()',
        'getPropAt()',
        'getaProp()',
        'getAProp()',
        'findPos()',
        'count',
        'duplicate()',
      ]),
    );
    expect(choices('put player.')).not.toContain('setProp()');
    expect(choices('put person.ag')).toEqual(['age']);
    expect(choices('put getProp(')).toContain('person');
    expect(choices('put getProp(')).not.toContain('mixed');
    expect(choices('put mixed.')).toContain('getAt()');
    expect(choices('put mixed.')).not.toContain('getProp()');
    expect(choices('put [#age:3].ag')).toEqual(['age']);
    for (const expr of ['player.stats[1]', 'player[#stats][1]', 'player[3][1]']) {
      expect(choices('put ' + expr + '.am')).toEqual(['amount']);
      expect(choices('put ' + expr + '.amount.')).toContain('abs');
    }
    expect(choices('put player.name.')).toContain('length');
    expect(choices('put player.getProp(#name).')).toContain('length');
    expect(choices('put player.getProp(')).toContain('"full name"');
    expect(choices('put player.')).not.toContain('full name');
    expect(choices('set player.')).toEqual(['name', 'score', 'stats']);
    expect(choices('put player[')).toEqual(expect.arrayContaining(['#score', '1', 'pos', '""']));
    expect(choices('put mixed[')).not.toContain('#score');
    for (const expr of ['player.getAt(', 'player.getPropAt(', 'getPropAt(player, ']) {
      expect(choices('put ' + expr)).toEqual(expect.arrayContaining(['1', 'pos']));
      expect(choices('put ' + expr)).not.toContain('0');
    }
    const partial = body + 'put player.sc';
    const source = partial + 'X.float';
    const fix = behaviorCompletions(source, 4, partial.length).find(
      ({ label }) => label === 'score',
    )!;
    expect(source.slice(0, fix.from) + fix.label + source.slice(fix.to)).toBe(
      body + 'put player.score.float',
    );
  });

  it('distinguishes property list commands, names, positions and values', () => {
    const body = `property player as propList = [#score:100]
on startMovie
  mixed = [1,#red,"blue"]
  pos = 3
  `;
    const choices = (line: string) => suggestions(body + line, 4);
    expect(choices('player.')).toEqual(
      expect.arrayContaining([
        'score',
        'setProp()',
        'setaProp()',
        'setAProp()',
        'addProp()',
        'deleteProp()',
        'setAt()',
        'deleteOne()',
        'sort()',
      ]),
    );
    expect(choices('player.')).not.toContain('append()');
    expect(choices('setProp ')).toEqual(['player']);
    expect(choices('append ')).toEqual(['mixed']);
    for (const line of [
      'put getProp(player, ',
      'put player.getaProp(',
      'player.setAProp(',
      'setProp player, ',
      'deleteProp player, ',
    ]) {
      expect(choices(line)).toEqual(expect.arrayContaining(['#score', '""']));
      expect(choices(line)).not.toContain('pos');
    }
    for (const line of [
      'player.score = ',
      'player[#score] = ',
      'player.setProp(#score, ',
      'setAt mixed, 1, ',
    ]) {
      expect(choices(line)).toEqual(expect.arrayContaining(['pos', '""', '[:]']));
    }
    const source =
      body +
      'player.setProp(#score, 3)\n  addProp player, #next, #ready\n  put player.getProp(#score)';
    const lines = highlightBehaviorSource(source, 4);
    expect(lines.map((line) => line.map((token) => token.text).join('')).join('\n')).toBe(source);
    expect(lines[0]).toContainEqual({ kind: 'type', text: 'propList' });
    expect(lines[0]).toContainEqual({ kind: 'string', text: '#score' });
    expect(lines.at(-3)).toContainEqual({ kind: 'keyword', text: 'setProp' });
    expect(lines.at(-2)).toContainEqual({ kind: 'keyword', text: 'addProp' });
    expect(lines.at(-1)).toContainEqual({ kind: 'function', text: 'getProp' });
  });

  it('resolves command arguments from the writable list and keeps add body available', () => {
    const body = `property modes as list of symbol = []
property modesByKey as map of symbol = {}
on startMovie
  selected = #fast
  scores = [2,3]
  pos = 2
  `;
    const choices = (line: string) => suggestions(body + line, 4);
    const commands = ['add', 'addAt', 'append', 'setAt', 'sort', 'deleteOne', 'deleteAt'];
    expect(choices('modes.')).toEqual(expect.arrayContaining(commands.map((name) => name + '()')));
    expect(choices('modes.')).not.toContain('getAt()');
    for (const name of commands) {
      expect(choices(name + ' ')).toEqual(expect.arrayContaining(['modes', 'scores']));
      expect(choices(name + ' ')).not.toContain('modesByKey');
    }
    expect(choices('add ')).toContain('body');
    expect(choices('add body ')).toContain('""');
    expect(choices('modes[pos ')).toEqual([']']);
    for (const line of [
      'modes[',
      'set modes[',
      'deleteAt modes, ',
      'setAt modes, ',
      'modes.addAt(',
      'modes.deleteProp(',
      'deleteProp scores, ',
      'put modes.getAProp(',
      'put getaProp(scores, ',
    ]) {
      expect(choices(line)).toEqual(expect.arrayContaining(['1', 'pos']));
      expect(choices(line)).not.toContain('selected');
    }
    for (const line of [
      'modes[2] = ',
      'set modes[2] to ',
      'set modes[2] = ',
      'add modes, ',
      'setAt modes, 2, ',
      'modes.addAt(max(1,2), ',
      'modes.append(',
      'deleteOne modes, ',
    ]) {
      expect(choices(line)).toContain('selected');
      expect(choices(line)).not.toContain('pos');
    }
    const lines = highlightBehaviorSource(
      body + 'sort scores\n  scores.addAt(2, 4)\n  put scores.getLast',
      4,
    );
    expect(lines.at(-3)).toContainEqual({ kind: 'keyword', text: 'sort' });
    expect(lines.at(-2)).toContainEqual({ kind: 'keyword', text: 'addAt' });
    expect(lines.at(-1)).toContainEqual({ kind: 'function', text: 'getLast' });
  });

  it('preserves qualified calls, shadowed functions and pre-Studio comments', () => {
    const body =
      'function getAt(item as text) as text\n  return item\nend function\non startMovie\n  nums = [1,2]\n  ';
    expect(suggestions(body + 'put getAt(', 4)).not.toContain('nums');
    expect(suggestions(body + 'put nums.getAt(', 4)).toContain('1');
    expect(highlightBehaviorSource(body + 'put tools.getAt("abc")', 4).at(-1)).toContainEqual({
      kind: 'function',
      text: 'tools.getAt',
    });
    for (const v of [1, 2, 3]) {
      expect(suggestions('property flag as ', v)).not.toContain('symbol');
      expect(suggestions('on queueChanged\n  ad', v)).not.toContain('addAt');
      expect(highlightBehaviorSource('put #sample', v)[0]).toContainEqual({
        kind: 'comment',
        text: '#sample',
      });
    }
  });

  it('keeps existing arguments and follows calls in conditions and Studio actions', () => {
    const source = `parameter destination as text
parameter label as text = "ready"
property scores as list of number = []
on spriteActivated
`;
    const typo = source + '  set scores to sord(scores)';
    const [option] = behaviorCompletions(typo, 4, typo.indexOf('sord') + 3, 'sprite');
    const next = typo.slice(0, option.from) + option.label + typo.slice(option.to);
    expect(next).toBe(typo.replace('sord', 'sorted'));
    expect(suggestions(source + '  if count(scores) ', 4)).toContain('>');
    expect(suggestions(source + '  if scores ', 4)).toEqual([]);
    expect(suggestions(source + '  apply force max(2, 1) (3 - 1) * 2 ', 4)).toEqual(['to']);
    expect(suggestions(source + '  send "reset" to sprite ', 4)).toEqual(['destination']);
    expect(suggestions(source + '  go to marker ', 4)).toEqual(['destination']);
    expect(
      suggestions(source + '  send "reset" to sprite destination after count(scores) ', 4),
    ).toEqual(['ticks']);
  });

  it('scopes exitFrame and its Score actions to handlers without reserving user identifiers', () => {
    const complete = (text: string) =>
      behaviorCompletions(text, 4, text.length, 'frame').map(({ label }) => label);
    const prefix = 'parameter frame as number\nparameter loop as text\nOn EXiTFrame\n  ';
    expect(complete('On ex')).toEqual(['exitFrame']);
    expect(complete(prefix + 'End ')).toEqual(['exitFrame']);
    expect(complete(prefix + 'go ')).toEqual(expect.arrayContaining(['to', 'the', 'loop']));
    expect(complete(prefix + 'go to ')).toEqual(expect.arrayContaining(['frame', 'marker', 'the']));
    for (const start of ['go the ', 'go to the '])
      expect(complete(prefix + start)).toEqual(['frame']);
    expect(complete(prefix + 'go to frame ')).toEqual(
      expect.arrayContaining(['frame', 'event.frame', '0']),
    );
    expect(complete(prefix + 'go to frame ')).not.toContain('loop');
    expect(complete(prefix + 'go to marker ')).toEqual(['loop']);
    expect(complete(prefix + 'End exitFrame\n  go ')).toEqual([]);
    expect(complete('on frameEntered\n  go ')).toEqual([]);
    expect(suggestions('parent\nfunction exitFrame() as number\n  go ', 4)).toEqual([]);
    const lines = highlightBehaviorSource(
      prefix + 'go to frame frame\n  go the frame\n  go to the frame\n  go loop\nEnd exitFrame',
      4,
    );
    expect(lines[2]).toContainEqual({ kind: 'event', text: 'EXiTFrame' });
    expect(lines[3]).toContainEqual({ kind: 'keyword', text: 'frame' });
    expect(lines[3]).toContainEqual({ kind: 'word', text: 'frame' });
    expect(lines[4]).toContainEqual({ kind: 'keyword', text: 'the' });
    expect(lines[5]).toContainEqual({ kind: 'keyword', text: 'the' });
    expect(lines[6]).toContainEqual({ kind: 'keyword', text: 'loop' });
    expect(lines[7]).toContainEqual({ kind: 'event', text: 'exitFrame' });
  });

  it('completes decimal tempo reads and only shows steps in supported Score handlers', () => {
    const body = 'parameter increment as number\non frameEntered\n  ';
    const choices = (command: string) => suggestions(body + command, 4);
    expect(choices('step score ')).toEqual(['forward', 'backward']);
    expect(choices('resume ')).toEqual(['gif', 'sound', 'score']);
    expect(choices('hold ')).toEqual(['score']);
    expect(suggestions('on exitFrame\n  step ', 4)).toEqual([]);
    expect(choices('puppetTempo ')).toEqual(
      expect.arrayContaining(['0', '7.5', '30', 'frameTempo()', 'the frameTempo']),
    );
    expect(choices('puppetTempo ')).not.toContain('0.5');
    expect(choices('puppetTempo the ')).toEqual(expect.arrayContaining(['frameTempo', 'frame']));
    expect(choices('puppetTempo the ')).not.toContain('time');
    expect(choices('puppetTempo the frameTempo + ')).toContain('increment');
    expect(choices('local fps as decimal = fra')).toContain('frameTempo()');
    const lines = highlightBehaviorSource(
      body + 'puppetTempo the frameTempo\n  resume score\nend',
      4,
    );
    for (const text of ['puppetTempo', 'the', 'frameTempo'])
      expect(lines[2]).toContainEqual({ kind: 'keyword', text });
    expect(lines[3]).toContainEqual({ kind: 'keyword', text: 'resume' });
  });

  it('completes Studio clock reads by type and keeps each read together in commands', () => {
    const body = 'on startMovie\n  ';
    const choices = (command: string) => suggestions(body + command, 4);
    const numbers = [
      'floatPrecision',
      'frame',
      'keyCode',
      'milliseconds',
      'number of chars in',
      'number of items in',
      'number of lines in',
      'number of words in',
      'randomSeed',
      'sqrt of',
      'ticks',
      'timeoutLapsed',
      'timeoutLength',
      'timer',
      'traceLoad',
    ];
    const formats = ['short', 'long', 'abbreviated', 'abbrev', 'abbr'];
    const dates = ['date', 'time', ...formats.flatMap((form) => [form + ' date', form + ' time'])];
    const texts = [
      ...dates,
      'itemDelimiter',
      'key',
      'keyPressed',
      'timeoutScript',
      'traceLogFile',
      'last char of',
      'last word of',
      'last item of',
      'last line of',
    ];
    expect(choices('put ')).toEqual(
      expect.arrayContaining([...numbers, ...dates].map((name) => 'the ' + name)),
    );
    expect(choices('local n as number = the ').sort()).toEqual(numbers);
    expect(choices('local t as text = the ').sort()).toEqual(texts.sort());
    expect(choices('local fps as decimal = the ').sort()).toEqual(['frameTempo', 'sqrt of']);
    for (const form of formats) {
      expect(choices('put the ' + form + ' ').sort()).toEqual(['date', 'time']);
      expect(choices('put the ' + form + ' d')).toEqual(['date']);
    }
    expect(choices('if the ticks > the ').sort()).toEqual(numbers);
    expect(choices('if the long date ')).toEqual(['=', '==', '!=', 'contains', 'starts']);
    expect(choices('start timer "blink" every the milliseconds ')).toContain('ms');
    const source = body + 'put the long timx';
    const [option] = behaviorCompletions(source, 4, source.length - 1);
    expect(source.slice(0, option.from) + option.label + source.slice(option.to)).toBe(
      body + 'put the long time',
    );
    const lines = highlightBehaviorSource(
      body + 'put the abbr date\n  start timer "blink" every the milliseconds ms\n  startTimer',
      4,
    );
    for (const text of ['the', 'abbr', 'date'])
      expect(lines[1]).toContainEqual({ kind: 'keyword', text });
    for (const text of ['the', 'milliseconds', 'ms'])
      expect(lines[2]).toContainEqual({ kind: 'keyword', text });
    expect(lines[3]).toContainEqual({ kind: 'keyword', text: 'startTimer' });
    expect(choices('startT')).toEqual(['startTimer']);
    expect(choices('put startT')).toEqual([]);
  });

  it('offers typed dates, literals, constructors and the system clock in Studio', () => {
    for (const prefix of [
      'property due as ',
      'global due as ',
      'function next(d as ',
      'function next(d as date) as ',
      'on startMovie\n  local due as ',
    ])
      expect(suggestions(prefix, 4)).toContain('date');
    for (const prefix of [
      'parameter due as ',
      'global entries as list of ',
      'property entries as map of ',
    ])
      expect(suggestions(prefix, 4)).not.toContain('date');
    for (const version of [1, 2, 3])
      expect(suggestions('property due as ', version)).not.toContain('date');
    expect(suggestions('global due as date = ', 4)).toEqual(['date(2000, 1, 1)']);
    expect(suggestions('property deadlines as list = [', 4)).toContain('date(2000, 1, 1)');
    const body = 'on startMovie\n  ';
    const choices = (line: string) => suggestions(body + line, 4);
    expect(choices('local due as date = ')).toEqual(
      expect.arrayContaining(['the systemDate', 'date()']),
    );
    expect(choices('local due as date = the ')).toEqual(['systemDate']);
    expect(choices('put date(')).toEqual(expect.arrayContaining(['20000101', '"20000101"']));
    expect(choices('put date(1998, ')).toContain('1');
    expect(choices('put date(1998, 6, ')).toContain('1');
    expect(choices('put ilk(the systemDate, #d')).toEqual(['#date']);
    const source = body + 'put dat';
    const match = behaviorCompletions(source, 4, source.length).find(
      ({ label }) => label === 'date()',
    );
    expect(match?.detail).toContain('YYYYMMDD');
    expect(match?.detail).toContain('year, month, day');
    const helper = 'function date(a as number) as text\n  return "custom"\nend function\n';
    expect(suggestions(helper + body + 'local due as date = dat', 4)).toEqual([]);
    expect(suggestions(helper + body + 'local label as text = dat', 4)).toEqual(['date()']);
  });

  it('follows day arithmetic and date parts through inferred locals, reads and writes', () => {
    const body = `global opening as date = date(19980618)
property plans as propList = [#due:date(1998,6,18),#year:"old"]
on startMovie
  today = the systemDate
  set due to today + 90
  days = due - today
  `;
    const choices = (line: string) => suggestions(body + line, 4);
    const parts = ['year', 'month', 'day', 'seconds'];
    for (const expr of [
      'the systemDate',
      'the systemdate',
      'today',
      'due',
      'opening',
      'date(20000101)',
      '(today + 2)',
      'plans.due',
    ]) {
      expect(choices('put ' + expr + '.')).toEqual(expect.arrayContaining(parts));
      expect(choices('put ' + expr + '.mo')).toEqual(['month']);
    }
    expect(choices('put the date.')).not.toContain('month');
    expect(choices('put plans.year.')).toContain('length');
    expect(choices('if today ')).toContain('>');
    expect(choices('if today < ')).toContain('opening');
    expect(choices('if due - today < ')).toContain('days');
    expect(choices('if due - today < ')).not.toContain('opening');
    expect(choices('put today + ')).toContain('days');
    expect(choices('put today + ')).not.toContain('due');
    expect(choices('put today - ')).toEqual(expect.arrayContaining(['days', 'opening']));
    expect(choices('put days + ')).toContain('today');
    expect(choices('put today * ')).toEqual([]);
    expect(choices('put today.month.')).toContain('abs');
    expect(choices('put (due - today).')).toContain('abs');
    for (const prefix of [
      'put due[',
      'put date(19980618)[',
      'put getProp(opening, ',
      'put today.getProp(',
      'set due[',
    ])
      expect(choices(prefix + '#d')).toContain('#day');
    expect(choices('set due.')).toEqual(parts);
    expect(choices('due.')).toEqual(parts);
    expect(choices('set due.day ')).toEqual(['to', '=']);
    expect(choices('due.day ')).toEqual(['=']);
    expect(choices('set plans.due.')).toEqual(parts);
    expect(choices('set plans.due.year to ')).toContain('2000');
    expect(choices('set due.day to ')).not.toContain('0');
    expect(choices('set due[#month] to ')).toContain('1');
    expect(choices('due.seconds = ')).toContain('0');
    for (const line of ['set due.day to ', 'due.seconds = ', 'set opening[#month] to ']) {
      expect(choices(line)).toContain('days');
      expect(choices(line)).not.toContain('today');
    }
    const source = body + 'put the systemDate.year\n  due.seconds = 1234\n  put planner.year(7)';
    const lines = highlightBehaviorSource(source, 4);
    expect(lines.map((line) => line.map(({ text }) => text).join('')).join('\n')).toBe(source);
    expect(lines[0]).toContainEqual({ kind: 'type', text: 'date' });
    expect(lines[0]).toContainEqual({ kind: 'function', text: 'date' });
    expect(lines[6]).toContainEqual({ kind: 'keyword', text: 'systemDate' });
    expect(lines[6]).toContainEqual({ kind: 'function', text: 'year' });
    expect(lines[7]).toContainEqual({ kind: 'function', text: 'seconds' });
    expect(lines[8]).toContainEqual({ kind: 'function', text: 'planner.year' });
  });

  it('preserves existing variable names and keeps Studio clocks out of earlier versions', () => {
    const body = 'parameter the as number\nparameter frame as number\non frameEntered\n  ';
    expect(suggestions('on frameEntered\n  local the ', 4)).toEqual(['as']);
    expect(suggestions('function read(the ', 4)).toEqual(['as']);
    expect(suggestions(body + 'put th', 4)).toEqual(['the']);
    expect(suggestions(body + 'apply force the frame ', 4)).toEqual(['to']);
    const line = highlightBehaviorSource(body + 'apply force the frame to "ball"', 4)[3];
    for (const text of ['the', 'frame']) expect(line).toContainEqual({ kind: 'word', text });
    for (const version of [1, 2, 3]) {
      const source = 'on connectionAdded\n  ';
      expect(suggestions(source + 'startT', version)).toEqual([]);
      expect(suggestions(source + 'if th', version)).toEqual([]);
      expect(highlightBehaviorSource(source + 'if the ticks > 0 then', version)[1]).toContainEqual({
        kind: 'word',
        text: 'the',
      });
    }
  });

  it('suggests Studio conversions with their result types and respects local function names', () => {
    const body = 'on frameEntered\n  ';
    for (const [name, type] of [
      ['float', 'decimal'],
      ['integer', 'number'],
      ['floatP', 'boolean'],
      ['integerP', 'boolean'],
      ['string', 'text'],
    ]) {
      expect(suggestions(body + 'local n as ' + type + ' = ' + name, 4)).toContain(name + '()');
      expect(highlightBehaviorSource(body + 'put ' + name + '(3)', 4)[1]).toContainEqual({
        kind: 'function',
        text: name,
      });
    }
    expect(suggestions(body + 'put float(the ', 4)).toContain('ticks');
    expect(suggestions(body + 'put float(7) / the ', 4)).toContain('ticks');
    expect(suggestions(body + 'put 7 / flo', 4)).toEqual(['float()']);
    expect(suggestions(body + 'put 7 * flo', 4)).toEqual(['float()']);
    expect(suggestions(body + 'put 7 % flo', 4)).toEqual([]);
    const shadowed = 'function float(n as number) as text\n  return "value"\nend function\n' + body;
    expect(suggestions(shadowed + 'local textValue as text = flo', 4)).toEqual(['float()']);
    expect(suggestions(shadowed + 'local n as decimal = flo', 4)).toEqual([]);
  });

  it('offers value across Studio result types and restricts its argument to text', () => {
    const body =
      'parameter formula as text\nproperty items as list of number = []\non startMovie\n  ';
    const choices = (expression: string) => suggestions(body + expression, 4);
    for (const type of [
      'number',
      'decimal',
      'text',
      'boolean',
      'point',
      'rect',
      'list of text',
      'map of number',
    ])
      expect(choices(`local result as ${type} = val`)).toEqual(['value()']);
    expect(choices('local result as number = void')).toEqual([]);
    expect(choices('put value(')).toEqual(
      expect.arrayContaining(['formula', 'EMPTY', 'QUOTE', '""']),
    );
    expect(choices('put value(')).not.toContain('event.frame');
    expect(choices('put value(')).not.toContain('VOID');
    expect(choices('put voidP(')).toEqual(
      expect.arrayContaining(['event.frame', 'formula', 'items', 'value()', 'VOID']),
    );
    expect(choices('if voidP(value(formula)) ')).toContain('then');
    expect(choices('if value(formula) ')).toEqual(expect.arrayContaining(['>', 'then']));
    expect(choices('if value(formula) == VO')).toContain('VOID');
    expect(choices('if event.frame != VO')).toContain('VOID');
    expect(choices('if event.frame > VO')).not.toContain('VOID');
    expect(suggestions('function calculate(formula as text) as number\n  return val', 4)).toEqual([
      'value()',
    ]);
    const source = body + 'put val';
    const [option] = behaviorCompletions(source, 4, source.length);
    expect(option.detail).toContain('run time');
    expect(option.cursor).toBe('value('.length);
    const line = highlightBehaviorSource(body + 'put voidP(value(formula))', 4)[3];
    for (const text of ['value', 'voidP']) expect(line).toContainEqual({ kind: 'function', text });
  });

  it('completes text constants and both concatenation operators in Studio expressions', () => {
    const body = 'on startMovie\n  ';
    const choices = (expression: string) => suggestions(body + expression, 4);
    const constants = ['QUOTE', 'SPACE', 'EMPTY', 'TAB', 'RETURN'];
    for (const kind of ['parameter', 'property', 'global']) {
      const declaration = kind + ' label as text = ';
      expect(suggestions(declaration, 4)).toEqual(expect.arrayContaining(constants));
      expect(suggestions(declaration, 4)).not.toContain('VOID');
      expect(highlightBehaviorSource(declaration + 'EMPTY', 4)[0]).toContainEqual({
        kind: 'keyword',
        text: 'EMPTY',
      });
    }
    expect(choices('local label as text = ')).toEqual(expect.arrayContaining(constants));
    expect(choices('local n as number = QU')).toEqual([]);
    expect(choices('put "Frame" ')).toEqual(expect.arrayContaining(['&', '&&']));
    const source = body + 'put "Frame" &';
    const [join] = behaviorCompletions(source, 4, source.length);
    expect(source.slice(0, join.from) + join.label + source.slice(join.to)).toBe(source + '&');
    expect(choices('put concat(QUOTE & true, SP')).toEqual(['SPACE']);
    expect(choices('local label as text = event.frame ')).toEqual(
      expect.arrayContaining(['&', '&&']),
    );
    for (const operator of ['&', '&&']) {
      expect(choices('put "Frame" ' + operator + ' ')).toEqual(
        expect.arrayContaining([...constants, 'VOID', 'true', 'event.frame', 'value()']),
      );
      expect(choices('if 2 ' + operator + ' 3 ')).toEqual(expect.arrayContaining(['==', '!=']));
      expect(choices('if 2 ' + operator + ' 3 ')).not.toContain('>');
      expect(choices('put concat(QUOTE ' + operator + ' 2, SP')).toEqual(['SPACE']);
    }
    const expression = 'put ' + [...constants, 'VOID'].join(' & ') + ' && "a && b" # SPACE';
    const line = highlightBehaviorSource(body + expression, 4)[1];
    for (const text of [...constants, 'VOID', '&', '&&'])
      expect(line).toContainEqual({ kind: 'keyword', text });
    expect(line).toContainEqual({ kind: 'string', text: '"a && b"' });
    expect(line).toContainEqual({ kind: 'comment', text: '# SPACE' });
    expect(line.map(({ text }) => text).join('')).toBe('  ' + expression);
  });

  it('recognizes uppercase booleans and gives type-specific suggestions for length and type tests', () => {
    const body = 'property names as list of text = []\non startMovie\n  ';
    const choices = (expression: string) => suggestions(body + expression, 4);
    for (const name of ['TRUE', 'FALSE']) {
      expect(suggestions('parameter enabled as boolean = ', 4)).toContain(name);
      expect(choices('if ' + name + ' ')).toContain('then');
      expect(choices('local active as boolean = ')).toContain(name);
      expect(choices('local label as text = ')).not.toContain(name);
      expect(highlightBehaviorSource(body + 'put ' + name, 4)[2]).toContainEqual({
        kind: 'keyword',
        text: name,
      });
      expect(suggestions('on queueChanged\n  if ', 3)).not.toContain(name);
    }
    expect(choices('local n as number = len')).toEqual(['length()']);
    expect(choices('put length(')).toContain('QUOTE');
    expect(choices('put length(')).not.toContain('event.frame');
    for (const name of ['listP', 'stringP']) {
      expect(choices('if ' + name)).toContain(name + '()');
      expect(choices('put ' + name + '(')).toEqual(
        expect.arrayContaining(['names', 'VOID', 'value()']),
      );
      expect(choices('if ' + name + '(names) ')).toContain('then');
    }
    const shadowed = 'parameter TRUE as text\non startMovie\n  ';
    expect(suggestions(shadowed + 'local enabled as boolean = ', 4)).not.toContain('TRUE');
    expect(highlightBehaviorSource(shadowed + 'put TRUE', 4)[2]).toContainEqual({
      kind: 'word',
      text: 'TRUE',
    });
  });

  it('lets older scripts and Studio declarations retain the new names', () => {
    const body = `function value(n as number) as number
  return n
end function
function voidP(n as number) as text
  return "custom"
end function
on startMovie
  local SPACE as number = 2
  local VOID as text = "ready"
  `;
    const choices = (expression: string) => suggestions(body + expression, 4);
    expect(choices('local n as text = val')).toEqual([]);
    expect(choices('local n as text = voi')).toEqual(['VOID', 'voidP()']);
    expect(choices('put value(')).toContain('SPACE');
    expect(choices('put value(')).not.toContain('QUOTE');
    expect(choices('put voidP(')).not.toContain('VOID');
    const line = highlightBehaviorSource(body + 'put SPACE & VOID', 4).at(-1)!;
    for (const text of ['SPACE', 'VOID']) expect(line).toContainEqual({ kind: 'word', text });
    for (const version of [1, 2, 3]) {
      const prefix = 'on queueChanged\n  if ';
      for (const fragment of ['val', 'voi', 'QUO', 'SP'])
        expect(suggestions(prefix + fragment, version)).toEqual([]);
      expect(suggestions(prefix + '3 ', version)).not.toContain('&');
      expect(suggestions(prefix + '3 & ', version)).not.toContain('SPACE');
      expect(highlightBehaviorSource(prefix + 'SPACE == VOID', version)[1]).toContainEqual({
        kind: 'word',
        text: 'SPACE',
      });
    }
  });

  it('distinguishes Studio math functions, PI and integer mod from user identifiers', () => {
    const body = 'on startMovie\n  ';
    const choices = (expression: string) => suggestions(body + expression, 4);
    for (const name of ['sqrt', 'power', 'sin', 'cos', 'tan', 'atan', 'exp', 'log']) {
      expect(choices('local n as decimal = ' + name)).toContain(name + '()');
      expect(highlightBehaviorSource(body + 'put ' + name + '(3)', 4)[1]).toContainEqual({
        kind: 'function',
        text: name,
      });
    }
    expect(choices('put power(2, P')).toContain('PI');
    expect(choices('put random(P')).not.toContain('PI');
    expect(choices('put random(')).toContain('6');
    expect(choices('put random(')).not.toContain('0');
    expect(choices('if 7 ')).toContain('mod');
    expect(choices('if 7.5 ')).not.toContain('mod');
    expect(choices('put random(6) m')).toEqual(['mod']);
    expect(choices('put 7 mod ')).toContain('event.frame');
    expect(choices('put 7 mod ')).not.toContain('PI');
    expect(choices('put 7.5 mod ')).toEqual([]);
    expect(choices('put 7 mod flo')).toEqual([]);
    expect(choices('apply force 7 mod 2 3 ')).toEqual(['to']);
    const lines = highlightBehaviorSource(body + 'put PI + random(6) mod 2', 4);
    for (const text of ['PI', 'mod']) expect(lines[1]).toContainEqual({ kind: 'keyword', text });
    const scoped = 'parameter PI as text\nparameter mod as number\non frameEntered\n  ';
    expect(suggestions(scoped + 'local n as decimal = P', 4)).not.toContain('PI');
    expect(suggestions(scoped + 'local t as text = P', 4)).toContain('PI');
    const shadowed = highlightBehaviorSource(
      scoped + 'put PI\n  apply force 1 mod to body id\n  put mod mod 2',
      4,
    );
    expect(shadowed[3]).toContainEqual({ kind: 'word', text: 'PI' });
    expect(shadowed[4]).toContainEqual({ kind: 'word', text: 'mod' });
    expect(shadowed[5].filter(({ text }) => text === 'mod')).toEqual([
      { kind: 'word', text: 'mod' },
      { kind: 'keyword', text: 'mod' },
    ]);
    expect(suggestions(scoped + 'apply force 1 mod ', 4)).toEqual(['to']);
    for (const version of [1, 2, 3]) {
      const prefix = 'on queueChanged\n  ';
      for (const expression of ['if PI', 'if sq', 'if random', 'if 7 m', 'the ', 'set the '])
        expect(suggestions(prefix + expression, version)).toEqual([]);
      expect(highlightBehaviorSource(prefix + 'if PI mod 2', version)[1]).toContainEqual({
        kind: 'word',
        text: 'mod',
      });
    }
  });

  it('keeps a function named mod as the second physics coordinate', () => {
    const body = `function mod(n as number) as number
  return n + 4
end function
on frameEntered
  `;
    const choices = (expression: string) => suggestions(body + expression, 4);
    expect(choices('apply force 1 mo')).toContain('mod()');
    expect(choices('apply force 1 mod(2) ')).toEqual(['to']);
    expect(choices('apply force 1 + 2 mod(2) ')).toEqual(['to']);
    expect(choices('apply force 1 7 mod (2) ')).toEqual(['to']);
    expect(choices('set velocity 1 mod(2) ')).toEqual(['of', 'angular']);
    const lines = highlightBehaviorSource(
      body + 'apply force 1 mod(2) to body "body"\n  put 7 mod (2)',
      4,
    );
    expect(lines[4]).toContainEqual({ kind: 'function', text: 'mod' });
    expect(lines[5]).toContainEqual({ kind: 'keyword', text: 'mod' });
  });

  it('suggests both seed writes in handlers and only reads the seed in expressions', () => {
    const body = 'on startMovie\n  ';
    const choices = (expression: string) => suggestions(body + expression, 4);
    const writes = [
      'floatPrecision',
      'itemDelimiter',
      'randomSeed',
      'timeoutKeyDown',
      'timeoutLapsed',
      'timeoutLength',
      'timeoutMouse',
      'timeoutPlay',
      'timeoutScript',
      'trace',
      'traceLoad',
      'traceLogFile',
    ];
    expect(choices('the ').sort()).toEqual(writes);
    expect(choices('set the ').sort()).toEqual(writes);
    expect(choices('the randomSeed ')).toEqual(['=']);
    expect(choices('set the randomSeed ')).toEqual(['to']);
    for (const form of ['the randomSeed = ', 'set the randomSeed to ']) {
      expect(choices(form + 'ran')).toEqual(['random()']);
      expect(choices(form + 'P')).not.toContain('PI');
      expect(highlightBehaviorSource(body + form + '7', 4)[1]).toContainEqual({
        kind: 'keyword',
        text: 'randomSeed',
      });
    }
    expect(choices('put the r')).toEqual(['randomSeed']);
    expect(choices('put ran')).toEqual(['random()']);
    expect(suggestions('function f() as number\n  the ', 4)).not.toContain('randomSeed');
  });

  it('completes typed trace reads and both write forms in Studio handlers and user functions', () => {
    for (const body of ['on startMovie\n  ', 'function f() as number\n  ']) {
      const choices = (expression: string) => suggestions(body + expression, 4);
      const names = ['trace', 'traceLoad', 'traceLogFile'];
      expect(choices('put the tra').sort()).toEqual(names);
      expect(choices('local enabled as boolean = the tra')).toContain('trace');
      expect(choices('local level as number = the tra')).toEqual(['traceLoad']);
      expect(choices('local name as text = the tra')).toEqual(['traceLogFile']);
      expect(choices('the tra').sort()).toEqual(names);
      expect(choices('set the tra').sort()).toEqual(names);
      for (const prefix of ['', 'set ']) {
        const operator = prefix ? 'to' : '=';
        for (const name of names) {
          expect(choices(prefix + 'the ' + name + ' ')).toEqual([operator]);
          const assignment = prefix + 'the ' + name + ' ' + operator + ' ';
          const values = choices(assignment);
          if (name === 'trace') expect(values).toEqual(expect.arrayContaining(['TRUE', 'FALSE']));
          if (name === 'traceLoad') {
            expect(values).toEqual(expect.arrayContaining(['0', '1', '2']));
            expect(values).not.toContain('0.5');
          }
          if (name === 'traceLogFile') {
            expect(values).toEqual(expect.arrayContaining(['"Run.txt"', 'EMPTY']));
            expect(values).not.toContain('TAB');
            expect(values).not.toContain('RETURN');
          }
          const lines = highlightBehaviorSource(body + assignment + 'the ' + name, 4);
          expect(lines[1].filter(({ text }) => text === name)).toEqual([
            { kind: 'keyword', text: name },
            { kind: 'keyword', text: name },
          ]);
        }
      }
    }
    const local = 'on startMovie\n  local trace as number = 1\n  put tra';
    expect(suggestions(local, 4)).toContain('trace');
    expect(highlightBehaviorSource(local + 'ce', 4)[2]).toContainEqual({
      kind: 'word',
      text: 'trace',
    });
    for (const version of [1, 2, 3])
      expect(suggestions('on connectionAdded\n  set the tra', version)).toEqual([]);
  });

  it('completes signed display precision and highlights its two Studio command forms', () => {
    const body = 'parameter places as number\non startMovie\n  ';
    const choices = (expression: string) => suggestions(body + expression, 4);
    expect(choices('put the flo')).toEqual(['floatPrecision']);
    expect(choices('the floatPrecision ')).toEqual(['=']);
    expect(choices('set the floatPrecision ')).toEqual(['to']);
    for (const form of ['the floatPrecision = ', 'set the floatPrecision to ']) {
      expect(choices(form)).toEqual(expect.arrayContaining(['places', '-4', '-2', '0', '2', '4']));
      expect(choices(form)).not.toContain('0.5');
      expect(choices(form + '-')).toEqual(expect.arrayContaining(['-2', '-4']));
      const source = body + form + '-9';
      const option = behaviorCompletions(source, 4, source.length - 1).find(
        ({ label }) => label === '-2',
      )!;
      expect(source.slice(0, option.from) + option.label + source.slice(option.to)).toBe(
        body + form + '-2',
      );
      const lines = highlightBehaviorSource(body + form + '-2\n  put the floatPrecision', 4);
      expect(lines[2]).toContainEqual({ kind: 'number', text: '-2' });
      for (const line of lines.slice(2))
        for (const text of ['the', 'floatPrecision'])
          expect(line).toContainEqual({ kind: 'keyword', text });
    }
    expect(choices('put places - ')).toContain('places');
    expect(suggestions('function f() as number\n  set the flo', 4)).toEqual([]);
    expect(suggestions('parameter the as number\non startMovie\n  put the flo', 4)).toEqual([]);
    for (const version of [1, 2, 3]) {
      const source = 'on queueChanged\n  ';
      expect(suggestions(source + 'the flo', version)).toEqual([]);
      expect(suggestions(source + 'set the flo', version)).toEqual([]);
      expect(
        highlightBehaviorSource(source + 'the floatPrecision = -2', version)[1],
      ).toContainEqual({ kind: 'word', text: 'floatPrecision' });
    }
  });

  it('completes numeric suffixes and the sqrt of without taking over qualified names', () => {
    const body =
      'function sqrt(n as number) as text\n  return "custom"\nend function\nparameter x as number\non frameEntered\n  ';
    const choices = (expression: string) => suggestions(body + expression, 4);
    expect(choices('local n as decimal = sq')).toEqual([]);
    expect(choices('local n as text = sq')).toEqual(['sqrt()']);
    expect(choices('put the sq')).toEqual(['sqrt of']);
    expect(choices('put the sqrt ')).toEqual(['of']);
    expect(choices('put the sqrt of ')).toEqual(expect.arrayContaining(['x', 'PI']));
    expect(choices('put the sqrt of ')).not.toContain('true');
    expect(choices('put (x + 1).sq')).toEqual(['sqrt']);
    expect(choices('put "hello".sq')).toEqual([]);
    expect(choices('put x.int')).toEqual(['integer', 'integerP']);
    expect(choices('put event.frame.flo')).toEqual(['float', 'floatP']);
    expect(choices('put event.frame.float.sq')).toEqual(['sqrt']);
    expect(choices('put the frame.flo')).toEqual(['float', 'floatP']);
    expect(choices('if event.frame.float.integerP ')).toContain('then');
    expect(choices('if sin(PI).floatP ')).toContain('then');
    expect(choices('if (x).integerP ')).toContain('then');
    expect(choices('if x.sqrt ')).toContain('>');
    const text = body + 'put event.frame.sqrr';
    const [option] = behaviorCompletions(text, 4, text.length - 2);
    expect(text.slice(0, option.from) + option.label + text.slice(option.to)).toBe(
      body + 'put event.frame.sqrt',
    );
    const lines = highlightBehaviorSource(
      body +
        'put the sqrt of x\n  put (x + 2).sqrt\n  put event.frame.float.sqrt\n  put math.sqrt(x)',
      4,
    );
    for (const line of lines.slice(5, 8))
      expect(line).toContainEqual({ kind: 'function', text: 'sqrt' });
    expect(lines[7]).toContainEqual({ kind: 'field', text: 'event.frame' });
    expect(lines[8]).toContainEqual({ kind: 'function', text: 'math.sqrt' });
  });

  it('completes nested text slices and reads their positions as one-based integers', () => {
    const body = 'parameter notes as text\nparameter pos as number\non startMovie\n  ';
    const options = (line: string) => suggestions(body + line, 4);
    for (const name of ['char', 'word', 'item', 'line']) {
      expect(options('put ' + name + ' ')).toEqual(expect.arrayContaining(['pos', '1']));
      expect(options('put ' + name + ' ')).not.toContain('notes');
      expect(options('put ' + name + ' pos ')).toEqual(['of', 'to']);
      expect(options('put ' + name + ' pos to pos + 1 ')).toEqual(['of']);
      expect(options('put the number of ')).toContain(name + 's in');
      expect(options('put the last ')).toContain(name + ' of');
      expect(options('put notes.')).toEqual(expect.arrayContaining([name + '[]', name + '.count']));
      expect(options('put notes.' + name + '.')).toEqual(['count']);
    }
    for (const start of [
      'put char 1 of word 3 of ',
      'put the last word in ',
      'put the number of lines in ',
    ]) {
      expect(options(start)).toEqual(expect.arrayContaining(['notes', 'word', 'fieldText()']));
      expect(options(start)).not.toContain('pos');
    }
    expect(options('put notes.word[1')).toEqual([']', '..']);
    expect(options('put notes.word[pos..')).toContain('pos');
    expect(options('put notes.word[1..3')).toEqual([']']);
    expect(options('if notes.word[1].char.count ')).toContain('>');
    expect(options('if notes.word[1] ')).not.toContain('>');
    expect(options('put notes.word[1].le')).toEqual(['length']);
    expect(options('put pos.wo')).toEqual([]);
    expect(options('draw line ')).toContain('"guide"');
    expect(options('draw line "guide" ')).toEqual(['from']);
    expect(options('put chars(notes, ')).toContain('1');
    expect(options('put chars(notes, 1, ')).not.toContain('0');
    expect(options('put offset("a", ')).toContain('notes');
    expect(options('put offset("a", ')).not.toContain('pos');
    const partial = body + 'put notes.wo';
    const [option] = behaviorCompletions(partial, 4, partial.length);
    expect(option.cursor).toBe('word['.length);
    const line = partial + 'rx[1]';
    const [fix] = behaviorCompletions(line, 4, partial.length);
    expect(line.slice(0, fix.from) + fix.label + line.slice(fix.to)).toBe(
      body + 'put notes.word[1]',
    );
  });

  it('offers text writes only to writable variables or the current Stage field', () => {
    const body = `parameter other as text
property notes as text = ""
global total as number = 0
on spriteActivated
  put total into summary
  `;
    const options = (line: string) => suggestions(body + line, 4);
    expect(options('put "x" ')).toEqual(expect.arrayContaining(['into', 'before', 'after']));
    expect(options('put summary.')).toContain('length');
    for (const start of [
      'put "a" before ',
      'put 1 into char 2 of ',
      'put summary after the last word of ',
    ]) {
      expect(options(start)).toEqual(expect.arrayContaining(['summary', 'notes', 'fieldText()']));
      for (const name of ['other', 'total', 'event.spriteId'])
        expect(options(start)).not.toContain(name);
    }
    expect(options('put 3 into fieldText(')).toEqual(['event.spriteId']);
    expect(options('put 3 into notes.wo')).toEqual(['word[]']);
    expect(options('put 3 into notes.le')).toEqual([]);
    expect(options('if total > 0 then\n    put 1 into part\n  end if\n  put par')).not.toContain(
      'part',
    );
    expect(suggestions('on startMovie\n  put 3 into ', 4)).not.toContain('fieldText()');
    const fn = 'function label(name as text) as text\n  ';
    expect(suggestions(fn + 'put "a" after ', 4)).toContain('name');
    expect(suggestions(fn + 'put "a" after ', 4)).not.toContain('fieldText()');
  });

  it('colors chunk syntax and text operators in context without reserving the names', () => {
    const body = 'parameter starts as text\nparameter word as text\non startMovie\n  ';
    const commands = [
      'put starts into label',
      'put char 1 to length(label) of label before line 2 of label',
      'put the number of words in the last item of label',
      'if label.item[1..2] contains starts and word starts "A" then',
      'put contains(word, starts)',
      'put label.word.count & label.length',
      'put helper.word(label)',
    ];
    const source = body + commands.join('\n  ');
    const lines = highlightBehaviorSource(source, 4);
    expect(lines.map((line) => line.map(({ text }) => text).join('')).join('\n')).toBe(source);
    for (const text of ['char', 'to', 'of', 'before', 'line'])
      expect(lines[4]).toContainEqual({ kind: 'keyword', text });
    expect(lines[4]).toContainEqual({ kind: 'function', text: 'length' });
    for (const text of ['the', 'number', 'of', 'words', 'in', 'last', 'item'])
      expect(lines[5]).toContainEqual({ kind: 'keyword', text });
    expect(lines[6].filter(({ text }) => text === 'starts')).toEqual([
      { kind: 'word', text: 'starts' },
      { kind: 'keyword', text: 'starts' },
    ]);
    expect(lines[6]).toContainEqual({ kind: 'keyword', text: 'contains' });
    expect(lines[6]).toContainEqual({ kind: 'word', text: 'word' });
    expect(lines[7]).toContainEqual({ kind: 'function', text: 'contains' });
    for (const text of ['count', 'length'])
      expect(lines[8]).toContainEqual({ kind: 'function', text });
    expect(lines[9]).toContainEqual({ kind: 'function', text: 'helper.word' });
    expect(suggestions(body + 'if word starts ', 4)).toContain('starts');
    expect(suggestions(body + 'if word contains word ', 4)).toContain('then');
    expect(suggestions(body + 'if event.frame ', 4)).not.toContain('contains');
    for (const form of ['set the itemDelimiter to ', 'the itemDelimiter = ']) {
      expect(suggestions(body + form, 4)).toEqual(expect.arrayContaining(['TAB', '","']));
      expect(highlightBehaviorSource(body + form + 'TAB', 4)[3]).toContainEqual({
        kind: 'keyword',
        text: 'itemDelimiter',
      });
    }
    for (const version of [1, 2, 3]) {
      expect(suggestions('on queueChanged\n  if "ab" ', version)).not.toContain('contains');
      expect(suggestions('on queueChanged\n  if the num', version)).toEqual([]);
      expect(highlightBehaviorSource('put word 1 of label', version)[0]).toContainEqual({
        kind: 'word',
        text: 'word',
      });
    }
  });

  it('distinguishes deleting writable text chunks from deleting vector points', () => {
    const body = `parameter source as text
property label as text = ""
global notes as text = ""
on spriteActivated
  local pos as number = 1
  put source into draft
  `;
    const options = (line: string) => suggestions(body + line, 4);
    expect(options('del')).toEqual(expect.arrayContaining(['delete', 'delete point']));
    expect(options('delete ')).toEqual(
      expect.arrayContaining([
        'point',
        'char',
        'word',
        'item',
        'line',
        'the last char of',
        'label.',
        'draft.',
        'notes.',
        'fieldText(event.spriteId).',
      ]),
    );
    for (const name of ['label', 'source.', 'pos.', 'the number of words in'])
      expect(options('delete ')).not.toContain(name);
    expect(options('delete word ')).toEqual(expect.arrayContaining(['1', 'pos']));
    expect(options('delete word 1 to 2 ')).toEqual(['of']);
    expect(options('delete word 1 of ')).toEqual(
      expect.arrayContaining(['label', 'notes', 'draft', 'fieldText()']),
    );
    expect(options('delete word 1 of ')).not.toContain('source');
    expect(options('delete the last char of fieldText(')).toEqual(['event.spriteId']);
    expect(options('delete fieldText(event.spriteId).ch')).toEqual(['char[]']);
    expect(options('delete fieldText(source).ch')).toEqual([]);
    expect(options('delete label.line[2].')).toEqual(['char[]', 'word[]', 'item[]', 'line[]']);
    expect(options('delete label.line[2].word[1..')).toContain('pos');
    expect(options('delete source.')).toEqual([]);
    expect(options('delete label.word.')).toEqual([]);
    expect(options('delete point 1 of ')).toEqual(['path']);
    expect(options('delete point 1 of path 1 of ')).toEqual(['vector']);
    expect(options('local point as text = "a b"\n  delete point.wo')).toEqual(['word[]']);
    const lines = highlightBehaviorSource(
      body +
        [
          'delete word 1 of label',
          'delete label.line[2].word[1]',
          'delete the last char of fieldText(event.spriteId)',
          'delete point 1 of path 1 of vector "V"',
        ].join('\n'),
      4,
    ).slice(-4);
    for (const line of lines) expect(line).toContainEqual({ kind: 'keyword', text: 'delete' });
    expect(lines[1]).toContainEqual({ kind: 'keyword', text: 'word' });
    expect(lines[2]).toContainEqual({ kind: 'field', text: 'event.spriteId' });
    expect(lines[3]).toContainEqual({ kind: 'keyword', text: 'point' });
  });

  it('keeps delete targets in the current Studio scope', () => {
    const fn = 'function trim(title as text) as text\n  ';
    expect(suggestions(fn + 'delete ', 4)).toContain('title.');
    expect(suggestions(fn + 'delete ', 4)).not.toContain('point');
    expect(suggestions(fn + 'delete word 1 of ', 4)).not.toContain('fieldText()');
    expect(suggestions('on startMovie\n  delete char 1 of ', 4)).not.toContain('fieldText()');
    for (const version of [1, 2, 3]) {
      expect(suggestions('on queueChanged\n  del', version)).toEqual([]);
      expect(highlightBehaviorSource('delete word 1 of label', version)[0]).toContainEqual({
        kind: 'word',
        text: 'delete',
      });
    }
  });

  it('offers play marker within blocks, play done at exits and only required text marker parameters', () => {
    const source = `parameter destination as text
parameter play as text = "ready"
on frameEntered
  `;
    expect(suggestions(source + 'play ', 4)).toEqual(['score', 'sound', 'marker', 'done']);
    expect(suggestions(source + 'play marker ', 4)).toEqual(['destination']);
    expect(suggestions(source + 'repeat 1\n    play ', 4)).toEqual(['score', 'sound', 'marker']);
    expect(suggestions(source + 'play marker destination\n  play ', 4)).toEqual([
      'score',
      'sound',
      'marker',
      'done',
    ]);
    expect(suggestions('on spriteEntered\n  play ', 4)).toEqual(['score', 'sound']);
    expect(suggestions('on spriteActivated\n  pla', 4)).toEqual(
      expect.arrayContaining(['play marker', 'play done']),
    );
    const cursor = source + 'if true then\n    play ';
    const sibling =
      cursor + '\n  else\n    repeat 1\n      signal score play\n    end repeat\n  end if\n';
    const options = (tail: string) =>
      behaviorCompletions(sibling + tail, 4, cursor.length).map(({ label }) => label);
    expect(options('end')).toEqual(['score', 'sound', 'marker', 'done']);
    expect(options('  signal score play\nend')).toEqual(['score', 'sound', 'marker']);
    expect(suggestions(source + 'play done\n  ', 4)).toEqual(['end']);
    expect(suggestions(cursor + 'done\n  ', 4)).toEqual(['end if', 'else']);
    expect(suggestions(cursor + 'done\n  else\n    play ', 4)).toEqual([
      'score',
      'sound',
      'marker',
      'done',
    ]);
    expect(suggestions(cursor + 'done\n  else\n    signal score play\n  end if\n  ', 4)).toEqual([
      'end',
    ]);
    const highlighted = highlightBehaviorSource(source + 'play marker destination\nend', 4);
    expect(highlighted[1]).toContainEqual({ kind: 'word', text: 'play' });
    expect(highlighted[3]).toContainEqual({ kind: 'keyword', text: 'play' });
    expect(highlighted[3]).toContainEqual({ kind: 'keyword', text: 'marker' });
  });

  it('completes ordered sprite groups, scalar payloads and independently optional tick delays', () => {
    const source = `parameter left as text
parameter right as text
parameter caption as text = "ready"
property scores as list of number = []
on spriteMessage
  send "bump" to `;
    const options = (tail: string) => suggestions(source + tail, 4);
    expect(options('')).toEqual(['sprite', 'sprites', 'all sprites']);
    expect(options('sprite ')).toEqual(['left', 'right']);
    expect(options('sprites ')).toEqual(['[']);
    expect(options('sprites [')).toEqual(['left', 'right']);
    expect(options('sprites [left, ')).toEqual(['left', 'right']);
    expect(options('sprites [left, ri')).toEqual(['right']);
    expect(options('sprites [' + 'left, '.repeat(16))).toEqual([]);
    expect(options('sprites [left, right] ')).toEqual(['with', 'after', 'into']);
    expect(options('sprite right ')).toEqual(['with', 'after', 'into']);
    expect(options('sprite right with ')).toEqual(
      expect.arrayContaining([
        '0',
        '0.5',
        '""',
        'false',
        'caption',
        'event.payloadType',
        'event.numberValue',
        'event.decimalValue',
        'event.textValue',
        'event.booleanValue',
      ]),
    );
    expect(options('sprite right with ')).not.toContain('scores');
    expect(options('sprites [left, right] with count(sc')).toEqual(['scores']);
    expect(options('sprites [left, right] with count(scores) + 2 ')).toEqual([
      ',',
      'after',
      'into',
    ]);
    expect(options('sprite right with "done" after event.')).toContain('event.tick');
    expect(options('sprite left with 2 after 10 ')).toEqual(['ticks']);
    expect(options('sprites [left] after 10 ')).toEqual(['ticks']);
    expect(options('sprites [left] with true after 10 ticks ')).toEqual(['into']);
    const highlighted = highlightBehaviorSource(source + 'sprites [left, right] with false', 4).at(
      -1,
    );
    expect(highlighted).toContainEqual({ kind: 'keyword', text: 'sprites' });
    expect(highlighted).toContainEqual({ kind: 'keyword', text: 'with' });
  });

  it('completes pointer fields, supported literals and propagation within the selected scope', () => {
    const pointer = (kind: string, text: string) => suggestions(`on ${kind}\n  ${text}`, 4);
    for (const kind of [
      'primaryPointer',
      'spritePointer',
      'castPointer',
      'framePointer',
      'moviePointer',
    ]) {
      expect(pointer(kind, '')).toEqual(expect.arrayContaining(['pass', 'stopEvent']));
      expect(pointer(kind, 'if event.')).toEqual(
        expect.arrayContaining([
          'event.phase',
          'event.pointerType',
          'event.button',
          'event.x',
          'event.y',
          'event.spriteId',
          'event.castId',
          'event.shift',
          'event.ctrl',
          'event.meta',
          'event.alt',
          'event.charIndex',
          'event.wordIndex',
          'event.lineIndex',
        ]),
      );
      expect(pointer(kind, 'if event.phase == ')).toEqual(
        expect.arrayContaining([
          '"down"',
          '"drag"',
          '"upOutside"',
          '"cancel"',
          '"doubleClick"',
          '"within"',
        ]),
      );
      expect(pointer(kind, 'if event.pointerType == ')).toContain('"pen"');
      expect(pointer(kind, 'if event.shift and event.button != ')).toContain('"secondary"');
      expect(pointer(kind, 'local n as number = numberArg')).toEqual([]);
      expect(pointer(kind, 'if event.')).not.toContain('event.message');
    }
    expect(pointer('spritePointer', '')).toContain('set opacity of sprite to');
    expect(pointer('castPointer', '')).toContain('set opacity of sprite to');
    expect(pointer('moviePointer', '')).not.toContain('set opacity of sprite to');
    expect(pointer('frameEntered', '')).not.toContain('pass');
    expect(pointer('timer', 'if event.phase == ')).not.toContain('"down"');
    const lines = highlightBehaviorSource(
      'property phase as number = 0\non castPointer\n  set phase to event.x\n  pass\nend',
      4,
    );
    expect(lines[0]).toContainEqual({ kind: 'word', text: 'phase' });
    expect(lines[1]).toContainEqual({ kind: 'event', text: 'castPointer' });
    expect(lines[2]).toContainEqual({ kind: 'field', text: 'event.x' });
    expect(lines[3]).toContainEqual({ kind: 'keyword', text: 'pass' });
  });

  it('fits classic key handlers to the attachment and keeps their closing names paired', () => {
    for (const scope of ['sprite', 'cast', 'frame', 'movie'] as const) {
      const options = (source: string, offset = source.length) =>
        behaviorCompletions(source, 4, offset, scope).map(({ label }) => label);
      expect(options('On ke')).toEqual(['keyDown', 'keyUp']);
      expect(options('on KeYdOwn ')).toEqual([]);
      const down = 'On KeYdOwn\n  ';
      expect(options(down + 'if event.')).toEqual(
        expect.arrayContaining(['event.key', 'event.meta', 'event.code']),
      );
      expect(options(down + 'if event.phase = ')).toContain('"down"');
      expect(options(down + 'if event.phase = ')).not.toContain('"up"');
      expect(options(down + 'if event.phase = ')).not.toContain('"cancel"');
      expect(options(down + 'if the key = "a" then go to ')).toContain('marker');
      expect(options(down + 'if true then\n    put the key\n  end ')).toEqual(['if']);
      expect(options(down + 'End ')).toEqual(['keyDown']);
      const pair = down + 'put the key\neNd KEYDOWN\nON KeyUp\n  ';
      expect(options(pair + 'End ')).toEqual(['keyUp']);
      expect(options(pair + 'if event.phase = ')).toContain('"up"');
      expect(options(pair + 'if event.phase = ')).not.toContain('"down"');
      const script = pair + 'put event.key\nend';
      expect(compileStudioBehavior(script, 4, scope)).toMatchObject({ ok: true });
      expect(options(script + '\non ke')).toEqual([]);
      const lines = highlightBehaviorSource(script, 4, scope);
      expect(lines[0]).toContainEqual({ kind: 'event', text: 'KeYdOwn' });
      expect(lines[2]).toContainEqual({ kind: 'event', text: 'KEYDOWN' });
      expect(lines[3]).toContainEqual({ kind: 'event', text: 'KeyUp' });
      expect(lines[4]).toContainEqual({ kind: 'field', text: 'event.key' });
      const single = down + 'pass\nend\non ';
      expect(options(single + 'ke')).toEqual(['keyUp']);
      expect(options(single)).not.toContain(scope + 'Key');
      const native = 'on ' + scope + 'Key\nend';
      expect(options(native + '\non ke')).toEqual([]);
      expect(options('on ke\nend\n' + native, 5)).toEqual([]);
    }
    expect(suggestions('on primaryKey "gate"\nend\non ke', 4)).toEqual(['keyDown', 'keyUp']);
    expect(suggestions('on keyUp\nend\non pr', 4)).toContain('primaryKey');
    for (const scope of ['scene', 'parent', 'module'] as const)
      expect(behaviorCompletions('on ke', 4, 5, scope)).toEqual([]);
    for (const version of [1, 2, 3]) {
      expect(suggestions('on ke', version)).toEqual([]);
      expect(highlightBehaviorSource('on keyDown', version)[0]).toContainEqual({
        kind: 'word',
        text: 'keyDown',
      });
    }
  });

  it('distinguishes modifier reads from writes and ordinary variable names', () => {
    const body = 'on keyDown\n  ';
    const options = (line: string) => suggestions(body + line, 4);
    for (const modifier of ['shiftDown', 'optionDown', 'controlDown', 'commandDown']) {
      expect(options('local held as boolean = the ')).toContain(modifier);
      expect(options('if the ' + modifier + ' ')).toContain('then');
      expect(options('set the ')).not.toContain(modifier);
      expect(options('local n as number = the ')).not.toContain(modifier);
      expect(highlightBehaviorSource(body + 'put the ' + modifier, 4)[1]).toContainEqual({
        kind: 'keyword',
        text: modifier,
      });
      expect(suggestions('on queueChanged\n  if the ' + modifier.slice(0, 3), 3)).toEqual([]);
    }
    const old =
      'on startMovie\n  keyDown = 1\n  keyUp = 2\n  shiftDown = 3\n  put keyDown + keyUp + shiftDown\nend';
    expect(compileStudioBehavior(old, 4, 'movie')).toMatchObject({ ok: true });
    for (const text of ['keyDown', 'keyUp', 'shiftDown'])
      expect(highlightBehaviorSource(old, 4)[4]).toContainEqual({ kind: 'word', text });
  });

  it('completes keyboard handlers and differentiates text, physical codes, and boolean state', () => {
    for (const kind of ['primaryKey', 'spriteKey', 'castKey', 'frameKey', 'movieKey']) {
      const options = (text: string) => suggestions(`on ${kind}\n  ${text}`, 4);
      expect(options('')).toEqual(expect.arrayContaining(['pass', 'stopEvent']));
      expect(options('if event.')).toEqual(
        expect.arrayContaining([
          'event.phase',
          'event.key',
          'event.code',
          'event.repeat',
          'event.spriteId',
          'event.castId',
          'event.shift',
          'event.ctrl',
          'event.alt',
          'event.meta',
        ]),
      );
      expect(options('if event.')).not.toContain('event.x');
      expect(options('if event.phase == ')).toEqual(expect.arrayContaining(['"down"', '"up"']));
      expect(options('if event.phase == ').includes('"cancel"')).toBe(
        kind !== 'spriteKey' && kind !== 'castKey',
      );
      expect(options('if event.phase == ')).not.toContain('"drag"');
      expect(options('if event.key == ')).toContain('" "');
      expect(options('if event.code == ')).toContain('"Space"');
      expect(options('if keyPressed(')).toEqual(
        expect.arrayContaining([
          '"a"',
          '0',
          '"ArrowLeft"',
          '"Space"',
          'event.code',
          'lastKeyCode()',
          'the key',
          'the keyCode',
          'the keyPressed',
        ]),
      );
      expect(options('if keyPressed(')).not.toContain('""');
      expect(options('if keyPressed(')).not.toContain('event.repeat');
      expect(options('if keyPressed(')).not.toContain('event.tick');
      expect(options('if keyPressed(')).not.toContain('event.key');
      expect(options('if keyPressed(')).not.toContain('lastKey()');
      expect(options('if keyPressed(event.code) ')).toContain('then');
      expect(options('if event.repeat == ')).toContain('keyPressed()');
      expect(options('if event.repeat == ')).not.toContain('lastKey()');
      expect(options('signal score la')).toEqual(['lastKey()', 'lastKeyCode()']);
    }
    expect(suggestions('on spriteStep\n  if keyP', 4)).toEqual(['keyPressed()']);
    expect(suggestions('function held() as boolean\n  return keyP', 4)).toEqual(['keyPressed()']);
    expect(suggestions('on queueChanged\n  if keyP', 2)).toEqual([]);
    const lines = highlightBehaviorSource('on spriteKey\n  if keyPressed(event.code) then', 4);
    expect(lines[0]).toContainEqual({ kind: 'event', text: 'spriteKey' });
    expect(lines[1]).toContainEqual({ kind: 'field', text: 'event.code' });
    expect(lines[1]).toContainEqual({ kind: 'function', text: 'keyPressed' });
  });

  it('distinguishes character reads from held-key tests and warns that repeat uses one snapshot', () => {
    const body = `on spriteStep
  set code to the keyCode
  set letter to keyPressed()
  set held to keyPressed(0)
  repeat 2
    `;
    const options = (text: string) => suggestions(body + text, 4);
    expect(options('if keyPressed(')).toEqual(
      expect.arrayContaining(['code', 'letter', 'the keyCode', '"a"', '"KeyA"', '0']),
    );
    expect(options('if keyPressed(')).not.toContain('held');
    expect(options('if the keyCode == ')).toEqual(expect.arrayContaining(['0', '123', 'code']));
    expect(options('if the key == ')).toEqual(expect.arrayContaining(['"a"', 'RETURN', 'letter']));
    expect(options('if the keyPressed == ')).toContain('" "');
    expect(options('if keyPressed() == ')).toContain('"a"');
    expect(options('if keyPressed() ')).not.toContain('then');
    expect(options('if keyPressed() ')).toContain('contains');
    expect(options('if keyPressed("a") ')).toContain('then');
    expect(options('if keyPressed(the keyCode) ')).toContain('then');
    expect(options('if held ')).toContain('then');
    for (const [type, insertion] of [
      ['text', 'keyPressed()'],
      ['boolean', 'keyPressed('],
    ]) {
      const source = body + 'local state as ' + type + ' = keyP';
      const [choice] = behaviorCompletions(source, 4, source.length);
      expect(choice).toMatchObject({
        label: 'keyPressed()',
        cursor: insertion.length,
        detail: expect.stringContaining('Fixed during repeat'),
      });
    }
    for (const text of ['key', 'keyCode', 'keyPressed'])
      expect(highlightBehaviorSource(body + 'put the ' + text, 4).at(-1)).toContainEqual({
        kind: 'keyword',
        text,
      });
  });

  it('keeps classic keyboard completions out of shadowed names and older versions', () => {
    const body = `function keyPressed(flag as boolean) as number
  return 7
end function
on movieKey
  `;
    expect(suggestions(body + 'local n as number = keyP', 4)).toEqual(['keyPressed()']);
    expect(suggestions(body + 'local t as text = keyP', 4)).toEqual([]);
    expect(suggestions(body + 'put keyPressed(', 4)).toContain('event.repeat');
    expect(suggestions(body + 'put keyPressed(', 4)).not.toContain('"a"');
    expect(suggestions(body + 'put the keyP', 4)).toEqual(['keyPressed']);
    const shadowed = 'parameter the as text\non movieKey\n  ';
    expect(suggestions(shadowed + 'put th', 4)).toEqual(['the']);
    expect(highlightBehaviorSource(shadowed + 'put the keyCode', 4)[2]).toContainEqual({
      kind: 'word',
      text: 'keyCode',
    });
    for (const version of [1, 2, 3])
      expect(suggestions('on connectionAdded\n  if the keyP', version)).toEqual([]);
  });

  it('completes sprite movement, constraints and numeric readers with required sprite parameters', () => {
    const source = `parameter track as text
parameter label as text = "Caption"
property x as number = 4
on spritePointer
  `;
    const options = (tail: string) => suggestions(source + tail, 4);
    expect(options('')).toEqual(
      expect.arrayContaining([
        'set position of sprite to',
        'set x of sprite to',
        'set y of sprite to',
        'set constraint of sprite to',
        'clear constraint of sprite',
      ]),
    );
    expect(options('set constraint of sprite to ')).toEqual(['track']);
    expect(options('set position of sprite to constrainH(')).toEqual(['event.spriteId', 'track']);
    expect(options('set position of sprite to constrainH(track, ')).toContain('event.x');
    expect(options('set position of sprite to constrainH(track, event.x) ')).toEqual([',']);
    expect(options('set position of sprite to constrainH(track, event.x), ')).not.toContain(
      'label',
    );
    expect(options('set position of sprite to constrainH(track, event.x), sp')).toEqual(
      expect.arrayContaining([
        'spriteX()',
        'spriteY()',
        'spriteLeft()',
        'spriteRight()',
        'spriteBottom()',
        'spriteTop()',
      ]),
    );
    expect(options('set x ')).toEqual(expect.arrayContaining(['of', 'to']));
    expect(options('set x to constrain')).toEqual(['constrainH()', 'constrainV()']);
    expect(suggestions(source.replace('spritePointer', 'frameEntered'), 4)).not.toContain(
      'set position of sprite to',
    );
    const lines = highlightBehaviorSource(
      source + 'set x to 3\n  set x of sprite to spriteX(track)',
      4,
    );
    expect(lines[4]).toContainEqual({ kind: 'word', text: 'x' });
    expect(lines[5]).toContainEqual({ kind: 'keyword', text: 'x' });
    expect(lines[5]).toContainEqual({ kind: 'function', text: 'spriteX' });
  });

  it('completes timer expressions, required sprite parameters and inactivity filters', () => {
    const source = `parameter recipient as text
parameter label as text = "ready"
parameter delayMs as number = 350
on timer
  `;
    const options = (tail: string) => suggestions(source + tail, 4);
    expect(options('')).toEqual(
      expect.arrayContaining([
        'start timer',
        'cancel timer',
        'cancel timeout',
        'set period of timer',
        'set timeout to',
      ]),
    );
    expect(options('start timer ')).toContain('event.timerName');
    expect(options('start timer concat(label, "2") ')).toEqual(['every', 'after']);
    expect(options('start timer "blink" every ')).toContain('event.periodMs');
    expect(options('start timer "blink" after ')).not.toContain('0');
    expect(options('start timer "blink" after max(100, delayMs) * 2 ')).toEqual(['ms']);
    expect(options('start timer label after 500 ms ')).toEqual(['to', 'handler', 'persistent']);
    expect(options('start timer label after 500 ms to ')).toEqual(['sprite']);
    expect(options('start timer label every 500 ms to sprite ')).toEqual(['recipient']);
    expect(options('start timer label every 500 ms to sprite recipient ')).toEqual([
      'handler',
      'persistent',
    ]);
    expect(options('start timer label after 500 ms persistent ')).toEqual([]);
    expect(options('cancel timer event.timer')).toEqual(['event.timerName']);
    expect(options('set period of timer event.timerName ')).toEqual(['to']);
    expect(options('set period of timer label to ')).toContain('delayMs');
    expect(options('set timeout to delayMs ')).toEqual(['ms']);
    expect(options('set timeout to delayMs ms ')).toEqual(['using']);
    expect(options('set timeout to 1000 ms using ')).toEqual(['both', 'keyboard', 'pointer']);
    expect(options('if event.re')).toEqual(['event.repeating']);
    expect(suggestions('on timeOut\n  signal score event.', 4)).toContain('event.activity');
    expect(suggestions('on timeOut\n  signal score event.', 4)).not.toContain('event.timerName');
    expect(suggestions('on frameEntered\n  start ', 4)).toEqual(['timer']);
    expect(suggestions('function f() as number\n  start ', 4)).toEqual([]);
    expect(suggestions('on run\n  start ', 3)).toEqual([]);
  });

  it('suggests one-based timer lookups, typed readers and named movie or sprite handlers', () => {
    const source = 'on timer "update"\n  ';
    const options = (tail: string) => suggestions(source + tail, 4);
    expect(options('signal score timerNa')).toEqual(['timerName()']);
    expect(options('signal score timerName(')).toContain('1');
    expect(options('signal score timerName(')).not.toContain('0');
    expect(options('signal score event.h')).toEqual(['event.handler']);
    expect(options('signal score timerHandler(')).toContain('"blink"');
    expect(options('if timerA')).toEqual(['timerActive()']);
    expect(options('set period of timer timerName(1) to timer')).toEqual([
      'timerCount()',
      'timerPeriodMs()',
      'timerDueTick()',
      'timerRemainingMs()',
      'timerIteration()',
    ]);
    expect(options('set handler of timer timerName(1) ')).toEqual(['to']);
    expect(options('set handler of timer timerName(1) to ')).toContain('"pulse"');
    expect(options('start timer "x" every 10 ms handler "on" ')).toEqual(['persistent']);
    expect(options('start timer "x" every 10 ms to sprite art handler ')).toContain(
      'event.handler',
    );
    expect(suggestions('on timer ', 4)).toEqual(['"pulse"']);
    expect(suggestions('on spriteTimer ', 4)).toEqual(['"pulse"']);
    expect(suggestions('on timeOut ', 4)).toEqual(['"idle"']);
    expect(suggestions('on run\n  if timerA', 3)).toEqual([]);
  });

  it('offers typed inactivity reads and writes and keeps script pause separate from media commands', () => {
    const body = 'on startMovie\n  ';
    const choices = (line: string) => suggestions(body + line, 4);
    const flags = ['timeoutMouse', 'timeoutKeyDown', 'timeoutPlay'];
    expect(choices('local enabled as boolean = the timeo')).toEqual(expect.arrayContaining(flags));
    expect(choices('local enabled as boolean = the pau')).toEqual(['pauseState']);
    expect(choices('if the timeoutLength > the timeo').sort()).toEqual([
      'timeoutLapsed',
      'timeoutLength',
    ]);
    for (const prefix of ['', 'set ']) {
      const operator = prefix ? 'to' : '=';
      expect(choices(prefix + 'the pause')).toEqual([]);
      for (const name of [...flags, 'timeoutLapsed', 'timeoutLength', 'timeoutScript']) {
        expect(choices(prefix + 'the ' + name + ' ')).toEqual([operator]);
        const command = prefix + 'the ' + name + ' ' + operator + ' ';
        const values = choices(command);
        if (flags.includes(name)) expect(values).toEqual(expect.arrayContaining(['TRUE', 'FALSE']));
        if (name === 'timeoutLength') {
          expect(values).toEqual(expect.arrayContaining(['600', '10800']));
          expect(values).not.toContain('0');
        }
        if (name === 'timeoutLapsed') expect(values).toContain('0');
        if (name === 'timeoutScript') {
          expect(values).toContain('EMPTY');
          expect(values).not.toContain('TAB');
        }
        const words = highlightBehaviorSource(body + command + 'the ' + name, 4)[1];
        expect(words.filter(({ text }) => text === name)).toEqual([
          { kind: 'keyword', text: name },
          { kind: 'keyword', text: name },
        ]);
      }
    }
    expect(choices('pau')).toEqual(
      expect.arrayContaining(['pause', 'pause gif sprite', 'pause sound']),
    );
    expect(choices('cont')).toContain('continue');
    const lines = highlightBehaviorSource(body + 'pause\n  continue\n  put the pauseState', 4);
    for (const [i, text] of ['pause', 'continue', 'pauseState'].entries())
      expect(lines[i + 1]).toContainEqual({ kind: 'keyword', text });
    for (const command of ['pause', 'continue', 'the timeoutLength =']) {
      expect(suggestions('function delay() as number\n  ', 4)).not.toContain(command);
      expect(suggestions('on run\n  ', 3)).not.toContain(command);
    }
    expect(suggestions('function delay() as number\n  return the timeoutL', 4)).toContain(
      'timeoutLength',
    );
    expect(suggestions('on run\n  put the timeo', 3)).toEqual([]);
    const shadowed = 'on startMovie\n  local the as number = 1\n  set the ';
    expect(suggestions(shadowed, 4)).toContain('to');
    expect(suggestions(shadowed + 'timeo', 4)).toEqual([]);
    const variables = 'property timeoutLength as number = 0\non startMovie\n  ';
    expect(suggestions(variables + 'set timeo', 4)).toContain('timeoutLength');
    expect(highlightBehaviorSource(variables + 'set timeoutLength to 5', 4)[2]).toContainEqual({
      kind: 'word',
      text: 'timeoutLength',
    });
  });

  it('completes timeoutScript from movie timeout handlers without suggesting other primary handlers', () => {
    const body = 'on startMovie\n  ';
    const tail = '\nend\non timeOut "countdown"\nend\non primaryPointer "paint"\nend';
    const definitions = [{ id: 'other', version: 4, source: 'on timeOut "snooze"\nend' }];
    for (const line of ['set the timeoutScript to ', 'the timeoutScript = ']) {
      const choices = behaviorCompletions(
        body + line + tail,
        4,
        body.length + line.length,
        'movie',
        definitions,
      ).map(({ label }) => label);
      expect(choices).toEqual(expect.arrayContaining(['"countdown"', '"snooze"', 'EMPTY', '""']));
      expect(choices).not.toContain('"paint"');
    }
    const handler = 'on timeOut "snooze"\n  ';
    expect(suggestions(handler + 'signal score event.h', 4)).toContain('event.handler');
    expect(suggestions(handler + 'if event.handler == ', 4)).toEqual(
      expect.arrayContaining(['"timeOut"', '"snooze"']),
    );
    expect(suggestions(handler + 'if event.activity == ', 4)).toEqual(
      expect.arrayContaining(['"both"', '"pointer"', '"keyboard"', '"none"']),
    );
    expect(behaviorCompletions('on timeOut ', 4, 11, 'sprite')).toEqual([]);
  });

  it('suggests child instance methods only for movie scripts and compatible parameters', () => {
    const parent = {
      id: 'bell',
      version: 4,
      source: `parent
function ring() as number
  return 1
end function
function snooze(name as text) as text
  return name
end function
function delay(ticks as number) as number
  return ticks
end function`,
    };
    const options = (tail: string, scope: 'movie' | 'sprite' = 'movie') => {
      const event = scope === 'movie' ? 'startMovie' : 'spriteEntered';
      const source = `instance clock = new "bell"\non ${event}\n  start timer "tick" every 50 ms to ${tail}`;
      return behaviorCompletions(source, 4, source.length, scope, [parent]).map(
        ({ label }) => label,
      );
    };
    expect(options('')).toEqual(['sprite', 'instance']);
    expect(options('', 'sprite')).toEqual(['sprite']);
    expect(options('instance ')).toEqual(['clock']);
    expect(options('instance clock ')).toEqual(['handler']);
    expect(options('instance clock handler ')).toEqual(
      expect.arrayContaining(['"snooze"', '"ring"']),
    );
    expect(options('instance clock handler ')).not.toContain('"delay"');
    expect(options('instance clock handler ')).not.toContain('"pulse"');
    expect(options('instance clock handler "ring" ')).toEqual(['persistent']);
    const [opening, start, change] = highlightBehaviorSource(
      `on timer "wake"
  start timer "tick" every 50 ms to instance clock handler concat("pu", "lse") persistent
  set handler of timer event.timerName to event.handler`,
      4,
    );
    expect(opening).toContainEqual({ kind: 'event', text: 'timer' });
    for (const text of ['instance', 'handler', 'persistent'])
      expect(start).toContainEqual({ kind: 'keyword', text });
    expect(start).toContainEqual({ kind: 'word', text: 'clock' });
    expect(change).toContainEqual({ kind: 'field', text: 'event.handler' });
  });

  it('highlights timer command words without reserving them in assignment or parameter positions', () => {
    const source = `parameter persistent as text
property timeout as number = 3
property period as number = 0
on spriteTimer
  set timeout to period
  set period to timeout
  start timer event.timerName after (timeout + 2) ms to sprite persistent persistent
  set timeout to event.periodMs ms using keyboard
  set period of timer "bell" to timeout ms
end`;
    const lines = highlightBehaviorSource(source, 4);
    expect(lines[3]).toContainEqual({ kind: 'event', text: 'spriteTimer' });
    for (const index of [4, 5]) {
      expect(lines[index]).toContainEqual({ kind: 'word', text: 'timeout' });
      expect(lines[index]).toContainEqual({ kind: 'word', text: 'period' });
    }
    for (const text of ['start', 'timer', 'after', 'ms', 'sprite', 'persistent'])
      expect(lines[6]).toContainEqual({ kind: 'keyword', text });
    expect(lines[6]).toContainEqual({ kind: 'word', text: 'persistent' });
    expect(lines[6]).toContainEqual({ kind: 'field', text: 'event.timerName' });
    for (const text of ['timeout', 'ms', 'using', 'keyboard'])
      expect(lines[7]).toContainEqual({ kind: 'keyword', text });
    expect(lines[8]).toContainEqual({ kind: 'word', text: 'timeout' });
    expect(lines[8]).toContainEqual({ kind: 'keyword', text: 'period' });
    const header = source.split('  set timeout')[0];
    expect(suggestions(header + '  set period to ', 4)).toContain('timeout');
    expect(suggestions(header + '  set timeout to ', 4)).toContain('period');
  });

  it('suggests broadcasts, ordered arguments, message readers and writable listener results', () => {
    const handler = `parameter recipient as text
parameter immutable as boolean
global shared as boolean = false
property heard as boolean = false
on spriteMessage
  local accepted as boolean = false
  send "bump" to `;
    const options = (tail: string) => suggestions(handler + tail, 4);
    expect(options('all ')).toEqual(['sprites']);
    expect(options('all sprites ')).toEqual(['with', 'after', 'into']);
    expect(options('all sprites with 2, "hi", ')).toContain('true');
    expect(options('all sprites with 2, "hi", boole')).toEqual(['booleanArgument()']);
    expect(options('all sprites with 2, concat("a", te')).toContain('textArgument()');
    expect(options('all sprites with numberArgument(')).toContain('1');
    expect(options('all sprites with numberArgument(')).not.toContain('0');
    expect(options('all sprites with ' + '1, '.repeat(16))).toEqual([]);
    expect(options('all sprites with ' + '1, '.repeat(15) + '1 ')).toEqual(['after', 'into']);
    expect(options('all sprites with 2, "hi", true after 5 ticks into ')).toEqual([
      'shared',
      'heard',
      'accepted',
    ]);
    expect(options('sprite recipient into he')).toEqual(['heard']);
    expect(options('sprites [recipient] with 1, event.arg')).toEqual(['event.argumentCount']);
    expect(options('all sprites after 1 ticks into heard ')).toEqual([]);
    expect(suggestions('on spriteEntered\n  local n as number = numberArg', 4)).toEqual([]);
    expect(suggestions('on spriteMessage\n  local n as number = numberArg', 4)).toEqual([
      'numberArgument()',
    ]);
    expect(
      suggestions(
        'function numberArgument(n as number) as text\n  return "n"\nend function\non spriteMessage\n  local n as number = numberArg',
        4,
      ),
    ).toEqual([]);
    const highlighted = highlightBehaviorSource(
      handler + 'all sprites with 2, true into heard',
      4,
    ).at(-1);
    for (const text of ['all', 'sprites', 'with', 'into'])
      expect(highlighted).toContainEqual({ kind: 'keyword', text });
  });

  it('preserves contextual Studio names, syntax, whitespace and matching event scopes', () => {
    const source = `property list as list of decimal = []
function bonus(map as map of number) as number
  return get(map, "total") * (3 - 1)
end function
on frameEntered
  set list to sorted(list)
end`;
    const lines = highlightBehaviorSource(source, 4);
    expect(lines[0]).toContainEqual({ kind: 'word', text: 'list' });
    expect(lines[0]).toContainEqual({ kind: 'type', text: 'list' });
    expect(lines[0]).toContainEqual({ kind: 'type', text: 'decimal' });
    expect(lines[1]).toContainEqual({ kind: 'keyword', text: 'function' });
    expect(lines[1]).toContainEqual({ kind: 'function', text: 'bonus' });
    expect(lines[2]).toContainEqual({ kind: 'keyword', text: 'return' });
    expect(lines[2]).toContainEqual({ kind: 'function', text: 'get' });
    expect(lines[2]).toContainEqual({ kind: 'word', text: 'map' });
    expect(lines[2]).toContainEqual({ kind: 'symbol', text: '*' });
    expect(lines.map((line) => line.map(({ text }) => text).join('')).join('\n')).toBe(source);
    expect(behaviorCompletions('on ', 4, 3, 'frame').map(({ label }) => label)).toEqual([
      'framePrepared',
      'frameEntered',
      'frameExited',
      'frameMessage',
      'framePointer',
      'frameKey',
      'frameCuePassed',
      'frameMediaEnded',
      'exitFrame',
      'keyDown',
      'keyUp',
    ]);
    expect(behaviorCompletions('on ', 4, 3, 'movie').map(({ label }) => label)).toEqual([
      'moviePrepared',
      'movieStarted',
      'movieStopped',
      'movieMessage',
      'timer',
      'timeOut',
      'primaryPointer',
      'moviePointer',
      'primaryKey',
      'movieKey',
      'hotspotEnter',
      'hotspotExit',
      'hotspotClick',
      'nodeEnter',
      'nodeExit',
      'cuePassed',
      'mediaEnded',
      'startMovie',
      'keyDown',
      'keyUp',
    ]);
    expect(behaviorCompletions('on ', 4, 3, 'scene').map(({ label }) => label)).toEqual([
      'scenePrepared',
      'sceneEntered',
      'sceneExited',
    ]);
    expect(behaviorCompletions('on ', 4, 3, 'sprite').map(({ label }) => label)).toContain(
      'spriteStep',
    );
    expect(behaviorCompletions('on ', 4, 3, 'sprite').map(({ label }) => label)).not.toContain(
      'frameEntered',
    );
  });

  it('replaces a complete word at the caret and avoids suggestions inside comments and literals', () => {
    const source = 'on connectionAdded\r\n  rename event.targt to "title"\rend';
    const offset = source.indexOf('event.targt') + 8;
    const [option] = behaviorCompletions(source, 1, offset);
    const next = source.slice(0, option.from) + option.label + source.slice(option.to);
    expect(next).toBe(source.replace('event.targt', 'event.target'));
    expect(compileBehavior(next, 1).ok).toBe(true);
    expect(suggestions('on queueChanged\n  # send ')).toEqual([]);
    expect(suggestions('on queueChanged\n  send "not done')).toEqual([]);
    expect(suggestions('on queueChanged\n  send "not done"', 2)).toEqual(['to']);
  });

  it('preserves offsets and colors recognized types, events, and fields even in a draft', () => {
    const weird = 'one\r\n😀b\rfour';
    expect(behaviorSourceOffset(weird, { line: 2, column: 3 })).toBe(7);
    expect(behaviorSourceOffset(weird, { line: 2, column: 99 })).toBe(8);
    expect(behaviorSourceOffset(weird, { line: 3, column: 1 })).toBe(9);
    const source = `parameter title as text = "👋"
on connectionAdded
  set status of event.target to "planned"
  rename event.target to "unfinished
  rename queue.length to title # comment
end`;
    const lines = highlightBehaviorSource(source, 2);
    expect(lines[0]).toContainEqual({ kind: 'type', text: 'text' });
    expect(lines[1]).toContainEqual({ kind: 'event', text: 'connectionAdded' });
    expect(lines[2]).toContainEqual({ kind: 'keyword', text: 'status' });
    expect(lines[2]).toContainEqual({ kind: 'field', text: 'event.target' });
    expect(lines[3]).toContainEqual({ kind: 'invalid', text: '"unfinished' });
    expect(lines[4]).toContainEqual({ kind: 'word', text: 'queue.length' });
    expect(lines[4]).toContainEqual({ kind: 'comment', text: '# comment' });
    expect(highlightBehaviorSource(source, 99)[0]).toEqual([{ text: source.split('\n')[0] }]);
    expect(lines.map((line) => line.map(({ text }) => text).join('')).join('\n')).toBe(source);
    expect([...scanBehaviorLine('# Comment\u2028still comment')]).toEqual([
      { kind: 'comment', text: '# Comment\u2028still comment', column: 1 },
    ]);
    expect([...scanBehaviorLine('😀')]).toEqual([{ kind: 'invalid', text: '😀', column: 1 }]);
  });
});

it('suggests primary handlers by device, including later handlers, reset, disconnection and flush', () => {
  const text = 'on startMovie\n  ';
  const tail = '\nend\non primaryPointer "paint"\nend\non primaryKey "type"\nend';
  const choices = (line: string) =>
    behaviorCompletions(text + line + tail, 4, text.length + line.length, 'movie').map(
      (it) => it.label,
    );
  expect(choices('flush')).toEqual(['flushInputEvents()']);
  expect(choices('set mouse')).toEqual(['mouseDownScript', 'mouseUpScript']);
  expect(choices('set keyUpScript to ')).toEqual(
    expect.arrayContaining(['"type"', '"primaryKey"', '""']),
  );
  expect(choices('set keyUpScript to ')).not.toContain('"paint"');
  expect(choices('set mouseDownScript to ')).toEqual(
    expect.arrayContaining(['"paint"', '"primaryPointer"', '""']),
  );
  expect(suggestions('on primaryPointer ', 4)).toContain('"gate"');
  expect(suggestions('on movieKey ', 4)).toEqual([]);
  expect(suggestions('on run\n  flush', 3)).toEqual([]);
  expect(suggestions('on primaryPointer "gate"\n  signal score event.h', 4)).toContain(
    'event.handler',
  );
});

it('distinguishes a selected word from its same-named source', () => {
  const tokens = highlightBehaviorSource(
    'on frameEntered\n  put "red ball" into word\n  put word 2 of word\nend',
    4,
  )[2];
  expect(tokens.filter((t) => t.text === 'word')).toEqual([
    { kind: 'keyword', text: 'word' },
    { kind: 'word', text: 'word' },
  ]);
});
