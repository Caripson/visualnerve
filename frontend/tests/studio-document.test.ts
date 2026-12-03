import { describe, expect, it } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { blankGraph, newNode, type Graph } from '../src/model/types';
import { backupGraphIdentity } from '../src/storage/backup-identity';
import {
  createStudioIdMap,
  emptyStudioProject,
  getStudioProject,
  remapStudioGraph,
  studioAssetLimits,
  validateStudioGraph,
  type StudioAssetV1,
  type StudioEnvelope,
  type StudioMarker,
  type StudioProjectV1,
  type StudioScoreCue,
} from '../src/studio/document';
import studioFile from './fixtures/studio/project.json?raw';

const id = () => crypto.randomUUID();
const path = 'diagram.settings.studio';

function withStudio(graph: Graph, studio: unknown): Graph {
  return {
    ...graph,
    diagram: {
      ...graph.diagram,
      settings: {
        ...graph.diagram.settings,
        studio: studio as Graph['diagram']['settings']['studio'],
      },
    },
  };
}

function fixture() {
  const graph = blankGraph('Studio charts');
  const modelNode = newNode(graph.diagram.id, { title: 'The one graph node' });
  graph.nodes.push(modelNode);
  const member = { id: id(), name: 'Shared chart card', content: { kind: 'chartNode' as const } };
  const transform = { xPx: 20, yPx: 30, widthPx: 120, heightPx: 80, rotationRad: 0 };
  const projectScene = { id: id(), name: 'Scene', frameCount: 60 };
  const project: StudioProjectV1 = {
    ...emptyStudioProject(),
    cast: [member],
    sprites: [
      { id: id(), castId: member.id, name: 'Left', nodeId: modelNode.id, opacity: 1, transform },
      {
        id: id(),
        castId: member.id,
        name: 'Right',
        nodeId: modelNode.id,
        opacity: 0.6,
        transform: { ...transform, xPx: 55, widthPx: 160, rotationRad: 0.5 },
      },
    ],
    scenes: [projectScene],
    channels: ['First', 'Second'].map((name) => ({ id: id(), name, sceneId: projectScene.id })),
  };
  // Both projections can be visible at once even when their rectangles also overlap.
  project.spans = project.sprites.map((sprite, index) => ({
    id: id(),
    channelId: project.channels[index].id,
    spriteId: sprite.id,
    firstFrame: 0,
    endFrame: 30,
  }));
  return { graph: withStudio(graph, project), project, modelNode };
}

