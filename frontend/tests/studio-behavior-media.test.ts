import { expect, it } from 'vitest';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import { blankGraph } from '../src/model/types';
import { removeStudioSprite, withStudioProject } from '../src/studio/authoring';
import { setStudioBehaviorBinding } from '../src/studio/behavior-authoring';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
} from '../src/studio/behavior-diagnostics';
import { resolveStudioSound } from '../src/studio/behavior-media';
import { compileStudioBehaviorBindings } from '../src/studio/behavior-runtime';
import {
  deleteStudioCastMember,
  renameStudioCastMember,
  updateStudioCastContent,
} from '../src/studio/cast-authoring';
import {
  createStudioCastCollection,
  importStudioCastCollection,
  previewStudioCastCollectionImport,
} from '../src/studio/cast-collections';
import { emptyStudioProject, getStudioProject, validateStudioGraph } from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import type { StudioMediaAssetV1 } from '../src/studio/media-definition';
import {
  createStudioPlayerCapture,
  projectStudioPlayer,
  validateStudioPlayerContent,
} from '../src/studio/player/document';

const id = () => crypto.randomUUID();
const script = `parameter screen as text
on startMovie
  set movieRate of sprite screen to 1
  set movieTime of sprite screen to 180
  play sound 1 member "Theme"
  if true then
    queue sound 1 member "Outro"
  end if
end`;

function fixture(source = script) {
  const definition = { id: 'cinema', name: 'Cinema', source, version: 4 };
  const graph = setBehaviorLibrary(blankGraph('Cinema'), {
    definitions: [definition],
    bindings: [],
  });
  const project = emptyStudioProject();
  const [intro, feature, hidden] = ['Intro', 'Film', 'Private'].map((name) => ({
    id: id(),
    name,
    frameCount: 150,
  }));
  project.scenes.push(intro, feature, hidden);
  const channel = { id: id(), sceneId: feature.id, name: 'Picture' };
  project.channels.push(channel);
  const asset = (byte: number) =>
    ({
      id: id(),
      formatVersion: 1,
      encoding: 'base64',
      byteLength: 1,
      durationMs: 4000,
      data: btoa(String.fromCharCode(byte)),
      sha256: String(byte).repeat(64),
    }) as const;
  const media: StudioMediaAssetV1[] = [
    { ...asset(1), kind: 'video', mime: 'video/webm', widthPx: 640, heightPx: 480 },
    ...[2, 3, 4].map((n) => ({ ...asset(n), kind: 'audio' as const, mime: 'audio/wav' as const })),
  ];
  project.mediaAssets = media;
  const [movie, theme, outro, unused] = ['Movie', 'Theme', 'Outro', 'Private audio'].map(
    (name, i) => ({
      name,
      id: id(),
      content: { kind: 'media', assetId: media[i].id } as const,
    }),
  );
  const badge = { id: id(), name: 'Title', content: { kind: 'text', text: 'Cinema' } as const };
  project.cast.push(movie, theme, outro, unused, badge);
  const [screen, title] = [movie, badge].map((member) => ({
    id: id(),
    name: member.name,
    castId: member.id,
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 160, heightPx: 120, rotationRad: 0 },
  }));
  project.sprites.push(screen, title);
  project.spans.push({
    id: id(),
    spriteId: screen.id,
    channelId: channel.id,
    firstFrame: 0,
    endFrame: 120,
  });
  const binding = {
    id: id(),
    definitionId: definition.id,
    enabled: true,
    parameters: { screen: screen.id },
  };
  return {
    graph,
    project,
    definition,
    binding,
    intro,
    feature,
    hidden,
    screen,
    title,
    movie,
    theme,
    outro,
    unused,
    badge,
  };
}

