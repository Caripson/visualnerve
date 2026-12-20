import { createHash } from 'node:crypto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { blankGraph } from '../src/model/types';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import {
  createStudioPlayerCapture,
  projectStudioPlayer,
  validateStudioPlayerContent,
} from '../src/studio/player/document';
import { studioStageFrameSVG } from '../src/studio/stage-frame-export';
import {
  captureStudioStageFrameExport,
  projectStudioStageEffects,
} from '../src/studio/stage-projection';
import { StudioPlayerBehaviorReview } from '../src/studio/StudioPlayerBehaviorReview';
import { StudioPlayerImageReview } from '../src/studio/StudioPlayerImageReview';
import { StudioPlayerPropertyBindingReview } from '../src/studio/StudioPlayerPropertyBindingReview';
import { StudioPlayerStageReview } from '../src/studio/StudioPlayerStageReview';

const id = () => crypto.randomUUID();
const script = (name: string, source: string) => ({ id: id(), name, source, version: 4 });
const attach = (definitionId: string) => ({
  id: id(),
  definitionId,
  enabled: true,
  parameters: {},
});
const place = (name: string) => `place sprite 1 from member "${name}" at 40, 50 size 60, 60`;

function fixture() {
  const graph = blankGraph('Runtime placements');
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  const opening = { id: id(), name: 'Opening', frameCount: 6 };
  const hidden = { ...opening, id: id(), name: 'Unpublished scene' };
  project.scenes.push(opening, hidden);
  const data =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  const bytes = Buffer.from(data, 'base64');
  const image = {
    id: id(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data,
    byteLength: bytes.length,
    widthPx: 1,
    heightPx: 1,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  } as const;
  project.assets.push(image);
  const badge = {
    id: id(),
    name: 'Badge',
    content: { kind: 'shape', shape: 'ellipse', style: { fill: '#112233' } },
  } as const;
  const icon = { id: id(), name: 'Icon', content: { kind: 'asset', assetId: image.id } } as const;
  const label = { id: id(), name: 'Label', content: { kind: 'text', text: 'Ready' } } as const;
  const spare = { ...label, id: id(), name: 'Private label' };
  project.cast.push(badge, icon, label, spare);
  const movie = {
    ...script(
      'Start',
      `on startMovie
  if true then
    repeat 1
      ${place(badge.name)}
    end repeat
  end if
end`,
    ),
    draftSource: `on startMovie\n  ${place(spare.name)}\nend`,
  };
  const leaf = script('Width', 'module\nfunction width() as number\n  return 60\nend function');
  const shared = script(
    'Size',
    `module
use "${leaf.id}" as Base
function size() as number
  return Base.width()
end function`,
  );
  const badgeScript = script(
    'Show icon',
    `use "${shared.id}" as Layout
on castMessage
  place sprite 2 from member "Icon" at 0, 0 size Layout.size(), 60
end`,
  );
  const iconScript = script('Show label', `on castMessage\n  ${place(label.name)}\nend`);
  const labelScript = script('Show badge', `on castMessage\n  ${place(badge.name)}\nend`);
  const privateScript = script('Private script', `on castMessage\n  ${place('Missing')}\nend`);
  const privateScene = script('Private scene', `on sceneEntered\n  ${place(spare.name)}\nend`);
  const kept = [movie, leaf, shared, badgeScript, iconScript, labelScript];
  graph.diagram.settings.behaviors = {
    definitions: [...kept, privateScript, privateScene],
    bindings: [],
  };
  project.movieBehaviors = [attach(movie.id)];
  project.sceneBehaviors = [{ ...attach(privateScene.id), sceneId: hidden.id }];
  project.castBehaviors = [
    { ...attach(badgeScript.id), castId: badge.id },
    { ...attach(iconScript.id), castId: icon.id },
    { ...attach(labelScript.id), castId: label.id },
    { ...attach(privateScript.id), castId: spare.id },
    { ...attach(privateScript.id), castId: label.id, enabled: false },
  ];
  const publish = () =>
    projectStudioPlayer(
      graph,
      { sceneIds: [opening.id], explainStepIds: [], controlIds: [] },
      { seed: 1, durationSeconds: 5 },
    );
  return { graph, project, opening, badge, icon, label, image, movie, kept, publish };
}

it('retains the reachable Cast cycle, image and imported scripts without authored placements', () => {
  const { project, badge, icon, label, image, kept, publish } = fixture();
  const { content, dependencies } = publish();
  expect(dependencies).toMatchObject({
    spriteIds: [],
    castIds: [badge.id, icon.id, label.id],
    assetIds: [image.id],
    behaviorDefinitionIds: kept.map(({ id }) => id),
  });
  const reopened = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
  const capture = createStudioPlayerCapture(reopened, id());
  expect(capture.project.cast).toEqual([badge, icon, label]);
  expect(capture.project.assets).toEqual([image]);
  expect(capture.project.castBehaviors).toEqual(project.castBehaviors!.slice(0, 3));
  expect(capture.behaviorSources?.map(({ id }) => id)).toEqual(dependencies.behaviorDefinitionIds);
  expect(JSON.stringify(content)).not.toMatch(/Private|Missing|Unpublished|draftSource/);
  const run = new StudioWorkerRun(capture);
  run.play();
  run.advance(0);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(run.state().behaviors?.runtimeSprites).toMatchObject([
    { castId: badge.id, channel: 1, x: 40, y: 50, width: 60, height: 60 },
  ]);
});

it.each(['sprite', 'span', 'frame', 'scene', 'cast'])(
  'follows a %s script to the original without taking its private Score placement',
  (scope) => {
    const { graph, project, opening, badge, publish } = fixture();
    project.movieBehaviors = [];
    const host = { ...badge, id: id(), name: 'Host' };
    project.cast.push(host);
    for (const [member, scene] of [
      [host, opening],
      [badge, project.scenes[1]],
    ] as const) {
      const channelId = id();
      const spriteId = id();
      project.sprites.push({
        id: spriteId,
        name: scene.name,
        castId: member.id,
        opacity: 1,
        transform: { xPx: 1, yPx: 1, widthPx: 30, heightPx: 30, rotationRad: 0 },
      });
      project.channels.push({ id: channelId, sceneId: scene.id, name: 'Track' });
      project.spans.push({ id: id(), channelId, spriteId, firstFrame: 0, endFrame: 5 });
    }
    const event =
      scope === 'cast' ? 'castMessage' : scope === 'span' ? 'spriteEntered' : `${scope}Entered`;
    const definition = script('Reveal', `on ${event}\n  ${place(badge.name)}\nend`);
    getBehaviorLibrary(graph).definitions.push(definition);
    const binding = attach(definition.id);
    const sceneId = opening.id;
    if (scope === 'frame') project.frameBehaviors = [{ ...binding, sceneId, frame: 2 }];
    else if (scope === 'scene') project.sceneBehaviors!.push({ ...binding, sceneId });
    else if (scope === 'cast') project.castBehaviors!.push({ ...binding, castId: host.id });
    else
      project.behaviorInstances = [
        {
          ...binding,
          spriteId: project.sprites[0].id,
          ...(scope === 'span' && { spanId: project.spans[0].id }),
        },
      ];
    const { dependencies } = publish();
    expect(dependencies.castIds).toContain(badge.id);
    expect(dependencies.sceneIds).toEqual([opening.id]);
    expect(dependencies.spriteIds).toEqual([project.sprites[0].id]);
  },
);

it('rejects a disconnected Cast cycle and a missing transitive member on package load', () => {
  const { movie, publish } = fixture();
  const { content } = publish();
  const root = getBehaviorLibrary(content.graph).definitions.find(({ id }) => id === movie.id)!;
  root.source = 'on startMovie\nend';
  expect(() => validateStudioPlayerContent(content)).toThrow(/unused Cast/);
  root.source = movie.source;
  getStudioProject(content.graph)!.cast[1].name = 'Renamed';
  expect(() => validateStudioPlayerContent(content)).toThrow(/Icon/);
});

it('requires an exact, unique and supported original in the full Cast before export', () => {
  const { project, badge, publish } = fixture();
  project.cast[0].name = 'badge';
  expect(publish).toThrow(/No Cast member.*Badge/);
  project.cast[0].name = 'Badge';
  project.cast.push({ ...badge, id: id() });
  expect(publish).toThrow(/unique name/);
  project.cast.pop();
  project.cast[0].content = { kind: 'button', text: 'No' };
  expect(publish).toThrow(/shape, image or text/);
});

it('shows script-only text, artwork, image bytes, Cast assignments and imported sources in review', async () => {
  const { image, publish } = fixture();
  const {
    content: { graph },
  } = publish();
  const project = getStudioProject(graph)!;
  render(
    <>
      <StudioPlayerStageReview project={project} nodes={[]} />
      <StudioPlayerImageReview project={project} />
      <StudioPlayerBehaviorReview graph={graph} project={project} />
    </>,
  );
  const expand = async (label: string) => fireEvent.click(await screen.findByText(label));
  await expand('Included Stage text (1)');
  await expand('Cast text · Label');
  expect(screen.getByText('Ready')).toBeVisible();
  await expand('Included Stage artwork (2)');
  await expand('Ellipse · Badge');
  expect(await screen.findByText(/Fill #112233/)).toBeVisible();
  await expand('Image · Icon');
  await waitFor(() => expect(screen.getAllByText(/No saved Stage placement/)).toHaveLength(3));
  await expand('Included image originals (1)');
  await expand('Icon · image/png · 1 × 1 px');
  expect(await screen.findByAltText('Included original · Icon')).toHaveAttribute(
    'src',
    `data:image/png;base64,${image.data}`,
  );
  await expand('Included Behavior sources');
  await expand('Show icon · Version 4');
  expect(await screen.findByText('Cast · Badge')).toBeVisible();
  expect(screen.getByText('Width · Version 4')).toBeVisible();
  expect(screen.queryByText(/Private/)).not.toBeInTheDocument();
});

it('reviews GIF timing for each sprite and shows a shared image once with every frame label', async () => {
  const { image } = fixture();
  const project = emptyStudioProject();
  project.assets.push(image);
  const castId = id();
  project.cast.push({
    id: castId,
    name: 'Pulse',
    content: {
      kind: 'animatedGif',
      frames: [
        { assetId: image.id, delayMs: 100 },
        { assetId: image.id, delayMs: 150 },
      ],
      loopCount: 1,
    },
  });
  const sprite = {
    id: id(),
    name: 'Original',
    castId,
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 40, rotationRad: 0 },
  };
  project.sprites.push(sprite, {
    ...sprite,
    id: id(),
    name: 'Other',
    gif: { mode: 'fixed', fixedRate: 6, startFrame: 1, loopCount: 0, paused: true },
  });
  render(
    <>
      <StudioPlayerStageReview project={project} nodes={[]} />
      <StudioPlayerImageReview project={project} />
    </>,
  );
  const expand = async (label: string) => fireEvent.click(await screen.findByText(label));
  await expand('Included Stage artwork (1)');
  await expand('Animated GIF · Pulse');
  expect(
    await screen.findByText('GIF delays · Start at image 1 of 2 · Play 2 times'),
  ).toBeVisible();
  expect(
    screen.getByText('6 fps · Start at image 2 of 2 · Loop forever · Starts paused'),
  ).toBeVisible();
  await expand('Included image originals (1)');
  await expand('Pulse · frame 1, Pulse · frame 2 · image/png · 1 × 1 px');
  expect(
    await screen.findByAltText('Included original · Pulse · frame 1, Pulse · frame 2'),
  ).toHaveAttribute('src', `data:image/png;base64,${image.data}`);
});

it('renders two bitmap copies in the packaged movie and changes only one source', () => {
  const { movie, publish, image, project, icon, badge } = fixture();
  const original = structuredClone(project.cast);
  movie.source = `on startMovie
  place sprite 1 from member "Icon" at 10, 10 size 12, 12
  place sprite 2 from member "Icon" at 44, 44 size 40, 40
  set angle of sprite 2 to 30
  start timer "Swap" after 1 ms
end
on timer
  place sprite 2 from member "Badge" at 50, 50 size 30, 30
end`;
  const content = validateStudioPlayerContent(JSON.parse(JSON.stringify(publish().content)));
  const capture = createStudioPlayerCapture(content, id());
  const run = new StudioWorkerRun(capture);
  const frame = () =>
    studioStageFrameSVG(
      captureStudioStageFrameExport(capture.project, {
        frame: { widthPx: 128, heightPx: 128, background: 'transparent' },
        chart: { diagramName: 'Copies', nodeTitles: new Map() },
        effects: projectStudioStageEffects(capture.project, { live: run.state(), preview: false }),
      }),
    );
  run.play();
  run.advance(0);
  const first = run.state().behaviors!.runtimeSprites![0];
  expect(first).toMatchObject({ castId: icon.id, angle: 0 });
  // Embed one bitmap and paint it twice, once for each placement.
  const svg = frame();
  expect(svg.split(image.data)).toHaveLength(2);
  expect(svg.match(/<use /g)).toHaveLength(2);
  run.advance(4);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(run.state().behaviors?.runtimeSprites).toMatchObject([
    first,
    { castId: badge.id, angle: 0, width: 30 },
  ]);
  expect(frame().split(image.data)).toHaveLength(2);
  expect(frame().match(/<use /g)).toHaveLength(1);
  expect(frame()).toContain('#112233');
  expect(project.cast).toEqual(original);
  run.reset();
  expect(frame()).not.toContain(image.data);
});

it('reviews position output and fallback in the same placement coordinates for a shifted bitmap', async () => {
  const { project, icon } = fixture();
  const spriteId = id();
  project.sprites.push({
    id: spriteId,
    name: 'Left hinge',
    castId: icon.id,
    opacity: 1,
    pivot: { x: 0, y: 0.5 },
    transform: { xPx: 100, yPx: 60, widthPx: 40, heightPx: 10, rotationRad: 0 },
  });
  project.propertyBindings = [
    {
      id: id(),
      spriteId,
      source: { kind: 'work', nodeId: 'work', metric: 'queueLength' },
      min: 0,
      max: 10,
      target: { kind: 'position', from: { xPx: 100, yPx: 60 }, to: { xPx: 250, yPx: 100 } },
    },
  ];
  render(<StudioPlayerPropertyBindingReview project={project} />);
  const summary = screen.getByText('Included property bindings (1)');
  const details = summary.closest('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle'));
  await waitFor(() =>
    expect(screen.getByText('Authored fallback').nextElementSibling).toHaveTextContent(
      'X 100 px, Y 60 px',
    ),
  );
});
