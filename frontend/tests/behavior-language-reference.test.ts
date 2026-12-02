import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compileBehavior,
  compilePreviewBehavior,
  createBehaviorInstanceState,
  runBehavior,
  type BehaviorBindings,
  type BehaviorEvent,
  type BehaviorRunOptions,
} from '../src/behaviors/language';
import { behaviorLanguageContract } from '../src/behaviors/language-contract';

const reference = readFileSync(
  resolve('../hugo/content/help/visual-nerve-script.md'),
  'utf8',
).replace(/\r\n/g, '\n');

const examples = Array.from(
  reference.matchAll(/<!-- vn-script: ([a-z-]+) v(\d+) -->\n```text\n([\s\S]*?)\n```/g),
  ([, id, version, source]) => ({ id, version: Number(version), source }),
);

const exampleVersions = {
  'rename-card': 1,
  'queue-threshold': 1,
  'open-reserve': 1,
  'title-and-status': 2,
  'delayed-counter': 2,
  'counted-batch': 2,
} as const;

function compileExample(id: keyof typeof exampleVersions) {
  const example = examples.find((entry) => entry.id === id);
  if (!example) throw new Error(`The Language Reference is missing ${id}.`);
  const result = compileBehavior(example.source, example.version);
  if (!result.ok) throw new Error(`${id}: ${JSON.stringify(result.error)}`);
  return result.program;
}

function execute(
  id: keyof typeof exampleVersions,
  bindings: BehaviorBindings,
  event: BehaviorEvent,
  options?: BehaviorRunOptions,
) {
  const result = runBehavior(compileExample(id), bindings, event, options);
  if (!result.ok) throw new Error(`${id}: ${JSON.stringify(result.error)}`);
  return result;
}

const connection = {
  kind: 'connectionAdded',
  edgeId: 'edge-1',
  source: 'source-card',
  target: 'target-card',
} as const;

const queue = {
  kind: 'queueChanged',
  nodeId: 'intake',
  previous: 15,
  current: 16,
} as const;

const delivery = {
  kind: 'message',
  name: 'open checkout',
  source: 'intake',
  target: 'checkout',
} as const;