it('preflights the same video and exact unique audio targets in admissions and private trials', () => {
  const { project, definition, binding, title, badge, screen } = fixture();
  const compile = (parameters = binding.parameters) =>
    compileStudioBehaviorBindings({ ...project, movieBehaviors: [{ ...binding, parameters }] }, [
      definition,
    ]);
  const trial = (parameters = binding.parameters) =>
    evaluateStudioBehaviorTrial({
      project,
      source: definition,
      scope: 'movie',
      event: defaultStudioBehaviorTrialEvent('movieStarted'),
      parameters,
    });
  expect(compile()[0].needsPhysics).toBe(false);
  expect(trial()).toMatchObject({
    ok: true,
    effects: [
      { kind: 'setMovieRate', spriteId: screen.id },
      { kind: 'setMovieTime', spriteId: screen.id },
      { kind: 'playSound', member: 'Theme' },
      { kind: 'queueSound', member: 'Outro' },
    ],
  });
  expect(() => compile({ screen: title.id })).toThrow(/video sprite/i);
  expect(trial({ screen: title.id })).toMatchObject({
    ok: false,
    stage: 'parameters',
    path: 'parameters.screen',
  });
  expect(resolveStudioSound(project, 'theme')).toBeUndefined();
  expect(resolveStudioSound(project, 'Movie')).toBeUndefined();
  project.cast.push({ ...badge, id: id(), name: 'Outro' });
  expect(resolveStudioSound(project, 'Outro')).toBeUndefined();
  expect(() => compile()).toThrow(/Outro/);
  expect(trial()).toMatchObject({ ok: false, diagnostic: { code: 'binding', line: 7 } });
});

it('checks the actual pointer target only if a movie-level trial reaches its video command', () => {
  const { project, title, screen, definition } = fixture(`on moviePointer
  if event.phase == "up" then
    set movieRate of sprite event.spriteId to 0
  end if
end`);
  const trial = (phase: string, target: typeof title) =>
    evaluateStudioBehaviorTrial({
      project,
      source: definition,
      scope: 'movie',
      event: {
        ...defaultStudioBehaviorTrialEvent('moviePointer'),
        phase,
        spriteId: target.id,
        castId: target.castId,
      },
    });
  expect(trial('down', title)).toMatchObject({ ok: true, effects: [] });
  expect(trial('up', title)).toMatchObject({
    ok: false,
    stage: 'evaluate',
    diagnostic: { line: 3 },
  });
  expect(trial('up', screen)).toMatchObject({
    ok: true,
    effects: [{ spriteId: screen.id, rate: 0 }],
  });
});

function gifFixture(source: string) {
  const saved = fixture(source);
  const { project, title } = saved;
  const assetId = id();
  project.assets.push({
    id: assetId,
    formatVersion: 1,
    encoding: 'base64',
    mime: 'image/png',
    widthPx: 1,
    heightPx: 1,
    byteLength: 1,
    data: 'AA==',
    sha256: '5'.repeat(64),
  });
  project.cast.find(({ id }) => id === title.castId)!.content = {
    kind: 'animatedGif',
    frames: [{ assetId, delayMs: 100 }],
  };
  return saved;
}

it('packages name-only video and GIF references, remapping just the Cast operands on import', () => {
  const source = `on startMovie
  local label as text = "Title"
  if directToStage("Movie") then
    set directToStage of member "Title" to false
  end if
end`;
  const { graph, project, definition, binding, intro, movie, badge } = gifFixture(source);
  project.sprites = [];
  project.spans = [];
  project.movieBehaviors = [{ ...binding, parameters: {} }];
  const saved = withStudioProject(graph, project);
  const selection = { memberIds: [], behaviorIds: [definition.id] };
  const collection = createStudioCastCollection(saved, 'Planes', selection);
  expect(collection.members.map((m) => m.id)).toEqual([movie.id, badge.id]);
  expect(collection.assets).toHaveLength(1);
  expect(collection.mediaAssets).toHaveLength(1);
  const copy = importStudioCastCollection(saved, collection, selection);
  const imported = getBehaviorLibrary(copy.graph).definitions.find(
    (d) => d.id === copy.behaviorIds[0],
  );
  expect(imported?.source).toBe(
    source.replace('("Movie")', '("Movie (2)")').replace('member "Title"', 'member "Title (2)"'),
  );
  expect(() => renameStudioCastMember(saved, movie.id, 'Changed')).toThrow(/Movie/);
  expect(() => deleteStudioCastMember(saved, badge.id)).toThrow(/Title/);
  const { content, dependencies } = projectStudioPlayer(
    saved,
    { sceneIds: [intro.id], controlIds: [], explainStepIds: [] },
    { seed: 1, durationSeconds: 10 },
  );
  expect(dependencies.castIds.sort()).toEqual([movie.id, badge.id].sort());
  expect(validateStudioPlayerContent(content)).toBeDefined();
});

