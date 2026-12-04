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

  it('keeps Studio admission explicit and ordinary language discovery unchanged', () => {
    const source = 'on frameEntered\n  signal score "rush"\nend';
    expect(behaviorLanguageContracts().map(({ version }) => version)).toEqual([1, 2, 3]);
    expect(behaviorLanguageContract(BEHAVIOR_STUDIO_VERSION)).toBeUndefined();
    expect(studioBehaviorLanguageContract().version).toBe(4);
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
