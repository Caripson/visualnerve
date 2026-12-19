import { describe, expect, it } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  createBehaviorInstanceState,
  runBehavior,
  type BehaviorInstanceState,
} from '../src/behaviors/language';
import { studioBehaviorParameterUses } from '../src/studio/behavior-reference-remap';

const event = {
  kind: 'frameEntered',
  sceneId: 'intro',
  frame: 0,
  tick: 0,
  arrivalOrdinal: 1,
} as const;

function compile(source: string) {
  const built = compileStudioBehavior(source);
  if (!built.ok) throw new Error(JSON.stringify(built.error));
  return built.program;
}

function run(source: string, state?: BehaviorInstanceState) {
  return runBehavior(compile(source), {}, event, { state });
}

describe('Studio functions and expressions', () => {
  it('restores recursive argument frames and propagates a nested early return', () => {
    const source = `property answer as number = 0
function factorial(n as number) as number
  if n == 0 then
    return 1
  else
    return factorial(n-1) * n
  end if
end function
function first(n as number) as number
  repeat 3
    if n > 0 then
      return factorial(n)
    end if
  end repeat
  return 0
end function
on frameEntered
  local n as number = 4
  set answer to first(n) + n
end`;
    expect(run(source)).toMatchObject({ ok: true, state: { answer: 28 } });
  });

  it('uses product precedence, parentheses and both forms of subtraction', () => {
    const source = `property answer as number = 0
on frameEntered
  set answer to max(1, (10 -2) * 3 - 10 % 3 + round(7 / 2)) - abs(-3)
end`;
    expect(run(source)).toMatchObject({ ok: true, state: { answer: 24 } });
  });

  it('retains the signed second coordinate of previously valid physics commands', () => {
    for (const pair of ['1 -2', '1-2', '(3 -2) -2', 'x (x * -2)']) {
      const result = run(
        `on frameEntered\n  local x as number = 1\n  apply impulse ${pair} to body "ball"\nend`,
      );
      expect(result).toMatchObject({ ok: true, actions: [{ command: { x: 1, y: -2 } }] });
    }
  });

  it('keeps new words contextual and permits variables named like builtins', () => {
    expect(
      run(`property function as number = 1
property return as number = 0
on frameEntered
  local count as number = 2
  local map as text = "abc"
  set return to count + function + count(map)
end`),
    ).toMatchObject({ ok: true, state: { function: 1, return: 6 } });
  });

  it('keeps collection arguments immutable and typed across assignments and instances', () => {
    const source = `property weights as list of decimal = []
property flags as map of boolean = {}
property label as text = ""
function addWeight(values as list of decimal) as list of decimal
  set values to append(values, 0.25)
  return values
end function
on frameEntered
  local previous as list of decimal = weights
  set weights to addWeight(weights)
  set flags to put(flags, upper("hit"), true)
  if get(flags, "HIT") and at(weights, 1) == 0.25 then
    set label to concat(lower(at(keys(flags), 1)), asText(count(previous)))
  end if
end`;
    const initial = createBehaviorInstanceState(compile(source));
    const first = run(source, initial);
    expect(first).toMatchObject({
      ok: true,
      state: { weights: [0.25], flags: { HIT: true }, label: 'hit0' },
    });
    if (!first.ok) throw new Error(first.error.message);
    expect(run(source, first.state)).toMatchObject({
      ok: true,
      state: { weights: [0.25, 0.25], label: 'hit1' },
    });
    expect(initial).toEqual({ weights: [], flags: {}, label: '' });
    expect(first.state?.weights).toEqual([0.25]);
    expect(run(source, { ...initial, flags: { HIT: 'true' } })).toMatchObject({
      ok: false,
      error: { code: 'binding' },
    });
  });

  it('repeats seeded draws across independent executions', () => {
    const source = `property roll as number = 0
on frameEntered
  set roll to sample(1234, 6)
end`;
    const result = run(source);
    expect(result).toMatchObject({ ok: true, state: { roll: expect.any(Number) } });
    expect(run(source)).toEqual(result);
  });

  it.each(['1 / 0', '5 % 0', '9007199254740991 * 2', '9007199254740991 + 1'])(
    'reports arithmetic failure at the source without publishing partial state for %s',
    (expr) => {
      const state = { scores: [1] };
      const result = run(
        `property scores as list of number = []
on frameEntered
  set scores to append(scores, 2)
  local errorValue as ${expr.includes('/') ? 'decimal' : 'number'} = ${expr}
end`,
        state,
      );
      expect(result).toMatchObject({ ok: false, error: { code: 'type', line: 4 } });
      expect(result).not.toHaveProperty('state');
      expect(state.scores).toEqual([1]);
    },
  );

  it.each([
    ['return event.frame', 'context'],
    ['return total', 'context'],
    ['set total to 1\n  return 0', 'context'],
    ['if true then\n    return 0\n  end if', 'syntax'],
    ['return "wrong"', 'type'],
    ['return abs(false)', 'type'],
    ['return mystery(1)', 'syntax'],
    ['return score("x")', 'type'],
    ['return score()', 'type'],
  ])('rejects invalid function bodies (%s)', (body, code) => {
    expect(
      compileStudioBehavior(`property total as number = 0
function score(x as number) as number
  ${body}
end function
on frameEntered
  set total to score(1)
end`),
    ).toMatchObject({ ok: false, error: { code } });
  });

  it('bounds user recursion and shares a call budget with builtins across loops', () => {
    expect(
      run(`function recurse() as number
  return recurse()
end function
on frameEntered
  local result as number = recurse()
end`),
    ).toMatchObject({ ok: false, error: { code: 'limit', message: /stack/ } });
    const source = `on frameEntered
  repeat 32
    local x as number = abs(-1)
  end repeat
end`;
    expect(run(source)).toMatchObject({ ok: true });
    expect(
      run(source.replace('on frameEntered', 'on frameEntered\n  local y as number = abs(-1)')),
    ).toMatchObject({ ok: false, error: { code: 'limit', message: /calls/ } });
    expect(
      compileStudioBehavior(
        `on frameEntered\n  local x as number = ${'abs('.repeat(17)}0${')'.repeat(17)}\nend`,
      ),
    ).toMatchObject({ ok: false, error: { code: 'limit' } });
  });

  it('rejects mixed element types and collection parameters', () => {
    expect(
      compileStudioBehavior(`property scores as list of number = []
on frameEntered
  set scores to append(scores, "1")
end`),
    ).toMatchObject({ ok: false, error: { code: 'type' } });
    expect(
      compileStudioBehavior('parameter scores as list of number\non frameEntered\nend'),
    ).toMatchObject({ ok: false });
  });

  it('preserves ordinary text uses inside calls when classifying copyable references', () => {
    const program = compile(`parameter recipient as text
on spriteActivated
  local title as text = concat(recipient, " received")
  send "answer" to sprite recipient
end`);
    const usage = studioBehaviorParameterUses(program).get('recipient')!;
    expect(usage.ordinary).toMatchObject({ line: 3 });
    expect(usage.targets.size).toBe(1);
  });

  it.each([1, 2, 3])('does not expose Studio functions to version %i', (version) => {
    expect(
      compileBehavior(
        'function answer() as number\n  return 42\nend function\non run\nend',
        version,
      ),
    ).toMatchObject({ ok: false });
  });
});