it('preflights exact video or animated GIF names, including unreached actions and readers', () => {
  for (const body of [
    'set directToStage of member "Theme" to true',
    'local plane as boolean = directToStage("Theme")',
  ]) {
    const { project, definition, binding, badge } = fixture(
      'on startMovie\n  if false then\n    ' + body + '\n  end if\nend',
    );
    project.movieBehaviors = [{ ...binding, parameters: {} }];
    expect(() => compileStudioBehaviorBindings(project, [definition])).toThrow(
      /video or animated GIF.*Theme/,
    );
    const valid = { ...definition, source: definition.source.replace('Theme', 'Movie') };
    expect(() => compileStudioBehaviorBindings(project, [valid])).not.toThrow();
    project.cast.push({ ...badge, id: id(), name: 'Movie' });
    expect(() => compileStudioBehaviorBindings(project, [valid])).toThrow(
      /video or animated GIF.*Movie/,
    );
  }
});

it('checks GIF targets and seek bounds only when a trial reaches a GIF command', () => {
  const { project, title, screen, definition } = gifFixture(`on moviePointer
  if event.phase == "up" then
    set gifFrame of sprite event.spriteId to 0
  end if
end`);
  const trial = (phase: string, target: typeof title) =>
    evaluateStudioBehaviorTrial({
      project,
      source: definition,
      scope: 'movie',
      event: {
        ...defaultStudioBehaviorTrialEvent('moviePointer'),
        phase,
        spriteId: target.id,
        castId: target.castId,
      },
    });
  expect(trial('down', screen)).toMatchObject({ ok: true, effects: [] });
  expect(trial('up', screen)).toMatchObject({
    ok: false,
    stage: 'evaluate',
    diagnostic: { line: 3, message: expect.stringContaining('animated GIF sprite') },
  });
  expect(trial('up', title)).toMatchObject({
    ok: true,
    effects: [{ kind: 'setGifFrame', spriteId: title.id, frame: 0 }],
  });
  definition.source = definition.source.replace('to 0', 'to 1');
  expect(trial('up', title)).toMatchObject({
    ok: false,
    stage: 'evaluate',
    diagnostic: { line: 3, message: expect.stringContaining('GIF frame') },
  });
});

it('requires GIF placements in fixed bindings and remaps their sprite and image references', () => {
  const { project, definition, binding, graph, title, screen } =
    gifFixture(`parameter screen as text
on startMovie
  pause gif sprite screen
end`);
  const trial = (target: typeof title) =>
    evaluateStudioBehaviorTrial({
      project,
      source: definition,
      scope: 'movie',
      event: defaultStudioBehaviorTrialEvent('movieStarted'),
      parameters: { screen: target.id },
    });
  expect(trial(screen)).toMatchObject({
    ok: false,
    stage: 'parameters',
    path: 'parameters.screen',
  });
  expect(trial(title)).toMatchObject({
    ok: true,
    effects: [{ kind: 'pauseGif', spriteId: title.id }],
  });
  project.movieBehaviors = [{ ...binding, parameters: { screen: title.id } }];
  const saved = withStudioProject(graph, project);
  expect(() => removeStudioSprite(saved, title.id)).toThrow(/Cinema/);
  const copy = getStudioProject(remapStudioGraph(saved, new Map(), { clone: true }))!;
  const clone = copy.sprites.find(({ name }) => name === title.name)!;
  expect(clone.id).not.toBe(title.id);
  expect(copy.movieBehaviors![0].parameters.screen).toBe(clone.id);
  expect(copy.assets[0].id).not.toBe(project.assets[0].id);
  expect(copy.cast.find(({ id }) => id === clone.castId)?.content).toMatchObject({
    kind: 'animatedGif',
    frames: [{ assetId: copy.assets[0].id }],
  });
});

