import { createHash } from 'node:crypto';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { backupGraphIdentity } from '../src/storage/backup-identity';
import { withStudioProject } from '../src/studio/authoring';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import { deleteStudioCastMember } from '../src/studio/cast-authoring';
import {
  createStudioCastCollection,
  importStudioCastCollection,
} from '../src/studio/cast-collections';
import {
  emptyStudioProject,
  getStudioProject,
  studioCastSpriteUses,
  type StudioProjectV1,
} from '../src/studio/document';
import { captureStudioFilmLoop, restoreStudioFilmLoop } from '../src/studio/film-loop';
import { remapStudioGraph } from '../src/studio/graph-remap';
import {
  projectStudioPlayer,
  validateStudioPlayerContent,
  createStudioPlayerCapture,
} from '../src/studio/player/document';
import { reviewStudioCastExchange } from '../src/studio/score-authoring';
import { copyStudioScoreSprites, pasteStudioScoreSprites } from '../src/studio/score-clipboard';
import { spaceToTimeStudioSpans } from '../src/studio/space-to-time';
import StudioCastExchange from '../src/studio/StudioCastExchange';
import { StudioCastPanel } from '../src/studio/StudioCastPanel';
import { StudioFilmLoopScore } from '../src/studio/StudioFilmLoopScore';
import { StudioPlayerStageReview } from '../src/studio/StudioPlayerStageReview';

const id = () => crypto.randomUUID();

