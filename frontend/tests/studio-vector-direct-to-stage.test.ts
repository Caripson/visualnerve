import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { studioBehaviorTrialCommand } from '../src/storage/studio-behavior-trial-command';
import {
  evaluateStudioBehaviorTrial,
  studioBehaviorTraceTrialSeed,
} from '../src/studio/behavior-diagnostics';
import { emptyStudioProject } from '../src/studio/document';

const leftWing = '55555555-5555-4555-8555-555555555555';
const rightWing = '66666666-6666-4666-8666-666666666666';
const label = '77777777-7777-4777-8777-777777777777';

function movie(opening: string, press = '', parameters = { leftWing, rightWing }) {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Flight', frameCount: 240 }];
  project.channels = [{ id: 'track', sceneId: 'scene', name: 'Left wing' }];
  project.cast = [
    {
      id: 'wing',
      name: 'Wing',
      content: {
        kind: 'vector',
        intrinsicSize: { widthPx: 20, heightPx: 20 },
        paths: [
          {
            closed: false,
            vertices: [
              { x: 0, y: 0 },
              { x: 20, y: 20 },
            ],
          },
        ],
        fill: { kind: 'none' },
        stroke: '#123abc',
        strokeWidthPx: 1,
      },
    },
    { id: 'word', name: 'Word', content: { kind: 'text', text: 'Hi' } },
  ];
  project.sprites = [leftWing, rightWing, label].map((id) => ({
    id,
    name: id,
    castId: id === label ? 'word' : 'wing',
    ...(id === rightWing && { directToStage: true }),
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 30, heightPx: 30, rotationRad: 0 },
  }));
  project.spans = [
    { id: 'span', spriteId: leftWing, channelId: 'track', firstFrame: 0, endFrame: 2 },
  ];
  const id = 'flight';
  const script = {
    id,
    name: id,
    version: 4,
    source:
      'parameter leftWing as text\nparameter rightWing as text\non startMovie\n' +
      opening +
      '\nend' +
      (press ? '\non moviePointer\n' + press + '\nend' : ''),
  };
  project.movieBehaviors = [{ id, definitionId: id, enabled: true, parameters }];
  const run = new StudioWorkerRun({
    project,
    behaviorSources: [script],
    model: createEmptySimulationModel(),
    options: { durationSeconds: 8, seed: 1, runId: 'flight' },
  });
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  run.advance(0);
  return {
    project,
    run,
    press(spriteId: string) {
      run.advance(
        history.apply(run, {
          kind: 'studio-input',
          intent: {
            kind: 'stage-pointer',
            spriteId,
            phase: 'down',
            pointerType: 'mouse',
            button: 'primary',
            x: 10,
            y: 15,
            ctrl: false,
            shift: false,
            meta: false,
            alt: false,
          },
        }),
      );
    },
    trial() {
      const row = run
        .state()
        .behaviors!.trace.filter((row) => row.instanceId === id)
        .at(-1)!;
      return studioBehaviorTraceTrialSeed(row, script, 1, parameters, [script], project);
    },
    verify() {
      history.apply(run, { kind: 'studio-pause' });
      const replay = history.prepare(run);
      for (let i = 0; i < 200 && !replay.advance(); i++) {}
      expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
    },
  };
}

it('applies independent startMovie modes to two placements of one Cast vector and releases the timed override at span exit', () => {
  const { run, project, verify, trial } =
    movie(`set directToStage of sprite leftWing to spriteDirectToStage(rightWing)
set directToStage of sprite rightWing to not spriteDirectToStage(leftWing)`);
  expect(run.state().behaviorFault).toBeUndefined();
  const modes = [
    { spriteId: leftWing, enabled: true },
    { spriteId: rightWing, enabled: false },
  ];
  expect(run.state().behaviors?.spriteDirectToStage).toEqual(modes);
  const seed = trial();
  for (const input of [seed, { ...seed, spriteDirectToStageSamples: undefined }])
    expect(evaluateStudioBehaviorTrial(input)).toMatchObject({
      ok: true,
      effects: modes.map((mode) => ({ kind: 'setSpriteDirectToStage', ...mode })),
    });
  run.state().behaviors!.spriteDirectToStage![0].enabled = false;
  expect(run.state().behaviors?.spriteDirectToStage).toEqual(modes);
  run.advance(200);
  expect(run.state().behaviors?.spriteDirectToStage).toEqual(modes.slice(1));
  verify();
  run.finalize();
  expect(run.state().behaviors?.spriteDirectToStage).toEqual(modes.slice(1));
  run.reset();
  expect(run.state().behaviors?.spriteDirectToStage).toBeUndefined();
  expect(project.sprites.map((s) => s.directToStage)).toEqual([undefined, true, undefined]);
});

