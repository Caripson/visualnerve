import { describe, expect, it } from 'vitest';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import { blankGraph } from '../src/model/types';
import { removeStudioSprite, withStudioProject } from '../src/studio/authoring';
import { deleteStudioCastMember } from '../src/studio/cast-authoring';
import {
  createStudioIdMap,
  emptyStudioProject,
  getStudioProject,
  studioBehaviorInstances,
  validateStudioGraph,
  type StudioCastBehaviorInstance,
  type StudioMovieBehaviorInstance,
  type StudioProjectV1,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { removeStudioExploreControl } from '../src/studio/explore-controls';
import { createStudioExploreExample } from '../src/studio/explore-examples';
import { removeStudioPhysicsBody } from '../src/studio/physics-authoring';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import {
  createStudioPlayerCapture,
  projectStudioPlayer,
  validateStudioPlayerContent,
} from '../src/studio/player/document';
import { removeStudioScene, reviewStudioSceneRemoval } from '../src/studio/score-authoring';
import { copyStudioScoreSprites, pasteStudioScoreSprites } from '../src/studio/score-clipboard';

const id = () => crypto.randomUUID();

function fixture() {
  const scenes = ['Intro', 'Round', 'Results', 'Draft', 'Private'].map((name) => ({
    id: id(),
    name,
    frameCount: 12,
  }));
  const member = {
    id: id(),
    name: 'Ball',
    content: { kind: 'shape' as const, shape: 'ellipse' as const },
  };
  const channels = [scenes[1], scenes[2], scenes[4]].map(({ id: sceneId, name }) => ({
    id: id(),
    sceneId,
    name,
  }));
  const sprites = channels.map(({ name }) => ({
    id: id(),
    castId: member.id,
    name,
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 40, rotationRad: 0 },
  }));
  const spans = channels.map(({ id: channelId }, index) => ({
    id: id(),
    channelId,
    spriteId: sprites[index].id,
    firstFrame: 0,
    endFrame: 12,
  }));
  const binding = (definitionId: string, recipient?: string): StudioMovieBehaviorInstance => ({
    id: id(),
    definitionId,
    enabled: true,
    parameters: recipient ? { recipient, obsolete: 'private parameter' } : {},
  });
  const movie = binding('movie', sprites[0].id);
  const scene = { ...binding('scene', sprites[1].id), sceneId: scenes[1].id };
  const project: StudioProjectV1 = {
    ...emptyStudioProject(),
    scenes,
    channels,
    sprites,
    spans,
    cast: [member],
    movieBehaviors: [movie, { ...binding('disabled', sprites[2].id), enabled: false }],
    sceneBehaviors: [scene, { ...binding('private', sprites[2].id), sceneId: scenes[3].id }],
    frameBehaviors: [{ ...binding('frame'), sceneId: scenes[0].id, frame: 0 }],
    behaviorInstances: [{ ...binding('receive'), spriteId: sprites[1].id }],
  };
  const senderSource = (event: string) => `parameter recipient as text
on ${event}
  send "ready" to sprite recipient
end`;
  const sources = {
    movie: senderSource('movieStarted'),
    disabled: senderSource('moviePrepared'),
    scene: senderSource('sceneEntered'),
    private: senderSource('sceneExited'),
    frame: 'on framePrepared\n  signal score "loaded"\nend',
    receive: `on spriteMessage
  if event.senderBindingId == "${scene.id}" then
    signal score "scene"
  end if
  if event.senderBindingId == "${movie.id}" then
    signal score "movie"
  end if
end`,
  };
  const library = setBehaviorLibrary(blankGraph('Script scopes'), {
    bindings: [],
    definitions: Object.entries(sources).map(([id, source]) => ({
      id,
      name: id,
      source,
      version: 4,
    })),
  });
  return { graph: withStudioProject(library, project), project, scene, movie, scenes, sprites };
}