it.each(['set pan of sprite screen to 12.5', 'local view as number = panoramaNode(screen)'])(
  'validates, protects and remaps panorama targets for %s',
  (body) => {
    const { project, definition, binding, graph, title, screen } =
      gifFixture(`parameter screen as text
on startMovie
  ${body}
end`);
    const image = project.assets[0];
    image.widthPx = 512;
    image.heightPx = 256;
    project.cast.find((member) => member.id === title.castId)!.content = {
      kind: 'panorama',
      startNodeId: 1,
      widthPx: 640,
      heightPx: 360,
      nodes: [
        {
          id: 1,
          name: 'Island',
          assetId: image.id,
          pan: 0,
          tilt: 0,
          fieldOfView: 60,
          hotspots: [],
        },
      ],
    };
    const trial = (sprite: string) =>
      evaluateStudioBehaviorTrial({
        project,
        source: definition,
        scope: 'movie',
        event: defaultStudioBehaviorTrialEvent('movieStarted'),
        parameters: { screen: sprite },
      });
    expect(trial(screen.id)).toMatchObject({
      ok: false,
      stage: 'parameters',
      path: 'parameters.screen',
    });
    expect(trial(title.id)).toMatchObject({ ok: true });
    project.movieBehaviors = [{ ...binding, parameters: { screen: title.id } }];
    const saved = withStudioProject(graph, project);
    expect(() => removeStudioSprite(saved, title.id)).toThrow(/Cinema/);
    const copy = getStudioProject(remapStudioGraph(saved, new Map(), { clone: true }))!;
    const clone = copy.sprites.find(({ name }) => name === title.name)!;
    expect(clone.id).not.toBe(title.id);
    expect(copy.movieBehaviors![0].parameters.screen).toBe(clone.id);
    expect(copy.cast.find(({ id }) => id === clone.castId)?.content).toMatchObject({
      kind: 'panorama',
      nodes: [{ assetId: copy.assets[0].id }],
    });
  },
);

it('checks event.spriteId against the owning sprite or Cast member', () => {
  const { graph, project, screen, title, definition, binding, movie, badge } = fixture(
    'on spriteActivated\n  set movieRate of sprite event.spriteId to 0\nend',
  );
  const saved = withStudioProject(graph, project);
  const attached = { ...binding, parameters: {} };
  expect(() => setStudioBehaviorBinding(saved, { spriteId: title.id }, attached)).toThrow(
    /video sprite/,
  );
  expect(() => setStudioBehaviorBinding(saved, { spriteId: screen.id }, attached)).not.toThrow();
  const castScript = {
    ...definition,
    source: 'on castPointer\n  set movieTime of sprite event.spriteId to 0\nend',
  };
  const cast = (castId: string) =>
    compileStudioBehaviorBindings(
      {
        ...project,
        castBehaviors: [{ ...attached, castId }],
      },
      [castScript],
    );
  expect(() => cast(badge.id)).toThrow(/video sprite/);
  expect(cast(movie.id)).toHaveLength(1);
});

it('protects linked media through edits and imports and remaps video IDs when copying', () => {
  const { graph, project, binding, theme, screen, badge } = fixture();
  project.movieBehaviors = [binding];
  const saved = withStudioProject(graph, project);
  expect(() => renameStudioCastMember(saved, theme.id, 'New theme')).toThrow(/Theme/);
  expect(() => deleteStudioCastMember(saved, theme.id)).toThrow(/Theme/);
  expect(() => updateStudioCastContent(saved, theme.id, badge.content)).toThrow(/Theme/);
  expect(() => renameStudioCastMember(saved, badge.id, theme.name)).toThrow(/Theme/);
  expect(() => removeStudioSprite(saved, screen.id)).toThrow(/Cinema/);
  const invalid = structuredClone(saved);
  getStudioProject(invalid)!.cast.find(({ id }) => id === theme.id)!.name = 'theme';
  expect(() => validateStudioGraph(invalid)).toThrow(/Theme/);
  const copy = remapStudioGraph(saved, new Map(), { clone: true });
  const cloned = getStudioProject(copy)!;
  expect(cloned.sprites[0].id).not.toBe(screen.id);
  expect(cloned.movieBehaviors![0].parameters.screen).toBe(cloned.sprites[0].id);
  expect(resolveStudioSound(cloned, 'Theme')?.id).not.toBe(theme.id);
  expect(getBehaviorLibrary(copy).definitions[0].source).toBe(script);
});

