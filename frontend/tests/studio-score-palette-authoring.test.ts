import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import { backupGraphIdentity } from '../src/storage/backup-identity';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import { Workspace } from '../src/storage/workspace';
import { withStudioProject } from '../src/studio/authoring';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import {
  applyStudioScoreEntryEdit,
  removeStudioPalettePoint,
  removeStudioScene,
  reviewStudioSceneRemoval,
  setStudioPaletteBase,
  upsertStudioPalettePoint,
  upsertStudioScene,
} from '../src/studio/score-authoring';
import {
  copyStudioFrames,
  editStudioFrames,
  type StudioFrameSelection,
} from '../src/studio/score-frames';

const id = () => crypto.randomUUID();

function movie() {
  const opening = { id: id(), name: 'Opening', frameCount: 30 };
  const end = { id: id(), name: 'End', frameCount: 12 };
  const project = emptyStudioProject();
  project.scenes = [opening, end];
  project.cast = [
    { id: id(), name: 'Day', content: { kind: 'palette', colors: ['#ffcc00', '#0000ff'] } },
    { id: id(), name: 'Night', content: { kind: 'palette', colors: ['#993300', '#000077'] } },
  ];
  const graph = withStudioProject(blankGraph('Color changes'), project);
  const [day, night] = project.cast;
  const point = { id: id(), sceneId: opening.id, frame: 4, castId: night.id, fadeFrames: 5 };
  const change = {
    kind: 'palette',
    baseCastId: day.id,
    palettes: project.cast,
    edit: { point },
  } as const;
  return { graph, opening, end, day, night, point, change };
}

it('clears an empty movie as a no-op and rejects an unknown movie palette', () => {
  const graph = blankGraph('Empty');
  expect(setStudioPaletteBase(graph)).toBe(graph);
  expect(() => setStudioPaletteBase(graph, id())).toThrow(
    expect.objectContaining({
      status: 422,
      code: 'STUDIO_INVALID',
      issues: [expect.objectContaining({ path: 'diagram.settings.studio.paletteCastId' })],
    }),
  );
});

it('guards the original point and palette colors, including base-only changes and removal', () => {
  const { graph, day, night, point, change } = movie();
  expect(() => upsertStudioPalettePoint(graph, point)).toThrow(/movie palette/);
  const saved = applyStudioScoreEntryEdit(graph, change);
  expect(upsertStudioPalettePoint(saved, point)).toBe(saved);
  expect(() => setStudioPaletteBase(saved)).toThrow(/movie palette/);
  const moved = {
    ...change,
    expectedBase: day.id,
    edit: { original: point, point: { ...point, frame: 6 } },
  };
  const replaced = withStudioProject(saved, {
    ...getStudioProject(saved)!,
    cast: [day, { ...night, content: { kind: 'palette', colors: ['#aabbcc', '#ddeeff'] } }],
  });
  const rebased = applyStudioScoreEntryEdit(saved, {
    ...moved,
    baseCastId: night.id,
    edit: { original: point, point },
  });
  expect(getStudioProject(rebased)?.paletteCastId).toBe(night.id);
  for (const changed of [rebased, replaced, applyStudioScoreEntryEdit(saved, moved)])
    expect(() => applyStudioScoreEntryEdit(changed, moved)).toThrow(
      expect.objectContaining({ status: 409 }),
    );
  const clear = { kind: 'clearPalette', expectedBase: day.id } as const;
  expect(() => applyStudioScoreEntryEdit(saved, clear)).toThrow(
    expect.objectContaining({ status: 409 }),
  );
  const removed = removeStudioPalettePoint(saved, point.id);
  expect(getStudioProject(removed)).not.toHaveProperty('palettePoints');
  expect(applyStudioScoreEntryEdit(removed, clear)).toEqual(graph);
});

it('retains the last frame of a fade, reviews scene changes and remaps Cast, scenes and history together', () => {
  const { graph, opening, end, change, point } = movie();
  const saved = applyStudioScoreEntryEdit(graph, change);
  const other = {
    id: id(),
    sceneId: end.id,
    castId: point.castId,
    frame: 2,
    cycle: { first: 0, last: 1, intervalFrames: 2 },
  };
  const both = upsertStudioPalettePoint(saved, other);
  expect(() => upsertStudioScene(both, { ...opening, frameCount: 9 })).toThrow(
    /at least 10 frames/,
  );
  expect(reviewStudioSceneRemoval(getStudioProject(saved)!, end.id)).not.toBe(
    reviewStudioSceneRemoval(getStudioProject(both)!, end.id),
  );
  const clone = remapStudioGraph(both, new Map(), { clone: true });
  const project = getStudioProject(clone)!;
  const [base, target] = project.cast;
  expect(project.paletteCastId).toBe(base.id);
  expect(project.palettePoints![0]).toEqual({
    ...point,
    id: expect.not.stringMatching(point.id),
    castId: target.id,
    sceneId: project.scenes[0].id,
  });
  expect(project.palettePoints![1]).toMatchObject({
    castId: target.id,
    sceneId: project.scenes[1].id,
    cycle: other.cycle,
  });
  const { studio } = backupGraphIdentity(both, clone);
  const archived = getStudioProject(
    remapStudioGraph(saved, new Map(), { clone: true, idMap: studio }),
  )!;
  expect(archived.palettePoints).toEqual(project.palettePoints!.slice(0, 1));
  expect(archived.paletteCastId).toBe(base.id);
  expect(getStudioProject(removeStudioScene(both, opening.id))?.palettePoints).toEqual([other]);
  expect(getStudioProject(removeStudioScene(saved, opening.id))).not.toHaveProperty(
    'palettePoints',
  );
});