describe('Cast member script documents', () => {
  function memberFixture() {
    const { graph, project, sprites, scenes } = fixture();
    const [member] = project.cast;
    const spare = { ...member, id: id(), name: 'Spare' };
    const binding = {
      id: id(),
      definitionId: 'cast',
      enabled: true,
      castId: member.id,
      parameters: { expected: member.id, recipient: sprites[1].id, obsolete: 'private' },
    };
    const source = `parameter recipient as text
parameter expected as text
on castMessage
  if event.castId == expected then
    send "ready" to sprite recipient
  end if
end`;
    const receiver = `on spriteMessage
  if event.senderBindingId == "${binding.id}" then
    signal score "received"
  end if
end`;
    const library = setBehaviorLibrary(graph, {
      bindings: [],
      definitions: [
        {
          id: 'cast',
          version: 4,
          name: 'Relay',
          source,
          draftSource: source.replace('== expected', `== "${member.id}"`),
        },
        { id: 'receive', version: 4, name: 'Receiver', source: receiver },
        { id: 'hidden', version: 4, name: 'Private', source: 'on castMessage\nend' },
      ],
    });
    const saved: StudioProjectV1 = {
      ...project,
      cast: [member, spare],
      movieBehaviors: [],
      sceneBehaviors: [],
      frameBehaviors: [],
      castBehaviors: [
        binding,
        { id: id(), definitionId: 'hidden', castId: spare.id, enabled: true, parameters: {} },
        { id: id(), definitionId: 'hidden', castId: member.id, enabled: false, parameters: {} },
      ],
    };
    return {
      graph: withStudioProject(library, saved),
      project: saved,
      member,
      spare,
      sprites,
      scenes,
      binding,
    };
  }

  it('remaps the shared member, its attachment, draft and sender comparisons once per project copy', () => {
    const { graph, project, member, binding } = memberFixture();
    const saved = JSON.parse(JSON.stringify(graph));
    expect(getStudioProject(saved)).toEqual(project);
    const idMap = createStudioIdMap();
    const copied = remapStudioGraph(saved, new Map(), { clone: true, idMap });
    const next = getStudioProject(copied)!;
    const newId = idMap.cast.get(member.id)!;
    expect(newId).not.toBe(member.id);
    expect(next.sprites.every(({ castId }) => castId === newId)).toBe(true);
    expect(next.castBehaviors![0]).toMatchObject({
      id: idMap.castBehaviors.get(binding.id),
      castId: newId,
      parameters: { expected: newId, recipient: next.sprites[1].id },
    });
    const [relay, receiver] = getBehaviorLibrary(copied).definitions;
    expect(relay.draftSource).toContain(newId);
    expect(receiver.source).toContain(next.castBehaviors![0].id);
    expect(receiver.source).not.toContain(binding.id);
    expect(getStudioProject(saved)).toEqual(project);
  });

  it('keeps the existing shared attachment on Score paste and detects a missing sender', () => {
    const { graph, project, binding, scenes } = memberFixture();
    const clipboard = copyStudioScoreSprites(graph, [project.spans[1].id]);
    expect(clipboard.dependencies).toContainEqual({ kind: 'sender attachment', id: binding.id });
    const channelId = id();
    const destination = {
      ...project,
      channels: [...project.channels, { id: channelId, sceneId: scenes[0].id, name: 'Copy' }],
    };
    const target = { sceneId: scenes[0].id, channelId, frame: 0 };
    const pasted = pasteStudioScoreSprites(
      withStudioProject(graph, destination),
      clipboard,
      target,
    );
    const result = getStudioProject(pasted.graph)!;
    expect(result.castBehaviors).toEqual(project.castBehaviors);
    expect(result.sprites.at(-1)?.castId).toBe(binding.castId);
    const detached = withStudioProject(graph, { ...destination, castBehaviors: [] });
    expect(() => pasteStudioScoreSprites(detached, clipboard, target)).toThrow(/sender attachment/);
  });

  it('guards global attachment IDs, member ownership, recipient removal and disabled references', () => {
    const { graph, project, binding, spare } = memberFixture();
    const replace = (change: Partial<StudioCastBehaviorInstance>) =>
      withStudioProject(graph, { ...project, castBehaviors: [{ ...binding, ...change }] });
    expect(() => replace({ id: project.behaviorInstances![0].id })).toThrow(/unique/);
    expect(() => replace({ castId: id() })).toThrow(/Cast member/);
    expect(() => replace({ definitionId: 'missing' })).toThrow(/definition/);
    expect(() => replace({ parameters: { ...binding.parameters, recipient: id() } })).toThrow(
      /recipient/,
    );
    expect(() => deleteStudioCastMember(graph, spare.id)).toThrow(/Detach/);
    const disabled = replace({
      enabled: false,
      parameters: { ...binding.parameters, expected: spare.id },
    });
    expect(() => deleteStudioCastMember(disabled, spare.id)).toThrow(
      /event comparison.*Cast member “Ball”/,
    );
    expect(() => removeStudioSprite(disabled, binding.parameters.recipient)).toThrow(
      /Relay.*sends messages/,
    );
  });

  it('protects body commands on matching member placements and forwarded messages', () => {
    const graph = createStudioPhysicsExample('impulse');
    const project = getStudioProject(graph)!;
    const [light, heavy] = project.sprites.filter(({ bodyId }) => bodyId !== undefined);
    const bind = { id: id(), definitionId: 'kick', enabled: false, parameters: {} };
    const setup = (event: string, attachments: Partial<StudioProjectV1>) => {
      const source = `on ${event}\n  apply impulse 1 0 to body event.bodyId\nend`;
      return withStudioProject(
        setBehaviorLibrary(graph, {
          definitions: [{ id: 'kick', name: 'Kick', version: 4, source }],
          bindings: [],
        }),
        { ...project, behaviorInstances: [], ...attachments },
      );
    };
    const shared = setup('castMessage', { castBehaviors: [{ ...bind, castId: light.castId }] });
    expect(() => removeStudioPhysicsBody(shared, light.bodyId!)).toThrow(/Kick/);
    expect(() => removeStudioPhysicsBody(shared, heavy.bodyId!)).not.toThrow();
    const forwarded = setup('movieMessage', { movieBehaviors: [bind] });
    expect(() => removeStudioPhysicsBody(forwarded, heavy.bodyId!)).toThrow(/Kick/);
  });

  it('publishes the shared source and explicit recipients without including every scene or unattached member', () => {
    const { graph, project, binding, member, scenes } = memberFixture();
    const { content, dependencies } = projectStudioPlayer(
      graph,
      { sceneIds: [scenes[1].id], explainStepIds: [], controlIds: [] },
      { seed: 1, durationSeconds: 5 },
    );
    expect(dependencies.sceneIds).toEqual([scenes[1].id, scenes[2].id]);
    expect(dependencies.behaviorDefinitionIds).toEqual(['cast', 'receive']);
    const reopened = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
    const capture = createStudioPlayerCapture(reopened, id());
    expect(capture.project.cast).toEqual([member]);
    expect(capture.project.castBehaviors).toEqual([
      {
        ...binding,
        parameters: { expected: member.id, recipient: project.sprites[1].id },
      },
    ]);
    expect(capture.behaviorSources?.map(({ id }) => id)).toEqual(['cast', 'receive']);
    expect(binding.parameters).toHaveProperty('obsolete');
    const published = getStudioProject(content.graph)!;
    const [attachment] = published.castBehaviors!;
    published.castBehaviors = [{ ...attachment, enabled: false }];
    expect(() => validateStudioPlayerContent(content)).toThrow(/must be enabled/);
    published.castBehaviors = [binding];
    expect(() => validateStudioPlayerContent(content)).toThrow(/unused parameters/);
    published.castBehaviors = [{ ...attachment, definitionId: 'receive' }];
    expect(() => validateStudioPlayerContent(content)).toThrow(/Cast member/);
  });
});

