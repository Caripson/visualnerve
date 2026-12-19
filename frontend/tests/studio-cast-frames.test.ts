import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import {
  scaleStudioSpanRanges,
  studioSpriteCastMemberChoices,
  updateStudioSprite,
  updateStudioSpan,
  withStudioProject,
} from '../src/studio/authoring';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import {
  deleteStudioCastMember,
  updateStudioCastContent,
  upsertStudioCastMember,
} from '../src/studio/cast-authoring';
import {
  emptyStudioProject,
  getStudioProject,
  studioCastSpriteUses,
  StudioDocumentError,
  type StudioCastFrame,
  type StudioProjectV1,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { applyStudioSequence, studioSequenceSources } from '../src/studio/image-sequence';
import { projectStudioKeyframes, studioSpanCastFrameAt } from '../src/studio/keyframes';
import {
  enableStudioSpritePhysics,
  removeStudioPhysicsBody,
} from '../src/studio/physics-authoring';
import {
  projectStudioPlayer,
  validateStudioPlayerContent,
  createStudioPlayerCapture,
} from '../src/studio/player/document';
import { copyStudioScoreSprites, pasteStudioScoreSprites } from '../src/studio/score-clipboard';
import { reverseStudioSpanSequence } from '../src/studio/score-sequence';
import { projectStudioStage } from '../src/studio/stage-projection';

const id = () => crypto.randomUUID();

function fixture() {
  const source = emptyStudioProject();
  source.stageFrame = { widthPx: 30, heightPx: 20, background: 'transparent' };
  for (const name of ['#ff0000', '#00ff00', '#0000ff', '#ffff00']) {
    const data = encodeBitmapPng(createBitmap(40, 20, name));
    const assetId = id();
    source.assets.push({
      id: assetId,
      formatVersion: 1,
      mime: 'image/png',
      widthPx: 40,
      heightPx: 20,
      byteLength: data.byteLength,
      encoding: 'base64',
      sha256: createHash('sha256').update(data).digest('hex'),
      data: Buffer.from(data).toString('base64'),
    });
    source.cast.push({ name, id: id(), content: { kind: 'asset', assetId } });
  }
  const sceneId = id();
  source.scenes.push({ id: sceneId, name: 'Intro', frameCount: 9 });
  const base = withStudioProject(blankGraph('Test sequence'), source);
  const items = studioSequenceSources(source);
  const placement = { sceneId, name: 'Lights', durations: [1, 2, 3], firstFrame: 5 };
  const { graph, result } = applyStudioSequence(base, items, { indices: [0, 1, 2], placement });
  const project = getStudioProject(graph)!;
  const span = project.spans[0];
  return { source, base, items, placement, graph, result, project, span, sceneId };
}

function samples(p: StudioProjectV1) {
  const { firstFrame, endFrame } = p.spans[0];
  return Array.from({ length: endFrame - firstFrame }, (_, i) => {
    const pose = projectStudioKeyframes(
      p,
      { sceneId: p.scenes[0].id, frame: firstFrame + i },
      false,
    );
    const stage = projectStudioStage(p, pose);
    expect(stage.sprites.map((s) => s.id)).toEqual([p.sprites[0].id]);
    return p.cast.findIndex((m) => m.id === stage.sprites[0].castId);
  });
}

it('centres one fitted sprite, extends just its scene and holds images on an absolute seek', () => {
  const { project, source, span, sceneId } = fixture();
  expect(source.scenes[0].frameCount).toBe(9);
  expect(project.scenes[0].frameCount).toBe(11);
  expect(project.sprites).toHaveLength(1);
  expect(project.sprites[0].transform).toMatchObject({
    widthPx: 30,
    heightPx: 15,
    xPx: 0,
    yPx: 2.5,
  });
  expect(project.cast).toEqual(source.cast);
  expect(samples(project)).toEqual([0, 1, 1, 2, 2, 2]);
  for (const frame of [4, 11])
    expect(
      projectStudioStage(project, projectStudioKeyframes(project, { sceneId, frame })).sprites,
    ).toHaveLength(0);
  expect(project.sprites[0].castId).toBe(source.cast[0].id);
  expect(span.castFrames?.map((k) => k.frame)).toEqual([0, 1, 3]);
});

it('mirrors held exposures including implicit base images and scales boundaries without dropping an original', () => {
  const { project, graph, span, sceneId } = fixture();
  const reversed = reverseStudioSpanSequence(graph, sceneId, [span.id]);
  expect(samples(getStudioProject(reversed)!)).toEqual([2, 2, 2, 1, 1, 0]);
  expect(getStudioProject(reverseStudioSpanSequence(reversed, sceneId, [span.id]))).toEqual(
    project,
  );
  const implicit = updateStudioSpan(graph, span.id, {
    ...span,
    castFrames: span.castFrames!.slice(1),
  });
  expect(
    samples(getStudioProject(reverseStudioSpanSequence(implicit, sceneId, [span.id]))!),
  ).toEqual([2, 2, 2, 1, 1, 0]);
  const scale = (length: number) =>
    scaleStudioSpanRanges(graph, sceneId, [
      { spanId: span.id, channelId: span.channelId, firstFrame: 0, endFrame: length },
    ]);
  expect(samples(getStudioProject(scale(10))!)).toEqual([0, 0, 1, 1, 1, 2, 2, 2, 2, 2]);
  expect(() => scale(2)).toThrow(/hide a Cast frame/);
  expect(() => updateStudioSpan(graph, span.id, { ...span, endFrame: 8 })).toThrow(/offsets/);
});

it('rejects invalid keys and protects referenced originals', () => {
  const { graph, span, project } = fixture();
  const key = span.castFrames![1];
  for (const castFrames of [
    null,
    {},
    [null],
    [{ ...key, castId: id() }],
    [key, key],
    [{ ...key, frame: -1 }],
    [{ ...key, frame: 1.5 }],
    [{ ...key, frame: 6 }],
    [key, span.castFrames![0]],
    Array(257).fill(key),
  ]) {
    expect(() =>
      updateStudioSpan(graph, span.id, { ...span, castFrames: castFrames as StudioCastFrame[] }),
    ).toThrow(StudioDocumentError);
  }
  expect(() => deleteStudioCastMember(graph, key.castId)).toThrow(/Score frames/);
  const wrong = structuredClone(project);
  wrong.cast[1].content = { kind: 'text', text: 'Not an image or shape' };
  expect(() => withStudioProject(graph, wrong)).toThrow(/Cast image/);
  const mixed = structuredClone(project);
  mixed.assets[1].mime = 'image/jpeg';
  mixed.sprites[0].matte = true;
  expect(() => withStudioProject(graph, mixed)).toThrow(/Matte/);
  const cleared = updateStudioSpan(graph, span.id, { ...span, castFrames: [] });
  expect(samples(getStudioProject(cleared)!)).toEqual([0, 0, 0, 0, 0, 0]);
});

it('allows shape and image swaps and protects every use, including a repeated secondary frame', () => {
  const { graph, span, project } = fixture();
  const [base, next, last, jpeg] = project.cast;
  const sprite = project.sprites[0];
  const text = { id: id(), name: 'Caption', content: { kind: 'text', text: 'Hi' } } as const;
  project.cast.push(text);
  project.assets[3].mime = 'image/jpeg';
  project.sprites.push(
    { ...sprite, id: id(), castId: next.id, matte: false },
    { ...sprite, id: id(), castId: last.id, matte: true },
  );
  sprite.matte = true;
  span.castFrames!.push({ frame: 5, castId: next.id });
  const rect = updateStudioCastContent(graph, base.id, { kind: 'shape', shape: 'rectangle' });
  const both = updateStudioCastContent(rect, next.id, { kind: 'shape', shape: 'ellipse' });
  const p = getStudioProject(both)!;
  expect(p.sprites.map((s) => s.matte)).toEqual([true, false, true]);
  expect(
    studioCastSpriteUses(p)
      .get(next.id)
      ?.map((s) => s.id),
  ).toEqual([sprite.id, project.sprites[1].id]);
  expect(studioSpriteCastMemberChoices(p, sprite).map((m) => m.id)).toEqual([
    base.id,
    next.id,
    last.id,
    jpeg.id,
  ]);
  expect(
    getStudioProject(updateStudioSprite(both, sprite.id, { castId: next.id }))!.sprites[0].matte,
  ).toBe(true);
  expect(() => updateStudioSprite(both, sprite.id, { castId: text.id })).toThrow(/compatible/);
  expect(() => updateStudioCastContent(both, base.id, text.content)).toThrow(/sequence/);
  expect(() => updateStudioCastContent(both, next.id, text.content)).toThrow(/Cast image or shape/);
  const cleared = updateStudioCastContent(both, next.id, jpeg.content);
  expect(getStudioProject(cleared)!.sprites.map((s) => s.matte)).toEqual([
    undefined,
    undefined,
    true,
  ]);
  expect(() => updateStudioSprite(cleared, sprite.id, { matte: true })).toThrow(/Matte/);
  expect(() => deleteStudioCastMember(cleared, last.id)).toThrow();
});

it('retains per-frame size on timing edits and guards every saved dimension and body link', () => {
  const { project, span, sceneId, graph } = fixture();
  const key = { ...span.castFrames![1], widthScale: 3, heightScale: 0.25 };
  const write = (widthScale: unknown, heightScale: unknown) =>
    updateStudioSpan(graph, span.id, {
      ...span,
      castFrames: [{ ...key, widthScale, heightScale } as StudioCastFrame],
    });
  for (const ratio of [0, -2, NaN, Infinity, '3', null, Number.MAX_VALUE]) {
    expect(() => write(ratio, 1)).toThrow(StudioDocumentError);
    expect(() => write(1, ratio)).toThrow(StudioDocumentError);
  }
  const changed = write(3, 0.25);
  const target = getStudioProject(changed)!;
  expect(studioSpanCastFrameAt(target.spans[0], 0)).toBeUndefined();
  expect(studioSpanCastFrameAt(target.spans[0], 2)).toEqual(key);
  expect(projectStudioKeyframes(target, { sceneId, frame: 7 }).get(span.spriteId)).toMatchObject({
    widthScale: 3,
    heightScale: 0.25,
    castId: key.castId,
  });
  const scaled = scaleStudioSpanRanges(changed, sceneId, [
    { spanId: span.id, channelId: span.channelId, firstFrame: 0, endFrame: 10 },
  ]);
  expect(getStudioProject(scaled)!.spans[0].castFrames).toEqual([{ ...key, frame: 2 }]);
  expect(() => enableStudioSpritePhysics(changed, span.spriteId)).toThrow(/physics sprite/i);
  expect(() =>
    updateStudioSprite(changed, span.spriteId, {
      transform: { ...project.sprites[0].transform, heightPx: Number.MIN_VALUE },
    }),
  ).toThrow(/size/);
});

it('protects the body targeted by a script attached only to a secondary Cast shape', () => {
  const { graph, span, project } = fixture();
  const key = span.castFrames![1];
  const shapes = updateStudioCastContent(graph, key.castId, { kind: 'shape', shape: 'rectangle' });
  const linked = enableStudioSpritePhysics(shapes, project.sprites[0].id);
  const p = getStudioProject(linked)!;
  const definition = {
    id: id(),
    version: 4,
    name: 'Nudge',
    source: 'on castMessage\n  apply impulse 1 0 to body event.bodyId\nend',
  };
  linked.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  p.castBehaviors = [
    { id: id(), castId: key.castId, definitionId: definition.id, enabled: true, parameters: {} },
  ];
  expect(() => removeStudioPhysicsBody(linked, p.bodies![0].id)).toThrow(/Nudge/);
});

it('remaps cloned members, shares clipboard originals and excludes another scene’s artwork from Player', () => {
  const { graph, span, sceneId, project, items } = fixture();
  const clone = getStudioProject(remapStudioGraph(graph, new Map(), { clone: true }))!;
  expect(samples(clone)).toEqual(samples(project));
  expect(clone.cast.map((c) => c.id)).not.toEqual(project.cast.map((c) => c.id));
  const other = applyStudioSequence(graph, items, {
    indices: [0, 3],
    placement: { firstFrame: 7, durations: [5, 9], name: 'Private' },
  }).graph;
  const pasted = pasteStudioScoreSprites(other, copyStudioScoreSprites(graph, [span.id]), {
    channelId: getStudioProject(other)!.channels[1].id,
    sceneId: getStudioProject(other)!.scenes[1].id,
    frame: 0,
  });
  expect(getStudioProject(pasted.graph)!.spans.at(-1)?.castFrames).toEqual(span.castFrames);
  expect(pasted.spriteId).not.toBe(span.spriteId);
  const { content } = projectStudioPlayer(
    other,
    { sceneIds: [sceneId], controlIds: [], explainStepIds: [] },
    { seed: 2, durationSeconds: 5 },
  );
  const published = createStudioPlayerCapture(validateStudioPlayerContent(content), id()).project;
  expect(published.cast).toHaveLength(3);
  expect(published.assets).toHaveLength(3);
  expect(JSON.stringify(content)).not.toContain(project.assets[3].data);
  expect(samples(published)).toEqual(samples(project));
});

it('drops Matte for a secondary frame when Cast upsert switches to a JPEG original', () => {
  const { project } = fixture();
  project.sprites[0].matte = true;
  project.assets[3].mime = 'image/jpeg';
  const base = withStudioProject(blankGraph('Cast swap'), project);
  const next = upsertStudioCastMember(base, {
    ...project.cast[1],
    content: project.cast[3].content,
  });
  expect(getStudioProject(next)?.sprites[0]).not.toHaveProperty('matte');
  expect(project.sprites[0].matte).toBe(true);
});

it('rejects stale Cast selections and partial timing before changing a project', () => {
  const { source, items, placement } = fixture();
  source.cast[0].content = source.cast[3].content;
  const graph = withStudioProject(blankGraph('Stale'), source);
  expect(() => applyStudioSequence(graph, items, { indices: [0, 1, 2], placement })).toThrow(
    /changed/,
  );
  expect(() => applyStudioSequence(graph, items, { indices: [1, 2], placement })).toThrow(
    /at least one/,
  );
  expect(() => applyStudioSequence(graph, items, { indices: [1, 1, 2], placement })).toThrow(
    /once/,
  );
  expect(source.spans).toHaveLength(0);
});
