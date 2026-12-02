import { describe, expect, it } from 'vitest';
import { compileBehavior } from '../src/behaviors/language';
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