it('copies palette rows with their Cast dependencies and fits fades across cuts, inserts and empty frames', () => {
  const { graph, opening, end, day, night, point, change } = movie();
  const saved = applyStudioScoreEntryEdit(graph, change);
  const selection: StudioFrameSelection = {
    sceneId: opening.id,
    firstFrame: 4,
    endFrame: 10,
    effects: ['palette'],
  };
  const clip = copyStudioFrames(saved, selection);
  expect(clip.dependencies.map(({ id }) => id)).toEqual([day.id, night.id]);
  const paste = { kind: 'paste', sceneId: end.id, frame: 9, shift: false, truncate: true } as const;
  const edited = editStudioFrames(saved, paste, clip);
  const pasted = getStudioProject(edited.graph)!.palettePoints![1];
  expect(pasted).toMatchObject({ sceneId: end.id, frame: 9, fadeFrames: 2, castId: night.id });
  expect(pasted.id).not.toBe(point.id);
  expect(clip.palettePoints[0].fadeFrames).toBe(5);
  expect(() => editStudioFrames(edited.graph, paste, clip)).toThrow(/empty start frame/);
  expect(() => editStudioFrames(saved, { ...paste, frame: 11 }, clip)).toThrow(
    /another empty frame/,
  );
  expect(() => editStudioFrames(setStudioPaletteBase(saved, night.id), paste, clip)).toThrow(
    /movie palette changed/,
  );
  const insert = editStudioFrames(saved, { kind: 'insert', selection, count: 2 });
  expect(getStudioProject(insert.graph)!.palettePoints).toEqual([{ ...point, fadeFrames: 7 }]);
  const cut = editStudioFrames(saved, {
    kind: 'cut',
    selection: { ...selection, firstFrame: 5, endFrame: 7 },
    shift: true,
  });
  expect(getStudioProject(cut.graph)!.palettePoints).toEqual([{ ...point, fadeFrames: 3 }]);
  const tail = editStudioFrames(saved, {
    kind: 'cut',
    selection: { sceneId: opening.id, firstFrame: 5, endFrame: 30 },
    shift: true,
  });
  expect(getStudioProject(tail.graph)!.palettePoints).toEqual([
    { id: point.id, sceneId: opening.id, frame: 4, castId: night.id },
  ]);
  const whole = copyStudioFrames(saved, { sceneId: opening.id, firstFrame: 4, endFrame: 10 });
  expect(whole.palettePoints).toEqual(clip.palettePoints);
});

it('saves the movie palette and first point in one undo step, reloads and rejects old sessions', async () => {
  const { graph } = movie();
  const db = new WorkspaceDatabase('score-palette-' + id());
  await db.initialize();
  await db.settings.put({ key: 'storage-consent', value: true });
  const workspace = new Workspace(new Repository(db));
  try {
    await workspace.start();
    await workspace.create(graph);
    const { graph: saved, documentSession } = useEditor.getState();
    const destination = { diagramId: saved!.diagram.id, documentSession };
    const current = () => getStudioProject(useEditor.getState().graph!)!;
    const original = current();
    const [day, night] = original.cast;
    const point = {
      id: id(),
      sceneId: original.scenes[0].id,
      castId: night.id,
      frame: 2,
      cycle: { first: 0, last: 1, intervalFrames: 2 },
    };
    await workspace.editStudioScoreEntry(destination, {
      kind: 'palette',
      palettes: original.cast,
      baseCastId: day.id,
      edit: { point },
    });
    const updated = current();
    expect(updated).toMatchObject({ paletteCastId: day.id, palettePoints: [point] });
    useEditor.getState().undo();
    expect(current()).toEqual(original);
    useEditor.getState().redo();
    expect(current()).toEqual(updated);
    await workspace.open(destination.diagramId);
    expect(current()).toEqual(updated);
    await expect(
      workspace.editStudioScoreEntry(destination, {
        kind: 'palette',
        palettes: updated.cast,
        expectedBase: day.id,
        edit: { original: point },
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(current()).toEqual(updated);
  } finally {
    workspace.stop();
    useEditor.getState().setGraph(null);
    await db.delete();
  }
});

it('keeps the midpoint on paste and shortens the fade to a direct change when no intermediate frame survives', () => {
  const { graph, opening, end, point, change } = movie();
  const saved = applyStudioScoreEntryEdit(graph, {
    ...change,
    edit: { point: { ...point, fadeVia: 'white' } },
  });
  const selection = {
    sceneId: opening.id,
    firstFrame: 4,
    endFrame: 10,
    effects: ['palette'],
  } satisfies StudioFrameSelection;
  const clip = copyStudioFrames(saved, selection);
  const paste = (frame: number) =>
    getStudioProject(
      editStudioFrames(
        saved,
        { kind: 'paste', sceneId: end.id, frame, shift: false, truncate: true },
        clip,
      ).graph,
    )!.palettePoints![1];
  expect(paste(9)).toMatchObject({ fadeFrames: 2, fadeVia: 'white' });
  expect(paste(10)).toMatchObject({ fadeFrames: 1 });
  expect(paste(10)).not.toHaveProperty('fadeVia');
  expect(clip.palettePoints[0]).toMatchObject({ fadeFrames: 5, fadeVia: 'white' });
  const tail = editStudioFrames(saved, {
    kind: 'cut',
    selection: { sceneId: opening.id, firstFrame: 5, endFrame: 30 },
    shift: true,
  });
  expect(getStudioProject(tail.graph)!.palettePoints).toEqual([
    { id: point.id, sceneId: opening.id, frame: 4, castId: point.castId },
  ]);
});