it('packages a timed video on another scene and audio reached only from selected scripts', () => {
  const { graph, project, intro, feature, hidden, binding, theme, outro, unused } = fixture();
  project.movieBehaviors = [binding];
  const excluded = {
    id: 'private-source',
    name: 'Private',
    version: 4,
    source: 'on frameEntered\n  play sound 2 member "Private audio"\nend',
  };
  project.frameBehaviors = [
    {
      ...binding,
      id: id(),
      parameters: {},
      definitionId: excluded.id,
      sceneId: hidden.id,
      frame: 0,
    },
  ];
  const source = setBehaviorLibrary(graph, {
    definitions: [...getBehaviorLibrary(graph).definitions, excluded],
    bindings: [],
  });
  const { content, dependencies } = projectStudioPlayer(
    withStudioProject(source, project),
    { sceneIds: [intro.id], controlIds: [], explainStepIds: [] },
    { seed: 1, durationSeconds: 10 },
  );
  expect(dependencies.sceneIds).toEqual([intro.id, feature.id]);
  expect(dependencies.castIds).toEqual(expect.arrayContaining([theme.id, outro.id]));
  expect(dependencies.castIds).not.toContain(unused.id);
  expect(dependencies.assetIds).toEqual(project.mediaAssets!.slice(0, 3).map(({ id }) => id));
  const capture = createStudioPlayerCapture(validateStudioPlayerContent(content), id());
  expect(capture.project.mediaAssets).toEqual(project.mediaAssets!.slice(0, 3));
  expect(capture.project.audioClips ?? []).toEqual([]);
});

it('copies script-only audio into Cast collections and rewrites just the two sound names on a collision', () => {
  const source =
    'on startMovie\n  local label as text = "Theme"\n  play sound 1 member "Theme"\n  queue sound 1 member "Theme"\nend';
  const { graph, project, definition, theme } = fixture(source);
  const saved = withStudioProject(graph, project);
  const selection = { memberIds: [], behaviorIds: [definition.id] };
  const collection = createStudioCastCollection(saved, 'Music', selection);
  expect(collection.members).toEqual([theme]);
  expect(collection.mediaAssets).toHaveLength(1);
  const preview = previewStudioCastCollectionImport(saved, collection, selection);
  expect(preview.members).toMatchObject([{ name: 'Theme (2)' }]);
  const copy = importStudioCastCollection(saved, collection, selection);
  const imported = getBehaviorLibrary(copy.graph).definitions.find(
    ({ id }) => id === copy.behaviorIds[0],
  );
  expect(imported?.source).toBe(source.replaceAll('member "Theme"', 'member "Theme (2)"'));
  expect(resolveStudioSound(getStudioProject(copy.graph)!, 'Theme (2)')?.id).toBe(
    copy.memberIds[0],
  );
});

it('validates reached range edits against the actual originals in isolated trials', () => {
  function trial(command: string) {
    const { project, definition, binding } = fixture(
      'parameter screen as text\non startMovie\n  ' + command + '\nend',
    );
    return evaluateStudioBehaviorTrial({
      project,
      source: definition,
      scope: 'movie',
      event: defaultStudioBehaviorTrialEvent('movieStarted'),
      parameters: binding.parameters,
    });
  }
  for (const command of [
    'play sound 1 member "Theme" from 4000 ms',
    'queue sound 1 member "Outro" to 4001 ms',
    'set startTime of sprite screen to 240',
    'set stopTime of sprite screen to 241',
  ])
    expect(trial(command)).toMatchObject({ ok: false, stage: 'evaluate', diagnostic: { line: 3 } });
  expect(
    trial('set startTime of sprite screen to 60\n  set stopTime of sprite screen to 60'),
  ).toMatchObject({ ok: false, stage: 'evaluate', diagnostic: { line: 4 } });
  expect(
    trial('if false then\n    play sound 1 member "Theme" from 4000 ms\n  end if'),
  ).toMatchObject({ ok: true, effects: [] });
});

it('remaps a video referenced only by its startTime and keeps ranged sound entries in the Player', () => {
  const { project, graph, binding, screen, theme, movie, outro, intro } =
    fixture(`parameter screen as text
on startMovie
  set startTime of sprite screen to 120
  play sound 1 member "Theme" from 1500 ms
  queue sound 1 member "Outro" to 125 ms
end`);
  project.movieBehaviors = [binding];
  const saved = withStudioProject(graph, project);
  expect(() => removeStudioSprite(saved, screen.id)).toThrow(/Cinema/);
  const copy = getStudioProject(remapStudioGraph(saved, new Map(), { clone: true }))!;
  expect(copy.movieBehaviors![0].parameters.screen).toBe(copy.sprites[0].id);
  expect(copy.sprites[0].id).not.toBe(screen.id);
  const { dependencies } = projectStudioPlayer(
    saved,
    { sceneIds: [intro.id], controlIds: [], explainStepIds: [] },
    { seed: 1, durationSeconds: 10 },
  );
  expect(dependencies.castIds).toEqual(expect.arrayContaining([movie.id, theme.id, outro.id]));
});

