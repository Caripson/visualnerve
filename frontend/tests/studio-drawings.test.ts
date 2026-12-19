import { expect, it } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { STUDIO_DRAWING_LIMIT } from '../src/behaviors/language-contract';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { getStudioProject } from '../src/studio/document';
import { createStudioSunriseExample } from '../src/studio/sunrise-example';

function movie(source?: string) {
  const graph = createStudioSunriseExample('First light');
  const project = getStudioProject(graph)!;
  const [definition] = getBehaviorLibrary(graph).definitions;
  const run = new StudioWorkerRun({
    project,
    behaviorSources: [{ ...definition, source: source ?? definition.source }],
    options: { durationSeconds: 30, seed: 1, runId: 'drawing' },
    model: createEmptySimulationModel(),
  });
  const history = new StudioReplayHistory();
  const play = () => history.apply(run, { kind: 'studio-play' });
  const press = (x: number, y = 91) => {
    history.apply(run, {
      kind: 'studio-input',
      intent: {
        kind: 'stage-pointer',
        spriteId: '',
        phase: 'down',
        pointerType: 'mouse',
        button: 'primary',
        x,
        y,
        ctrl: false,
        shift: false,
        meta: false,
        alt: false,
      },
    });
    run.advance(run.tick + 1);
  };
  play();
  run.advance(0);
  return { run, project, play, history, press, drawings: () => run.state().behaviors?.drawings };
}

it('opens an empty Stage with a movie script, redraws in place and starts fresh on reset', () => {
  const { run, project, play, history, press, drawings } = movie();
  expect([project.cast, project.sprites, project.spans]).toEqual([[], [], []]);
  expect(run.state().behaviorFault).toBeUndefined();
  const first = drawings()!;
  expect(first).toHaveLength(24);
  expect(first[2]).toMatchObject({ kind: 'drawEllipse', name: 'Sun', x: 286, y: 87 });
  first[0].x = 100;
  expect(drawings()![0].x).toBe(0);
  press(142);
  expect(drawings()!.map((d) => d.name)).toEqual(first.map((d) => d.name));
  expect(drawings()![2]).toMatchObject({ name: 'Sun', x: 78, y: 27 });
  expect(drawings()![12]).toMatchObject({ name: 'Light 1', x: 91 });
  history.apply(run, { kind: 'studio-pause' });
  play();
  run.advance(2);
  expect(drawings()![2]).toMatchObject({ name: 'Sun', x: 78, y: 27 });
  history.apply(run, { kind: 'studio-pause' });
  const replay = history.prepare(run);
  for (let i = 0; i < 100; i++) if (replay.advance()) break;
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  run.reset();
  expect(drawings()).toBeUndefined();
  run.play();
  run.advance(0);
  expect(drawings()![2]).toEqual(first[2]);
});

it('shares a drawing layer across handlers, with erase and redraw bringing a name to the front', () => {
  const { run, press, drawings } = movie(`on startMovie
  draw line "A" from 0, 0 to 70, 90 width 1 color "#ef1072"
  draw rectangle "B" at 4, 3 size 6, 8 color "#e04ffe"
  draw ellipse "A" at 4, 5 size 10, 9 color "#00ff00"
end

on moviePointer
  erase drawing "Missing"
  erase drawing "A"
  draw line "A" from 0, 0 to event.x, event.y width 3 color "#012345"
end`);
  expect(drawings()).toMatchObject([
    { kind: 'drawEllipse', name: 'A' },
    { kind: 'drawRectangle', name: 'B' },
  ]);
  press(50);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(drawings()).toMatchObject([
    { name: 'B' },
    { kind: 'drawLine', name: 'A', x2: 50, y2: 91 },
  ]);
});

it('can replace and erase drawings at the limit and reports the first new name that overflows it', () => {
  const { run, press, drawings } = movie(`on moviePointer
  if event.x == 0 then
    erase drawing "1"
  end if
  draw rectangle asText(event.x) at event.x, event.y size 10, 10 color "#112233"
end`);
  for (let x = 1; x <= STUDIO_DRAWING_LIMIT; x++) press(x);
  expect(drawings()).toHaveLength(STUDIO_DRAWING_LIMIT);
  press(2, 33);
  expect(drawings()![1]).toMatchObject({ name: '2', y: 33 });
  press(0);
  expect(drawings()!.at(-1)).toMatchObject({ name: '0' });
  expect(run.state().behaviorFault).toBeUndefined();
  press(STUDIO_DRAWING_LIMIT + 1);
  expect(run.state().behaviorFault).toMatchObject({
    line: 5,
    message: expect.stringContaining(String(STUDIO_DRAWING_LIMIT)),
  });
  expect(drawings()).toHaveLength(STUDIO_DRAWING_LIMIT);
});
