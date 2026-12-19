import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
} from '../src/studio/behavior-diagnostics';
import { getStudioProject } from '../src/studio/document';
import { createStudioTemplateGraph } from '../src/studio/template-graphs';

it('reads back the masked eye from the robot drawn in a Pixel arcade movie trial', () => {
  const graph = createStudioTemplateGraph('studio-pixel-arcade', 'Arcade');
  const [definition] = getBehaviorLibrary(graph).definitions;
  const event = defaultStudioBehaviorTrialEvent('movieStarted');
  for (const color of ['#50ffe0', '#ffaa22']) {
    const source = { ...definition, source: definition.source.replaceAll('#50ffe0', color) };
    expect(evaluateStudioBehaviorTrial({ source, scope: 'movie', event })).toMatchObject({
      ok: true,
      initialProperties: { awakeColor: '' },
      properties: { awakeColor: color + 'ff' },
    });
  }
});

it('shares a single reversible pixel drawing without changing the saved city or adding Cast members', () => {
  const graph = createStudioTemplateGraph('studio-pixel-arcade', 'Arcade');
  const project = getStudioProject(graph)!;
  const saved = structuredClone(project);
  expect(project.sprites).toHaveLength(0);
  expect(project.cast.map((member) => member.name)).toEqual(['Arcade City', 'Prompt']);
  const [city] = project.assets;
  const data = Buffer.from(city.data, 'base64');
  expect(data.length).toBe(city.byteLength);
  expect(createHash('sha256').update(data).digest('hex')).toBe(city.sha256);

  const run = new StudioWorkerRun({
    project,
    behaviorSources: getBehaviorLibrary(graph).definitions,
    options: { durationSeconds: 30, seed: 1, runId: 'arcade' },
    model: createEmptySimulationModel(),
  });
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  run.advance(0);
  expect(run.state().behaviorFault).toBeUndefined();
  const awake = run.state().behaviors!;
  expect(awake.runtimeBitmaps).toMatchObject([
    { name: 'Scout', width: 24, height: 24 },
    { name: 'Visor', width: 16, height: 10 },
    { name: 'Mask', width: 16, height: 10 },
  ]);
  const [{ castId }] = awake.runtimeBitmaps!;
  const twins = awake.runtimeSprites!.filter((sprite) => sprite.castId === castId);
  expect(twins).toMatchObject([
    { channel: 2, width: 192, height: 192, angle: 0 },
    { channel: 3, width: 144, height: 144, angle: 10 },
  ]);
  function click(twin: (typeof twins)[number]) {
    history.apply(run, {
      kind: 'studio-input',
      intent: {
        kind: 'stage-pointer',
        spriteId: twin.spriteId,
        phase: 'down',
        pointerType: 'mouse',
        button: 'primary',
        x: twin.x + twin.width / 2,
        y: twin.y + twin.height / 2,
        ctrl: false,
        shift: false,
        meta: false,
        alt: false,
      },
    });
    run.advance(run.tick + 1);
    expect(run.state().behaviorFault).toBeUndefined();
    return run.state().behaviors!;
  }
  const asleep = click(twins[0]);
  expect(asleep.runtimeBitmaps![0].pngBase64).not.toBe(awake.runtimeBitmaps![0].pngBase64);
  expect(asleep.runtimeBitmaps!.slice(1)).toEqual(awake.runtimeBitmaps!.slice(1));
  expect(asleep.runtimeSprites!.find(({ channel }) => channel === 4)?.text).toBe(
    'Click to wake up',
  );
  expect(click(twins[1]).runtimeBitmaps).toEqual(awake.runtimeBitmaps);
  expect(project).toEqual(saved);
});
