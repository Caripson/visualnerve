import { expect, it } from 'vitest';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { getStudioProject, type StudioEnvelope } from '../src/studio/document';
import { createStudioPlayerCapture, projectStudioPlayer } from '../src/studio/player/document';
import quiz from '../src/studio/template-fixtures/quiz.json?raw';

it('retains the order of quiz answers while sorting their scores through replay and reset', () => {
  const { graph } = JSON.parse(quiz) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [project.scenes[0].id], explainStepIds: [], controlIds: [] },
    { seed: 42, durationSeconds: 30 },
  );
  const run = new StudioWorkerRun(createStudioPlayerCapture(content, 'quiz'));
  const history = new StudioReplayHistory();
  const answer = (name: string) => {
    const spriteId = project.sprites.find((sprite) => sprite.name === name)!.id;
    const tick = history.apply(run, {
      kind: 'studio-input',
      intent: { kind: 'sprite-activate', spriteId, input: 'pointer' },
    });
    // The result sprite receives the message one logical tick after activation.
    expect(run.advance(tick + 1)).toBe(true);
    const state = run.state();
    expect(state.behaviorFault).toBeUndefined();
    return state.behaviors!.instanceProperties[0].values;
  };
  history.apply(run, { kind: 'studio-play' });
  expect(run.advance(0)).toBe(true);
  const first = answer('Answer 42');
  expect(answer('Answer 48')).toEqual({ answers: { 1: '42', 2: '48' }, scores: [0, 10] });
  for (let attempt = 3; attempt <= 10; attempt++) answer('Answer 42');
  expect(answer('Answer 48')).toEqual({ answers: { 1: '48' }, scores: [0] });
  expect(first).toEqual({ answers: { 1: '42' }, scores: [10] });

  history.apply(run, { kind: 'studio-pause' });
  const replay = history.prepare(run);
  let verified = false;
  for (let i = 0; i < 100 && !verified; i++) verified = replay.advance();
  expect(verified).toBe(true);
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  run.reset();
  expect(run.state().behaviors!.instanceProperties[0].values).toEqual({ answers: {}, scores: [] });
});
