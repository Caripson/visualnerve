import { expect, it } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { compileStudioBehavior } from '../src/behaviors/language';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
} from '../src/studio/behavior-diagnostics';
import { getStudioProject } from '../src/studio/document';
import { createStudioTemplateGraph } from '../src/studio/template-graphs';
import { applyStudioVectorEdit, type StudioVectorMember } from '../src/studio/vector-authoring';

function runMovie(graph: ReturnType<typeof createStudioTemplateGraph>) {
  const project = getStudioProject(graph)!;
  const run = new StudioWorkerRun({
    project,
    behaviorSources: getBehaviorLibrary(graph).definitions,
    options: { durationSeconds: 30, seed: 1, runId: 'butterfly' },
    model: createEmptySimulationModel(),
  });
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  function advance(delta: number) {
    const tick = run.tick + delta;
    let done = false;
    for (let i = 0; i < 100 && !done; i++) done = run.advance(tick);
    expect(done).toBe(true);
    expect(run.state().behaviorFault).toBeUndefined();
    return run.state().behaviors!;
  }
  function click(spriteId: string, x = 464, y = 160) {
    history.apply(run, {
      kind: 'studio-input',
      intent: {
        kind: 'stage-pointer',
        spriteId,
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
    return advance(1);
  }
  return { run, history, advance, click };
}

it('draws the complete wing in a single movie handler', () => {
  const graph = createStudioTemplateGraph('studio-vector-wings', 'Wings');
  const [source] = getBehaviorLibrary(graph).definitions;
  const compiled = compileStudioBehavior(source.source, 4, 'movie', []);
  if (!compiled.ok) throw Error(JSON.stringify(compiled.error));
  const trial = evaluateStudioBehaviorTrial({
    source,
    scope: 'movie',
    event: defaultStudioBehaviorTrialEvent('movieStarted'),
  });
  expect(trial).toMatchObject({ ok: true });
});

it('shares a moving wing, detaches only the right copy and removes its hit target until replaced', () => {
  const graph = createStudioTemplateGraph('studio-vector-wings', 'Wings');
  const project = getStudioProject(graph)!;
  const saved = structuredClone(project);
  const { run, history, advance, click } = runMovie(graph);
  const opening = advance(0);
  const [wing] = opening.runtimeVectors!;
  const [left, right] = opening.runtimeSprites!;
  expect(left.castId).toBe(wing.castId);
  expect(right.castId).toBe(wing.castId);
  expect(left.angle).toBe(180);
  expect(wing.content.paths).toHaveLength(4);
  expect(wing.content.paths[0].vertices[1]).toMatchObject({ x: 182, y: 12, out: { x: 49, y: 0 } });
  const moved = advance(210);
  expect(moved.runtimeVectors![0].content.paths[0].vertices[1].x).toBeLessThan(182);
  const untouched = click(left.spriteId, 248);
  expect(untouched.runtimeVectors).toHaveLength(1);
  const changed = click(right.spriteId);
  const [original, solo] = changed.runtimeVectors!;
  const [, copy] = changed.runtimeSprites!;
  expect(copy.castId).toBe(solo.castId);
  expect(copy.spriteId).not.toBe(right.spriteId);
  expect(changed.runtimeSprites![0].castId).toBe(wing.castId);
  expect(solo.content.fill.kind).toBe('radial');
  expect(solo.content.paths[0].vertices[1]).toMatchObject({
    x: original.content.paths[0].vertices[1].x - 48,
    y: 36,
    out: { x: 84, y: -24 },
  });
  expect(advance(220).runtimeVectors![1]).toEqual(solo);
  const toggle = changed.runtimeSprites!.find((s) => s.channel === 6)!;
  const removed = click(toggle.spriteId, 522, 384);
  expect(removed.runtimeSprites!.some((s) => s.channel === 2)).toBe(false);
  const behind = click('');
  expect(behind.runtimeSprites!.some((s) => s.channel === 2)).toBe(false);
  const again = click(toggle.spriteId, 522, 384);
  expect(again.runtimeSprites![1].castId).toBe(wing.castId);
  expect(again.runtimeSprites![1].spriteId).not.toBe(copy.spriteId);
  history.apply(run, { kind: 'studio-pause' });
  const replay = history.prepare(run);
  for (let i = 0; i < 100 && !replay.advance(); i++) {}
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  expect(project).toEqual(saved);
  run.reset();
  expect(run.state().behaviors?.runtimeVectors).toBeUndefined();
  run.play();
  expect(advance(0).runtimeVectors).toEqual([wing]);
});

it('fires the attached Cast script only on the edited original and retires it with the placement', () => {
  const graph = createStudioTemplateGraph('studio-vector-wings', 'Cast copy');
  const original = getStudioProject(graph)!.cast.find(
    (item): item is StudioVectorMember => item.name === 'Thorax' && item.content.kind === 'vector',
  )!;
  const content = structuredClone(original.content);
  content.paths[0].vertices[0].y = 46;
  const { graph: edited, result } = applyStudioVectorEdit(graph, {
    mode: 'copy',
    draft: { original, name: original.name, content },
  });
  expect(result.original.name).toBe('Thorax copy');
  expect(original.content.paths[0].vertices[0].y).toBe(62);
  const { definitions } = getBehaviorLibrary(edited);
  definitions[0].source = `on startMovie
  place sprite 1 from member "Thorax" at 100, 44 size 120, 232
  place sprite 2 from member "Thorax copy" at 400, 44 size 120, 232
end`;
  const id = crypto.randomUUID();
  definitions.push({
    id,
    version: 4,
    name: 'Dismiss copy',
    source: `on castPointer
  if event.phase == "down" then
    remove sprite spriteChannel(event.spriteId)
  end if
end`,
  });
  getStudioProject(edited)!.castBehaviors = [
    {
      id: crypto.randomUUID(),
      definitionId: id,
      castId: result.original.id,
      enabled: true,
      parameters: {},
    },
  ];
  const { advance, click } = runMovie(edited);
  const opening = advance(0);
  const [left, right] = opening.runtimeSprites!;
  expect(opening.pointerTargets).toEqual([right.spriteId]);
  expect(right.castId).toBe(result.original.id);
  const after = click(right.spriteId);
  expect(after.runtimeSprites).toEqual([left]);
  expect(after.pointerTargets ?? []).not.toContain(right.spriteId);
  expect(
    after.trace.some(
      (row) => row.event.kind === 'castPointer' && row.event.spriteId === right.spriteId,
    ),
  ).toBe(true);
  expect(() => click(right.spriteId)).toThrow(/left the Stage/);
});
