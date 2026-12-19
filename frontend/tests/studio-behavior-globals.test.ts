import { expect, it } from 'vitest';
import type { StudioRunCapture, StudioRuntimeIntent } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
} from '../src/studio/behavior-diagnostics';
import { compileStudioBehaviorBindings } from '../src/studio/behavior-runtime';
import { emptyStudioProject } from '../src/studio/document';

const script = (id: string, source: string) => ({ id, version: 4, name: id, source });
const binding = (id: string, definitionId = id) => ({
  id,
  definitionId,
  enabled: true,
  parameters: {},
});

function fixture() {
  const project = emptyStudioProject();
  project.scenes = [
    { id: 'a', name: 'Opening', frameCount: 3 },
    { id: 'b', name: 'Summary', frameCount: 3 },
  ];
  project.markers = [
    { id: 'summary', name: 'Summary', sceneId: 'b', frame: 0 },
    { id: 'clear', name: 'Clear', sceneId: 'b', frame: 1 },
  ];
  project.cast = [{ id: 'label', name: 'Label', content: { kind: 'text', text: 'Add' } }];
  project.sprites = ['left', 'right'].map((id) => ({
    id,
    name: id,
    castId: 'label',
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 20, heightPx: 10, rotationRad: 0 },
  }));
  project.behaviorInstances = project.sprites.map(({ id }) => ({
    ...binding(id, 'button'),
    spriteId: id,
  }));
  project.movieBehaviors = [binding('movie')];
  project.sceneBehaviors = [{ ...binding('scene'), sceneId: 'b' }];
  project.frameBehaviors = [{ ...binding('frame'), sceneId: 'b', frame: 1 }];
  return {
    project,
    model: createEmptySimulationModel(),
    options: { runId: 'globals', durationSeconds: 1, seed: 1 },
    behaviorSources: [
      script(
        'movie',
        `global score as number = 5
global scores as list of number = []
on movieStarted
  set score to 10
end`,
      ),
      script(
        'base',
        `parent
global score as number = 5
property hits as number = 0
function increase(amount as number) as number
  set hits to hits + amount
  set score to score + hits
  return score
end function`,
      ),
      script(
        'counter',
        `parent extends "base"
function bump(amount as number) as number
  return increase(amount)
end function`,
      ),
      script(
        'button',
        `instance countHits = new "counter"
global scores as list of number = []
on spriteActivated
  local points as number = countHits.bump(1)
  set scores to append(scores, points)
  set opacity of sprite to points
end`,
      ),
      script(
        'scene',
        `global score as number = 5
on sceneEntered
  set score to score + 10
end`,
      ),
      script('frame', 'on frameEntered\n  clearGlobals\nend'),
    ],
  } satisfies StudioRunCapture;
}

it('shares globals across movie, sprites and scenes while keeping parent state and runs independent', () => {
  const capture = fixture();
  const run = new StudioWorkerRun(capture);
  const other = new StudioWorkerRun(capture);
  const initial = run.state();
  expect(initial.behaviors?.globals).toEqual({ score: 5, scores: [] });
  for (const active of [run, other]) {
    active.play();
    active.advance(0);
    expect(active.state().behaviors?.globals).toEqual({ score: 10, scores: [] });
  }
  const step = (intent: StudioRuntimeIntent) => {
    const tick = run.input(intent);
    run.advance(tick);
    const state = run.state();
    expect(state.behaviorFault).toBeUndefined();
    return state.behaviors!;
  };
  const click = (spriteId: string) => step({ kind: 'sprite-activate', spriteId, input: 'pointer' });
  const first = click('left');
  click('right');
  const third = click('left');
  expect(first.globals).toEqual({ score: 11, scores: [11] });
  expect(third.globals).toEqual({ score: 14, scores: [11, 12, 14] });
  expect(third.instanceProperties).toMatchObject([
    { instanceId: 'left', values: { 'countHits.hits': 2 } },
    { instanceId: 'right', values: { 'countHits.hits': 1 } },
  ]);
  expect(step({ kind: 'goto', markerId: 'summary' }).globals).toEqual({
    score: 24,
    scores: [11, 12, 14],
  });
  // The frame declares no globals of its own. Clearing must still reset the entire run.
  const cleared = step({ kind: 'goto', markerId: 'clear' });
  expect(cleared.globals).toEqual(initial.behaviors!.globals);
  expect(cleared.instanceProperties).toEqual(third.instanceProperties);
  expect(click('left').globals).toEqual({ score: 8, scores: [8] });
  run.reset();
  expect(run.state()).toEqual(initial);
  expect(other.state().behaviors!.globals).toEqual({ score: 10, scores: [] });
});

it.each([
  ['host', 'go to marker destination', 'Choose a Score marker'],
  ['evaluator', 'set opacity of sprite to score + 100', 'Sprite opacity percent'],
])('discards staged globals and private writes after a %s fault', (_, effect, message) => {
  const capture = fixture();
  const button = capture.behaviorSources.find(({ id }) => id === 'button')!;
  button.source = `parameter destination as text
global score as number = 5
property visits as number = 0
on spriteActivated
  set visits to visits + 1
  set score to score + 1
  ${effect}
end`;
  for (const item of capture.project.behaviorInstances!)
    item.parameters = { destination: crypto.randomUUID() };
  const run = new StudioWorkerRun(capture);
  run.play();
  run.advance(0);
  const before = run.state().behaviors!;
  run.advance(run.input({ kind: 'sprite-activate', spriteId: 'left', input: 'api' }));
  const after = run.state();
  expect(after.behaviorFault?.message).toContain(message);
  expect(after.behaviors?.globals).toEqual(before.globals);
  expect(after.behaviors?.instanceProperties).toEqual(before.instanceProperties);
});

it('counts distinct globals only across enabled scripts and rejects conflicting types', () => {
  const project = emptyStudioProject();
  project.movieBehaviors = [
    binding('first'),
    binding('second'),
    { ...binding('third'), enabled: false },
  ];
  const movie = (id: string, start: number, count: number) =>
    script(
      id,
      [
        ...Array.from({ length: count }, (_, i) => `global g${start + i} as number = 0`),
        'on movieStarted',
        '  clearGlobals',
        'end',
      ].join('\n'),
    );
  const sources = [movie('first', 1, 9), movie('second', 9, 8), movie('third', 17, 1)];
  const compile = () => compileStudioBehaviorBindings(project, sources);
  expect(compile()).toHaveLength(2);
  project.movieBehaviors[2].enabled = true;
  expect(compile).toThrow('16 distinct globals');
  sources[2] = script(
    'third',
    'global g1 as boolean = false\non movieStarted\n  clearGlobals\nend',
  );
  expect(compile).toThrow('same type and initial value');
});

it('starts an isolated trial with only the globals declared by its source and parents', () => {
  const { behaviorSources } = fixture();
  const source = behaviorSources.find(({ id }) => id === 'button')!;
  const trial = () =>
    evaluateStudioBehaviorTrial({
      scope: 'sprite',
      event: defaultStudioBehaviorTrialEvent('spriteActivated'),
      source,
      definitions: [
        ...behaviorSources,
        script('unused', 'global other as text = "private"\non movieStarted\n  clearGlobals\nend'),
      ],
    });
  const result = trial();
  if (!result.ok) throw new Error(result.diagnostic.message);
  expect(result.initialGlobals).toEqual({ score: 5, scores: [] });
  expect(result.globals).toEqual({ score: 6, scores: [6] });
  expect(trial()).toEqual(result);
});
