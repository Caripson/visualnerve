import { expect, it } from 'vitest';
import type { StudioRuntimeIntent } from '../src/simulation/protocol';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { getStudioProject } from '../src/studio/document';
import { createStudioPlayerCapture, projectStudioPlayer } from '../src/studio/player/document';
import { createStudioSliderExample } from '../src/studio/slider-example';

it('keeps the original grip, clamps a resized rail, moves a second sprite and replays the packaged slider', () => {
  const graph = createStudioSliderExample('Rise');
  const project = getStudioProject(graph)!;
  const rail = project.sprites.find(({ name }) => name === 'Rail')!;
  const handle = project.sprites.find(({ name }) => name === 'Handle')!;
  const sun = project.sprites.find(({ name }) => name === 'Sun')!;
  rail.transform.widthPx = 200;
  graph.diagram.settings.studio = project;
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [project.scenes[0].id], explainStepIds: [], controlIds: [] },
    { seed: 42, durationSeconds: 30 },
  );
  const run = new StudioWorkerRun(createStudioPlayerCapture(content, 'daylight'));
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  run.advance(0);
  const input = (intent: StudioRuntimeIntent) => {
    const tick = history.apply(run, { kind: 'studio-input', intent });
    run.advance(tick + 1);
    const state = run.state();
    expect(state.behaviorFault).toBeUndefined();
    expect(state.score.position.frame).toBe(0);
    return state.behaviors!;
  };
  const drag = (phase: 'down' | 'drag' | 'upOutside', x: number) =>
    input({
      kind: 'stage-pointer',
      spriteId: handle.id,
      phase,
      pointerType: 'touch',
      button: 'primary',
      x,
      y: phase === 'down' ? 266 : 400,
      shift: false,
      ctrl: false,
      meta: false,
      alt: false,
    });
  const pose = (xPx: number, yPx: number) => [
    expect.objectContaining({ spriteId: handle.id, xPx, yPx: 250 }),
    expect.objectContaining({ spriteId: sun.id, xPx: 208, yPx }),
  ];
  drag('down', 258);
  expect(drag('drag', 208).spritePosition).toEqual(pose(184, 82));
  expect(drag('drag', 700).spritePosition).toEqual(pose(284, 32));
  const low = drag('drag', -40);
  expect(low.spritePosition).toEqual(pose(84, 132));
  expect(low.spriteColor).toMatchObject([{ spriteId: sun.id, color: '#ff8953' }]);
  drag('upOutside', -40);
  const step = input({ kind: 'sprite-activate', spriteId: handle.id, input: 'keyboard' });
  expect(step.spritePosition).toEqual(pose(134, 107));
  expect(handle.transform).toMatchObject({ xPx: 234, yPx: 250 });
  expect(sun.transform.yPx).toBe(82);
  history.apply(run, { kind: 'studio-pause' });
  const replay = history.prepare(run);
  let done = false;
  for (let i = 0; i < 100 && !done; i++) done = replay.advance();
  expect(done).toBe(true);
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  run.reset();
  expect(run.state().behaviors?.spritePosition ?? []).toEqual([]);
});
