import { describe, expect, it } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import type { Graph } from '../src/model/types';
import { validateGraph } from '../src/model/validation';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { getStudioProject, remapStudioGraph } from '../src/studio/document';
import { projectStudioBodySprite } from '../src/studio/physics-authoring';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';

function open(graph: Graph) {
  validateGraph(graph);
  const project = getStudioProject(graph)!;
  const behaviorSources = getBehaviorLibrary(graph).definitions;
  const run = new StudioWorkerRun(
    {
      project,
      behaviorSources,
      model: createEmptySimulationModel(),
      options: { durationSeconds: project.scenes[0].frameCount / 30, seed: 42, runId: 'example' },
    },
    StudioPhysicsRuntime,
  );
  return {
    project,
    behaviorSources,
    run,
    advance(tick: number) {
      while (!run.advance(tick)) {}
      return run.state();
    },
  };
}

describe('editable Studio physics examples', () => {
  it('releases the authored Score wait and counts and colors the first real floor contact', () => {
    const graph = createStudioPhysicsExample('bounce');
    const { project, run, advance } = open(graph);
    const ball = project.sprites.find(({ name }) => name === 'Ball')!;
    const floor = project.sprites.find(({ name }) => name === 'Floor')!;
    const initial = run.state();
    expect(graph.diagram).toMatchObject({ name: 'Bouncing ball', tags: ['physics-example'] });
    expect(project.physics).toMatchObject({
      engine: 'planck@1.4.2',
      stepTicks: 50,
      gravityMps2: 9.81,
    });
    expect(project.bodies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: ball.bodyId, collision: { categoryBits: 1, maskBits: 2 } }),
        expect.objectContaining({ id: floor.bodyId, collision: { categoryBits: 2, maskBits: 1 } }),
      ]),
    );
    run.play();
    const falling = advance(1800);
    expect(falling.score).toMatchObject({
      position: { frame: 0 },
      waits: [{ signal: 'floor-hit' }],
    });
    expect(falling.physics?.contacts).toEqual([]);
    expect(
      falling.physics?.bodies.find(({ id }) => id === ball.bodyId)?.velocity.yMps,
    ).toBeLessThan(0);

    const bounced = advance(2550);
    expect(
      bounced.physics?.bodies.find(({ id }) => id === ball.bodyId)?.velocity.yMps,
    ).toBeGreaterThan(0);
    expect(bounced.physics?.contacts.filter(({ kind }) => kind === 'begin')).toEqual([
      expect.objectContaining({ kind: 'begin' }),
    ]);
    expect(bounced.score.waits).toEqual([]);
    expect(bounced.trace).toContainEqual(
      expect.objectContaining({
        kind: 'arrival',
        via: 'signal',
        position: { frame: 24, sceneId: project.scenes[0].id },
      }),
    );
    expect(bounced.behaviors).toMatchObject({
      instanceProperties: [{ spriteId: ball.id, values: { hits: 1 } }],
      spriteColor: [{ spriteId: ball.id, color: '#e05d32' }],
    });
    run.reset();
    expect(run.state()).toEqual(initial);
  });

  it('launches both authored masses at tick 50, including after Stage references are remapped', () => {
    const original = createStudioPhysicsExample('impulse');
    const cloned = remapStudioGraph(original, new Map(), { clone: true });
    const originalIds = getStudioProject(original)!.bodies!.map(({ id }) => id);
    expect(original.diagram).toMatchObject({ name: 'Mass and impulse', tags: ['physics-example'] });
    expect(getStudioProject(cloned)!.bodies!.every(({ id }) => !originalIds.includes(id))).toBe(
      true,
    );

    for (const graph of [original, cloned]) {
      const { project, behaviorSources, run, advance } = open(graph);
      expect(behaviorSources).toMatchObject([{ name: 'Same impulse', version: 4 }]);
      expect(behaviorSources[0].source).toContain('apply impulse 4 0 to body event.bodyId');
      run.play();
      const ready = advance(49);
      expect(ready.physics?.commands).toEqual([]);
      expect(ready.physics?.bodies.every(({ velocity }) => velocity.xMps === 0)).toBe(true);
      const launched = advance(50);
      expect(launched.physics?.commands).toMatchObject([
        { tick: 50, sequence: 1, source: 'behavior', command: { kind: 'impulse', x: 4, y: 0 } },
        { tick: 50, sequence: 2, source: 'behavior', command: { kind: 'impulse', x: 4, y: 0 } },
      ]);
      expect(new Set(launched.physics?.commands.map(({ command }) => command.bodyId))).toEqual(
        new Set(project.bodies?.map(({ id }) => id)),
      );
      expect(launched.inputs).toEqual([]);

      const final = advance(24_000);
      expect(final.status).toBe('completed');
      expect(final.physics?.commands).toEqual(launched.physics?.commands);
      for (const [name, metresPerSecond] of [
        ['Light ball', 4],
        ['Heavy ball', 1],
      ] as const) {
        const sprite = project.sprites.find((sprite) => sprite.name === name)!;
        const state = final.physics!.bodies.find(({ id }) => id === sprite.bodyId)!;
        const body = project.bodies!.find(({ id }) => id === sprite.bodyId)!;
        const transform = projectStudioBodySprite(
          sprite.transform,
          body,
          state.pose,
          project.physics!.pixelsPerMetre,
        );
        expect(state.velocity.xMps).toBeCloseTo(metresPerSecond, 6);
        expect(transform.xPx + transform.widthPx).toBeLessThan(project.stageFrame!.widthPx);
      }
    }
  });
});
