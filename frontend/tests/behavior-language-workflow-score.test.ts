import { expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';

const create = 'create scene "Launch" frames 90';
const place = 'place node card in scene "Launch" from 10 for 60 frames at 120 160 as "Fly in"';
const key = 'keyframe "Fly in" at 0 position 120 160';

function workflow(source: string) {
  const compiled = compileBehavior(source, 3);
  if (!compiled.ok) throw new Error(compiled.error.message);
  return compiled.program;
}

it('proposes named Score edits in order with the identity of the newly created Chart node', () => {
  const program = workflow(`on run
  create node "note" named "Card" at 20 40 as card
  ${create}
  ${place}
  ${key}
  keyframe "Fly in" at 59 position 450 100
end`);
  const result = runBehavior(program, {}, { kind: 'run' }, { allocateNodeId: () => 'new-card' });
  expect(result).toMatchObject({
    ok: true,
    actions: [
      { kind: 'createNode', nodeId: 'new-card' },
      { kind: 'createScene', name: 'Launch', frameCount: 90, line: 3, column: 3 },
      {
        kind: 'placeNode',
        nodeId: 'new-card',
        scene: 'Launch',
        firstFrame: 10,
        durationFrames: 60,
        x: 120,
        y: 160,
        name: 'Fly in',
        line: 4,
        column: 3,
      },
      { kind: 'keyframePosition', name: 'Fly in', frame: 0, x: 120, y: 160, line: 5, column: 3 },
      { kind: 'keyframePosition', name: 'Fly in', frame: 59, x: 450, y: 100 },
    ],
  });
});

it('accepts a saved node and expressions without reserving the new command words', () => {
  const program = workflow(`parameter card as node
parameter scene as text
parameter frames as number
on run
  local position as number = 120
  local keyframe as text = "Enter"
  create scene scene frames frames + 10
  place node card in scene scene from 0 for frames frames at position 160 as keyframe
  keyframe keyframe at 1 + 2 position position + 30 180
end`);
  const bindings = { card: 'saved-card', scene: 'Intro', frames: 40 };
  const run = (saved: boolean) =>
    runBehavior(program, bindings, { kind: 'run' }, { nodeExists: () => saved });
  expect(run(true)).toMatchObject({
    ok: true,
    actions: [
      { kind: 'createScene', name: 'Intro', frameCount: 50 },
      {
        kind: 'placeNode',
        nodeId: 'saved-card',
        scene: 'Intro',
        durationFrames: 40,
        name: 'Enter',
      },
      { kind: 'keyframePosition', name: 'Enter', frame: 3, x: 150, y: 180 },
    ],
  });
  expect(run(false)).toMatchObject({ ok: false, error: { code: 'binding' } });
});

it('reserves saved Score operations for a manual version 3 run', () => {
  for (const command of [create, place, key]) {
    const automatic = `parameter card as node\non connectionAdded\n  ${command}\nend`;
    expect(compileBehavior(automatic, 3)).toMatchObject({
      ok: false,
      error: { code: 'context', line: 3, column: 3 },
    });
    expect(compileBehavior(automatic, 2).ok).toBe(false);
    expect(
      compileStudioBehavior(`on startMovie\n  ${command}\nend startMovie`, 4, 'movie').ok,
    ).toBe(false);
  }
});

it('rejects invalid command syntax and operand types', () => {
  for (const command of [
    'create scene 3 frames 30',
    'create scene "Launch" frames true',
    place.replace('card', '"card"'),
    place.replace('"Launch"', '90'),
    place.replace('60 frames', '60'),
    place.replace('"Fly in"', 'card'),
    key.replace('at 0', 'at true'),
    key.replace('position 120', 'position "120"'),
    key + ' extra',
  ]) {
    expect(
      compileBehavior(`parameter card as node\non run\n  ${command}\nend`, 3).ok,
      command,
    ).toBe(false);
  }
});