function referenceRows(table: string): string[][] {
  const start = reference.split(`<!-- vn-registry: ${table} -->\n`)[1];
  if (!start) throw new Error(`Missing reference table ${table}.`);
  return (start.split('\n\n')[0] ?? '')
    .split('\n')
    .slice(2)
    .map((row) =>
      row
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}

const inlineCode = (value: string) => `\`${value}\``;
const integer = (value: number) => value.toLocaleString('en-US');

describe('published Visual Nerve Script reference', () => {
  it('identifies each published example and its language version', () => {
    expect(examples.map(({ id, version }) => [id, version])).toEqual(
      Object.entries(exampleVersions),
    );
    expect(reference.match(/^```text$/gm)).toHaveLength(examples.length);
  });

  it.each(examples)('compiles $id with language version $version', ({ source, version }) => {
    expect(compileBehavior(source, version)).toMatchObject({
      ok: true,
      program: { version },
    });
    if (version === 1) expect(compilePreviewBehavior(source, version).ok).toBe(true);
    else
      expect(compilePreviewBehavior(source, version)).toMatchObject({
        ok: false,
        error: { code: 'version', line: 1, column: 1 },
      });
  });

  it('keeps reference types, operators, handlers and action spellings in step with the registry', () => {
    const preview = behaviorLanguageContract(1)!;
    const development = behaviorLanguageContract(2)!;
    expect(referenceRows('types').map(([type]) => type)).toEqual(
      development.parameterTypes.map(inlineCode),
    );
    expect(referenceRows('precedence').map(([operators]) => operators)).toEqual(
      development.precedence.map((level) => level.map(inlineCode).join(', ')),
    );
    expect(
      referenceRows('events').map(([handler, context, , fields]) => [handler, context, fields]),
    ).toEqual(
      Object.values(development.events).map(({ syntax, context, fields }) => [
        inlineCode(syntax),
        context === 'editor' ? 'Editor' : 'Simulation',
        Object.entries(fields)
          .map(([field, type]) => `\`${field}\` (${type})`)
          .join(', '),
      ]),
    );
    const actionEventLabels = {
      connectionAdded: '`connectionAdded`',
      queueChanged: '`queueChanged`',
      message: 'quoted message handlers',
    };
    expect(
      referenceRows('actions')
        .map(([syntax, , context]) => [syntax, context])
        .sort(),
    ).toEqual(
      Object.values(development.actions)
        .map(({ syntax, events }) => {
          const label = events.map((event) => actionEventLabels[event]).join(' and ');
          const context =
            development.events[events[0]].context === 'editor' ? 'the editor' : 'simulation';
          return [inlineCode(syntax), `${label} in ${context}`];
        })
        .sort(),
    );
    expect(preview.actions.setStatus).toBeUndefined();
    expect(preview.actions.send?.optionalArguments).toBeUndefined();
    expect(development.actions.setStatus?.events).toEqual(['connectionAdded']);
    expect(development.actions.send?.optionalArguments).toEqual({ seconds: 'number' });
  });

  it('publishes the interpreter bounds for both language versions', () => {
    const preview = behaviorLanguageContract(1)!;
    const development = behaviorLanguageContract(2)!;
    const { limits } = preview;
    expect(development.limits).toEqual(limits);
    expect(Object.fromEntries(referenceRows('limits'))).toEqual({
      'Source length': `${integer(limits.sourceLength)} UTF-16 code units`,
      'Source lines': integer(limits.lines),
      'Parameters per definition': integer(limits.parameters),
      'Identifier length': `${integer(limits.parameterNameLength)} UTF-16 code units`,
      'Nested blocks': integer(limits.nestingDepth),
      'Instructions per handler': integer(limits.instructionsPerHandler),
      'Action proposals per handler': integer(limits.actionsPerHandler),
      'Message name length': `${integer(limits.messageLength)} UTF-16 code units`,
      'Message hops per cause': integer(limits.messageDepth),
      'Sends per originating timestamp': integer(limits.messagesPerTime),
      'Sends per run': integer(limits.messagesPerRun),
      'Version 2 properties': integer(development.properties!.limit),
      'Version 2 repeat count': `0–${integer(development.repeatCount!)}`,
      'Version 2 delay in seconds': `0–${integer(development.delayedSendSeconds!)}`,
    });
  });

  it('renames the target with the default or the configured name', () => {
    expect(execute('rename-card', {}, connection).actions).toMatchObject([
      { kind: 'rename', nodeId: connection.target, title: 'Quality check' },
    ]);
    expect(execute('rename-card', { nextName: 'Read results' }, connection).actions).toMatchObject([
      { kind: 'rename', nodeId: connection.target, title: 'Read results' },
    ]);
  });

  it('sends on the queue threshold crossing and proposes reserve work at the recipient', () => {
    const refs = {
      nodeExists: (id: string) => id === 'checkout',
      resourceExists: (id: string) => id === 'cashier-team',
    };
    expect(execute('queue-threshold', { receiver: 'checkout' }, queue, refs).actions).toMatchObject(
      [{ kind: 'send', nodeId: 'checkout', message: delivery.name }],
    );
    expect(
      execute(
        'queue-threshold',
        { receiver: 'checkout' },
        { ...queue, previous: 16, current: 17 },
        refs,
      ).actions,
    ).toEqual([]);
    expect(
      execute('open-reserve', { staffing: 'cashier-team' }, delivery, refs).actions,
    ).toMatchObject([{ kind: 'openReserve', nodeId: 'checkout', resourceId: 'cashier-team' }]);
  });

  it('proposes the title before the status in the v2 editor example', () => {
    const proposed = (title: string) => [
      { kind: 'rename', nodeId: connection.target, title },
      { kind: 'setStatus', nodeId: connection.target, status: 'in-progress' },
    ];
    expect(execute('title-and-status', {}, connection).actions).toMatchObject(
      proposed('Standard review'),
    );
    expect(execute('title-and-status', { urgent: true }, connection).actions).toMatchObject(
      proposed('Priority review'),
    );
  });

  it('tracks v2 queue increases independently and proposes a three-second delay once', () => {
    const start = Object.freeze(createBehaviorInstanceState(compileExample('delayed-counter')));
    const binding = { receiver: 'checkout' };
    const first = execute('delayed-counter', binding, queue, { state: start });
    expect(first).toMatchObject({ actions: [], state: { increases: 1 } });
    const fall = execute(
      'delayed-counter',
      binding,
      { ...queue, previous: 16, current: 15 },
      {
        state: first.state,
      },
    );
    expect(fall).toMatchObject({ actions: [], state: { increases: 1 } });
    const second = execute('delayed-counter', binding, queue, { state: fall.state });
    expect(second).toMatchObject({
      actions: [{ kind: 'send', nodeId: 'checkout', message: delivery.name, delaySeconds: 3 }],
      state: { increases: 2 },
    });
    const separateBinding = execute('delayed-counter', { receiver: 'checkout-b' }, queue, {
      state: start,
    });
    expect(separateBinding).toMatchObject({ actions: [], state: { increases: 1 } });
    const third = execute('delayed-counter', binding, queue, { state: second.state });
    expect(third).toMatchObject({ actions: [], state: { increases: 3 } });
  });

  it('proposes exactly the bounded batch count chosen by the binding', () => {
    const message = { ...delivery, name: 'batch ready' };
    const binding = { receiver: 'inspector' };
    const proposal = { kind: 'send', nodeId: 'inspector', message: 'inspect item' };
    expect(execute('counted-batch', binding, message).actions).toMatchObject([proposal, proposal]);
    expect(execute('counted-batch', { ...binding, count: 0 }, message).actions).toEqual([]);
    expect(execute('counted-batch', { ...binding, count: 32 }, message).actions).toHaveLength(32);
  });
});
