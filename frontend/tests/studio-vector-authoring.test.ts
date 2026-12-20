import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { projectStudioFilmLoop } from '../src/studio/film-loop-projection';
import { captureStudioFilmLoop, restoreStudioFilmLoop } from '../src/studio/film-loop';
import { placeStudioMember, updateStudioSprite, withStudioProject } from '../src/studio/authoring';
import { emptyStudioProject, getStudioProject, type StudioVector } from '../src/studio/document';
import { enableStudioSpritePhysics } from '../src/studio/physics-authoring';
import {
  applyStudioVectorEdit,
  type StudioVectorMember,
  type VectorDraft,
} from '../src/studio/vector-authoring';

const id = () => crypto.randomUUID();

function artwork(): StudioVector {
  return {
    kind: 'vector',
    intrinsicSize: { widthPx: 60, heightPx: 30 },
    paths: [
      {
        closed: true,
        vertices: [
          { x: 0, y: 0, out: { x: 10, y: 15 } },
          { x: 60, y: 0 },
          { x: 30, y: 30 },
        ],
      },
    ],
    fill: { kind: 'solid', color: '#006688' },
    stroke: '#ffcc22',
    strokeWidthPx: 2,
  };
}

function fixture() {
  const project = emptyStudioProject();
  const sceneId = id(),
    channelId = id(),
    spriteId = id();
  const original: StudioVectorMember = { id: id(), name: 'Arrow', content: artwork() };
  const transform = { xPx: 10, yPx: 20, widthPx: 120, heightPx: 60, rotationRad: 0 };
  project.cast = [original];
  project.scenes = [{ id: sceneId, name: 'Intro', frameCount: 100 }];
  project.channels = [
    { id: channelId, sceneId, name: 'Front' },
    { id: id(), sceneId, name: 'Back' },
  ];
  project.sprites = [
    { id: spriteId, name: 'Direction', castId: original.id, opacity: 0.8, transform },
    {
      id: id(),
      name: 'Return',
      castId: original.id,
      opacity: 0.5,
      transform: { ...transform, xPx: 140, rotationRad: Math.PI },
      pivot: { x: 1, y: 0.25 },
    },
  ];
  project.spans = [
    { id: id(), spriteId, channelId, firstFrame: 0, endFrame: 12 },
    { id: id(), spriteId, channelId, firstFrame: 24, endFrame: 70, moveable: true },
    {
      id: id(),
      spriteId: project.sprites[1].id,
      channelId: project.channels[1].id,
      firstFrame: 0,
      endFrame: 90,
    },
  ];
  project.tracks = [
    {
      id: id(),
      spanId: project.spans[0].id,
      property: 'opacity',
      keyframes: [{ id: id(), frame: 0, value: 0.5 }],
    },
  ];
  const draft: VectorDraft = {
    original: structuredClone(original),
    spriteId,
    name: original.name,
    content: { ...artwork(), stroke: '#444444' },
  };
  const placement = {
    center: { xPx: 50, yPx: 40 },
    target: { sceneId, channelId, frame: 17, stillDurationFrames: 20 },
  };
  return {
    project,
    original,
    graph: withStudioProject(blankGraph('Arrows'), project),
    draft,
    placement,
    spriteId,
  };
}

it('shares vector paths while keeping Direct to Stage local to a sprite and its saved spans', () => {
  const { project, spriteId, original } = fixture();
  const alternate = { ...original, id: id(), name: 'Pennant' };
  const shape = {
    id: id(),
    name: 'Square',
    content: { kind: 'shape' as const, shape: 'rectangle' as const },
  };
  project.cast.push(alternate, shape);
  const graph = withStudioProject(blankGraph('Foreground'), project);
  const foreground = updateStudioSprite(graph, spriteId, { directToStage: true });
  const saved = getStudioProject(foreground)!;
  expect(saved.sprites[0]).toEqual({ ...project.sprites[0], directToStage: true });
  expect(saved.sprites[1]).toEqual(project.sprites[1]);
  expect(saved.cast).toEqual(project.cast);
  expect(saved.tracks).toEqual(project.tracks);
  const next = updateStudioSprite(foreground, spriteId, { castId: alternate.id });
  expect(getStudioProject(next)!.sprites[0].directToStage).toBe(true);
  const swapped = updateStudioSprite(next, spriteId, { castId: shape.id });
  expect(getStudioProject(swapped)!.sprites[0]).not.toHaveProperty('directToStage');
  const position = { xPx: 0, yPx: 0 };
  for (const directToStage of [true, false]) {
    expect(() => updateStudioSprite(next, spriteId, { castId: shape.id, directToStage })).toThrow(
      /Only vector/,
    );
    expect(() => placeStudioMember(graph, shape.id, position, { directToStage })).toThrow(
      /Only vector/,
    );
    const placed = placeStudioMember(graph, original.id, position, { directToStage });
    expect(getStudioProject(placed.graph)!.sprites.at(-1)?.directToStage).toBe(directToStage);
  }
  expect(() =>
    withStudioProject(foreground, {
      ...saved,
      sprites: saved.sprites.map((s) => ({ ...s, castId: shape.id })),
    }),
  ).toThrow(/Only vector/);
  for (const value of [0, 1, 'true', null, {}])
    expect(() =>
      withStudioProject(graph, {
        ...project,
        sprites: project.sprites.map((s) => ({ ...s, directToStage: value as boolean })),
      }),
    ).toThrow(/true or false/);
});

