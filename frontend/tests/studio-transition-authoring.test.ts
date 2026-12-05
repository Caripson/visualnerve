import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { backupGraphIdentity } from '../src/storage/backup-identity';
import { withStudioProject } from '../src/studio/authoring';
import {
  applyStudioBridgeCommands,
  readStudioBridgeProjection,
} from '../src/studio/bridge-commands';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import {
  removeStudioScene,
  removeStudioTransitionPoint,
  upsertStudioScene,
  upsertStudioTransitionPoint,
} from '../src/studio/score-authoring';

function fixture() {
  const first = { id: crypto.randomUUID(), name: 'Opening', frameCount: 30 };
  const second = { id: crypto.randomUUID(), name: 'Details', frameCount: 30 };
  const project = { ...emptyStudioProject(), scenes: [first, second] };
  const graph = withStudioProject(blankGraph('Transition authoring'), project);
  const point = {
    id: crypto.randomUUID(),
    sceneId: first.id,
    frame: 4,
    durationFrames: 8,
    kind: 'fadeIn',
  } as const;
  return { graph, first, second, point };
}

it('allows adjacent transitions but rejects overlap and a finish outside the scene', () => {
  const { graph, first, point } = fixture();
  const saved = upsertStudioTransitionPoint(graph, point);
  const out = { ...point, id: crypto.randomUUID(), frame: 12, kind: 'fadeOut' } as const;
  const withBoth = upsertStudioTransitionPoint(saved, out);
  expect(upsertStudioTransitionPoint(withBoth, out)).toBe(withBoth);
  expect(() => upsertStudioTransitionPoint(withBoth, { ...out, frame: 11 })).toThrow(
    expect.objectContaining({ status: 422, code: 'STUDIO_TRANSITION_OVERLAP' }),
  );
  expect(() => upsertStudioTransitionPoint(withBoth, { ...out, frame: 22 })).toThrow(
    expect.objectContaining({
      status: 422,
      issues: [
        expect.objectContaining({
          path: 'diagram.settings.studio.transitionPoints.1.durationFrames',
        }),
      ],
    }),
  );
  expect(() => upsertStudioScene(withBoth, { ...first, frameCount: 20 })).toThrow(
    expect.objectContaining({
      code: 'STUDIO_SCENE_TOO_SHORT',
      message: expect.stringContaining('21 frames'),
    }),
  );
  expect(getStudioProject(withBoth)?.transitionPoints).toEqual([point, out]);
});

it('remaps transition points with their scenes, including named history, and cleans up scene removals', () => {
  const { graph, first, second, point } = fixture();
  const other = { ...point, id: crypto.randomUUID(), sceneId: second.id } as const;
  const saved = upsertStudioTransitionPoint(upsertStudioTransitionPoint(graph, point), other);
  const copy = remapStudioGraph(saved, new Map(), { clone: true });
  const { transitionPoints, scenes } = getStudioProject(copy)!;
  const [copiedPoint, copiedOther] = transitionPoints!;
  expect(copiedPoint.id).not.toBe(point.id);
  expect(copiedPoint).toEqual({ ...point, id: copiedPoint.id, sceneId: scenes[0].id });
  expect(copiedOther.sceneId).toBe(scenes[1].id);

  const { studio } = backupGraphIdentity(saved, copy);
  const earlier = upsertStudioTransitionPoint(saved, { ...point, durationFrames: 3 });
  const archive = getStudioProject(
    remapStudioGraph(earlier, new Map(), { clone: true, idMap: studio }),
  );
  expect(archive?.transitionPoints).toEqual([{ ...copiedPoint, durationFrames: 3 }, copiedOther]);

  const removed = removeStudioScene(saved, first.id);
  expect(getStudioProject(removed)?.transitionPoints).toEqual([other]);
  expect(removeStudioTransitionPoint(removed, point.id)).toBe(removed);
  expect(getStudioProject(removeStudioTransitionPoint(removed, other.id))).not.toHaveProperty(
    'transitionPoints',
  );
});

it('advertises stable transition writes and rejects invalid point kinds through the bridge', () => {
  const { graph, point } = fixture();
  const batch = (action: object) =>
    applyStudioBridgeCommands(graph, { baseVersion: graph.diagram.version, actions: [action] });
  expect(readStudioBridgeProjection(graph).capabilities.authoringActions).toEqual(
    expect.arrayContaining(['transition.upsert', 'transition.remove']),
  );
  expect(batch({ type: 'transition.upsert', point })).toEqual({
    graph: upsertStudioTransitionPoint(graph, point),
    results: [{ type: 'transition.upsert', id: point.id }],
  });
  expect(() => batch({ type: 'transition.upsert', point: { ...point, kind: 'wipe' } })).toThrow(
    expect.objectContaining({
      status: 422,
      issues: [expect.objectContaining({ path: 'actions.0.point.kind' })],
    }),
  );
  expect(batch({ type: 'transition.remove', pointId: point.id })).toEqual({
    graph,
    results: [{ type: 'transition.remove', id: point.id }],
  });
});
