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
import { copyStudioFrames, editStudioFrames } from '../src/studio/score-frames';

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
  expect(() => batch({ type: 'transition.upsert', point: { ...point, kind: 'unknown' } })).toThrow(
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

it('validates picture transitions in the bridge and saves edits to individual options', () => {
  const { graph, point, second } = fixture();
  const area = { x: 2.5, y: 20, width: 97.5, height: 80 };
  const from = { sceneId: second.id, frame: 29 };
  const push = { ...point, kind: 'push', area, from, direction: 'down' } as const;
  const batch = (options: object) =>
    applyStudioBridgeCommands(graph, {
      baseVersion: graph.diagram.version,
      actions: [{ type: 'transition.upsert', point: { ...point, ...options } }],
    }).graph;
  const saved = batch(push);
  expect(getStudioProject(saved)?.transitionPoints).toEqual([push]);
  expect(upsertStudioTransitionPoint(saved, { ...push, area: { ...area } })).toBe(saved);
  for (const change of [
    { direction: 'left' as const },
    { area: { ...area, width: 10 } },
    { from: { ...from, frame: 12 } },
  ]) {
    const updated = { ...push, ...change };
    expect(getStudioProject(upsertStudioTransitionPoint(saved, updated))?.transitionPoints).toEqual(
      [updated],
    );
  }
  for (const kind of ['dissolve', 'wipe', 'push'])
    expect(getStudioProject(batch({ kind }))?.transitionPoints).toEqual([{ ...point, kind }]);
  for (const [options, field] of [
    [{ kind: 'dissolve', direction: 'left' }, 'direction'],
    [{ kind: 'push', direction: 'diagonal' }, 'direction'],
    [{ kind: 'fadeOut', area }, 'area'],
    [{ kind: 'fadeIn', from }, 'from'],
    [{ kind: 'wipe', from: { ...from, frame: 0.1 } }, 'from.frame'],
    [{ kind: 'wipe', from: { ...from, extra: true } }, 'from.extra'],
    [{ kind: 'wipe', area: { ...area, x: -0.5 } }, 'area.x'],
    [{ kind: 'wipe', area: { ...area, y: 100 } }, 'area.y'],
    [{ kind: 'wipe', area: { ...area, width: 97.51 } }, 'area.width'],
    [{ kind: 'wipe', area: { ...area, height: 0 } }, 'area.height'],
    [{ kind: 'wipe', area: { ...area, width: Infinity } }, 'area.width'],
    [{ kind: 'wipe', area: { ...area, height: null } }, 'area.height'],
    [{ kind: 'wipe', area: { ...area, extra: 0 } }, 'area.extra'],
  ] as const)
    expect(() => batch(options)).toThrow(
      expect.objectContaining({
        status: 422,
        issues: [expect.objectContaining({ path: `actions.0.point.${field}` })],
      }),
    );
});

it('protects the source scene and frame, including on clone, resize, insertion and deletion', () => {
  const { graph, point, first, second } = fixture();
  const from = { sceneId: second.id, frame: 23 };
  const wipe = { ...point, kind: 'wipe', from } as const;
  const saved = upsertStudioTransitionPoint(graph, wipe);
  for (const invalid of [
    { ...from, frame: 30 },
    { ...from, sceneId: crypto.randomUUID() },
  ]) {
    expect(() => upsertStudioTransitionPoint(graph, { ...wipe, from: invalid })).toThrow(
      expect.objectContaining({ code: 'STUDIO_INVALID' }),
    );
  }
  expect(() => upsertStudioScene(saved, { ...second, frameCount: 23 })).toThrow(
    expect.objectContaining({
      code: 'STUDIO_SCENE_TOO_SHORT',
      message: expect.stringContaining('24 frames'),
    }),
  );
  expect(() => removeStudioScene(saved, second.id)).toThrow(
    expect.objectContaining({
      code: 'STUDIO_SCENE_IN_USE',
      message: expect.stringContaining('Opening'),
    }),
  );
  expect(getStudioProject(removeStudioScene(saved, first.id))!.transitionPoints).toBeUndefined();
  const clone = getStudioProject(remapStudioGraph(saved, new Map(), { clone: true }))!;
  expect(clone.transitionPoints).toMatchObject([
    { sceneId: clone.scenes[0].id, from: { sceneId: clone.scenes[1].id, frame: 23 } },
  ]);
  const selection = { sceneId: second.id, firstFrame: 0, endFrame: 1 };
  const inserted = editStudioFrames(saved, { kind: 'insert', selection, count: 2 }).graph;
  expect(getStudioProject(inserted)?.transitionPoints?.[0].from?.frame).toBe(25);
  const shortened = editStudioFrames(inserted, { kind: 'delete', selection, shift: true }).graph;
  expect(getStudioProject(shortened)?.transitionPoints?.[0].from?.frame).toBe(24);
  expect(() =>
    editStudioFrames(saved, {
      kind: 'delete',
      selection: { ...selection, firstFrame: 23, endFrame: 24 },
      shift: true,
    }),
  ).toThrow(/supplies a transition picture/);
  expect(getStudioProject(saved)?.transitionPoints).toEqual([wipe]);
});

it('remaps copied pictures with whole frames and keeps external references on row copies and cuts', () => {
  const { graph, first, second, point } = fixture();
  const from = { sceneId: first.id, frame: 3 };
  const saved = upsertStudioTransitionPoint(graph, { ...point, kind: 'dissolve', from });
  const selection = { sceneId: first.id, firstFrame: 2, endFrame: 14 };
  const paste = { kind: 'paste', sceneId: second.id, frame: 7, shift: false } as const;
  const wholeCopy = copyStudioFrames(saved, selection);
  const pasted = editStudioFrames(saved, paste, wholeCopy);
  expect(getStudioProject(pasted.graph)?.transitionPoints?.at(-1)).toMatchObject({
    sceneId: second.id,
    frame: 9,
    from: { sceneId: second.id, frame: 8 },
  });
  const effectCopy = copyStudioFrames(saved, { ...selection, effects: ['transition'] });
  expect(
    getStudioProject(editStudioFrames(saved, paste, effectCopy).graph)?.transitionPoints?.at(-1)
      ?.from,
  ).toEqual(from);
  const cut = editStudioFrames(saved, { kind: 'cut', selection, shift: true });
  expect(
    getStudioProject(editStudioFrames(cut.graph, paste, cut.copied).graph)?.transitionPoints?.[0]
      .from,
  ).toEqual({
    sceneId: second.id,
    frame: 8,
  });
  const external = upsertStudioTransitionPoint(saved, {
    ...point,
    kind: 'dissolve',
    from: { sceneId: first.id, frame: 20 },
  });
  const externalCut = editStudioFrames(external, { kind: 'cut', selection, shift: true });
  const restored = editStudioFrames(externalCut.graph, paste, externalCut.copied);
  expect(getStudioProject(restored.graph)?.transitionPoints?.[0].from).toEqual({
    sceneId: first.id,
    frame: 8,
  });
});

it('keeps copied source frames inside the pasted range when fitting an empty gap', () => {
  const { graph, first, second, point } = fixture();
  const saved = upsertStudioTransitionPoint(graph, {
    ...point,
    kind: 'push',
    from: { sceneId: first.id, frame: 14 },
  });
  const clipboard = copyStudioFrames(saved, { sceneId: first.id, firstFrame: 3, endFrame: 20 });
  const paste = (frame: number) =>
    editStudioFrames(
      saved,
      { kind: 'paste', sceneId: second.id, frame, shift: false, truncate: true },
      clipboard,
    );
  expect(() => paste(19)).toThrow(/copied target would fall outside/);
  expect(getStudioProject(paste(18).graph)?.transitionPoints?.at(-1)?.from).toEqual({
    sceneId: second.id,
    frame: 29,
  });
});