it('retains the local foreground through Film Loop capture and restore and rejects a non-vector source', () => {
  const { graph, project, spriteId } = fixture();
  // A direct placement still contributes to framing when its opacity track is zero.
  project.tracks![0].keyframes[0].value = 0;
  const foreground = updateStudioSprite(withStudioProject(graph, project), spriteId, {
    directToStage: true,
  });
  const sceneId = project.scenes[0].id;
  const saved = captureStudioFilmLoop(foreground, {
    name: 'Signals',
    sceneId,
    spanIds: [project.spans[0].id, project.spans[2].id],
    firstFrame: 0,
    endFrame: 12,
  });
  const loop = getStudioProject(saved.graph)!.cast.find((m) => m.id === saved.castId)!.content;
  if (loop.kind !== 'filmLoop') throw new Error('Expected Film Loop');
  expect(loop.source.sprites.map((s) => s.directToStage)).toEqual([true, undefined]);
  expect(loop.bounds.xPx).toBe(10);
  const local = projectStudioFilmLoop(
    loop,
    0,
    loop.bounds.widthPx,
    loop.bounds.heightPx,
    new Map(project.cast.map((member) => [member.id, member])),
  );
  expect(local.layers.map(({ sprite, rendered }) => [sprite.name, rendered.opacity])).toEqual([
    ['Return', 0.5],
    ['Direction', 1],
  ]);
  const restored = restoreStudioFilmLoop(saved.graph, saved.castId, sceneId, 80);
  expect(
    getStudioProject(restored.graph)!
      .sprites.slice(-2)
      .map((s) => s.directToStage),
  ).toEqual([true, undefined]);
  const broken = structuredClone(getStudioProject(saved.graph)!);
  const shape = {
    id: id(),
    name: 'Square',
    content: { kind: 'shape' as const, shape: 'rectangle' as const },
  };
  broken.cast.push(shape);
  const copy = broken.cast.find((m) => m.id === saved.castId)!.content;
  if (copy.kind !== 'filmLoop') throw new Error('Expected Film Loop');
  copy.source.sprites[0].castId = shape.id;
  expect(() => withStudioProject(graph, broken)).toThrow(/Only vector/);
});

it('creates just a Cast original on a blank document and holds no live references to draft paths', () => {
  const graph = blankGraph('Empty');
  const content = artwork();
  const saved = applyStudioVectorEdit(graph, {
    mode: 'save',
    draft: { name: '  Arrow ', content },
  });
  expect(graph.diagram.settings).not.toHaveProperty('studio');
  const project = getStudioProject(saved.graph)!;
  content.paths[0].vertices[0].out!.x = 999;
  expect(project.cast).toEqual([
    { id: saved.result.original.id, name: 'Arrow', content: artwork() },
  ]);
  expect(project.sprites).toEqual([]);
  expect(project.spans).toEqual([]);
});

it('saves shared artwork by ID while preserving unrelated Score edits made after opening the draft', () => {
  const { project, graph, draft, original } = fixture();
  project.sprites[0].transform.xPx = 220;
  project.spans[1].endFrame = 80;
  const before = structuredClone(project);
  const updated = applyStudioVectorEdit(graph, {
    mode: 'save',
    draft: { ...draft, name: ' New arrow ' },
  });
  expect(updated.result.original).toEqual({
    ...original,
    name: 'New arrow',
    content: draft.content,
  });
  expect(getStudioProject(updated.graph)).toEqual({ ...before, cast: [updated.result.original] });
  expect(project).toEqual(before);
});

it.each(['save', 'place'] as const)(
  'rejects stale %s after changing the name, paths or source member',
  (mode) => {
    for (const change of ['name', 'path', 'relink']) {
      const { graph, project, draft, original, placement } = fixture();
      if (change === 'name') original.name = 'Changed elsewhere';
      if (change === 'path') original.content.paths[0].vertices[0].out!.y++;
      if (change === 'relink') {
        original.id = id();
        for (const sprite of project.sprites) sprite.castId = original.id;
      }
      const before = structuredClone(project);
      expect(() => applyStudioVectorEdit(graph, { mode, draft, placement })).toThrow(
        expect.objectContaining({ status: 409 }),
      );
      expect(getStudioProject(graph)).toEqual(before);
    }
  },
);

it('allows recovery as a new independent Cast member after a conflicting edit', () => {
  const { graph, project, draft, original } = fixture();
  original.content.stroke = '#abcdef';
  const before = structuredClone(project);
  const { graph: saved, result } = applyStudioVectorEdit(graph, {
    mode: 'copy',
    draft: { ...draft, spriteId: undefined },
  });
  expect(result.original.id).not.toBe(original.id);
  expect(result.original).toMatchObject({ name: 'Arrow copy', content: draft.content });
  expect(getStudioProject(saved)).toEqual({ ...before, cast: [original, result.original] });
  expect(project).toEqual(before);
});

