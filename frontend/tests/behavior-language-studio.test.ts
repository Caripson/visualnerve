import { describe, expect, it } from 'vitest';
import {
  BEHAVIOR_LIMITS,
  BEHAVIOR_STUDIO_VERSION,
  behaviorHandlerLocation,
  compileBehavior,
  compileStudioBehavior,
  createBehaviorBudget,
  createBehaviorInstanceState,
  runBehavior,
  type BehaviorStudioEvent,
  type BehaviorStudioScope,
} from '../src/behaviors/language';
import {
  behaviorLanguageContract,
  behaviorLanguageContracts,
  STUDIO_SPRITE_HIGHLIGHT_MAX_TICKS,
  studioBehaviorLanguageContract,
} from '../src/behaviors/language-contract';

const frame: BehaviorStudioEvent = {
  kind: 'frameEntered',
  sceneId: 'normal',
  frame: 5,
  tick: 500,
  arrivalOrdinal: 2,
};
const sprite: BehaviorStudioEvent = {
  ...frame,
  kind: 'spriteEntered',
  spriteId: 'person-a',
  spanId: 'span-a',
};

function program(source: string, scope?: BehaviorStudioScope) {
  const compiled = compileStudioBehavior(source, BEHAVIOR_STUDIO_VERSION, scope);
  if (!compiled.ok) throw new Error(compiled.error.message);
  return compiled.program;
}

