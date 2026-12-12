import { expect, it } from 'vitest';
import { setBehaviorLibrary } from '../src/behaviors/document';
import { withStudioProject } from '../src/studio/authoring';
import { getStudioProject } from '../src/studio/document';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { applyStudioSavedRemoval, reviewStudioSavedRemoval } from '../src/studio/saved-removal';

it('rejects a stale body removal when a new scenario includes the body', () => {
  const example = createStudioPhysicsExample('impulse');
  const { behaviorInstances: _instances, ...project } = getStudioProject(example)!;
  const graph = withStudioProject(
    setBehaviorLibrary(example, { definitions: [], bindings: [] }),
    project,
  );
  const [body] = project.bodies!;
  const target = { kind: 'body', id: body.id } as const;
  const reviewed = reviewStudioSavedRemoval(project, target)!;
  const scenario = { id: crypto.randomUUID(), name: 'New starting set', initialBodyIds: [body.id] };
  const latest = withStudioProject(graph, { ...project, physicsScenarios: [scenario] });

  expect(() => applyStudioSavedRemoval(latest, target, reviewed)).toThrow(
    'This saved body or its links changed',
  );
  expect(getStudioProject(latest)?.physicsScenarios).toEqual([scenario]);
  const removed = applyStudioSavedRemoval(
    latest,
    target,
    reviewStudioSavedRemoval(getStudioProject(latest)!, target)!,
  );
  expect(getStudioProject(removed)?.physicsScenarios).toEqual([
    { ...scenario, initialBodyIds: [] },
  ]);
  expect(getStudioProject(removed)?.sprites.some(({ bodyId }) => bodyId === body.id)).toBe(false);
});

it('protects a newer scenario draft and preserves unrelated scenarios during removal', () => {
  const graph = createStudioPhysicsExample('impulse');
  const scenario = { id: crypto.randomUUID(), name: 'Opening', initialBodyIds: [] };
  const project = { ...getStudioProject(graph)!, physicsScenarios: [scenario] };
  const target = { kind: 'physics-scenario', id: scenario.id } as const;
  const review = reviewStudioSavedRemoval(project, target)!;
  const other = { ...scenario, id: crypto.randomUUID(), name: 'Closing' };
  const updated = withStudioProject(graph, {
    ...project,
    physicsScenarios: [{ ...scenario, name: 'Revised opening' }, other],
  });
  expect(() => applyStudioSavedRemoval(updated, target, review)).toThrow(
    'This physics scenario changed',
  );

  const added = withStudioProject(graph, { ...project, physicsScenarios: [scenario, other] });
  expect(
    getStudioProject(applyStudioSavedRemoval(added, target, review))?.physicsScenarios,
  ).toEqual([other]);
});