it('detaches one sprite and all of its spans in one edit, preserving siblings, existing keys and placement settings', () => {
  const { graph, project, draft, original, spriteId } = fixture();
  const before = structuredClone(project);
  const { graph: saved, result } = applyStudioVectorEdit(graph, { mode: 'copy', draft });
  expect(result.spriteId).toBe(spriteId);
  expect(result.original.id).not.toBe(original.id);
  const expected = structuredClone(before);
  expected.cast.push(result.original);
  expected.sprites[0].castId = result.original.id;
  expect(getStudioProject(saved)).toEqual(expected);
  expect(project).toEqual(before);
  draft.content.paths[0].vertices[0].x = 111;
  expect(getStudioProject(saved)!.cast[1].content).toMatchObject({ paths: artwork().paths });
});

it('moves the dedicated collider as well as artwork when detaching with a new registration point', () => {
  const { graph, draft, spriteId } = fixture();
  const base = enableStudioSpritePhysics(graph, spriteId);
  const before = getStudioProject(base)!;
  expect(before.bodies![0].collider.kind).toBe('rectangle');
  const { widthPx, heightPx } = before.sprites[0].transform;
  const pose = before.bodies![0].pose;
  const ppm = before.physics!.pixelsPerMetre;
  const detached = applyStudioVectorEdit(base, {
    mode: 'copy',
    draft: { ...draft, content: { ...draft.content, regPoint: { x: 0, y: 0 } } },
  });
  const after = getStudioProject(detached.graph)!;
  expect(after.bodies![0].pose.xM).toBeCloseTo(pose.xM + widthPx / 2 / ppm);
  expect(after.bodies![0].pose.yM).toBeCloseTo(pose.yM - heightPx / 2 / ppm);
  expect(after.sprites[0].transform).toEqual(before.sprites[0].transform);
  expect(after.sprites[1]).toEqual(before.sprites[1]);
});

it('leaves no orphan member after a failed detach from a locked, missing or relinked sprite', () => {
  for (const reason of ['locked', 'missing', 'relinked']) {
    const { graph, project, draft, original } = fixture();
    if (reason === 'locked') project.sprites[0].locked = true;
    if (reason === 'missing') draft.spriteId = id();
    if (reason === 'relinked') {
      const other = { ...original, id: id(), name: 'Other' };
      project.cast.push(other);
      project.sprites[0].castId = other.id;
    }
    const before = structuredClone(project);
    expect(() => applyStudioVectorEdit(graph, { mode: 'copy', draft })).toThrow(
      expect.objectContaining({ status: reason === 'locked' ? 422 : 409 }),
    );
    expect(getStudioProject(graph)).toEqual(before);
  }
});

it('places a new centered sprite at the playhead with intrinsic dimensions and trims the span at the next occupied frame', () => {
  const { graph, draft, project, placement, original } = fixture();
  const before = structuredClone(project);
  const { graph: saved, result } = applyStudioVectorEdit(graph, {
    mode: 'place',
    draft,
    placement,
  });
  expect(result.original.id).toBe(original.id);
  expect(result).toMatchObject({
    sceneId: placement.target.sceneId,
    channelId: placement.target.channelId,
  });
  const after = getStudioProject(saved)!;
  expect(after.sprites.filter((s) => s.id !== result.spriteId)).toEqual(before.sprites);
  expect(after.sprites.find((s) => s.id === result.spriteId)).toMatchObject({
    castId: original.id,
    transform: { xPx: 20, yPx: 25, widthPx: 60, heightPx: 30, rotationRad: 0 },
  });
  expect(after.spans).toEqual([
    ...before.spans,
    {
      id: result.spanId,
      spriteId: result.spriteId,
      channelId: placement.target.channelId,
      firstFrame: 17,
      endFrame: 24,
    },
  ]);
  expect(after.cast).toEqual([result.original]);
  expect(project).toEqual(before);
});

it('rolls back both creation and shared updates if placement or validation fails', () => {
  const { graph, project, draft, placement } = fixture();
  const before = structuredClone(project);
  placement.target.frame = project.scenes[0].frameCount;
  for (const original of [draft.original, undefined]) {
    expect(() =>
      applyStudioVectorEdit(graph, { mode: 'place', draft: { ...draft, original }, placement }),
    ).toThrow(/frame/i);
    expect(() =>
      applyStudioVectorEdit(graph, { mode: 'place', draft: { ...draft, original } }),
    ).toThrow(/frame/i);
  }
  expect(() =>
    applyStudioVectorEdit(graph, { mode: 'save', draft: { ...draft, name: '   ' } }),
  ).toThrow(/name/i);
  expect(() =>
    applyStudioVectorEdit(graph, {
      mode: 'copy',
      draft: { ...draft, content: { ...draft.content, paths: [] } },
    }),
  ).toThrow(/path/i);
  expect(getStudioProject(graph)).toEqual(before);
});