describe('Studio scripts in the shared Behavior compiler', () => {
  it('evaluates a typed sprite activation and resolves a required bound marker', () => {
    const markerId = 'c0bf4708-5cc1-44ed-abff-193068dc6cfe';
    const code = program(
      `parameter marker as text
on spriteActivated
  if event.input == "keyboard" then
    set opacity of sprite to 45
    signal score event.bodyId
    go to marker marker
  end if
end`,
      'sprite',
    );
    const event: BehaviorStudioEvent = {
      ...sprite,
      kind: 'spriteActivated',
      bodyId: 'body-1',
      input: 'keyboard',
    };
    expect(code.handlers[0].body).toMatchObject([
      {
        kind: 'if',
        body: [
          { kind: 'setSpriteOpacity' },
          { kind: 'signalScore' },
          { kind: 'gotoScoreMarker', target: { kind: 'parameter', type: 'text', name: 'marker' } },
        ],
      },
    ]);
    expect(runBehavior(code, { marker: markerId }, event)).toMatchObject({
      ok: true,
      actions: [
        { kind: 'setSpriteOpacity', spriteId: 'person-a', percent: 45 },
        { kind: 'signalScore', signal: 'body-1' },
        { kind: 'gotoScoreMarker', markerId },
      ],
    });
    expect(runBehavior(code, { marker: markerId }, { ...event, input: 'pointer' })).toMatchObject({
      ok: true,
      actions: [],
    });
    expect(runBehavior(code, { marker: 'not-an-id' }, event)).toMatchObject({
      ok: false,
      error: { code: 'type', message: expect.stringContaining('saved marker UUID') },
    });
  });

  it('leaves sprite activation in sprite scope and marker targets in remappable bindings', () => {
    const markerId = 'c0bf4708-5cc1-44ed-abff-193068dc6cfe';
    const source = (prefix: string, operand: string) =>
      `${prefix}on spriteActivated\n  go to marker ${operand}\nend`;
    for (const invalid of [
      source('', JSON.stringify(markerId)),
      source(`parameter target as text = "${markerId}"\n`, 'target'),
      source('', 'event.spriteId'),
      `on spriteActivated\n  local target as text = "${markerId}"\n  go to marker target\nend`,
    ]) {
      expect(compileStudioBehavior(invalid, 4, 'sprite')).toMatchObject({
        ok: false,
        error: { code: 'syntax', message: expect.stringContaining('required text parameter') },
      });
    }
    expect(
      compileStudioBehavior(source('parameter target as text\n', 'target'), 4, 'frame'),
    ).toMatchObject({ ok: false, error: { code: 'context' } });
    expect(
      compileStudioBehavior('on spriteEntered\n  signal score event.input\nend'),
    ).toMatchObject({ ok: false, error: { code: 'context' } });
    expect(
      compileStudioBehavior(
        'parameter target as text\non spriteEntered\n  go to marker target\nend',
      ),
    ).toMatchObject({ ok: false, error: { code: 'context' } });
    expect(compileBehavior('on spriteActivated\nend', 3)).toMatchObject({ ok: false });
  });

  it('proposes play and return actions in the selected final branch, with source locations', () => {
    const markerId = 'c0bf4708-5cc1-44ed-abff-193068dc6cfe';
    const code = program(
      `parameter whereTo as text
on frameEntered
  signal score "here"
  if event.frame == 5 then
    if event.tick > 0 then
      play marker whereTo
    end if
  else
    play done
  end if
end`,
      'frame',
    );
    const signal = { kind: 'signalScore', signal: 'here', line: 3, column: 3 };
    const play = (event: BehaviorStudioEvent) => runBehavior(code, { whereTo: markerId }, event);
    expect(play(frame)).toMatchObject({
      ok: true,
      actions: [signal, { kind: 'playScoreMarker', markerId, line: 6, column: 7 }],
    });
    expect(play({ ...frame, frame: 1 })).toMatchObject({
      ok: true,
      actions: [signal, { kind: 'playDone', line: 9, column: 5 }],
    });
    expect(play({ ...frame, tick: 0 })).toMatchObject({ ok: true, actions: [signal] });
    expect(runBehavior(code, { whereTo: 'invalid' }, frame)).toMatchObject({
      ok: false,
      error: { code: 'type', message: expect.stringContaining('saved marker UUID') },
    });
  });

  it.each(['play marker destination', 'play done'])(
    'accepts %s in supported handlers only',
    (command) => {
      const compile = (event: string, body = command) =>
        compileStudioBehavior(`parameter destination as text\non ${event}\n  ${body}\nend`);
      for (const event of [
        'spriteActivated',
        'spritePointer',
        'castPointer',
        'framePointer',
        'moviePointer',
        'primaryPointer',
        'frameEntered',
      ])
        expect(compile(event)).toMatchObject({ ok: true });
      for (const event of [
        'framePrepared',
        'frameExited',
        'movieStarted',
        'spriteEntered',
        'sceneEntered',
        'spriteMessage',
        'castKey',
      ])
        expect(compile(event)).toMatchObject({ ok: false, error: { code: 'context', line: 3 } });
      expect(compile('frameEntered', command + ' extra')).toMatchObject({
        ok: false,
        error: { code: 'syntax' },
      });
      expect(compileBehavior(`on run\n  ${command}\nend`, 3)).toMatchObject({ ok: false });
    },
  );

  it('requires play done to exit the handler even inside a branch', () => {
    const command = 'play done';
    for (const body of [
      `${command}\n  signal score "later"`,
      `if true then\n    ${command}\n  end if\n  play done`,
      `if true then\n  else\n    ${command}\n    pass\n  end if`,
      `repeat 1\n    ${command}\n  end repeat`,
      `repeat 2\n    if true then\n      ${command}\n    end if\n  end repeat`,
    ]) {
      expect(compileStudioBehavior(`on spritePointer\n  ${body}\nend`)).toMatchObject({
        ok: false,
        error: {
          code: 'syntax',
          line: 2 + body.split('\n').findIndex((line) => line.trim() === command),
          message: expect.stringContaining('last in the handler'),
        },
      });
    }
  });

  it('keeps Studio admission explicit and ordinary language discovery unchanged', () => {
    const source = 'on frameEntered\n  signal score "rush"\nend';
    expect(behaviorLanguageContracts().map(({ version }) => version)).toEqual([1, 2, 3]);
    expect(behaviorLanguageContract(BEHAVIOR_STUDIO_VERSION)).toBeUndefined();
    expect(studioBehaviorLanguageContract().version).toBe(4);
    expect(studioBehaviorLanguageContract().parameterTypes).toContain('decimal');
    expect(
      behaviorLanguageContracts().every(
        ({ parameterTypes }) => !parameterTypes.includes('decimal'),
      ),
    ).toBe(true);
    expect(compileBehavior(source, 4)).toMatchObject({ ok: false, error: { code: 'version' } });
    expect(compileStudioBehavior(source, 3)).toMatchObject({
      ok: false,
      error: { code: 'version' },
    });
    expect(compileStudioBehavior(source, Number.MAX_SAFE_INTEGER)).toMatchObject({
      ok: false,
      error: { code: 'version' },
    });
    expect(program(source, 'frame').contexts).toEqual(['studio-frame']);
    expect(compileStudioBehavior(source, 4, 'sprite')).toMatchObject({
      ok: false,
      error: {
        code: 'context',
        line: 1,
        column: 1,
        message: expect.stringContaining('sprite scope'),
      },
    });
    expect(compileStudioBehavior('on "rush"\nend')).toMatchObject({
      ok: false,
      error: { code: 'syntax' },
    });
    expect(compileStudioBehavior('on connectionAdded\nend')).toMatchObject({
      ok: false,
      error: { code: 'syntax' },
    });
    expect(compileBehavior('on run\n  signal score "rush"\nend', 3)).toMatchObject({
      ok: false,
      error: { code: 'syntax' },
    });
    expect(
      compileStudioBehavior('on frameEntered\n  set diagram "grid" to false\nend'),
    ).toMatchObject({ ok: false });
  });

  it('proposes decimal Explore values from literals, a bound parameter and a local alias', () => {
    const controlId = 'c0bf4708-5cc1-44ed-abff-193068dc6cfe';
    const code = program(
      `parameter amount as decimal = 1.25
on frameEntered
  local rate as decimal = amount
  if rate >= 0.0 then
    set control "${controlId}" to rate
  end if
  set control "${controlId}" to 0.125
end`,
      'frame',
    );
    expect(code.parameters[0]).toMatchObject({
      name: 'amount',
      type: 'decimal',
      defaultValue: 1.25,
    });
    for (const [bindings, value] of [
      [{}, 1.25],
      [{ amount: 0.75 }, 0.75],
      [{ amount: 1 }, 1],
    ] as const) {
      expect(runBehavior(code, bindings, frame)).toMatchObject({
        ok: true,
        actions: [
          { kind: 'setExploreControl', controlId, value },
          { kind: 'setExploreControl', controlId, value: 0.125 },
        ],
      });
    }
    expect(runBehavior(code, { amount: -1.5 }, frame)).toMatchObject({
      ok: true,
      actions: [{ kind: 'setExploreControl', controlId, value: 0.125 }],
    });
    for (const amount of ['0.75', true, NaN, -Infinity, Infinity]) {
      expect(runBehavior(code, { amount }, frame)).toEqual({
        ok: false,
        error: {
          code: 'binding',
          line: 1,
          column: 11,
          message: 'Parameter "amount" requires a finite decimal.',
        },
      });
    }
    expect(
      runBehavior(
        program(
          `on spriteEntered
  set control "${controlId}" to -0.5
end`,
          'sprite',
        ),
        {},
        sprite,
      ),
    ).toMatchObject({
      ok: true,
      actions: [{ kind: 'setExploreControl', controlId, value: -0.5 }],
    });
  });

  it('keeps decimal as an identifier in all existing Studio source', () => {
    const withParameter = program(`parameter decimal as number = 20
on spriteEntered
  set opacity of sprite to decimal + 1
end`);
    const withLocal = program(`on spriteEntered
  local decimal as number = 20
  set opacity of sprite to decimal + 1
end`);
    for (const code of [withParameter, withLocal]) {
      expect(runBehavior(code, {}, sprite)).toMatchObject({
        ok: true,
        actions: [{ kind: 'setSpriteOpacity', percent: 21 }],
      });
    }
  });

  it('promotes mixed sums for controls and forces but keeps integer-only actions strict', () => {
    const other = 'c0bf4708-5cc1-44ed-abff-193068dc6cfe';
    const mixed = program(`parameter amount as decimal = 1.5
on spriteEntered
  set control "${other}" to amount + 1
  apply force amount + 1 1 to body "body"
end`);
    expect(runBehavior(mixed, {}, sprite)).toMatchObject({
      ok: true,
      actions: [
        { kind: 'setExploreControl', value: 2.5 },
        { kind: 'physics', command: { x: 2.5, y: 1 } },
      ],
    });
    for (const body of [
      'repeat amount + 1\n  end repeat',
      'repeat amount\n  end repeat',
      'set opacity of sprite to amount',
      'highlight sprite with "#FF0000" for amount ticks',
      'send "update" to sprite recipient after amount ticks',
      'set opacity of sprite to amount + 1',
    ]) {
      const source = `parameter amount as decimal = 1.5
parameter recipient as text
on spriteEntered
  ${body}
end`;
      expect(compileStudioBehavior(source)).toMatchObject({
        ok: false,
        error: { code: 'type', line: 4 },
      });
    }
    expect(
      compileStudioBehavior('parameter amount as number = 1.5\non frameEntered\nend'),
    ).toMatchObject({ ok: false, error: { code: 'type', line: 1 } });
    const largeDecimal = '9'.repeat(310) + '.0';
    expect(
      compileStudioBehavior(`parameter amount as decimal = ${largeDecimal}\non frameEntered\nend`),
    ).toMatchObject({
      ok: false,
      error: { code: 'type', line: 1, message: 'Expected a finite decimal.' },
    });
    const integer = program('parameter amount as number\non frameEntered\nend');
    expect(runBehavior(integer, { amount: 1.5 }, frame)).toMatchObject({
      ok: false,
      error: { code: 'binding', line: 1, message: 'Parameter "amount" requires a safe integer.' },
    });
  });

  it.each([1, 2, 3])(
    'retains the original v%i lexical and type gates for decimal syntax',
    (version) => {
      const prefix = 'parameter amount as number = 1';
      expect(compileBehavior(`${prefix}.5\non queueChanged\nend`, version)).toEqual({
        ok: false,
        error: {
          code: 'syntax',
          line: 1,
          column: prefix.length + 1,
          message: 'Unexpected character or unclosed string.',
        },
      });
      expect(
        compileBehavior('parameter amount as decimal = 1\non queueChanged\nend', version),
      ).toMatchObject({ ok: false, error: { code: 'type', line: 1 } });
    },
  );

  it('emits bound-only opacity with distinct scalar parameters and state per sprite', () => {
    const code = program(
      `parameter opacity as number
property visits as number = 0
on spriteEntered
  set visits to visits + 1
  if event.sceneId == "normal" and event.frame == 5 and event.tick == 500 and event.arrivalOrdinal == 2 and event.spanId != "" then
    set opacity of sprite to opacity + visits
  end if
end
on spriteExited
  signal score event.spriteId
end`,
      'sprite',
    );
    expect(code.contexts).toEqual(['studio-sprite']);
    const initial = createBehaviorInstanceState(code);
    const a = runBehavior(code, { opacity: 29 }, sprite, { state: initial });
    const b = runBehavior(
      code,
      { opacity: 69 },
      { ...sprite, spriteId: 'person-b', spanId: 'span-b' },
      { state: initial },
    );
    expect(a).toEqual({
      ok: true,
      actions: [
        { kind: 'setSpriteOpacity', spriteId: 'person-a', percent: 30, line: 6, column: 5 },
      ],
      state: { visits: 1 },
    });
    expect(b).toEqual({
      ok: true,
      actions: [
        { kind: 'setSpriteOpacity', spriteId: 'person-b', percent: 70, line: 6, column: 5 },
      ],
      state: { visits: 1 },
    });
    expect(initial).toEqual({ visits: 0 });
    if (!a.ok) throw new Error(a.error.message);
    expect(runBehavior(code, { opacity: 29 }, sprite, { state: a.state })).toMatchObject({
      ok: true,
      actions: [{ percent: 31 }],
      state: { visits: 2 },
    });
    expect(
      runBehavior(code, { opacity: 29 }, { ...sprite, kind: 'spriteExited' }, { state: a.state }),
    ).toMatchObject({
      ok: true,
      actions: [{ kind: 'signalScore', signal: 'person-a', line: 10, column: 3 }],
      state: { visits: 1 },
    });
  });

  it('types the frame scope, keeps event fields read-only, and preserves code positions', () => {
    const code = program(
      `parameter destination as text = "rusning"
property lastFrame as number = 0
on frameEntered
  set lastFrame to event.frame
  if event.sceneId == "normal" and lastFrame == 5 then
    signal score destination
  end if
end`,
      'frame',
    );
    expect(behaviorHandlerLocation(code, frame)).toEqual({ line: 3, column: 1 });
    expect(behaviorHandlerLocation(code, sprite)).toBeUndefined();
    expect(runBehavior(code, {}, frame)).toEqual({
      ok: true,
      actions: [{ kind: 'signalScore', signal: 'rusning', line: 6, column: 5 }],
      state: { lastFrame: 5 },
    });
    expect(
      runBehavior(code, {}, { kind: 'queueChanged', nodeId: 'unrelated', previous: 2, current: 3 }),
    ).toEqual({ ok: true, actions: [] });

    const invalid = (line: string) => compileStudioBehavior(`on frameEntered\n  ${line}\nend`);
    expect(invalid('set opacity of sprite to 10')).toMatchObject({
      ok: false,
      error: { code: 'context', line: 2, column: 3 },
    });
    expect(invalid('signal score event.spriteId')).toMatchObject({
      ok: false,
      error: { code: 'context', line: 2 },
    });
    expect(invalid('set event.frame to 6')).toMatchObject({
      ok: false,
      error: { code: 'context', message: expect.stringContaining('read-only') },
    });
    expect(invalid('signal score event.frame')).toMatchObject({
      ok: false,
      error: { code: 'type', message: expect.stringContaining('text') },
    });
    expect(compileStudioBehavior('parameter target as node\non frameEntered\nend')).toMatchObject({
      ok: false,
      error: { code: 'type', line: 1 },
    });
  });

  it('validates percent literals and computed values before returning any actions or state', () => {
    const literal = (percent: string) =>
      compileStudioBehavior(`on spriteEntered\n  set opacity of sprite to ${percent}\nend`);
    for (const percent of ['-1', '101']) {
      expect(literal(percent)).toMatchObject({
        ok: false,
        error: { code: 'limit', line: 2, column: 28 },
      });
    }
    expect(literal('"50"')).toMatchObject({ ok: false, error: { code: 'type', line: 2 } });
    expect(literal('0').ok).toBe(true);
    expect(literal('100').ok).toBe(true);
    expect(
      compileStudioBehavior('on spriteEntered\n  set opacity of event.spriteId to 50\nend'),
    ).toMatchObject({ ok: false, error: { code: 'syntax', message: 'Expected "sprite".' } });
    const code = program(`parameter value as number
property changed as boolean = false
on spriteEntered
  set changed to true
  signal score "first"
  set opacity of sprite to value + 1
end`);
    const state = createBehaviorInstanceState(code);
    expect(runBehavior(code, { value: 100 }, sprite, { state })).toEqual({
      ok: false,
      error: {
        code: 'limit',
        line: 6,
        column: 28,
        message: 'Sprite opacity percent must be an integer from 0 through 100.',
      },
    });
    expect(state).toEqual({ changed: false });
  });

  it('proposes an attributed highlight for the event sprite using typed expressions', () => {
    const code = program(
      `parameter ink as text = "#FFAA01"
parameter duration as number
on spriteEntered
  highlight sprite with ink for duration + 1 ticks
end`,
      'sprite',
    );
    expect(runBehavior(code, { duration: 1499 }, sprite)).toEqual({
      ok: true,
      actions: [
        {
          kind: 'highlightSprite',
          spriteId: sprite.spriteId,
          color: '#ffaa01',
          durationTicks: 1500,
          line: 4,
          column: 3,
        },
      ],
    });
    expect(runBehavior(code, { duration: 0 }, sprite)).toMatchObject({
      ok: true,
      actions: [{ durationTicks: 1 }],
    });
    expect(
      runBehavior(code, { duration: STUDIO_SPRITE_HIGHLIGHT_MAX_TICKS - 1 }, sprite),
    ).toMatchObject({
      ok: true,
      actions: [{ durationTicks: STUDIO_SPRITE_HIGHLIGHT_MAX_TICKS }],
    });
    expect(runBehavior(code, { ink: 'blue', duration: 1 }, sprite)).toMatchObject({
      ok: false,
      error: { code: 'type', line: 4, column: 25 },
    });
    expect(
      runBehavior(code, { duration: STUDIO_SPRITE_HIGHLIGHT_MAX_TICKS }, sprite),
    ).toMatchObject({
      ok: false,
      error: { code: 'limit', line: 4, column: 33 },
    });
  });

  it('checks highlight literals and preserves frame and earlier language contexts', () => {
    const highlight = (color: string, duration: string) =>
      `on spriteEntered\n  highlight sprite with ${color} for ${duration} ticks\nend`;
    for (const duration of ['-1', '0', String(STUDIO_SPRITE_HIGHLIGHT_MAX_TICKS + 1)]) {
      expect(compileStudioBehavior(highlight('"#AA2211"', duration))).toMatchObject({
        ok: false,
        error: { code: 'limit', line: 2, column: 39 },
      });
    }
    expect(compileStudioBehavior(highlight('"#123"', '1'))).toMatchObject({
      ok: false,
      error: { code: 'type', line: 2, column: 25 },
    });
    expect(compileStudioBehavior(highlight('"#123456"', '"1"'))).toMatchObject({
      ok: false,
      error: { code: 'type', line: 2, column: 39 },
    });
    expect(
      compileStudioBehavior(
        highlight('"#123456"', '1').replace('spriteEntered', 'frameEntered'),
        4,
        'frame',
      ),
    ).toMatchObject({
      ok: false,
      error: { code: 'context', line: 2, column: 3 },
    });
    for (const version of [1, 2, 3]) {
      expect(
        compileBehavior(
          highlight('"#123456"', '1').replace('spriteEntered', 'connectionAdded'),
          version,
        ),
      ).toMatchObject({ ok: false, error: { code: 'syntax', line: 2, column: 3 } });
    }
    expect(
      compileStudioBehavior(
        `parameter highlight as text = "#ff0011"
on spriteEntered
  highlight sprite with highlight for 1 ticks
end`,
      ).ok,
    ).toBe(true);
  });

  it('applies printable name, handler action, per-tick, total and depth limits to Score signals', () => {
    const code = program(`parameter name as text = "next"
on frameEntered
  repeat 32
    signal score name
  end repeat
end`);
    for (const invalid of ['', '\n', 'x'.repeat(BEHAVIOR_LIMITS.messageLength + 1)]) {
      expect(
        compileStudioBehavior(`on frameEntered\n  signal score ${JSON.stringify(invalid)}\nend`),
      ).toMatchObject({ ok: false, error: { code: 'type', line: 2 } });
      expect(runBehavior(code, { name: invalid }, frame)).toMatchObject({
        ok: false,
        error: { code: 'type', line: 4 },
      });
    }
    const tooManyActions = program(
      'on frameEntered\n  repeat 32\n    signal score "x"\n  end repeat\n  signal score "y"\nend',
    );
    expect(runBehavior(tooManyActions, {}, frame)).toMatchObject({
      ok: false,
      error: { code: 'limit', line: 5, message: 'Too many actions in one handler.' },
    });

    const budget = createBehaviorBudget();
    const batch = BEHAVIOR_LIMITS.actionsPerHandler;
    const batchesPerTick = BEHAVIOR_LIMITS.messagesPerTime / batch;
    for (let index = 0; index < batchesPerTick; index++) {
      const result = runBehavior(code, {}, frame, { budget });
      expect(result.ok && result.actions).toHaveLength(batch);
    }
    expect(runBehavior(code, {}, frame, { budget })).toMatchObject({
      ok: false,
      error: { code: 'limit', line: 4, message: 'Too many Score signals at this Studio time.' },
    });
    expect(runBehavior(code, {}, { ...frame, tick: 501 }, { budget, timeSeconds: 0 }).ok).toBe(
      true,
    );
    expect(runBehavior(code, {}, frame, { depth: BEHAVIOR_LIMITS.messageDepth })).toMatchObject({
      ok: false,
      error: { code: 'limit', message: 'Score signal chain is too deep.' },
    });

    const total = createBehaviorBudget();
    for (let tick = 0; tick < BEHAVIOR_LIMITS.messagesPerRun / batch; tick++) {
      expect(runBehavior(code, {}, { ...frame, tick }, { budget: total }).ok).toBe(true);
    }
    expect(runBehavior(code, {}, frame, { budget: total })).toMatchObject({
      ok: false,
      error: { code: 'limit', message: 'Too many Score signals in this Studio run.' },
    });
  });
});