function image(overrides: Partial<StudioAssetV1> = {}): StudioAssetV1 {
  // Metadata/encoding-shaped bytes only. Media decode and digest verification come from CAR-313.
  return {
    id: id(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data: 'AA==',
    byteLength: 1,
    widthPx: 8,
    heightPx: 10,
    sha256: '0'.repeat(64),
    ...overrides,
  };
}

function scoreFixture() {
  const { graph, project } = fixture();
  const normal = project.scenes[0];
  const busy = { id: id(), name: 'Rush hour', frameCount: 45 };
  const markers: StudioMarker[] = [
    { id: id(), sceneId: normal.id, frame: 0, name: 'Opening' },
    { id: id(), sceneId: busy.id, frame: 44, name: 'Opening' },
  ];
  const cues: StudioScoreCue[] = [
    {
      id: id(),
      sceneId: normal.id,
      frame: 17,
      action: { kind: 'wait', signal: 'Rusning', markerId: markers[1].id },
    },
    { id: id(), sceneId: normal.id, frame: 17, action: { kind: 'goto', markerId: markers[1].id } },
    { id: id(), sceneId: busy.id, frame: 44, action: { kind: 'loop', markerId: markers[0].id } },
    { id: id(), sceneId: normal.id, frame: 0, action: { kind: 'wait', signal: 'Fortsätt' } },
  ];
  return { graph, project: { ...project, scenes: [normal, busy], markers, cues } };
}

describe('Studio document', () => {
  it('keeps legacy diagrams ordinary and preserves authored identities across a native Graph roundtrip', () => {
    const legacy = blankGraph('Legacy graph');
    expect(() => validateStudioGraph(legacy)).not.toThrow();
    expect(getStudioProject(legacy)).toBeUndefined();
    expect(remapStudioGraph(legacy, new Map(), { clone: true })).toBe(legacy);
    expect(Object.hasOwn(legacy.diagram.settings, 'studio')).toBe(false);
    expect(emptyStudioProject().sprites).not.toBe(emptyStudioProject().sprites);

    const { graph, project } = fixture();
    const file: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
    const reopened: StudioEnvelope = JSON.parse(JSON.stringify(file));
    validateStudioGraph(reopened.graph);
    expect(getStudioProject(reopened.graph)).toEqual(project);
    expect(remapStudioGraph(reopened.graph, new Map())).toBe(reopened.graph);
    expect(reopened.graph.nodes).toHaveLength(1);
    expect(project.sprites.map(({ castId, nodeId }) => ({ castId, nodeId }))).toEqual([
      { castId: project.cast[0].id, nodeId: graph.nodes[0].id },
      { castId: project.cast[0].id, nodeId: graph.nodes[0].id },
    ]);
  });

  it('keeps independent transforms and Score ranges when two sprites share a Cast and asset', () => {
    const { graph, project } = fixture();
    const original = image();
    const replacement = image({ mime: 'image/webp', widthPx: 4, heightPx: 5 });
    const artwork = {
      ...project.cast[0],
      content: { kind: 'asset' as const, assetId: original.id },
    };
    const withImage = { ...project, assets: [original, replacement], cast: [artwork] };
    validateStudioGraph(withStudio(graph, withImage));
    const swapped = {
      ...withImage,
      cast: [{ ...artwork, content: { ...artwork.content, assetId: replacement.id } }],
    };
    validateStudioGraph(withStudio(graph, swapped));
    expect(swapped.sprites).toEqual(project.sprites);
    expect(swapped.spans).toEqual(project.spans);
    const [left, right] = swapped.sprites;
    const [leftSpan, rightSpan] = swapped.spans;
    const edited = {
      ...swapped,
      sprites: [{ ...left, transform: { ...left.transform, xPx: 100 } }, right],
      spans: [leftSpan, { ...rightSpan, endFrame: 40 }],
    };
    validateStudioGraph(withStudio(graph, edited));
    expect(edited.sprites[1]).toEqual(right);
    expect(edited.spans[0]).toEqual(leftSpan);
    expect(edited.sprites[0].id).toBe(left.id);
    expect(edited.spans[1].id).toBe(rightSpan.id);
    expect(edited.sprites[0].castId).toBe(edited.sprites[1].castId);
    expect(left.transform.xPx).toBe(20);
  });

  it('remaps cloned namespaces once, preserving shared targets and extending the map for history', () => {
    const { graph, project, modelNode } = fixture();
    const photograph = image();
    project.assets.push(photograph);
    project.cast[0].content = { kind: 'asset', assetId: photograph.id };
    const destination = {
      ...graph,
      nodes: [{ ...modelNode, id: id() }],
    };
    const nativeIds = new Map([[modelNode.id, destination.nodes[0].id]]);
    const idMap = createStudioIdMap();
    const cloned = remapStudioGraph(destination, nativeIds, { clone: true, idMap });
    const saved = getStudioProject(cloned)!;
    validateStudioGraph(cloned);
    expect(saved).not.toEqual(project);
    expect(saved.sprites.map(({ id }) => id)).toEqual(
      project.sprites.map(({ id }) => idMap.sprites.get(id)),
    );
    expect(saved.sprites.map(({ id }) => id)).not.toEqual(project.sprites.map(({ id }) => id));
    expect(saved.cast[0].id).not.toBe(project.cast[0].id);
    expect(saved.cast[0].content).toEqual({ kind: 'asset', assetId: saved.assets[0].id });
    expect(saved.assets[0]).toEqual({ ...photograph, id: idMap.assets.get(photograph.id) });
    expect(saved.sprites.map(({ nodeId }) => nodeId)).toEqual([
      destination.nodes[0].id,
      destination.nodes[0].id,
    ]);
    expect(saved.sprites.map(({ castId }) => castId)).toEqual([saved.cast[0].id, saved.cast[0].id]);
    expect(saved.sprites.map(({ transform }) => transform)).toEqual(
      project.sprites.map(({ transform }) => transform),
    );
    expect(saved.spans.map(({ spriteId, channelId }) => ({ spriteId, channelId }))).toEqual(
      saved.sprites.map(({ id }, index) => ({ spriteId: id, channelId: saved.channels[index].id })),
    );
    expect(saved.channels.map(({ sceneId }) => sceneId)).toEqual([
      saved.scenes[0].id,
      saved.scenes[0].id,
    ]);
    expect(project.sprites[0].nodeId).toBe(modelNode.id);

    const priorOnly = {
      id: id(),
      name: 'An old text',
      content: { kind: 'text' as const, text: 'Archived' },
    };
    const earlier = withStudio(destination, { ...project, cast: [...project.cast, priorOnly] });
    const remappedArchive = getStudioProject(
      remapStudioGraph(earlier, nativeIds, { clone: true, idMap }),
    )!;
    expect(remappedArchive.sprites).toEqual(saved.sprites);
    expect(remappedArchive.cast[0]).toEqual(saved.cast[0]);
    expect(remappedArchive.cast[1]).toEqual({ ...priorOnly, id: idMap.cast.get(priorOnly.id) });
    expect(remappedArchive.cast[1].id).not.toBe(priorOnly.id);
  });

  it('rejects a clone missing its Chart reference before publishing the maps', () => {
    const { graph } = fixture();
    const idMap = createStudioIdMap();
    expect(() =>
      remapStudioGraph({ ...graph, nodes: [] }, new Map(), { clone: true, idMap }),
    ).toThrow(
      expect.objectContaining({
        code: 'STUDIO_INVALID',
        issues: [expect.objectContaining({ path: `${path}.sprites.0.nodeId` })],
      }),
    );
    expect(idMap).toEqual(createStudioIdMap());
  });

  it('keeps independent saved Behavior values for same-Cast sprites and remaps them across copies and history', () => {
    const { graph }: StudioEnvelope = JSON.parse(studioFile);
    const project = getStudioProject(graph)!;
    const [front, detail] = project.behaviorInstances!;
    const library = getBehaviorLibrary(graph);
    expect(library.bindings).toEqual([]);
    expect(front.spriteId).toBe(project.sprites[0].id);
    expect(detail.spriteId).toBe(project.sprites[1].id);
    expect(front.definitionId).toBe(library.definitions[0].id);
    expect(detail.definitionId).toBe(front.definitionId);
    expect(front.parameters).not.toEqual(detail.parameters);
    expect(front.enabled).toBe(true);
    expect(detail.enabled).toBe(false);

    const destination = {
      ...graph,
      nodes: graph.nodes.map((node) => ({ ...node, id: id() })),
    };
    const nodeIds = new Map(
      graph.nodes.map((node, index) => [node.id, destination.nodes[index].id]),
    );
    const copy = remapStudioGraph(destination, nodeIds, { clone: true });
    const copied = getStudioProject(copy)!;
    expect(getBehaviorLibrary(copy)).toEqual(library);
    expect(copied.behaviorInstances).toEqual([
      {
        ...front,
        id: expect.any(String),
        spriteId: copied.sprites[0].id,
        parameters: { recipient: destination.nodes[1].id, label: front.parameters.label },
      },
      {
        ...detail,
        id: expect.any(String),
        spriteId: copied.sprites[1].id,
        parameters: { recipient: destination.nodes[0].id, label: detail.parameters.label },
      },
    ]);
    expect(copied.behaviorInstances!.map(({ id }) => id)).not.toEqual([front.id, detail.id]);

    const archiveOnly = {
      ...detail,
      id: id(),
      parameters: { ...detail.parameters, label: graph.nodes[0].id },
    };
    const history = withStudio(destination, {
      ...project,
      behaviorInstances: [front, detail, archiveOnly],
    });
    const identity = backupGraphIdentity(graph, copy);
    const remapHistory = () =>
      getStudioProject(
        remapStudioGraph(history, identity.nodes, { clone: true, idMap: identity.studio }),
      )!.behaviorInstances!;
    const first = remapHistory();
    expect(first.slice(0, 2)).toEqual(copied.behaviorInstances);
    expect(first[2]).toEqual({
      ...archiveOnly,
      id: identity.studio!.behaviorInstances.get(archiveOnly.id),
      spriteId: copied.sprites[1].id,
      parameters: { recipient: destination.nodes[0].id, label: graph.nodes[0].id },
    });
    expect(first[2].id).not.toBe(archiveOnly.id);
    expect(remapHistory()).toEqual(first);
    expect(getStudioProject(graph)?.behaviorInstances).toEqual([front, detail]);
  });

  it('rejects duplicate instance identities and invalid saved sprite, definition and parameter references', () => {
    const { graph }: StudioEnvelope = JSON.parse(studioFile);
    const project = getStudioProject(graph)!;
    const [front] = project.behaviorInstances!;
    const validate = (instance: unknown) =>
      validateStudioGraph(withStudio(graph, { ...project, behaviorInstances: [front, instance] }));
    expect(() => validate(front)).toThrow('Studio IDs must be unique');
    for (const [invalid, message] of [
      [{ spriteId: id() }, 'Choose a sprite in this project'],
      [{ definitionId: 'missing-definition' }, 'Choose a Behavior definition in this diagram'],
      [{ enabled: 'true' }, 'Expected a boolean'],
      [{ parameters: { label: { not: 'a primitive' } } }, 'Expected valid Behavior parameters'],
      [{ parameters: { recipient: id() } }, 'The node for "recipient" is unavailable'],
      [{ parameters: { label: 4 } }, 'Parameter "label" requires text'],
    ] as const)
      expect(() => validate({ ...front, id: id(), ...invalid })).toThrow(message);

    // Omitted values remain editable and an unknown source version remains saved as data.
    validate({ ...front, id: id(), enabled: false, parameters: {} });
    getBehaviorLibrary(graph).definitions[0].version = 999;
    expect(getStudioProject(graph)?.behaviorInstances).toEqual(project.behaviorInstances);
  });

  it('allows end-to-start adjacency and reuse across scenes, and rejects both forms of overlap', () => {
    const { graph, project } = fixture();
    const [left, right] = project.spans;
    const adjacent = { ...left, id: id(), firstFrame: 30, endFrame: 60 };
    const otherScene = { id: id(), name: 'Another scene', frameCount: 30 };
    const otherChannel = { id: id(), name: 'Another channel', sceneId: otherScene.id };
    const valid = {
      ...project,
      scenes: [...project.scenes, otherScene],
      channels: [...project.channels, otherChannel],
      spans: [adjacent, ...project.spans, { ...left, id: id(), channelId: otherChannel.id }],
    };
    validateStudioGraph(withStudio(graph, valid));
    expect(valid.spans[0]).toEqual(adjacent);
    const invalid = (spans: StudioProjectV1['spans']) => () =>
      validateStudioGraph(withStudio(graph, { ...project, spans }));
    expect(invalid([left, { ...right, channelId: left.channelId }])).toThrow('one Score channel');
    expect(invalid([left, { ...right, spriteId: left.spriteId }])).toThrow(
      'overlapping spans in one scene',
    );
    expect(invalid([{ ...left, endFrame: 61 }])).toThrow('must fit within its scene');
    expect(invalid([{ ...left, endFrame: 0 }])).toThrow('safe integer');
    expect(invalid([{ ...left, firstFrame: 0.5 }])).toThrow('safe integer');
  });

  it('preserves older documents and retains authored cue order and cross-scene targets through JSON', () => {
    const older = fixture();
    validateStudioGraph(older.graph);
    expect(getStudioProject(older.graph)).toEqual(older.project);
    expect(Object.hasOwn(older.project, 'markers')).toBe(false);
    expect(Object.hasOwn(older.project, 'cues')).toBe(false);

    const { graph, project } = scoreFixture();
    const reopened: Graph = JSON.parse(JSON.stringify(withStudio(graph, project)));
    validateStudioGraph(reopened);
    expect(getStudioProject(reopened)).toEqual(project);
    expect(
      getStudioProject(reopened)?.cues?.map(({ frame, action }) => [frame, action.kind]),
    ).toEqual([
      [17, 'wait'],
      [17, 'goto'],
      [44, 'loop'],
      [0, 'wait'],
    ]);
    expect(remapStudioGraph(reopened, new Map())).toBe(reopened);
  });

  it('checks saved marker uniqueness, cue actions, frame extent and target references', () => {
    const { graph, project } = scoreFixture();
    const [opening, arriving] = project.markers;
    const [waiting, jump] = project.cues;
    const invalid = (patch: Record<string, unknown>, field: string) => {
      expect(() => validateStudioGraph(withStudio(graph, { ...project, ...patch }))).toThrow(
        expect.objectContaining({
          code: 'STUDIO_INVALID',
          issues: [expect.objectContaining({ path: `${path}.${field}` })],
        }),
      );
    };
    invalid({ markers: [opening, opening] }, 'markers.1.id');
    invalid({ markers: [{ ...opening, id: 'alias' }, arriving] }, 'markers.0.id');
    invalid(
      { markers: [opening, { ...arriving, sceneId: opening.sceneId, name: ' Opening ' }] },
      'markers.1.name',
    );
    invalid({ markers: [{ ...opening, sceneId: id() }, arriving] }, 'markers.0.sceneId');
    invalid({ markers: [opening, { ...arriving, frame: 45 }] }, 'markers.1.frame');
    invalid({ cues: [waiting, waiting] }, 'cues.1.id');
    invalid({ cues: [{ ...waiting, frame: -1 }] }, 'cues.0.frame');
    invalid({ cues: [{ ...waiting, frame: 60 }] }, 'cues.0.frame');
    invalid({ cues: [{ ...waiting, frame: 1.5 }] }, 'cues.0.frame');
    invalid({ cues: [{ ...waiting, sceneId: id() }] }, 'cues.0.sceneId');
    invalid({ cues: [{ ...jump, action: { kind: 'loop' } }] }, 'cues.0.action');
    invalid(
      { cues: [{ ...jump, action: { kind: 'goto', markerId: id() } }] },
      'cues.0.action.markerId',
    );
    invalid(
      { cues: [{ ...jump, action: { kind: 'teleport', markerId: opening.id } }] },
      'cues.0.action.kind',
    );
    for (const signal of [' ', 'Line\nbreak', 'a'.repeat(81)])
      invalid({ cues: [{ ...waiting, action: { kind: 'wait', signal } }] }, 'cues.0.action.signal');
    invalid(
      { cues: [{ ...waiting, action: { kind: 'wait', signal: 'Ready', markerId: id() } }] },
      'cues.0.action.markerId',
    );

    const future = withStudio(graph, {
      ...project,
      cues: [{ ...jump, action: { ...jump.action, futureDuration: 4 } }],
    });
    validateStudioGraph(future);
    expect(getStudioProject(future)).toBeUndefined();
    expect(() => remapStudioGraph(future, new Map(), { clone: true })).toThrow(
      expect.objectContaining({ code: 'STUDIO_UNSUPPORTED_VERSION' }),
    );
  });

  it('reuses remapped marker and cue identities across a copy and its saved history', () => {
    const { graph, project } = scoreFixture();
    const source = withStudio(graph, project);
    const copy = remapStudioGraph(source, new Map(), { clone: true });
    const remapped = getStudioProject(copy)!;
    const identity = backupGraphIdentity(source, copy);
    const ids = identity.studio!;
    expect(remapped.markers).toEqual(
      project.markers.map((item) => ({
        ...item,
        id: ids.markers.get(item.id),
        sceneId: ids.scenes.get(item.sceneId),
      })),
    );
    expect(remapped.cues).toEqual(
      project.cues.map((item) => ({
        ...item,
        id: ids.cues.get(item.id),
        sceneId: ids.scenes.get(item.sceneId),
        action:
          item.action.markerId === undefined
            ? item.action
            : {
                ...item.action,
                markerId: ids.markers.get(item.action.markerId),
              },
      })),
    );
    expect(new Set([...project.markers, ...remapped.markers!].map(({ id }) => id)).size).toBe(4);
    expect(new Set([...project.cues, ...remapped.cues!].map(({ id }) => id)).size).toBe(8);

    const previousMarker = { ...project.markers[0], id: id(), name: 'Removed marker' };
    const previousCue: StudioScoreCue = {
      id: id(),
      sceneId: project.scenes[1].id,
      frame: 6,
      action: { kind: 'goto', markerId: previousMarker.id },
    };
    const archive = withStudio(graph, {
      ...project,
      markers: [...project.markers, previousMarker],
      cues: [...project.cues, previousCue],
    });
    const remapArchive = () =>
      getStudioProject(remapStudioGraph(archive, identity.nodes, { clone: true, idMap: ids }))!;
    const first = remapArchive();
    expect(first.markers!.slice(0, -1)).toEqual(remapped.markers);
    expect(first.cues!.slice(0, -1)).toEqual(remapped.cues);
    expect(first.cues!.at(-1)?.action.markerId).toBe(first.markers!.at(-1)?.id);
    expect(first.markers!.at(-1)?.id).not.toBe(previousMarker.id);
    expect(first.cues!.at(-1)?.id).not.toBe(previousCue.id);
    expect(remapArchive()).toEqual(first);
    expect(getStudioProject(source)).toEqual(project);
  });

  it('checks asset encoding, identity and declared size limits before media decoding', () => {
    const graph = blankGraph('Assets');
    const check = (assets: StudioAssetV1[]) =>
      validateStudioGraph(withStudio(graph, { ...emptyStudioProject(), assets }));
    const original = image();
    expect(() => check([original])).not.toThrow();
    expect(() => check([original, original])).toThrow('unique');
    expect(() => check([image({ byteLength: studioAssetLimits.assetBytes + 1 })])).toThrow(
      expect.objectContaining({ status: 413 }),
    );
    expect(() => check([image({ widthPx: 4096, heightPx: 4096 })])).toThrow(
      expect.objectContaining({ status: 413 }),
    );
    expect(() => check([image({ data: 'AB==' })])).toThrow('canonical base64');
    expect(() => check([image({ sha256: 'not-a-digest' })])).toThrow('SHA-256');
    const unit = studioAssetLimits.assetBytes;
    const large = image({ byteLength: unit, data: 'A'.repeat(4 * Math.ceil(unit / 3) - 1) + '=' });
    expect(() => check(Array.from({ length: 5 }, () => ({ ...large, id: id() })))).toThrow('8 MiB');
  });

  it('protects unsupported versions and unfamiliar semantic fields without overlooking malformed known fields', () => {
    const { graph, project } = fixture();
    const nextVersion = withStudio(graph, {
      schemaVersion: 12,
      future: { label: 'Keep', node: graph.nodes[0].id },
    });
    const newTransform = { ...project.sprites[0].transform, futureZ: 5 };
    const extraFields = withStudio(graph, {
      ...project,
      sprites: [{ ...project.sprites[0], transform: newTransform }, project.sprites[1]],
    });
    for (const opaque of [nextVersion, extraFields]) {
      validateStudioGraph(opaque);
      expect(getStudioProject(opaque)).toBeUndefined();
      expect(remapStudioGraph(opaque, new Map())).toBe(opaque);
      expect(() => remapStudioGraph(opaque, new Map(), { clone: true })).toThrow(
        expect.objectContaining({ status: 409, code: 'STUDIO_UNSUPPORTED_VERSION' }),
      );
      expect(() => remapStudioGraph(opaque, new Map([[graph.nodes[0].id, id()]]))).toThrow(
        expect.objectContaining({ code: 'STUDIO_UNSUPPORTED_VERSION' }),
      );
    }
    const malformed = withStudio(graph, {
      ...project,
      future: true,
      sprites: [{ ...project.sprites[0], opacity: 1.2 }, project.sprites[1]],
    });
    expect(() => validateStudioGraph(malformed)).toThrow('Opacity must be between');
    const cycle = { schemaVersion: 12, self: {} };
    cycle.self = cycle;
    for (const invalid of [
      null,
      [],
      undefined,
      { schemaVersion: 0 },
      { schemaVersion: 1.1 },
      { schemaVersion: 9, value: undefined },
      cycle,
    ]) {
      expect(() => validateStudioGraph(withStudio(graph, invalid))).toThrow(
        expect.objectContaining({ status: 422, code: 'STUDIO_INVALID' }),
      );
    }
  });

  it('requires local Chart references and keeps a future physics catalog inert', () => {
    const { graph, project } = fixture();
    expect(() => validateStudioGraph({ ...graph, nodes: [] })).toThrow('Chart node');
    const [first, second] = project.sprites;
    const bodyId = id();
    const sprites = [{ ...first, bodyId }, second];
    expect(() => validateStudioGraph(withStudio(graph, { ...project, sprites }))).toThrow(
      'requires a Studio physics catalog',
    );
    const future = withStudio(graph, { ...project, bodies: [{ id: bodyId }], sprites });
    validateStudioGraph(future);
    expect(getStudioProject(future)).toBeUndefined();
    expect(() => remapStudioGraph(future, new Map(), { clone: true })).toThrow(
      expect.objectContaining({ code: 'STUDIO_UNSUPPORTED_VERSION' }),
    );
  });

  it('allows decorative shapes and text independently of model nodes', () => {
    const graph = blankGraph('Decorations');
    const { project: example } = fixture();
    const cast: StudioProjectV1['cast'] = [
      { id: id(), name: 'Ball', content: { kind: 'shape', shape: 'ellipse' } },
      { id: id(), name: 'Caption', content: { kind: 'text', text: 'Ready to start' } },
    ];
    const sprites = example.sprites.map(({ nodeId: _, ...sprite }, index) => ({
      ...sprite,
      castId: cast[index].id,
    }));
    const decorated = withStudio(graph, { ...emptyStudioProject(), cast, sprites });
    validateStudioGraph(decorated);
    expect(getStudioProject(decorated)?.sprites).toEqual(sprites);
    const invalid = withStudio(graph, {
      ...emptyStudioProject(),
      cast,
      sprites: [{ ...sprites[0], transform: { ...sprites[0].transform, widthPx: 0 } }],
    });
    expect(() => validateStudioGraph(invalid)).toThrow('Sprite dimensions must be positive');
  });
});