describe('movie and scene script documents', () => {
  it('round-trips the four collections and remaps scene, recipient and sender IDs together', () => {
    const { graph, project, scene, movie } = fixture();
    const saved = JSON.parse(JSON.stringify(graph));
    expect(getStudioProject(saved)).toEqual(project);
    expect(studioBehaviorInstances(project).map(({ definitionId }) => definitionId)).toEqual([
      'receive',
      'frame',
      'movie',
      'disabled',
      'scene',
      'private',
    ]);
    const idMap = createStudioIdMap();
    const copied = remapStudioGraph(saved, new Map(), { clone: true, idMap });
    const result = getStudioProject(copied)!;
    expect(result.sceneBehaviors![0]).toMatchObject({
      id: idMap.sceneBehaviors.get(scene.id),
      sceneId: idMap.scenes.get(scene.sceneId),
      parameters: { recipient: result.sprites[1].id },
    });
    expect(result.movieBehaviors![0]).toMatchObject({
      id: idMap.movieBehaviors.get(movie.id),
      parameters: { recipient: result.sprites[0].id },
    });
    const receiver = getBehaviorLibrary(copied).definitions.find((d) => d.id === 'receive')!;
    expect(receiver.source).toContain(result.sceneBehaviors![0].id);
    expect(receiver.source).toContain(result.movieBehaviors![0].id);
    expect(receiver.source).not.toContain(scene.id);
    expect(receiver.source).not.toContain(movie.id);
    const clipboard = copyStudioScoreSprites(saved, [project.spans[1].id]);
    expect(clipboard.dependencies).toEqual(
      expect.arrayContaining([
        { kind: 'sender attachment', id: movie.id },
        { kind: 'sender attachment', id: scene.id },
      ]),
    );
    expect(getStudioProject(saved)).toEqual(project);
  });

  it('protects body and control references in movie and scene scripts, even when disabled', () => {
    const physics = createStudioPhysicsExample('bounce');
    const world = getStudioProject(physics)!;
    const body = world.bodies![0];
    const movie = {
      id: id(),
      name: 'Movie cleanup',
      version: 4,
      source: `on movieStopped\n  remove body "${body.id}"\nend`,
    };
    const linked = withStudioProject(
      setBehaviorLibrary(physics, { definitions: [movie], bindings: [] }),
      {
        ...world,
        behaviorInstances: [],
        frameBehaviors: [],
        movieBehaviors: [{ id: id(), definitionId: movie.id, enabled: false, parameters: {} }],
      },
    );
    expect(() => removeStudioPhysicsBody(linked, body.id)).toThrow(/Movie cleanup/);

    const model = createStudioExploreExample('redundancy');
    const project = getStudioProject(model)!;
    const control = project.exploreControls![1];
    const sceneId = id();
    const scene = {
      id: id(),
      name: 'Close route',
      version: 4,
      source: `on scenePrepared\n  set control "${control.id}" to false\nend`,
    };
    const configured = withStudioProject(
      setBehaviorLibrary(model, { definitions: [scene], bindings: [] }),
      {
        ...project,
        scenes: [{ id: sceneId, name: 'Setup', frameCount: 1 }],
        sceneBehaviors: [
          { id: id(), definitionId: scene.id, sceneId, enabled: false, parameters: {} },
        ],
      },
    );
    expect(() => removeStudioExploreControl(configured, control.id)).toThrow(/Close route/);
  });

  it('validates global binding identity, owners, definitions and recipients', () => {
    const { graph, project, scene, movie } = fixture();
    const invalid = (changes: Partial<StudioProjectV1>, path: string) => {
      expect(() => withStudioProject(graph, { ...project, ...changes })).toThrow(
        expect.objectContaining({
          issues: [expect.objectContaining({ path: 'diagram.settings.studio.' + path })],
        }),
      );
    };
    invalid(
      { movieBehaviors: [{ ...movie, id: project.frameBehaviors![0].id }] },
      'movieBehaviors.0.id',
    );
    invalid({ sceneBehaviors: [{ ...scene, id: movie.id }] }, 'sceneBehaviors.0.id');
    invalid({ sceneBehaviors: [{ ...scene, sceneId: id() }] }, 'sceneBehaviors.0.sceneId');
    invalid(
      { sceneBehaviors: [{ ...scene, definitionId: 'missing' }] },
      'sceneBehaviors.0.definitionId',
    );
    invalid(
      { movieBehaviors: [{ ...movie, parameters: { recipient: id() } }] },
      'movieBehaviors.0.parameters.recipient',
    );
    invalid(
      { movieBehaviors: [{ ...movie, parameters: { recipient: ['x'] as never } }] },
      'movieBehaviors.0.parameters',
    );
  });

  it('removes only scene-owned bindings and protects references from surviving scripts', () => {
    const { graph, project, scene, scenes, sprites } = fixture();
    const removed = removeStudioScene(graph, scenes[3].id);
    const remaining = getStudioProject(removed)!;
    expect(remaining.sceneBehaviors).toEqual([scene]);
    expect(remaining.movieBehaviors).toEqual(project.movieBehaviors);
    expect(reviewStudioSceneRemoval(project, scenes[3].id)).not.toBe(
      reviewStudioSceneRemoval({ ...project, sceneBehaviors: [scene] }, scenes[3].id),
    );
    expect(() => removeStudioScene(graph, scene.sceneId)).toThrow(/event comparison/);
    expect(() => removeStudioSprite(graph, sprites[0].id)).toThrow(/movie.*sends messages/);
    expect(() => removeStudioSprite(graph, sprites[1].id)).toThrow(/scene.*sends messages/);
    expect(() => validateStudioGraph(removed)).not.toThrow();
  });

  it('publishes movie dependencies and only follows scene scripts in reachable scenes', () => {
    const { graph, project, scenes } = fixture();
    const { content, dependencies } = projectStudioPlayer(
      graph,
      { sceneIds: [scenes[0].id], explainStepIds: [], controlIds: [] },
      { seed: 1, durationSeconds: 5 },
    );
    expect(dependencies.sceneIds).toEqual(scenes.slice(0, 3).map(({ id }) => id));
    expect(dependencies.behaviorDefinitionIds.sort()).toEqual([
      'frame',
      'movie',
      'receive',
      'scene',
    ]);
    const opened = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
    const capture = createStudioPlayerCapture(opened, id());
    expect(capture.behaviorSources?.map(({ id }) => id).sort()).toEqual([
      'frame',
      'movie',
      'receive',
      'scene',
    ]);
    expect(capture.project.movieBehaviors).toHaveLength(1);
    expect(capture.project.sceneBehaviors).toHaveLength(1);
    for (const entry of studioBehaviorInstances(capture.project))
      expect(entry.parameters).not.toHaveProperty('obsolete');
    expect(project.movieBehaviors![0].parameters).toHaveProperty('obsolete');
    const published = getStudioProject(content.graph)!;
    content.graph.diagram.settings.studio = {
      ...published,
      movieBehaviors: [{ ...published.movieBehaviors![0], enabled: false }],
    };
    expect(() => validateStudioPlayerContent(content)).toThrow(/must be enabled/);
    content.graph.diagram.settings.studio = {
      ...published,
      sceneBehaviors: [project.sceneBehaviors![0]],
    };
    expect(() => validateStudioPlayerContent(content)).toThrow(/unused parameters/);
  });
});