it('toggles a saved vector from a pointer event and restores its authored value without a redundant override', () => {
  const { run, press, trial } = movie(
    'set directToStage of sprite rightWing to false',
    'set directToStage of sprite event.spriteId to not spriteDirectToStage(rightWing)',
  );
  press(rightWing);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(run.state().behaviors?.spriteDirectToStage).toBeUndefined();
  const seed = trial();
  expect(seed.spriteDirectToStageSamples).toEqual([{ spriteId: rightWing, enabled: false }]);
  expect(evaluateStudioBehaviorTrial(seed)).toMatchObject({
    ok: true,
    effects: [{ kind: 'setSpriteDirectToStage', spriteId: rightWing, enabled: true }],
  });
  expect(
    evaluateStudioBehaviorTrial({ ...seed, spriteDirectToStageSamples: undefined }),
  ).toMatchObject({
    ok: true,
    effects: [{ kind: 'setSpriteDirectToStage', spriteId: rightWing, enabled: false }],
  });
});

it('drops a queued change when the same handler releases a puppet past the end of its span', () => {
  const { run, press, verify } = movie(
    'puppetSprite 1, true',
    'set directToStage of sprite leftWing to true\npuppetSprite 1, false',
  );
  run.advance(200);
  expect(run.state().behaviors?.puppetChannels).toMatchObject([{ spriteId: leftWing }]);
  press(leftWing);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(run.state().behaviors?.puppetChannels).toBeUndefined();
  expect(run.state().behaviors?.spriteDirectToStage).toBeUndefined();
  expect(run.state().behaviors?.trace.at(-1)).toMatchObject({ outcome: 'conflict' });
  verify();
});

const placeMember = 'place sprite 1 from member "Wing" at 0, 0 size 40, 50';
const createVector = `create vector "Wing" size 100,60
add path to vector "Wing" from point(2, 6) to point(64, 10)`;
const placeVector = 'place sprite 2 from vector "Wing" at 20,20 size 40,50';

it('keeps the mode on reposition, resets on replacement and removal, and folds commands in order for trials and playback', () => {
  const { run, trial, verify } = movie(`${createVector}
${placeMember}
set directToStage of sprite 1 to true
${placeVector}
set directToStage of sprite 2 to true
place sprite 2 from vector "Wing" at 15,0 size 30,30
place sprite 1 from vector "Wing" at 50,50 size 20,20
set directToStage of sprite leftWing to not spriteDirectToStage(1)
set directToStage of sprite rightWing to not spriteDirectToStage(2)
remove sprite 1
${placeMember}
set directToStage of sprite 1 to not spriteDirectToStage(1)`);
  expect(run.state().behaviorFault).toBeUndefined();
  const state = run.state().behaviors!;
  expect(state.runtimeSprites).toMatchObject([
    { channel: 1, castId: 'wing', directToStage: true },
    { channel: 2, castId: state.runtimeVectors![0].castId, directToStage: true, x: 15 },
  ]);
  expect(state.spriteDirectToStage).toEqual([
    { spriteId: leftWing, enabled: true },
    { spriteId: rightWing, enabled: false },
  ]);
  const result = evaluateStudioBehaviorTrial(trial());
  expect(result).toMatchObject({ ok: true });
  if (result.ok)
    expect(result.effects.filter((e) => e.kind === 'setSpriteDirectToStage')).toMatchObject(
      state.spriteDirectToStage!,
    );
  verify();
});

