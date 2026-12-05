import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { backupGraphIdentity } from '../src/storage/backup-identity';
import { withStudioProject } from '../src/studio/authoring';
import { applyStudioBridgeCommands } from '../src/studio/bridge-commands';
import { emptyStudioProject, getStudioProject, validateStudioGraph } from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import {
  removeStudioScene,
  removeStudioTempoPoint,
  upsertStudioScene,
  upsertStudioTempoPoint,
} from '../src/studio/score-authoring';

function fixture() {
  const first = { id: crypto.randomUUID(), name: 'Opening', frameCount: 30 };
  const second = { id: crypto.randomUUID(), name: 'Details', frameCount: 60 };
  const project = { ...emptyStudioProject(), scenes: [first, second] };
  const graph = withStudioProject(blankGraph('Tempo authoring'), project);
  const point = { id: crypto.randomUUID(), sceneId: first.id, frame: 17, rate: 2 } as const;
  return { graph, first, second, point };
}

it('validates the scene and tempo, rejects a duplicate frame and removes points with their scene', () => {
  const { graph, first, second, point } = fixture();
  const otherPoint = { ...point, id: crypto.randomUUID(), sceneId: second.id, rate: 0.5 } as const;
  const saved = upsertStudioTempoPoint(upsertStudioTempoPoint(graph, point), otherPoint);

  expect(upsertStudioTempoPoint(saved, point)).toBe(saved);
  expect(getStudioProject(saved)?.tempoPoints).toEqual([point, otherPoint]);
  expect(() => upsertStudioTempoPoint(saved, { ...point, id: crypto.randomUUID() })).toThrow(
    expect.objectContaining({ status: 422, code: 'STUDIO_TEMPO_FRAME_IN_USE' }),
  );
  expect(() => upsertStudioScene(saved, { ...first, frameCount: 17 })).toThrow(
    expect.objectContaining({
      code: 'STUDIO_SCENE_TOO_SHORT',
      message: expect.stringContaining('18 frames'),
    }),
  );
  const sceneRemoved = removeStudioScene(saved, first.id);
  expect(getStudioProject(sceneRemoved)?.tempoPoints).toEqual([otherPoint]);
  expect(removeStudioTempoPoint(sceneRemoved, point.id)).toBe(sceneRemoved);
  expect(getStudioProject(removeStudioTempoPoint(sceneRemoved, otherPoint.id))).not.toHaveProperty(
    'tempoPoints',
  );
  expect(getStudioProject(saved)?.tempoPoints).toEqual([point, otherPoint]);
});

it('preserves tempo through saved copies and uses the same identities for archived revisions', () => {
  const { graph, point } = fixture();
  const saved = upsertStudioTempoPoint(graph, point);
  const clone = remapStudioGraph(saved, new Map(), { clone: true });
  const cloned = getStudioProject(clone)!;
  const [copiedPoint] = cloned.tempoPoints!;
  expect(copiedPoint.id).not.toBe(point.id);
  expect(copiedPoint.sceneId).toBe(cloned.scenes[0].id);
  expect(copiedPoint).toMatchObject({ rate: point.rate, frame: point.frame });

  const prior = upsertStudioTempoPoint(saved, { ...point, rate: 1.25, frame: 4 });
  const { studio } = backupGraphIdentity(saved, clone);
  const archived = getStudioProject(
    remapStudioGraph(prior, new Map(), { clone: true, idMap: studio }),
  );
  expect(archived?.tempoPoints).toEqual([{ ...copiedPoint, rate: 1.25, frame: 4 }]);

  const serialized = JSON.parse(JSON.stringify(clone));
  expect(getStudioProject(serialized)?.tempoPoints).toEqual([copiedPoint]);
  expect(() => validateStudioGraph(serialized)).not.toThrow();
});

it('applies the same typed tempo action through the bridge as in the editor', () => {
  const { graph, point } = fixture();
  const batch = (action: object) =>
    applyStudioBridgeCommands(graph, { baseVersion: graph.diagram.version, actions: [action] });
  expect(batch({ type: 'tempo.upsert', point })).toEqual({
    graph: upsertStudioTempoPoint(graph, point),
    results: [{ type: 'tempo.upsert', id: point.id }],
  });
  expect(() => batch({ type: 'tempo.upsert', point: { ...point, rate: 3 } })).toThrow(
    expect.objectContaining({
      status: 422,
      issues: [expect.objectContaining({ path: 'actions.0.point.rate' })],
    }),
  );
  expect(() => batch({ type: 'tempo.upsert', point: { ...point, frame: 30 } })).toThrow(
    expect.objectContaining({
      status: 422,
      issues: [expect.objectContaining({ path: 'diagram.settings.studio.tempoPoints.0.frame' })],
    }),
  );
  expect(batch({ type: 'tempo.remove', pointId: point.id })).toEqual({
    graph,
    results: [{ type: 'tempo.remove', id: point.id }],
  });
});