it('copies and renames both kinds of medium for cue list reads and excludes unrelated assets', () => {
  const source = `on startMovie
  local label as text = "Theme"
  local names as list of text = cuePointNames("Theme")
  local times as list of number = cuePointTimes("Movie")
  local total as number = cuePointCount("Movie")
end`;
  const { graph, project, definition, theme, movie, binding, intro } = fixture(source);
  project.movieBehaviors = [{ ...binding, parameters: {} }];
  const saved = withStudioProject(graph, project);
  const selection = { memberIds: [], behaviorIds: [definition.id] };
  const collection = createStudioCastCollection(saved, 'Cues', selection);
  expect(collection.members).toEqual([movie, theme]);
  const copy = importStudioCastCollection(saved, collection, selection);
  const imported = getBehaviorLibrary(copy.graph).definitions.find(
    (d) => d.id === copy.behaviorIds[0],
  );
  expect(imported?.source).toBe(
    source.replaceAll('("Movie")', '("Movie (2)")').replace('("Theme")', '("Theme (2)")'),
  );
  expect(() => renameStudioCastMember(saved, theme.id, 'Changed')).toThrow(/Theme/);
  const { content, dependencies } = projectStudioPlayer(
    saved,
    { sceneIds: [intro.id], controlIds: [], explainStepIds: [] },
    { seed: 1, durationSeconds: 10 },
  );
  expect(dependencies.assetIds).toEqual(project.mediaAssets!.slice(0, 2).map((m) => m.id));
  expect(validateStudioPlayerContent(content)).toBeDefined();
});

it('links video read targets to their placements when copying or packaging only the movie script', () => {
  const { graph, project, binding, intro, screen, feature } = fixture(`parameter screen as text
on startMovie
  local ordinal as number = mostRecentCuePoint(screen)
  local seen as number = isPastCuePoint(screen, 1)
end`);
  project.movieBehaviors = [binding];
  const saved = withStudioProject(graph, project);
  const copy = getStudioProject(remapStudioGraph(saved, new Map(), { clone: true }))!;
  expect(copy.movieBehaviors![0].parameters.screen).toBe(copy.sprites[0].id);
  expect(copy.movieBehaviors![0].parameters.screen).not.toBe(screen.id);
  const { dependencies } = projectStudioPlayer(
    saved,
    { sceneIds: [intro.id], controlIds: [], explainStepIds: [] },
    { seed: 1, durationSeconds: 10 },
  );
  expect(dependencies.sceneIds).toEqual([intro.id, feature.id]);
});

it('checks GIF trial addresses in order and never resolves an old event to a replacement sprite', () => {
  const { project, title } = gifFixture('');
  const placed = 'place sprite 7 from member "Title" at 0, 0 size 4, 4';
  const spriteId = id();
  const prior = { spriteId, castId: title.castId, channel: 7 };
  const trial = (body: string, captured = false) =>
    evaluateStudioBehaviorTrial({
      project,
      scope: 'movie',
      source: { version: 4, source: 'on moviePointer\n' + body + '\nend' },
      event: { ...defaultStudioBehaviorTrialEvent('moviePointer'), spriteId, castId: title.castId },
      ...(captured && { runtimeGifSamples: [prior] }),
    });
  const pause = 'pause gif sprite 7';
  expect(trial(pause)).toMatchObject({ ok: false, stage: 'evaluate', diagnostic: { line: 2 } });
  expect(trial(pause, true)).toMatchObject({
    ok: true,
    effects: [{ kind: 'pauseChannelGif', channel: 7 }],
  });
  expect(trial(placed + '\n' + pause)).toMatchObject({ ok: true });
  expect(trial(placed + '\nset gifFrame of sprite 7 to 1')).toMatchObject({
    ok: false,
    stage: 'evaluate',
    diagnostic: { line: 3 },
  });
  expect(trial('remove sprite 7\n' + pause, true)).toMatchObject({
    ok: false,
    stage: 'evaluate',
    diagnostic: { line: 3 },
  });
  expect(trial('remove sprite 7\n' + placed + '\n' + pause, true)).toMatchObject({ ok: true });
  expect(trial(placed + '\npause gif sprite event.spriteId', true)).toMatchObject({ ok: true });
  expect(
    trial('remove sprite 7\n' + placed + '\npause gif sprite event.spriteId', true),
  ).toMatchObject({ ok: false, stage: 'evaluate', diagnostic: { line: 4 } });
});