it('aliases event.spriteId to its live channel and replays handler entry samples in captured trials', () => {
  const { run, press, trial, verify } = movie(
    `${createVector}
${placeMember}
${placeVector}
set directToStage of sprite 2 to true`,
    `set directToStage of sprite event.spriteId to not spriteDirectToStage(2)
set directToStage of sprite 1 to not spriteDirectToStage(event.spriteId)
set directToStage of sprite rightWing to spriteDirectToStage(2)`,
  );
  const spriteId = run.state().behaviors!.runtimeSprites![1].spriteId;
  press(spriteId);
  expect(run.state().behaviorFault).toBeUndefined();
  const current = run.state().behaviors!;
  expect(current.runtimeSprites![1].directToStage).toBeUndefined();
  expect(current.runtimeSprites![0].directToStage).toBe(true);
  expect(current.spriteDirectToStage).toEqual([{ spriteId: rightWing, enabled: false }]);
  const seed = trial();
  expect(seed.spriteDirectToStageSamples).toEqual([
    { spriteId, channel: 2, vector: 'Wing', enabled: true },
    { spriteId: current.runtimeSprites![0].spriteId, channel: 1, member: 'Wing', enabled: false },
    { spriteId: rightWing, enabled: true },
  ]);
  expect(evaluateStudioBehaviorTrial(seed)).toMatchObject({
    ok: true,
    effects: [
      { kind: 'setSpriteDirectToStage', spriteId, enabled: false },
      { kind: 'setChannelDirectToStage', channel: 1, enabled: true },
      { kind: 'setSpriteDirectToStage', spriteId: rightWing, enabled: false },
    ],
  });
  expect(evaluateStudioBehaviorTrial({ ...seed, spriteDirectToStageSamples: [] })).toMatchObject({
    ok: false,
  });
  expect(() =>
    studioBehaviorTrialCommand(
      blankGraph('Flight'),
      {
        source: { kind: 'captured', runId: crypto.randomUUID(), snapshotId: 1, traceIndex: 0 },
        spriteDirectToStageSamples: seed.spriteDirectToStageSamples,
      },
      () => undefined,
    ),
  ).toThrow('Supply a valid trial object.');
  verify();
});

it.each([
  'remove sprite 1',
  'place sprite 1 from member "Word" at 0,0 size 10,10',
  'remove sprite 1\n' + placeMember,
])('never follows a stale event ID after %s', (replacement) => {
  const { run, press, trial } = movie(
    placeMember,
    `${replacement}
set directToStage of sprite event.spriteId to true`,
  );
  const sprites = run.state().behaviors!.runtimeSprites!;
  press(sprites[0].spriteId);
  expect(run.state().behaviorFault).toMatchObject({ instanceId: 'flight' });
  expect(run.state().behaviors?.runtimeSprites).toEqual(sprites);
  expect(evaluateStudioBehaviorTrial(trial())).toMatchObject({ ok: false });
});

it.each([
  'remove sprite 1',
  'place sprite 1 from member "Word" at 0,0 size 10,10',
  'go to marker leftWing',
])('discards queued vector overrides when the handler fails after %s', (statement) => {
  const { run, press } = movie(
    placeMember,
    `set directToStage of sprite 1 to true
set directToStage of sprite leftWing to true
${statement}
set directToStage of sprite rightWing to spriteDirectToStage(1)`,
  );
  press(leftWing);
  expect(run.state().behaviorFault).toMatchObject({ instanceId: 'flight' });
  expect(run.state().behaviors?.runtimeSprites![0].directToStage).toBeUndefined();
  expect(run.state().behaviors?.spriteDirectToStage).toBeUndefined();
});

it('rejects a text sprite binding even if it is only read', () => {
  expect(() =>
    movie('set directToStage of sprite rightWing to spriteDirectToStage(leftWing)', '', {
      leftWing: label,
      rightWing,
    }),
  ).toThrow('Choose a vector sprite for “leftWing”');
});
