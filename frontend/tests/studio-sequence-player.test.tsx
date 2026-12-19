import { createHash } from 'node:crypto';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import { emptyStudioProject, getStudioProject, type StudioAssetV1 } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import {
  createStudioPlayerCapture,
  projectStudioPlayer,
  validateStudioPlayerContent,
} from '../src/studio/player/document';
import { studioStageFrameSVG } from '../src/studio/stage-frame-export';
import { stageFrameExportAt } from '../src/studio/stage-projection';
import {
  applyReviewedStageArrangement,
  stageSpriteArrangementTarget,
} from '../src/studio/stage-sprite-arrangement';
import { applyReviewedStageSpriteGeometry } from '../src/studio/stage-sprite-geometry';
import { StudioPlayerStageReview } from '../src/studio/StudioPlayerStageReview';

const id = () => crypto.randomUUID();
function fixture() {
  const graph = blankGraph('Image sequence');
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  project.stageFrame = { widthPx: 300, heightPx: 200, background: 'transparent' };
  project.assets = ['#ff9900', '#3399ff', '#000000'].map((color): StudioAssetV1 => {
    const bytes = encodeBitmapPng(createBitmap(1, 1, color));
    return {
      id: id(),
      formatVersion: 1,
      mime: 'image/png',
      encoding: 'base64',
      widthPx: 1,
      heightPx: 1,
      data: Buffer.from(bytes).toString('base64'),
      byteLength: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  });
  project.cast = project.assets.map((asset, index) => ({
    id: id(),
    name: ['Amber', 'Sky', 'Unpublished'][index],
    content: { kind: 'asset', assetId: asset.id, ...(index === 1 && { regPoint: { x: 0, y: 0 } }) },
  }));
  const [amber, sky, hidden] = project.cast;
  const flag = id();
  project.cast.push({ id: flag, name: 'Flag', content: { kind: 'shape', shape: 'rectangle' } });
  const sceneId = id(),
    spriteId = id();
  const transform = { xPx: 20, yPx: 20, widthPx: 40, heightPx: 20, rotationRad: 0 };
  project.scenes = [
    { id: sceneId, name: 'Intro', frameCount: 10 },
    { id: id(), name: 'Private', frameCount: 10 },
  ];
  project.channels = project.scenes.map(({ id: sceneId }) => ({
    id: id(),
    sceneId,
    name: 'Artwork',
  }));
  project.sprites = [{ id: spriteId, name: 'Signal', castId: amber.id, transform, opacity: 1 }];
  const span = {
    id: id(),
    spriteId,
    channelId: project.channels[0].id,
    firstFrame: 0,
    endFrame: 8,
    castFrames: [
      { frame: 2, castId: sky.id },
      { frame: 4, castId: amber.id },
      { frame: 6, castId: sky.id },
    ],
  };
  project.spans = [
    span,
    {
      ...span,
      id: id(),
      channelId: project.channels[1].id,
      castFrames: [{ frame: 2, castId: hidden.id }],
    },
  ];
  const script = {
    id: id(),
    version: 4,
    name: 'Reveal flag',
    source: `on castPointer
  place sprite 1 from member "Flag" at 0, 0 size 10, 10
end`,
  };
  const privateScript = {
    id: id(),
    version: 4,
    name: 'Hidden handler',
    source: 'on castPointer\n  pass\nend',
  };
  graph.diagram.settings.behaviors = { definitions: [script, privateScript], bindings: [] };
  project.castBehaviors = [script, privateScript].map(({ id: definitionId }, i) => ({
    id: id(),
    definitionId,
    castId: [sky, hidden][i].id,
    parameters: {},
    enabled: true,
  }));
  const publish = () =>
    projectStudioPlayer(
      graph,
      { sceneIds: [sceneId], controlIds: [], explainStepIds: [] },
      { durationSeconds: 2, seed: 1 },
    );
  return {
    graph,
    project,
    amber,
    sky,
    script,
    flag,
    spriteId,
    span,
    publish,
    position: { sceneId, frame: 2 },
  };
}

it('retains the secondary image, its script and its VNS placement in a reopened Player document', () => {
  const { project, amber, sky, flag, spriteId, script, publish } = fixture();
  const { content, dependencies } = publish();
  expect(dependencies).toMatchObject({
    sceneIds: [project.scenes[0].id],
    castIds: [amber.id, sky.id, flag],
    assetIds: project.assets.slice(0, 2).map((asset) => asset.id),
    behaviorDefinitionIds: [script.id],
  });
  const reopened = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
  const capture = createStudioPlayerCapture(reopened, id());
  expect(capture.project.spans).toEqual([project.spans[0]]);
  const run = new StudioWorkerRun(capture);
  run.play();
  expect(run.state().behaviors?.pointerTargets).toBeUndefined();
  while (!run.advance(200)) {}
  expect(run.state().behaviors?.pointerTargets).toEqual([spriteId]);
  run.input({
    kind: 'stage-pointer',
    spriteId,
    phase: 'down',
    button: 'primary',
    pointerType: 'mouse',
    x: 52,
    y: 37,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
  });
  while (!run.advance(201)) {}
  expect(run.state().behaviorFault).toBeUndefined();
  expect(run.state().behaviors?.runtimeSprites).toMatchObject([{ castId: flag, channel: 1 }]);
});

it('preserves mixed shape and image sizes and their own registration in Player and SVG', () => {
  const { project, amber, sky, position, publish } = fixture();
  amber.content = {
    kind: 'shape',
    shape: 'ellipse',
    style: { fill: '#ff9900', stroke: '#abcdef', strokeWidthPx: 2 },
  };
  project.sprites[0].matte = true;
  project.sprites[0].transform.rotationRad = Math.PI / 2;
  project.spans[0].castFrames = [
    { frame: 0, castId: amber.id, widthScale: 0.5, heightScale: 1.5 },
    { frame: 2, castId: sky.id, widthScale: 2, heightScale: 0.5 },
  ];
  project.tracks = [
    {
      id: id(),
      spanId: project.spans[0].id,
      property: 'scale',
      keyframes: [{ id: id(), frame: 0, value: 1.5 }],
    },
  ];
  const { content, dependencies } = publish();
  expect(dependencies.assetIds).toEqual([project.assets[1].id]);
  const opened = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
  const saved = (frame: number) =>
    studioStageFrameSVG(
      stageFrameExportAt(opened.graph, { kind: 'saved', position: { ...position, frame } }),
    );
  const ellipse = saved(1);
  expect(ellipse).toContain('translate(40 30) rotate(90) scale(1.5) translate(-10 -15)');
  expect(ellipse).toContain('<ellipse');
  expect(ellipse).toContain('fill="#ff9900"');
  expect(ellipse).not.toContain('data:image/');
  const image = saved(2);
  expect(image).toContain('translate(32.5 90) rotate(90) scale(1.5) translate(-40 -5)');
  expect(image).toContain(project.assets[1].data);
  expect(image).not.toContain('<ellipse');
});

it('reviews the exact Score intervals of each image without calling them script-only placements', async () => {
  const { publish } = fixture();
  const project = getStudioProject(publish().content.graph)!;
  render(<StudioPlayerStageReview project={project} nodes={[]} />);
  const expand = async (label: string) => fireEvent.click(await screen.findByText(label));
  await expand('Included Stage artwork (3)');
  await expand('Image · Amber');
  expect(await screen.findByText('Intro · Artwork · Frames 0–1, 4–5')).toBeVisible();
  await expand('Image · Sky');
  expect(await screen.findByText('Intro · Artwork · Frames 2–3, 6–7')).toBeVisible();
  expect(screen.queryByText(/No saved Stage placement/)).toBeNull();
  await expand('Rectangle · Flag');
  expect(await screen.findByText(/No saved Stage placement/)).toBeVisible();
});

it('exports and resizes the sampled image around its registration without changing the saved Cast binding', () => {
  const { graph, project, position, sky, amber, spriteId, span } = fixture();
  const frame = stageFrameExportAt(graph, { kind: 'saved', position });
  const svg = studioStageFrameSVG(frame);
  expect(svg).toContain(project.assets[1].data);
  expect(svg).not.toContain(project.assets[0].data);
  expect(svg).toContain('translate(60 40)');
  const source = frame.project.sprites[0];
  expect(source.castId).toBe(sky.id);
  const request = {
    spriteId,
    position,
    spanId: span.id,
    source,
    animationsEnabled: true,
    change: {
      kind: 'resize',
      edge: 'right',
      amount: 20,
      rotationRad: 0,
      scale: 1,
      keepSquare: false,
      registration: { point: { x: 0, y: 0 }, bitmap: true },
    },
  } as const;
  const saved = applyReviewedStageSpriteGeometry(graph, request).graph;
  expect(getStudioProject(saved)!.sprites[0]).toMatchObject({
    castId: amber.id,
    transform: { xPx: 10, yPx: 20, widthPx: 60, heightPx: 20 },
  });
  const updated = studioStageFrameSVG(stageFrameExportAt(saved, { kind: 'saved', position }));
  expect(updated).toContain('translate(70 40)');
  expect(() =>
    applyReviewedStageSpriteGeometry(graph, { ...request, position: { ...position, frame: 0 } }),
  ).toThrow('geometry');
});

it.each([true, false])(
  'aligns the visible centers using the stopped projection, preview %s',
  (previewing) => {
    const { graph, project, position, flag, amber } = fixture();
    project.sprites.push({
      id: id(),
      castId: flag,
      name: 'Peer',
      opacity: 1,
      transform: { xPx: 110, yPx: 60, widthPx: 40, heightPx: 20, rotationRad: 0 },
    });
    const pose = projectStudioKeyframes(project, position, false);
    const targets = project.sprites.map(
      (sprite) =>
        stageSpriteArrangementTarget(project, sprite.id, pose, previewing ? pose : undefined)!,
    );
    expect(targets[0].transform.yPx).toBe(previewing ? 30 : 20);
    const moved = applyReviewedStageArrangement(graph, {
      position,
      targets,
      previewing,
      animationsEnabled: false,
      operation: 'align-middle',
    });
    const result = getStudioProject(moved)!;
    expect(result.sprites[0].castId).toBe(amber.id);
    expect(result.sprites.map((sprite) => sprite.transform.yPx)).toEqual(
      previewing ? [35, 45] : [40, 40],
    );
    expect(result.spans).toEqual(project.spans);
  },
);

it('aligns a scaled exposure using the current registration, without baking the size into the sprite', () => {
  const { project, graph, position, flag } = fixture();
  const key = project.spans[0].castFrames![0];
  key.widthScale = 0.5;
  key.heightScale = 2;
  project.sprites.push({
    id: id(),
    castId: flag,
    name: 'Peer',
    opacity: 1,
    transform: { xPx: 110, yPx: 60, widthPx: 40, heightPx: 20, rotationRad: 0 },
  });
  const pose = projectStudioKeyframes(project, position, true);
  const targets = project.sprites.map(
    (sprite) => stageSpriteArrangementTarget(project, sprite.id, pose, pose)!,
  );
  expect(targets[0].transform).toMatchObject({ widthPx: 20, heightPx: 40, xPx: 40, yPx: 30 });
  const moved = applyReviewedStageArrangement(graph, {
    position,
    targets,
    previewing: true,
    animationsEnabled: true,
    operation: 'align-middle',
  });
  const result = getStudioProject(moved)!;
  expect(result.sprites[0].transform).toMatchObject({
    xPx: 20,
    yPx: 25,
    widthPx: 40,
    heightPx: 20,
  });
  expect(result.sprites[1].transform.yPx).toBe(45);
  expect(result.spans).toEqual(project.spans);
});
