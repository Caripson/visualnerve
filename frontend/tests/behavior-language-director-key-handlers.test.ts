import { expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior } from '../src/behaviors/language';

const keys = 'On KEYDOWN\n pass\nEnd keyDown\non keyUp\n pass\nend keyUp';

it.each([
  ['sprite', 'spriteActivated'],
  ['cast', 'castPointer'],
  ['frame', 'exitFrame'],
  ['movie', 'startMovie'],
] as const)(
  'resolves both classic key phases from a %s attachment or sibling handler',
  (scope, sibling) => {
    const expected = [
      { kind: scope + 'Key', keyPhase: 'down' },
      { kind: scope + 'Key', keyPhase: 'up' },
    ];
    expect(compileStudioBehavior(keys, 4, scope)).toMatchObject({
      ok: true,
      program: { handlers: expected },
    });
    const inferred = compileStudioBehavior(`${keys}\non ${sibling}\nend`);
    if (!inferred.ok) throw Error(inferred.error.message);
    expect(inferred.program.handlers.slice(0, 2)).toMatchObject(expected);
    for (const duplicate of ['keyDown', 'KEYUP', scope + 'Key']) {
      expect(compileStudioBehavior(`${keys}\non ${duplicate}\nend`, 4, scope)).toMatchObject({
        ok: false,
        error: { code: 'syntax', line: 7 },
      });
    }
    expect(compileStudioBehavior(`on ${scope}Key\nend\n${keys}`, 4, scope)).toMatchObject({
      ok: false,
      error: { code: 'syntax', line: 3 },
    });
  },
);

it('rejects mismatched key endings and keeps classic keys outside scenes and versions 1 to 3', () => {
  for (const name of ['keyDown', 'keyUp']) {
    const source = `on ${name}\nend`;
    expect(compileStudioBehavior(source, 4, 'scene')).toMatchObject({
      ok: false,
      error: { code: 'context', line: 1 },
    });
    const wrong = name === 'keyDown' ? 'keyUp' : 'keyDown';
    expect(compileStudioBehavior(source + ' ' + wrong)).toMatchObject({
      ok: false,
      error: { code: 'syntax', line: 2 },
    });
    for (const version of [1, 2, 3]) expect(compileBehavior(source, version).ok).toBe(false);
  }
});