function fixture(rgb = false) {
  const project = emptyStudioProject();
  const sceneId = id(),
    channelId = id(),
    spriteId = id();
  project.scenes.push({ id: sceneId, name: 'Intro', frameCount: 20 });
  project.channels.push({ id: channelId, sceneId, name: 'Stage' });
  for (const [name, color] of [
    ['Photo', '#005555'],
    ['Stencil', '#111111'],
    ['Spare', '#eeeeee'],
  ]) {
    const bytes = encodeBitmapPng(createBitmap(2, 2, color));
    const assetId = id();
    project.assets.push({
      id: assetId,
      formatVersion: 1,
      mime: 'image/png',
      encoding: 'base64',
      data: Buffer.from(bytes).toString('base64'),
      byteLength: bytes.length,
      widthPx: 2,
      heightPx: 2,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
    project.cast.push({ id: id(), name, content: { kind: 'asset', assetId } });
  }
  const [photo, mask, spare] = project.cast;
  project.sprites.push({
    id: spriteId,
    name: 'Portrait',
    castId: photo.id,
    opacity: 1,
    ink: { kind: 'mask', castId: mask.id, ...(rgb && { colorMode: 'rgb' as const }) },
    transform: { xPx: 12, yPx: 10, widthPx: 8, heightPx: 8, rotationRad: 0 },
  });
  project.spans.push({ id: id(), spriteId, channelId, firstFrame: 0, endFrame: 4 });
  const span = project.spans[0];
  const graph = withStudioProject(blankGraph('Gallery', 'freeform'), project);
  const capture = () =>
    captureStudioFilmLoop(graph, {
      name: 'Spotlight',
      sceneId,
      firstFrame: 0,
      endFrame: 4,
      spanIds: [span.id],
    });
  return { graph, project, sceneId, span, photo, mask, spare, capture };
}

function loop(project: StudioProjectV1) {
  const member = project.cast.find(({ content }) => content.kind === 'filmLoop')!;
  if (member.content.kind !== 'filmLoop') throw new Error('Film Loop missing');
  return { id: member.id, source: member.content.source };
}

it('counts and protects a mask-only Cast member across Score copy and paste', () => {
  const { graph, project, mask, sceneId, span } = fixture();
  expect(studioCastSpriteUses(project).get(mask.id)).toEqual(project.sprites);
  expect(() => deleteStudioCastMember(graph, mask.id)).toThrow(/mask.*Portrait/);
  const clipboard = copyStudioScoreSprites(graph, [span.id]);
  const target = { sceneId, channelId: span.channelId, frame: 6 };
  const copied = getStudioProject(pasteStudioScoreSprites(graph, clipboard, target).graph)!;
  expect(copied.sprites[1].ink).toEqual(project.sprites[0].ink);
  expect(studioCastSpriteUses(copied).get(mask.id)).toHaveLength(2);
  delete project.sprites[0].ink;
  const removed = deleteStudioCastMember(graph, mask.id);
  expect(() => pasteStudioScoreSprites(removed, clipboard, target)).toThrow(/Cast member.*removed/);
});

it('reveals the masked sprite in Score and identifies the dependent Film Loop in Cast', () => {
  const { capture, mask, span } = fixture();
  const project = getStudioProject(capture().graph)!;
  const reveal = vi.fn();
  render(
    <StudioCastPanel
      project={project}
      selectedCastId={mask.id}
      onRevealUsage={reveal}
      compact
      onSelect={vi.fn()}
      onImport={vi.fn()}
      onReplace={vi.fn()}
      onPlace={vi.fn()}
      onChartNodeChange={vi.fn()}
      onDelete={vi.fn()}
      busy={false}
    />,
  );
  expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
  fireEvent.click(screen.getByText('Used by 1 sprite'));
  fireEvent.click(screen.getByText(/Mask · Intro · Stage · frames 0 through 3/));
  expect(reveal).toHaveBeenCalledWith({ kind: 'span', spanId: span.id });
  fireEvent.click(screen.getByText('Used by 1 Film Loop'));
  expect(screen.getByText('Mask for Portrait')).toBeVisible();
});

it('rebinds the shared mask in cloned projects and Film Loops copied through Cast collections', () => {
  const { capture, mask, sceneId } = fixture(true);
  const { graph, castId } = capture();
  const copied = remapStudioGraph(graph, new Map(), { clone: true });
  const clone = getStudioProject(copied)!;
  const cloneMask = clone.cast.find((m) => m.name === mask.name)!;
  expect(cloneMask.id).not.toBe(mask.id);
  expect(clone.sprites[0].ink).toEqual({ kind: 'mask', castId: cloneMask.id, colorMode: 'rgb' });
  expect(loop(clone).source.sprites[0].ink).toEqual(clone.sprites[0].ink);
  const identity = backupGraphIdentity(graph, copied);
  const revision = remapStudioGraph(graph, identity.nodes, { idMap: identity.studio });
  expect(getStudioProject(revision)).toEqual(clone);
  const selection = { memberIds: [castId], behaviorIds: [] };
  const collection = createStudioCastCollection(graph, 'Portraits', selection);
  expect(collection.members.map((m) => m.name)).toEqual(['Photo', 'Stencil', 'Spotlight']);
  expect(collection.assets).toHaveLength(2);
  const destination = emptyStudioProject();
  destination.scenes = [{ id: sceneId, name: 'Other', frameCount: 12 }];
  const target = withStudioProject(blankGraph('Destination'), destination);
  const imported = importStudioCastCollection(target, collection, selection).graph;
  const project = getStudioProject(imported)!;
  const stencil = project.cast.find((m) => m.name === mask.name)!;
  expect(stencil.id).not.toBe(mask.id);
  expect(() => deleteStudioCastMember(imported, stencil.id)).toThrow(/Film Loop/);
  const restored = restoreStudioFilmLoop(imported, loop(project).id, sceneId, 0).graph;
  expect(getStudioProject(restored)?.sprites[0].ink).toEqual({
    kind: 'mask',
    castId: stencil.id,
    colorMode: 'rgb',
  });
});

it('keeps the mask separate from every exposure and reviews the original mask on exchange', () => {
  const { project, sceneId, span, mask, spare } = fixture();
  project.cast.push({ id: id(), name: 'Shape', content: { kind: 'shape', shape: 'ellipse' } });
  render(
    <StudioCastExchange
      project={project}
      sceneId={sceneId}
      span={span}
      initialFrame={1}
      close={vi.fn()}
      onEditSpans={vi.fn()}
    />,
  );
  expect(screen.getByRole('option', { name: mask.name })).toBeDisabled();
  expect(screen.getByRole('option', { name: spare.name })).toBeEnabled();
  expect(screen.getByRole('option', { name: 'Shape' })).toBeDisabled();
  const review = () => reviewStudioCastExchange(project, span, [{ frame: 1, castId: spare.id }]);
  const original = review();
  project.assets[1].sha256 = 'f'.repeat(64);
  expect(review()).not.toBe(original);
  const replaced = review();
  delete project.sprites[0].ink;
  expect(review()).not.toBe(replaced);
});

it('lets a Film Loop switch mask without editing the outer sprite', () => {
  const { capture, spare, mask, photo } = fixture(true);
  const project = getStudioProject(capture().graph)!;
  const { source } = loop(project);
  const onChange = vi.fn();
  render(
    <StudioFilmLoopScore
      project={project}
      source={source}
      frame={0}
      seek={vi.fn()}
      onChange={onChange}
      open={vi.fn()}
    />,
  );
  const select = screen.getByLabelText('Layer mask');
  expect(select).toHaveValue(mask.id);
  expect(select.textContent).not.toContain(photo.name);
  fireEvent.change(select, { target: { value: spare.id } });
  expect(onChange.mock.calls[0][0].sprites[0].ink).toEqual({
    kind: 'mask',
    castId: spare.id,
    colorMode: 'rgb',
  });
  expect(project.sprites[0].ink).toEqual({ kind: 'mask', castId: mask.id, colorMode: 'rgb' });
});

it('combines poses only if their Ink and mask agree', () => {
  const { project, graph, sceneId, spare } = fixture();
  const sprite = { ...project.sprites[0], id: id(), castId: spare.id };
  project.sprites.push(sprite);
  const channelId = id();
  project.channels.push({ id: channelId, sceneId, name: 'Pose' });
  project.spans.push({ ...project.spans[0], id: id(), channelId, spriteId: sprite.id });
  const combine = () =>
    spaceToTimeStudioSpans(graph, {
      sceneId,
      spanIds: project.spans.map((s) => s.id),
      separation: 0,
    });
  expect(getStudioProject(combine().graph)?.sprites[0].ink).toEqual(sprite.ink);
  sprite.ink = { kind: 'mask', castId: project.cast[1].id, colorMode: 'rgb' };
  expect(combine).toThrow(/Ink settings/);
  sprite.ink = { kind: 'mask', castId: project.sprites[0].castId };
  expect(combine).toThrow(/Ink settings/);
});

it('publishes the mask even when only a Film Loop uses its original', () => {
  const { capture, sceneId, photo, mask } = fixture();
  const { graph, castId } = capture();
  const project = getStudioProject(graph)!;
  project.sprites[0].castId = castId;
  delete project.sprites[0].ink;
  const { content, dependencies } = projectStudioPlayer(
    graph,
    { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
    { seed: 1, durationSeconds: 5 },
  );
  expect(dependencies.castIds).toEqual([photo.id, mask.id, castId]);
  const reopened = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
  const saved = createStudioPlayerCapture(reopened, id()).project;
  expect(loop(saved).source.sprites[0].ink).toEqual({ kind: 'mask', castId: mask.id });
});

it('includes the mask in a reviewed Player, without opening up its private Cast script', async () => {
  const { graph, project, sceneId, photo, mask } = fixture();
  const script = {
    id: id(),
    name: 'Private',
    source: 'on castMessage\n  log "Private"\nend',
    version: 4,
  };
  graph.diagram.settings.behaviors = { definitions: [script], bindings: [] };
  project.castBehaviors = [
    { id: id(), definitionId: script.id, enabled: true, parameters: {}, castId: mask.id },
  ];
  const { content, dependencies } = projectStudioPlayer(
    graph,
    { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
    { seed: 1, durationSeconds: 5 },
  );
  expect(dependencies.castIds).toEqual([photo.id, mask.id]);
  expect(dependencies.assetIds).toEqual(project.assets.slice(0, 2).map((a) => a.id));
  expect(JSON.stringify(content)).not.toMatch(/Private|Spare/);
  const reopened = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
  const saved = createStudioPlayerCapture(reopened, id()).project;
  render(<StudioPlayerStageReview project={saved} nodes={[]} />);
  fireEvent.click(await screen.findByText('Included Stage artwork (2)'));
  fireEvent.click(await screen.findByText('Image · Photo'));
  expect(await screen.findByText(/Ink · Mask · Stencil/)).toBeVisible();
  fireEvent.click(await screen.findByText('Image · Stencil'));
  expect(await screen.findByText(/Mask for Portrait/)).toBeVisible();
  expect(screen.queryByText(/Referenced by a script/)).not.toBeInTheDocument();
});
