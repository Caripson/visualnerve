import { describe, expect, it, vi } from 'vitest';
import { canRunBehavior } from '../src/behaviors/trust';
import { collaborationPermissions } from '../src/collaboration/access';
import { blankGraph, newNode, type Graph } from '../src/model/types';
import { validateGraph } from '../src/model/validation';
import { withStudioProject } from '../src/studio/authoring';
import { removeStudioBehaviorDefinition } from '../src/studio/behavior-authoring';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import {
  applyStudioBridgeCommands,
  assertStudioBridgeAccess,
  readStudioBridgeProjection,
} from '../src/studio/bridge-commands';
import {
  emptyStudioProject,
  getStudioProject,
  getStudioStageLayerOrder,
  validateStudioGraph,
} from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import {
  setStudioSpritePhysicsBody,
  updateStudioSpriteWithBody,
} from '../src/studio/physics-authoring';

const feature = vi.hoisted(() => ({ enabled: true }));
vi.mock(import('../src/studio/feature'), () => ({
  get studioEnabled() {
    return feature.enabled;
  },
}));

const id = () => crypto.randomUUID();

function fixture() {
  const graph = blankGraph('MCP Studio');
  graph.diagram.version = 9;
  const node = newNode(graph.diagram.id, { title: 'Checkout' });
  graph.nodes.push(node);
  const scene = { id: id(), name: 'Checkout', frameCount: 60 };
  const channel = { id: id(), sceneId: scene.id, name: 'Stage' };
  const member = { id: id(), name: 'Queue marker', content: { kind: 'shape', shape: 'ellipse' } };
  const ball = id();
  const second = id();
  const span = { id: id(), spriteId: ball, channelId: channel.id, firstFrame: 0, endFrame: 30 };
  const marker = { id: id(), sceneId: scene.id, frame: 24, name: 'Open' };
  const keyframe = { id: id(), frame: 5, value: 0.75 };
  const chartMember = { id: id(), name: 'Chart projection', content: { kind: 'chartNode' } };
  const chartSprite = id();
  const definition = {
    id: 'mcp-score-signal',
    name: 'Signal open',
    version: 4,
    source: 'parameter signalName as text\non frameEntered\n  signal score signalName\nend',
  };
  const binding = {
    id: id(),
    definitionId: definition.id,
    enabled: true,
    parameters: { signalName: 'open' },
  };
  const actions = [
    { type: 'scene.upsert', scene },
    { type: 'channel.upsert', channel },
    { type: 'cast.upsert', member },
    {
      type: 'sprite.place',
      spriteId: ball,
      castId: member.id,
      position: { xPx: 0, yPx: 10, widthPx: 50, heightPx: 50 },
    },
    {
      type: 'sprite.place',
      spriteId: second,
      castId: member.id,
      position: { xPx: 60, yPx: 70 },
      name: 'Second copy',
    },
    { type: 'cast.upsert', member: chartMember },
    {
      type: 'sprite.place',
      spriteId: chartSprite,
      castId: chartMember.id,
      nodeId: node.id,
      position: { xPx: 90, yPx: 40 },
    },
    { type: 'span.upsert', span },
    { type: 'marker.upsert', marker },
    {
      type: 'cue.upsert',
      cue: {
        id: id(),
        sceneId: scene.id,
        frame: 12,
        action: { kind: 'wait', signal: 'open', markerId: marker.id },
      },
    },
    { type: 'keyframe.upsert', spanId: span.id, property: 'opacity', keyframe },
    { type: 'behavior.definition.upsert', scope: 'frame', definition },
    { type: 'behavior.binding.upsert', target: { sceneId: scene.id, frame: 8 }, binding },
    { type: 'physics.enable', spriteId: ball },
    {
      type: 'physics.material.update',
      spriteId: ball,
      changes: { massKg: 4, restitution: 0.8, friction: 0.1, linearDamping: 0.3 },
    },
    { type: 'physics.gravity.update', gravityMps2: 12 },
  ];
  return {
    graph,
    actions,
    ball,
    member,
    second,
    chartSprite,
    node,
    keyframe,
    definition,
    binding,
    marker,
  };
}

it('uses saved Cast shape dimensions for untimed and timed bridge placement', () => {
  const { graph, actions, member } = fixture();
  const saved = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
  const before = getStudioProject(saved)!;
  const intrinsicSize = { widthPx: 76.5, heightPx: 64 };
  const sized = { ...member, content: { ...member.content, intrinsicSize } };
  const position = { xPx: 20, yPx: 30 };
  const untimed = id();
  const timed = id();
  const after = getStudioProject(
    applyStudioBridgeCommands(saved, {
      baseVersion: 9,
      actions: [
        { type: 'cast.upsert', member: sized },
        { type: 'sprite.place', spriteId: untimed, castId: member.id, position },
        {
          type: 'sprite.placeAtPlayhead',
          spriteId: timed,
          spanId: id(),
          castId: member.id,
          position: { ...position, widthPx: 44 },
          sceneId: before.scenes[0].id,
          frame: 4,
        },
      ],
    }).graph,
  )!;
  expect(after.cast[0]).toEqual(sized);
  expect(after.sprites.slice(0, before.sprites.length)).toEqual(before.sprites);
  expect(after.bodies).toEqual(before.bodies);
  expect(after.sprites.find(({ id }) => id === untimed)?.transform).toMatchObject(intrinsicSize);
  expect(after.sprites.find(({ id }) => id === timed)?.transform).toMatchObject({
    widthPx: 44,
    heightPx: intrinsicSize.heightPx,
  });
});

function vectorFixture() {
  const { graph } = fixture();
  const scene = { id: id(), name: 'Race', frameCount: 30 };
  const paths = [
    {
      closed: true,
      vertices: [
        { x: 8, y: 8, out: { x: 10, y: -8 } },
        { x: 68, y: 16, in: { x: -16, y: 6 } },
        { x: 8, y: 42 },
      ],
    },
    {
      closed: false,
      vertices: [
        { x: 8, y: 4 },
        { x: 8, y: 56 },
      ],
    },
  ];
  const fill = {
    kind: 'linear',
    start: '#0A79B3',
    end: '#ffffff',
    angle: 22.5,
    cycles: 2,
    spread: 90.5,
    offsetX: 5,
    offsetY: -10,
  };
  const content = {
    kind: 'vector',
    intrinsicSize: { widthPx: 80, heightPx: 60 },
    regPoint: { x: 0.1, y: 0.5 },
    paths,
    fill,
    stroke: '#1e3344',
    strokeWidthPx: 1.5,
  };
  const member = { id: id(), name: 'Pennant', content };
  const place = {
    type: 'sprite.placeAtPlayhead',
    sceneId: scene.id,
    spriteId: id(),
    spanId: id(),
    castId: member.id,
    frame: 0,
    position: { xPx: 0, yPx: 5 },
  };
  const save = (changes: object) => ({
    type: 'cast.upsert',
    member: { ...member, content: { ...content, ...changes } },
  });
  const send = (source: Graph, ...actions: unknown[]) =>
    applyStudioBridgeCommands(source, { baseVersion: 9, actions }).graph;
  const saved = send(graph, { type: 'scene.upsert', scene }, save({}), place);
  return { saved, member, content, place, save, send };
}

it('round-trips an editable vector through the bridge and keeps placements linked in a Film Loop', () => {
  const { saved, member, content, place, save, send } = vectorFixture();
  const { capabilities, project } = readStudioBridgeProjection(saved);
  expect(capabilities.studioVectorShapes).toBe(true);
  expect(project?.cast).toEqual([member]);
  expect(project?.sprites[0].transform).toMatchObject(content.intrinsicSize);
  const copy = {
    type: 'sprite.place',
    spriteId: id(),
    castId: member.id,
    position: { xPx: 130, yPx: 40, widthPx: 50 },
    pivot: { x: 1, y: 0 },
  };
  const work = send(saved, copy, {
    type: 'filmLoop.capture',
    name: 'Finish line',
    sceneId: place.sceneId,
    spanIds: [place.spanId],
    firstFrame: 0,
    endFrame: 10,
  });
  const before = getStudioProject(work)!;
  const loop = before.cast[1].content;
  if (loop.kind !== 'filmLoop') throw new Error('Expected a Film Loop');
  expect(loop.source.sprites[0].castId).toBe(member.id);
  expect(before.sprites[1]).toMatchObject({
    pivot: copy.pivot,
    transform: { ...copy.position, heightPx: 60 },
  });
  for (const fill of [
    { kind: 'none' },
    { kind: 'solid', color: '#AB0000' },
    { ...content.fill, kind: 'radial' },
  ]) {
    const changed = getStudioProject(send(work, save({ fill })))!;
    expect(changed.cast[0].content).toEqual({ ...content, fill });
    expect(changed.sprites).toEqual(before.sprites);
    expect(changed.cast[1].content).toEqual(loop);
  }
});

it('rejects invalid vector geometry, artwork and sprite overrides atomically', () => {
  const { saved, content, place, save, send } = vectorFixture();
  const before = structuredClone(saved);
  const { paths, fill } = content;
  const update = (changes: object) => ({
    type: 'sprite.update',
    spriteId: place.spriteId,
    changes,
  });
  const dense = { closed: false, vertices: Array(1024).fill({ x: 0, y: 0 }) };
  const span = getStudioProject(saved)!.spans[0];
  expect(() => send(saved, save({ paths: [dense, dense, paths[1]] }))).toThrow(
    expect.objectContaining({ status: 413, code: 'STUDIO_LIMIT' }),
  );
  for (const invalid of [
    save({ intrinsicSize: { widthPx: 0, heightPx: 10 } }),
    save({ regPoint: { x: 1, y: 10 } }),
    save({ paths: [] }),
    save({ paths: [{ ...paths[1], closed: true }] }),
    save({
      paths: [
        {
          closed: false,
          vertices: [
            { x: 0, y: 0 },
            { x: 1, y: 1, out: { x: 0, y: 0, xPx: 5 } },
          ],
        },
      ],
    }),
    save({
      paths: [
        {
          closed: false,
          vertices: [
            { x: 0, y: 0 },
            { x: 1, y: 1, in: { x: -32769, y: 0 } },
          ],
        },
      ],
    }),
    save({ fill: { ...fill, cycles: 2.5 } }),
    save({ fill: { ...fill, spread: 0 } }),
    save({ fill: { kind: 'none', color: '#000000' } }),
    save({ stroke: 'transparent' }),
    save({ strokeWidthPx: 65 }),
    update({ color: '#ff5500' }),
    update({ matte: true }),
    {
      type: 'span.upsert',
      span: { ...span, castFrames: [{ frame: 1, castId: place.castId }] },
    },
    {
      type: 'keyframe.upsert',
      spanId: span.id,
      property: 'color',
      keyframe: { id: id(), frame: 0, value: '#ff5500' },
    },
  ]) {
    expect(() => send(saved, update({ opacity: 0.2 }), invalid), JSON.stringify(invalid)).toThrow(
      expect.objectContaining({ status: 422 }),
    );
  }
  expect(saved).toEqual(before);
});

it('plans a timed Stage placement with fresh IDs and rejects invalid Score coordinates', () => {
  const { graph, actions, member } = fixture();
  const saved = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
  const before = getStudioProject(saved)!;
  const sceneId = before.scenes[0].id;
  const command = {
    type: 'sprite.placeAtPlayhead',
    spriteId: id(),
    spanId: id(),
    castId: member.id,
    position: { xPx: 20, yPx: 30 },
    sceneId,
    frame: 4,
    preferredChannelId: before.channels[0].id,
  };
  const apply = (changes: object) =>
    applyStudioBridgeCommands(saved, { baseVersion: 9, actions: [{ ...command, ...changes }] });
  const placed = apply({});
  expect(getStudioProject(apply({ moveable: true }).graph)?.spans.at(-1)?.moveable).toBe(true);
  const after = getStudioProject(placed.graph)!;
  const channelId = after.channels.at(-1)!.id;
  expect(channelId).not.toBe(command.preferredChannelId);
  expect(placed.results).toEqual([
    { type: command.type, id: command.spriteId, spanId: command.spanId, channelId },
  ]);
  expect(after.spans.at(-1)).toEqual({
    id: command.spanId,
    spriteId: command.spriteId,
    channelId,
    firstFrame: 4,
    endFrame: before.scenes[0].frameCount,
  });
  for (const [changes, status, code, field] of [
    [{ preferredChannelId: id() }, 422, 'STUDIO_INVALID_INPUT', 'preferredChannelId'],
    [{ stillDurationFrames: 0 }, 422, 'STUDIO_INVALID_INPUT', 'stillDurationFrames'],
    [{ moveable: 'yes' }, 422, 'STUDIO_INVALID_INPUT', 'moveable'],
    [{ spanId: before.spans[0].id }, 409, 'STUDIO_ID_CONFLICT', 'spanId'],
    [{ newChannelId: before.channels[0].id }, 409, 'STUDIO_ID_CONFLICT', 'newChannelId'],
  ] as const) {
    expect(() => apply(changes)).toThrow(
      expect.objectContaining({
        status,
        code,
        issues: [expect.objectContaining({ path: `actions.0.${field}` })],
      }),
    );
  }
  expect(getStudioProject(saved)).toEqual(before);
});

function imageAssets() {
  return ['#223355', '#335566', '#445577'].map((color, index) => {
    const bytes = encodeBitmapPng(createBitmap(1, 1, color));
    return {
      id: id(),
      formatVersion: 1 as const,
      encoding: 'base64' as const,
      mime: 'image/png' as const,
      byteLength: bytes.length,
      widthPx: 1,
      heightPx: 1,
      sha256: String(index).repeat(64),
      data: Buffer.from(bytes).toString('base64'),
    };
  });
}

function castFrameFixture() {
  const { graph } = fixture();
  const [first, second, third] = imageAssets();
  const assets = [first, second, { ...third, mime: 'image/jpeg' as const }];
  const cast = assets.map(({ id: assetId }, index) => ({
    id: id(),
    name: `Cel ${index}`,
    content: { kind: 'asset' as const, assetId },
  }));
  const [base, replacement, jpeg] = cast;
  const shape = {
    id: id(),
    name: 'Ball',
    content: { kind: 'shape' as const, shape: 'ellipse' as const },
  };
  const text = { id: id(), name: 'Title', content: { kind: 'text' as const, text: 'Intro' } };
  const scene = { id: id(), name: 'Motion', frameCount: 300 };
  const channel = { id: id(), sceneId: scene.id, name: 'Art' };
  const spriteId = id();
  const span = { id: id(), spriteId, channelId: channel.id, firstFrame: 10, endFrame: 20 };
  const send = (target: Graph, ...actions: unknown[]) =>
    applyStudioBridgeCommands(target, { baseVersion: 9, actions }).graph;
  const native = withStudioProject(graph, {
    ...emptyStudioProject(),
    assets,
    cast: [...cast, shape, text],
    scenes: [scene],
    channels: [channel],
  });
  const placed = send(native, {
    type: 'sprite.place',
    spriteId,
    castId: base.id,
    position: { xPx: 10, yPx: 10, widthPx: 50, heightPx: 40 },
  });
  const write = (changes: object) => ({ type: 'span.upsert', span: { ...span, ...changes } });
  const update = (changes: object) => ({ type: 'sprite.update', spriteId, changes });
  return { send, placed, span, write, update, base, replacement, jpeg, shape, text };
}

it('keeps Trails per sprite across Ink changes and timed or untimed placement', () => {
  const { send, placed, base, shape, update, write, span } = castFrameFixture();
  const original = getStudioProject(placed)!;
  const position = { xPx: 20, yPx: 40 };
  const ink = { kind: 'addPin' };
  const saved = send(
    placed,
    { type: 'sprite.place', spriteId: id(), castId: base.id, position, trails: true, ink },
    {
      type: 'sprite.placeAtPlayhead',
      spriteId: id(),
      castId: shape.id,
      sceneId: original.scenes[0].id,
      spanId: id(),
      frame: span.endFrame,
      position,
      trails: true,
      matte: true,
    },
    update({ trails: true }),
    update({ ink }),
    write({ moveable: true }),
  );
  const { project, capabilities } = readStudioBridgeProjection(saved);
  expect(capabilities.studioSpriteTrails).toBe(true);
  expect(project?.sprites).toMatchObject([
    { trails: true, ink },
    { trails: true, ink },
    { trails: true, matte: true },
  ]);
  const cleared = getStudioProject(send(saved, update({ trails: false })))!;
  expect(cleared.sprites[0]).toEqual({ ...original.sprites[0], ink });
  expect(cleared.sprites[0]).not.toHaveProperty('trails');
  expect(cleared.sprites.slice(1)).toEqual(project!.sprites.slice(1));
  expect(cleared.spans).toEqual(project!.spans);
  expect(cleared.cast).toEqual(original.cast);
});

it('requires Trails off when switching a sprite to video', () => {
  const { placed, update, send } = castFrameFixture();
  const project = getStudioProject(placed)!;
  const assetId = id();
  const castId = id();
  const source = withStudioProject(placed, {
    ...project,
    mediaAssets: [
      {
        id: assetId,
        formatVersion: 1,
        mime: 'video/webm',
        kind: 'video',
        widthPx: 80,
        heightPx: 40,
        durationMs: 200,
        encoding: 'base64',
        data: 'AA==',
        byteLength: 1,
        sha256: 'a'.repeat(64),
      },
    ],
    cast: [...project.cast, { id: castId, name: 'Clip', content: { kind: 'media', assetId } }],
  });
  const marked = send(source, update({ trails: true }));
  const rejected = expect.objectContaining({ status: 422 });
  expect(() => send(marked, update({ castId }))).toThrow(rejected);
  const switched = send(marked, update({ castId, trails: false }));
  expect(getStudioProject(switched)?.sprites[0]).toMatchObject({ castId });
  expect(() => send(switched, update({ trails: true }))).toThrow(rejected);
});

it('rejects invalid Trails flags without applying earlier actions', () => {
  const { send, placed, base, update, write } = castFrameFixture();
  const original = structuredClone(placed);
  const position = { xPx: 0, yPx: 0 };
  const rejected = expect.objectContaining({ status: 422 });
  for (const trails of [null, 1, 'false', {}]) {
    expect(() =>
      send(placed, { type: 'sprite.place', spriteId: id(), castId: base.id, position, trails }),
    ).toThrow(rejected);
    expect(() => send(placed, update({ opacity: 0.2 }), update({ trails }))).toThrow(
      expect.objectContaining({
        status: 422,
        issues: [expect.objectContaining({ path: 'actions.1.changes.trails' })],
      }),
    );
  }
  expect(() => send(placed, write({ trails: true }))).toThrow(rejected);
  expect(() => send(placed, update({ ink: { kind: 'blend', trails: true } }))).toThrow(rejected);
  expect(placed).toEqual(original);
});

it('places, replaces and clears sprite Ink without changing Cast artwork or opacity', () => {
  const { send, placed, base, replacement, update, shape } = castFrameFixture();
  const original = getStudioProject(placed)!;
  const sceneId = original.scenes[0].id;
  const ink = { kind: 'mask', castId: replacement.id };
  const maskId = id();
  const blendId = id();
  const position = { xPx: 15, yPx: 10, widthPx: 35, heightPx: 40 };
  const saved = send(
    placed,
    { type: 'sprite.place', spriteId: maskId, castId: base.id, position, ink },
    {
      type: 'sprite.placeAtPlayhead',
      spriteId: blendId,
      castId: shape.id,
      sceneId,
      spanId: id(),
      frame: 0,
      position,
      ink: { kind: 'blend' },
    },
    update({ matte: true }),
    update({ ink }),
    update({ opacity: 0.6 }),
  );
  const { project, capabilities } = readStudioBridgeProjection(saved);
  expect(capabilities.studioSpriteInk).toBe(true);
  expect(project?.sprites).toMatchObject([
    { ink, opacity: 0.6 },
    { id: maskId, ink },
    { id: blendId, ink: { kind: 'blend' } },
  ]);
  const sprite = (graph: Graph) => getStudioProject(graph)!.sprites[0];
  expect(sprite(saved).matte).not.toBe(true);
  const keyed = { kind: 'backgroundTransparent', color: '#223355' };
  const changed = send(saved, update({ ink: keyed }));
  expect(sprite(changed).ink).toEqual(keyed);
  const negative = send(changed, update({ ink: { kind: 'notCopy' } }));
  expect(sprite(negative).ink).toEqual({ kind: 'notCopy' });
  const reset = send(negative, update({ ink: null }));
  expect(sprite(reset)).toEqual({ ...sprite(placed), opacity: 0.6 });
  const matte = send(negative, update({ matte: true }));
  expect(sprite(matte)).toEqual({ ...sprite(reset), matte: true });
  expect(sprite(send(matte, update({ ink: null })))).toEqual(sprite(matte));
  expect(getStudioProject(matte)?.cast).toEqual(original.cast);
  expect(getStudioProject(matte)?.assets).toEqual(original.assets);
});

it('round-trips each backdrop Ink on PNG placements and timed sprites with a PNG sequence', () => {
  const { send, placed, base, span, write, replacement, update } = castFrameFixture();
  const sequence = write({ castFrames: [{ frame: 2, castId: replacement.id }] });
  const position = { xPx: 15, yPx: 10, widthPx: 35, heightPx: 40 };
  const sceneId = getStudioProject(placed)!.scenes[0].id;
  for (const kind of [
    'transparent',
    'reverse',
    'ghost',
    'notTransparent',
    'notReverse',
    'notGhost',
    'addPin',
    'add',
    'subtractPin',
    'subtract',
    'lightest',
    'darkest',
  ]) {
    const ink = { kind };
    const saved = send(
      placed,
      sequence,
      update({ matte: true }),
      update({ ink, opacity: 0.6 }),
      { type: 'sprite.place', spriteId: id(), castId: base.id, position, ink },
      {
        type: 'sprite.placeAtPlayhead',
        spriteId: id(),
        castId: base.id,
        position,
        ink,
        frame: 0,
        sceneId,
        spanId: id(),
      },
    );
    const { capabilities, project } = readStudioBridgeProjection(saved);
    expect(capabilities.studioSpriteBackdropInk).toBe(true);
    expect(project?.sprites).toMatchObject([
      { id: span.spriteId, ink, opacity: 0.6 },
      { ink },
      { ink },
    ]);
    expect(project?.sprites[0].matte).not.toBe(true);
    expect(project?.cast).toEqual(getStudioProject(placed)!.cast);
    expect(getStudioProject(send(saved, update({ ink: null })))!.sprites[0].ink).toBeUndefined();
  }
});

it('preserves explicit Ink colors and switches an RGB mask back to luminance on replacement', () => {
  const { send, placed, base, span, write, replacement, update } = castFrameFixture();
  const original = getStudioProject(placed)!;
  const darken = { kind: 'darken', foreground: '#102030', background: '#EaD5C2' };
  const lighten = { kind: 'lighten', foreground: '#000000', background: '#ffffff' };
  const mask = { kind: 'mask', castId: replacement.id };
  const rgb = { ...mask, colorMode: 'rgb' };
  const position = { xPx: 10, yPx: 5 };
  const saved = send(
    placed,
    update({ ink: rgb, opacity: 0.6 }),
    { type: 'sprite.place', spriteId: id(), castId: base.id, position, ink: darken },
    {
      type: 'sprite.placeAtPlayhead',
      spriteId: id(),
      castId: base.id,
      position,
      ink: lighten,
      sceneId: original.scenes[0].id,
      frame: span.endFrame,
      spanId: id(),
    },
  );
  const { capabilities, project } = readStudioBridgeProjection(saved);
  expect(capabilities.studioSpriteColorInk).toBe(true);
  expect(project?.sprites.map((s) => s.ink)).toEqual([rgb, darken, lighten]);
  const ordinary = send(saved, update({ ink: mask }));
  expect(getStudioProject(ordinary)?.sprites[0].ink).toEqual(mask);
  const sequence = send(
    ordinary,
    update({ ink: darken }),
    write({ castFrames: [{ frame: 2, castId: replacement.id }] }),
  );
  const changed = send(sequence, update({ ink: lighten }));
  const sprite = getStudioProject(changed)?.sprites.find((s) => s.id === span.spriteId);
  expect(sprite).toMatchObject({ opacity: 0.6, ink: lighten });
  expect(getStudioProject(changed)?.cast).toEqual(original.cast);
  expect(getStudioProject(changed)?.assets).toEqual(original.assets);
});

it('rejects invalid Ink objects, conflicting Matte and incompatible PNG references atomically', () => {
  const { send, placed, base, replacement, jpeg, shape, write, update } = castFrameFixture();
  const original = structuredClone(placed);
  const ink = { kind: 'mask', castId: replacement.id };
  const place = {
    type: 'sprite.place',
    spriteId: id(),
    castId: base.id,
    position: { xPx: 0, yPx: 0 },
  };
  const rejected = expect.objectContaining({ status: 422 });
  const darken = { kind: 'darken', foreground: '#010203', background: '#ffffff' };
  for (const changes of [
    { ink: { kind: 'other' } },
    { ink: { kind: 'darken' } },
    { ink: { kind: 'lighten', background: '#ffffff' } },
    { ink: { kind: 'darken', foreground: '#000000' } },
    { ink: { ...darken, foreground: '#fff' } },
    { ink: { ...darken, background: '#abcdef00' } },
    { ink: { ...darken, background: 'ffffff' } },
    { ink: { ...darken, colorMode: 'rgb' } },
    { ink: darken, matte: true },
    { ink: darken, castId: jpeg.id },
    { ink: { ...ink, colorMode: 'RGB' } },
    { ink: { ...ink, colorMode: 'luminance' } },
    { ink: { ...ink, colorMode: null } },
    { ink: { ...ink, colorMode: 'rgb', castId: base.id } },
    { ink: { kind: 'toString' } },
    { ink: { kind: 'notReverse', color: '#ffffff' } },
    { ink: { kind: 'addPin', castId: replacement.id } },
    { ink: { kind: 'ghost' }, matte: true },
    { ink: { kind: 'darkest' }, castId: jpeg.id },
    { ink: { kind: 'subtract' }, castId: shape.id },
    { ink: { kind: 'notCopy', color: '#ffffff' } },
    { ink: { kind: 'blend', opacity: 0.2 } },
    { ink: { kind: 'backgroundTransparent', color: '#fff' } },
    { ink: { kind: 'mask' } },
    { ink: { ...ink, castId: id() } },
    { ink: { ...ink, castId: base.id } },
    { ink: { ...ink, castId: jpeg.id } },
    { ink, matte: true },
    { ink, castId: shape.id },
  ]) {
    expect(() => send(placed, { ...place, ...changes })).toThrow(rejected);
    expect(() => send(placed, update({ opacity: 0.2 }), update(changes))).toThrow(rejected);
  }
  expect(() => send(placed, { ...place, ink: null })).toThrow(rejected);
  const masked = send(placed, update({ ink }));
  const removeMask = { type: 'cast.remove', castId: replacement.id };
  expect(() => send(masked, removeMask)).toThrow(rejected);
  const unmasked = send(masked, update({ ink: null }), removeMask);
  expect(getStudioProject(unmasked)!.cast).not.toContainEqual(replacement);
  expect(() => send(placed, update({ ink }), update({ ink, matte: true }))).toThrow(
    expect.objectContaining({
      issues: [expect.objectContaining({ path: 'actions.1.changes.ink' })],
    }),
  );
  for (const castId of [replacement.id, jpeg.id]) {
    const exposure = write({ castFrames: [{ frame: 2, castId }] });
    expect(() => send(placed, update({ ink }), exposure)).toThrow(rejected);
    expect(() => send(placed, exposure, update({ ink }))).toThrow(rejected);
  }
  const nonPng = write({ castFrames: [{ frame: 2, castId: jpeg.id }] });
  for (const mode of [{ kind: 'add' }, darken, { ...ink, colorMode: 'rgb' }]) {
    const change = update({ ink: mode });
    expect(() => send(placed, change, nonPng)).toThrow(rejected);
    expect(() => send(placed, nonPng, change)).toThrow(rejected);
  }
  expect(placed).toEqual(original);
});

it('preserves, replaces and clears Cast frames atomically with a span range', () => {
  const { send, placed, span, write, base, replacement, jpeg } = castFrameFixture();
  const castFrames = [
    { frame: 0, castId: replacement.id },
    { frame: 9, castId: jpeg.id },
  ];
  const initial = send(placed, write({ castFrames, moveable: true }));
  const moved = send(initial, write({ firstFrame: 20, endFrame: 30 }));
  expect(readStudioBridgeProjection(moved).project?.spans).toEqual([
    { ...span, firstFrame: 20, endFrame: 30, castFrames, moveable: true },
  ]);
  expect(() => send(moved, write({ endFrame: 14 }))).toThrow(
    expect.objectContaining({ status: 422 }),
  );
  const shortened = [{ frame: 3, castId: replacement.id }];
  const resized = send(moved, write({ endFrame: 14, castFrames: shortened }));
  expect(getStudioProject(resized)?.spans).toEqual([
    { ...span, endFrame: 14, castFrames: shortened, moveable: true },
  ]);
  const cleared = send(resized, write({ endFrame: 11, castFrames: [] }));
  expect(getStudioProject(cleared)?.spans[0].castFrames).toEqual([]);
  expect(getStudioProject(cleared)?.sprites[0].castId).toBe(base.id);
  expect(getStudioProject(initial)?.spans[0].castFrames).toEqual(castFrames);
});

it('retimes and reverses the number of frames each image is shown on Score', () => {
  const { send, placed, span, write, base, replacement, jpeg } = castFrameFixture();
  const castFrames = [
    { frame: 2, castId: replacement.id, widthScale: 1.25 },
    { frame: 7, castId: jpeg.id, heightScale: 0.75 },
  ];
  const initial = send(placed, write({ castFrames }));
  const sceneId = getStudioProject(initial)!.scenes[0].id;
  const range = (type: string, length: number) => ({
    type,
    sceneId,
    edits: [{ spanId: span.id, channelId: span.channelId, firstFrame: 0, endFrame: length }],
  });
  const frames = (graph: Graph) => getStudioProject(graph)!.spans[0].castFrames;
  expect(frames(send(initial, range('span.ranges.update', 20)))).toEqual(castFrames);
  expect(frames(send(initial, range('span.ranges.scale', 20)))).toEqual([
    { frame: 4, castId: replacement.id, widthScale: 1.25 },
    { frame: 14, castId: jpeg.id, heightScale: 0.75 },
  ]);
  expect(() => send(initial, range('span.ranges.scale', 2))).toThrow(
    expect.objectContaining({ status: 422, code: 'STUDIO_KEYFRAME_COLLISION' }),
  );
  const reverse = { type: 'span.reverse', sceneId, spanIds: [span.id] };
  const flipped = send(initial, reverse);
  expect(frames(flipped)).toEqual([
    { frame: 0, castId: jpeg.id, heightScale: 0.75 },
    { frame: 3, castId: replacement.id, widthScale: 1.25 },
    { frame: 8, castId: base.id },
  ]);
  expect(frames(initial)).toEqual(castFrames);
});

it('validates Cast frame order, bounds, same-project artwork and Matte compatibility', () => {
  const { send, placed, span, write, update, base, replacement, jpeg, shape, text } =
    castFrameFixture();
  const key = { frame: 2, castId: replacement.id };
  const full = Array.from({ length: 256 }, (_, frame) => ({
    frame,
    castId: frame % 2 ? replacement.id : base.id,
  }));
  const saved = send(placed, write({ endFrame: 266, castFrames: full }));
  expect(getStudioProject(saved)?.spans[0].castFrames).toEqual(full);
  const invalid = expect.objectContaining({ status: 422 });
  expect(() =>
    send(saved, write({ endFrame: 267, castFrames: [...full, { ...key, frame: 256 }] })),
  ).toThrow(expect.objectContaining({ status: 413, code: 'STUDIO_LIMIT' }));
  for (const castFrames of [
    null,
    {},
    [{ ...key, extra: true }],
    [{ ...key, frame: -1 }],
    [{ ...key, frame: 1.5 }],
    [{ ...key, frame: 10 }],
    [{ ...key, widthScale: 0 }],
    [{ ...key, heightScale: -0.5 }],
    [{ ...key, widthScale: null }],
    [{ ...key, heightScale: '1' }],
    [{ ...key, widthScale: Number.MAX_VALUE }],
    [key, { ...key, castId: base.id }],
    [key, { ...key, frame: 1 }],
    [{ ...key, castId: id() }],
    [{ ...key, castId: text.id }],
  ]) {
    expect(() => send(saved, write({ castFrames })), JSON.stringify(castFrames)).toThrow(invalid);
  }
  expect(() => send(placed, update({ castId: text.id }), write({ castFrames: [key] }))).toThrow(
    invalid,
  );
  expect(() => send(saved, update({ castId: text.id }))).toThrow(invalid);
  const mixed = [
    { ...key, castId: shape.id },
    { frame: 8, castId: replacement.id },
  ];
  const switched = send(placed, write({ castFrames: mixed }), update({ castId: shape.id }));
  expect(getStudioProject(switched)?.spans[0].castFrames).toEqual(mixed);
  const body = send(placed, { type: 'physics.enable', spriteId: span.spriteId });
  expect(() => send(body, write({ castFrames: [{ ...key, heightScale: 2 }] }))).toThrow(invalid);
  const matte = send(placed, update({ matte: true }), write({ castFrames: [key] }));
  const jpegSwitch = write({ castFrames: [{ ...key, castId: jpeg.id }] });
  expect(() => send(matte, jpegSwitch)).toThrow(invalid);
  expect(() => send(placed, jpegSwitch, update({ matte: true }))).toThrow(invalid);
  expect(getStudioProject(placed)?.spans).toEqual([]);
});

function spaceToTimeFixture() {
  const sceneId = id();
  const channels = [0, 1, 2].map((index) => ({ id: id(), sceneId, name: `Pose ${index + 1}` }));
  const cast = channels.map(({ name }) => ({
    id: id(),
    name,
    content: { kind: 'shape' as const, shape: 'rectangle' as const },
  }));
  const sprites = cast.map(({ name, id: castId }, i) => ({
    id: id(),
    castId,
    name,
    opacity: 1,
    transform: { xPx: i * 60, yPx: 10, widthPx: 40, heightPx: 30, rotationRad: 0 },
  }));
  const spans = channels.map(({ id: channelId }, i) => ({
    id: id(),
    channelId,
    spriteId: sprites[i].id,
    firstFrame: 10,
    endFrame: 12 + i,
  }));
  const source = withStudioProject(blankGraph('Space to Time'), {
    ...emptyStudioProject(),
    scenes: [{ id: sceneId, name: 'Motion', frameCount: 14 }],
    channels,
    cast,
    sprites,
    spans,
  });
  const action = {
    type: 'span.spaceToTime',
    sceneId,
    spanIds: spans.map((span) => span.id).reverse(),
    separation: 2,
  };
  const apply = (changes: object = {}) =>
    applyStudioBridgeCommands(source, {
      baseVersion: source.diagram.version,
      actions: [{ ...action, ...changes }],
    });
  return { source, action, apply, sceneId, channels, cast, sprites, spans };
}

it('converts aligned spans in channel order, preserving durations or applying a single exposure', () => {
  const { source, action, apply, sceneId, channels, cast, sprites, spans } = spaceToTimeFixture();
  expect(readStudioBridgeProjection(source).capabilities.authoringActions).toContain(action.type);
  const { graph, results } = apply();
  expect(results).toEqual([{ type: action.type, id: spans[0].id }]);
  const sequence = getStudioProject(graph)!;
  expect(sequence.channels).toEqual(channels);
  expect(sequence.cast).toEqual(cast);
  expect(sequence.sprites.map((sprite) => sprite.id)).toEqual([sprites[0].id]);
  expect(sequence.spans).toMatchObject([{ ...spans[0], endFrame: 23 }]);
  expect(sequence.scenes[0].frameCount).toBe(23);
  const sample = (frame: number) =>
    projectStudioKeyframes(sequence, { sceneId, frame }).get(sprites[0].id);
  expect(sample(11)?.position.xPx).toBe(0);
  expect(sample(12)?.position.xPx).toBeCloseTo(20);
  expect(sample(13)?.position.xPx).toBeCloseTo(40);
  expect(sample(14)).toMatchObject({ castId: cast[1].id, position: { xPx: 60 } });
  expect(sample(16)?.position.xPx).toBe(60);
  expect(sample(19)).toMatchObject({ castId: cast[2].id, position: { xPx: 120 } });
  expect(sample(23)).toBeUndefined();
  const short = getStudioProject(apply({ exposure: 1, separation: 0 }).graph)!;
  expect(short.spans[0].endFrame).toBe(13);
  expect(short.scenes[0].frameCount).toBe(14);
  expect(getStudioProject(source)?.spans).toEqual(spans);
});

it('requires matching Trails for Space to Time and keeps that setting on the result', () => {
  const { source, action, sprites } = spaceToTimeFixture();
  const changes = sprites.map(({ id: spriteId }) => ({
    type: 'sprite.update',
    spriteId,
    changes: { trails: true },
  }));
  const convert = (count: number) =>
    applyStudioBridgeCommands(source, {
      baseVersion: source.diagram.version,
      actions: [...changes.slice(0, count), action],
    });
  expect(() => convert(1)).toThrow(expect.objectContaining({ status: 422 }));
  expect(getStudioProject(convert(sprites.length).graph)?.sprites).toMatchObject([
    { id: sprites[0].id, trails: true },
  ]);
});

it('rejects malformed Space to Time input and preserves the original graph', () => {
  const { source, action, apply, spans } = spaceToTimeFixture();
  const [first, second] = action.spanIds;
  const before = structuredClone(source);
  for (const [changes, field] of [
    [{ spanIds: [first] }, 'spanIds'],
    [{ spanIds: [first, first] }, 'spanIds'],
    [{ spanIds: [spans[0].id, spans[2].id] }, 'spanIds'],
    [{ spanIds: Array.from({ length: 257 }, () => id()) }, 'spanIds'],
    [{ spanIds: [first, 'bad-id'] }, 'spanIds.1'],
    [{ sceneId: 'bad-id' }, 'sceneId'],
    [{ separation: -1 }, 'separation'],
    [{ separation: 0.5 }, 'separation'],
    [{ separation: '0' }, 'separation'],
    [{ exposure: 0 }, 'exposure'],
    [{ exposure: 1.5 }, 'exposure'],
    [{ exposure: null }, 'exposure'],
    [{ exposure: Number.MAX_SAFE_INTEGER + 1 }, 'exposure'],
    [{ channelId: id() }, 'channelId'],
  ] as const) {
    expect(() => apply(changes)).toThrow(
      expect.objectContaining({
        status: 422,
        code: 'STUDIO_INVALID_INPUT',
        issues: [expect.objectContaining({ path: 'actions.0.' + field })],
      }),
    );
  }
  expect(() => apply({ spanIds: [first, second, id()] })).toThrow(
    expect.objectContaining({ status: 422 }),
  );
  expect(() => apply({ exposure: Number.MAX_SAFE_INTEGER })).toThrow();
  expect(() =>
    applyStudioBridgeCommands(source, {
      baseVersion: source.diagram.version,
      actions: [{ type: 'span.upsert', span: { ...spans[1], firstFrame: 11 } }, action],
    }),
  ).toThrow(
    expect.objectContaining({
      status: 422,
      issues: [expect.objectContaining({ path: 'actions.1.spanIds' })],
    }),
  );
  expect(source).toEqual(before);
  expect(getStudioProject(source)?.spans).toEqual(spans);
});

function filmLoopFixture() {
  const { source, spans, sceneId, cast } = spaceToTimeFixture();
  const send = (target: Graph, ...actions: unknown[]) =>
    applyStudioBridgeCommands(target, { baseVersion: target.diagram.version, actions });
  const capture = {
    type: 'filmLoop.capture',
    name: 'Three shapes',
    spanIds: spans.map((s) => s.id),
    sceneId,
    firstFrame: 10,
    endFrame: 14,
  };
  const { graph, results } = send(source, capture);
  const castId = results[0].id;
  const member = getStudioProject(graph)!.cast.find((item) => item.id === castId)!;
  if (member.content.kind !== 'filmLoop') throw new Error('Expected Film Loop content');
  const spriteId = id();
  const place = { type: 'sprite.place', spriteId, castId, position: { xPx: 20, yPx: 30 } };
  const update = { type: 'filmLoop.update', castId };
  const playback = { type: 'sprite.filmLoop', spriteId };
  const restore = { type: 'filmLoop.restore', castId, sceneId, firstFrame: 1 };
  return {
    source,
    graph,
    send,
    cast,
    capture,
    member,
    loop: member.content,
    place,
    update,
    playback,
    restore,
  };
}

const perspectiveCorners = () => [
  { x: 0.25, y: 0.25 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

it('preserves perspective, reflections and skew in Film Loop layer replacements and restored sprites', () => {
  const { graph, loop, update, restore, place, send } = filmLoopFixture();
  const source = structuredClone(loop.source);
  const appearance = { flipH: true, flipV: false, skewDeg: -28.5, quad: perspectiveCorners() };
  Object.assign(source.sprites[0].transform, appearance);
  const saved = send(
    graph,
    { ...update, changes: { source } },
    place,
    {
      type: 'sprite.update',
      spriteId: place.spriteId,
      changes: { transform: { flipV: true, skewDeg: 180 } },
    },
    restore,
  );
  const project = readStudioBridgeProjection(saved.graph).project!;
  const span = project.spans.find((s) => s.id === saved.results.at(-1)!.id)!;
  expect(project.sprites.find((s) => s.id === span.spriteId)?.transform).toEqual(
    source.sprites[0].transform,
  );
  expect(project.sprites.find((s) => s.id === place.spriteId)?.transform).toMatchObject({
    flipV: true,
    skewDeg: 180,
  });
  expect(loop.source.sprites[0].transform).not.toHaveProperty('flipH');
  expect(loop.source.sprites[0].transform).not.toHaveProperty('quad');
  const invalid = structuredClone(source);
  Object.assign(invalid.sprites[0].transform, { quad: null });
  expect(() => send(graph, { ...update, changes: { source: invalid } })).toThrow(
    expect.objectContaining({
      status: 422,
      issues: [
        expect.objectContaining({ path: 'actions.0.changes.source.sprites.0.transform.quad' }),
      ],
    }),
  );
  source.sprites[0].transform.skewDeg = 21_474_836.48;
  expect(() => send(graph, { ...update, changes: { source } })).toThrow(
    expect.objectContaining({
      status: 422,
      issues: [
        expect.objectContaining({ path: 'actions.0.changes.source.sprites.0.transform.skewDeg' }),
      ],
    }),
  );
});

it('captures a local Score shared by two Film Loop sprites and restores editable placements', () => {
  const { source, graph, send, cast, capture, member, loop, place, update, playback, restore } =
    filmLoopFixture();
  const actions = [capture, update, playback, restore].map(({ type }) => type);
  expect(readStudioBridgeProjection(graph).capabilities.authoringActions).toEqual(
    expect.arrayContaining(actions),
  );
  expect(getStudioProject(graph)?.spans).toEqual(getStudioProject(source)?.spans);
  expect(loop).toMatchObject({
    loop: true,
    audio: true,
    framing: 'scale',
    source: { scene: { frameCount: 4 }, audioClips: [] },
  });
  expect(loop.source.spans.map((s) => [s.firstFrame, s.endFrame])).toEqual([
    [0, 2],
    [0, 3],
    [0, 4],
  ]);
  expect(loop.source.sprites.map((s) => s.castId)).toEqual(cast.map((m) => m.id));
  const other = {
    ...place,
    type: 'sprite.placeAtPlayhead',
    spriteId: id(),
    spanId: id(),
    sceneId: capture.sceneId,
    frame: 3,
  };
  const settings = { startFrame: 2, audio: false, loop: true };
  const changes = { name: 'Shared', loop: false, framing: 'crop' };
  const { graph: placed, results } = send(
    graph,
    place,
    {
      type: 'sprite.scheduleAtPlayhead',
      spriteId: place.spriteId,
      sceneId: capture.sceneId,
      frame: 0,
      spanId: id(),
    },
    other,
    { ...playback, settings },
    { ...update, changes },
  );
  expect(results.slice(-2)).toEqual([
    { type: playback.type, id: place.spriteId },
    { type: update.type, id: member.id },
  ]);
  const project = getStudioProject(placed)!;
  expect(project.cast.at(-1)).toMatchObject({
    name: 'Shared',
    content: { ...loop, framing: 'crop', loop: false },
  });
  const [a, b] = project.sprites.slice(-2);
  expect(a.filmLoop).toEqual(settings);
  expect(b.filmLoop).toBeUndefined();
  expect(a.transform).toMatchObject({
    widthPx: loop.bounds.widthPx,
    heightPx: loop.bounds.heightPx,
  });
  const cleared = send(placed, { ...playback, settings: null }).graph;
  expect(getStudioProject(cleared)!.sprites.find((s) => s.id === a.id)).not.toHaveProperty(
    'filmLoop',
  );
  const restored = send(cleared, restore);
  const restoredProject = getStudioProject(restored.graph)!;
  const added = restoredProject.spans.slice(project.spans.length);
  const spanIds = added.map((s) => s.id);
  expect(restored.results).toEqual([
    { type: restore.type, id: spanIds[0], spanIds, audioClipIds: [] },
  ]);
  expect(added.map((s) => [s.firstFrame, s.endFrame])).toEqual([
    [1, 3],
    [1, 4],
    [1, 5],
  ]);
  expect(restoredProject.channels).toHaveLength(project.channels.length + 3);
  expect(restoredProject.sprites.slice(-3).map((s) => s.castId)).toEqual(cast.map((m) => m.id));
  expect(restoredProject.cast).toEqual(project.cast);
});

it('checks nested Film Loop changes and full Cast replacements without mutating on failure', () => {
  const { graph, send, member, loop, place, update, playback, restore, capture } =
    filmLoopFixture();
  const placed = send(graph, place).graph;
  const before = structuredClone(placed);
  const source = structuredClone(loop.source);
  source.scene.name = 'New local name';
  const bounds = { ...loop.bounds, widthPx: 120.5 };
  const clone = {
    type: 'cast.upsert',
    member: { ...member, id: id(), content: { ...loop, source, bounds } },
  };
  const changed = getStudioProject(
    send(placed, clone, { ...update, changes: { source, bounds } }).graph,
  )!;
  expect(changed.cast.slice(-2).map((m) => m.content)).toEqual([
    clone.member.content,
    clone.member.content,
  ]);
  const nested = {
    ...source,
    sprites: source.sprites.map((s) => ({ ...s, castId: member.id })),
  };
  for (const invalid of [
    { ...capture, name: ' ' },
    { ...capture, spanIds: [] },
    { ...capture, spanIds: [capture.spanIds[0], capture.spanIds[0]] },
    { ...capture, firstFrame: 14 },
    { ...capture, endFrame: 12.5 },
    { ...capture, audioClipIds: null },
    { ...capture, audioClipIds: ['x'] },
    { ...capture, audio: 0 },
    { ...capture, framing: 'stretch' },
    { ...capture, loop: null },
    { ...update, changes: {} },
    { ...update, changes: { extra: true } },
    { ...update, changes: { bounds: { ...bounds, heightPx: 0 } } },
    { ...update, changes: { source: { ...source, scene: { ...source.scene, extra: 0 } } } },
    { ...update, changes: { source: nested } },
    { ...clone, member: { ...clone.member, content: { ...loop, source: nested } } },
    { ...playback, settings: { startFrame: 4 } },
    { ...playback, settings: { loop: 1 } },
    { ...playback, settings: { extra: false } },
    { ...playback, spriteId: getStudioProject(graph)!.sprites[0].id, settings: { startFrame: 0 } },
    { ...restore, firstFrame: -1 },
    { ...restore, sceneId: id() },
  ]) {
    expect(
      () => send(placed, { ...update, changes: { audio: false } }, invalid),
      JSON.stringify(invalid),
    ).toThrow(expect.objectContaining({ status: 422 }));
  }
  expect(placed).toEqual(before);
});

function motionFixture() {
  const { source, spans, sceneId } = spaceToTimeFixture();
  const spanId = spans[1].id;
  const value = { xPx: 24.5, yPx: -10 };
  const keyframe = { id: id(), frame: 2, value, easing: 'ease-out', curvature: 0.75 };
  const key = { type: 'keyframe.upsert', spanId, property: 'position', keyframe };
  const send = (target: Graph, ...actions: unknown[]) =>
    applyStudioBridgeCommands(target, { baseVersion: target.diagram.version, actions });
  const { graph, results } = send(source, key);
  const trackId = results[0].trackId!;
  const tween = { curvature: 1.25, continuous: true, smoothChanges: false };
  const edit = { type: 'track.positionTween', trackId, tween };
  const points = Array.from({ length: 6 }, (_, index) => ({
    xPx: 20 + 5.5 * index,
    yPx: 10 - index,
  }));
  const take = { spanId, positions: points };
  const record = { type: 'span.recordMotion', sceneId, firstFrame: 11, takes: [take] };
  return { graph, spans, send, key, keyframe, edit, record, take, trackId };
}

it('updates position defaults and outgoing overrides independently of easing', () => {
  const { graph, send, key, keyframe, edit, trackId } = motionFixture();
  const change = { ...key, keyframe: { id: keyframe.id, frame: 2, value: { xPx: 3, yPx: 4 } } };
  const track = (target: Graph) => getStudioProject(target)!.tracks![0];
  const { graph: saved, results } = send(graph, change, edit);
  expect(results[1]).toEqual({ type: edit.type, id: trackId });
  expect(track(saved)).toMatchObject({
    positionTween: edit.tween,
    keyframes: [{ ...keyframe, value: change.keyframe.value }],
  });
  const segment = { keyframeId: keyframe.id, curvature: 0 };
  const straight = send(saved, { ...edit, segments: [segment] }).graph;
  expect(track(straight).keyframes[0].curvature).toBe(0);
  const cleared = send(straight, { ...edit, tween: null }).graph;
  expect(track(cleared)).not.toHaveProperty('positionTween');
  expect(track(cleared).keyframes[0].curvature).toBe(0);
  const inherited = send(cleared, { ...edit, segments: [{ ...segment, curvature: null }] }).graph;
  expect(track(inherited).positionTween).toEqual(edit.tween);
  expect(track(inherited).keyframes[0]).not.toHaveProperty('curvature');
  expect(track(inherited).keyframes[0].easing).toBe(keyframe.easing);
});

it('checks position-only fields, explicit nulls, range bounds and distinct segment IDs', () => {
  const { graph, send, edit, key, keyframe } = motionFixture();
  const segment = { keyframeId: keyframe.id, curvature: 2 };
  const { graph: other, results } = send(graph, {
    ...key,
    property: 'opacity',
    keyframe: { id: id(), frame: 0, value: 0.5 },
  });
  const before = structuredClone(other);
  for (const invalid of [
    { type: edit.type, trackId: edit.trackId },
    { ...edit, trackId: results[0].trackId },
    { ...edit, tween: {} },
    { ...edit, tween: { curvature: -0.5 } },
    { ...edit, tween: { curvature: 2.01 } },
    { ...edit, tween: { curvature: null } },
    { ...edit, tween: { curvature: 1, continuous: 1 } },
    { ...edit, tween: { curvature: 1, smoothChanges: null } },
    { ...edit, tween: { curvature: 1, extra: true } },
    { ...edit, segments: null },
    { ...edit, segments: [segment, { ...segment, curvature: 0 }] },
    { ...edit, segments: [{ keyframeId: keyframe.id }] },
    { ...edit, segments: [{ ...segment, extra: true }] },
    { ...edit, segments: [{ ...segment, keyframeId: id() }] },
    { ...edit, segments: [{ ...segment, curvature: Infinity }] },
    { ...key, keyframe: { ...keyframe, curvature: null } },
    { ...key, keyframe: { ...keyframe, curvature: 3 } },
    { ...key, property: 'scale', keyframe: { ...keyframe, id: id(), value: 1 } },
  ]) {
    expect(() => send(other, edit, invalid)).toThrow(expect.objectContaining({ status: 422 }));
  }
  expect(other).toEqual(before);
});

it('saves synchronized motion at a stride and keeps the last frame and all old key identities', () => {
  const { graph, spans, send, key, keyframe, edit, record, take, trackId } = motionFixture();
  const before = { id: id(), frame: 0, value: { xPx: 7, yPx: 10 } };
  const takes = [take, { ...take, spanId: spans[0].id }];
  const { graph: next, results } = send(graph, { ...key, keyframe: before }, edit, {
    ...record,
    takes,
    keySpacing: 3,
  });
  const project = getStudioProject(next)!;
  expect(results[2]).toEqual({ type: record.type, id: take.spanId });
  expect(project.scenes[0].frameCount).toBe(17);
  expect(project.spans.map((s) => s.endFrame)).toEqual([17, 17, 14]);
  const [first, second] = project.tracks!;
  expect(first).toMatchObject({ id: trackId, positionTween: edit.tween });
  expect(first.keyframes.map((k) => k.frame)).toEqual([0, 1, 2, 4, 6]);
  expect(first.keyframes[0]).toEqual(before);
  expect(first.keyframes[2]).toEqual({ ...keyframe, value: take.positions[1] });
  expect(second.spanId).toBe(spans[0].id);
  expect(second.keyframes.map((k) => k.frame)).toEqual([1, 4, 6]);
  expect(second.keyframes.map((k) => k.value)).toEqual([
    take.positions[0],
    take.positions[3],
    take.positions[5],
  ]);
  const dense = getStudioProject(send(graph, record).graph)!;
  expect(dense.tracks![0].keyframes.map((k) => k.value)).toEqual(take.positions);
});

it('rejects invalid motion takes before writing any placements', () => {
  const { graph, spans, send, record, take } = motionFixture();
  const before = structuredClone(graph);
  const point = take.positions[0];
  for (const changes of [
    { keySpacing: 0 },
    { keySpacing: 1.5 },
    { keySpacing: 3601 },
    { keySpacing: null },
    { firstFrame: 13 },
    { firstFrame: 9 },
    { firstFrame: 10.5 },
    { takes: [] },
    { takes: [take, take] },
    { takes: [take, { spanId: spans[0].id, positions: [point] }] },
    { takes: [{ ...take, spanId: 'unknown' }] },
    { takes: [{ ...take, extra: 1 }] },
    { takes: [{ ...take, positions: [] }] },
    { takes: [{ ...take, positions: [{ xPx: 1 }] }] },
    { takes: [{ ...take, positions: [{ ...point, frame: 0 }] }] },
    { takes: [{ ...take, positions: [point, { ...point, xPx: NaN }, point] }], keySpacing: 2 },
    { takes: [{ ...take, positions: Array(3601).fill(point) }] },
    { takes: Array(257).fill(take) },
    {
      takes: Array.from({ length: 6 }, () => ({
        spanId: id(),
        positions: Array(3600).fill(point),
      })),
    },
  ]) {
    expect(() => send(graph, { ...record, ...changes })).toThrow(
      expect.objectContaining({ status: 422 }),
    );
  }
  expect(graph).toEqual(before);
});

it('schedules a moveable sprite and preserves or updates the flag on explicit span writes', () => {
  const { graph, actions, second } = fixture();
  const send = (target: Graph, ...actions: unknown[]) =>
    applyStudioBridgeCommands(target, { baseVersion: 9, actions }).graph;
  const before = send(graph, ...actions);
  const { scenes, channels } = getStudioProject(before)!;
  const placed = send(before, {
    type: 'sprite.scheduleAtPlayhead',
    sceneId: scenes[0].id,
    frame: 30,
    preferredChannelId: channels[0].id,
    spanId: id(),
    spriteId: second,
    moveable: true,
  });
  const { moveable, ...span } = getStudioProject(placed)!.spans.at(-1)!;
  expect(moveable).toBe(true);
  const updated = send(placed, { type: 'span.upsert', span: { ...span, endFrame: 50 } });
  expect(getStudioProject(updated)?.spans.at(-1)).toMatchObject({ moveable: true, endFrame: 50 });
  const locked = send(updated, { type: 'span.upsert', span: { ...span, moveable: false } });
  expect(getStudioProject(locked)?.spans.at(-1)?.moveable).toBe(false);
  expect(() => send(locked, { type: 'span.upsert', span: { ...span, moveable: null } })).toThrow(
    expect.objectContaining({
      issues: [expect.objectContaining({ path: 'actions.0.span.moveable' })],
    }),
  );
});

function arrangementFixture() {
  const graph = blankGraph('Arrange Stage through the bridge');
  const scene = { id: id(), name: 'Stage', frameCount: 60 };
  const channel = { id: id(), sceneId: scene.id, name: 'Artwork' };
  const member = {
    id: id(),
    name: 'Artwork',
    content: { kind: 'shape', shape: 'rectangle' },
  };
  const spriteIds = [id(), id(), id()];
  const span = {
    id: id(),
    spriteId: spriteIds[0],
    channelId: channel.id,
    firstFrame: 0,
    endFrame: 30,
  };
  const positions = [
    { xPx: 0, yPx: 0, widthPx: 20, heightPx: 10 },
    { xPx: 20, yPx: 90, widthPx: 40, heightPx: 20 },
    { xPx: 80, yPx: 20, widthPx: 60, heightPx: 20 },
  ];
  const apply = (actions: unknown[], source = graph) =>
    applyStudioBridgeCommands(source, { baseVersion: source.diagram.version, actions });
  const saved = apply([
    { type: 'scene.upsert', scene },
    { type: 'channel.upsert', channel },
    { type: 'cast.upsert', member },
    ...spriteIds.map((spriteId, index) => ({
      type: 'sprite.place',
      castId: member.id,
      spriteId,
      position: positions[index],
    })),
    {
      type: 'sprite.update',
      spriteId: span.spriteId,
      changes: { transform: { rotationRad: Math.PI / 2 } },
    },
    { type: 'span.upsert', span },
    {
      type: 'keyframe.upsert',
      spanId: span.id,
      property: 'scale',
      keyframe: { id: id(), frame: 0, value: 2 },
    },
  ]).graph;
  const command = {
    type: 'sprite.arrange',
    operation: 'align-middle',
    spriteIds,
    position: { sceneId: scene.id, frame: 10 },
  };
  return { saved, command, span, apply };
}

it('advertises arrangement and samples the visible Stage geometry at the requested Score position', () => {
  const { saved, command, apply } = arrangementFixture();
  const before = getStudioProject(saved)!;
  expect(readStudioBridgeProjection(saved).capabilities.authoringActions).toContain(command.type);
  const animated = apply([command], saved);
  const authored = apply([{ ...command, animationsEnabled: false }], saved);
  const arranged = getStudioProject(animated.graph)!;
  expect(animated.results).toEqual([{ type: command.type, id: saved.diagram.id }]);
  expect(arranged.sprites.map(({ transform }) => transform.yPx)).toEqual([42.5, 37.5, 37.5]);
  expect(getStudioProject(authored.graph)!.sprites.map(({ transform }) => transform.yPx)).toEqual([
    47.5, 42.5, 42.5,
  ]);
  expect({ ...arranged, sprites: before.sprites }).toEqual(before);
  expect(apply([command], animated.graph).graph).toBe(animated.graph);
});

it('updates shared sprite fields in one edit and preserves independent geometry and tracks', () => {
  const { saved, command, apply } = arrangementFixture();
  const before = getStudioProject(saved)!;
  const action = {
    type: 'sprite.group.update',
    spriteIds: command.spriteIds.slice(0, 2),
    changes: { opacity: 0, locked: true },
  };
  expect(readStudioBridgeProjection(saved).capabilities.authoringActions).toContain(action.type);
  const { graph, results } = apply([action], saved);
  const edited = getStudioProject(graph)!;
  expect(results).toEqual([{ type: action.type, id: saved.diagram.id }]);
  expect(edited).toEqual({
    ...before,
    sprites: before.sprites.map((sprite, index) =>
      index < 2 ? { ...sprite, opacity: 0, locked: true } : sprite,
    ),
  });
  expect(apply([action], graph).graph).toBe(graph);

  for (const [invalid, path] of [
    [{ ...action, spriteIds: [command.spriteIds[0], command.spriteIds[0]] }, 'spriteIds'],
    [{ ...action, spriteIds: [command.spriteIds[0], id()] }, 'spriteIds.1'],
    [{ ...action, changes: {} }, 'changes'],
    [{ ...action, changes: { opacity: -0.5 } }, 'changes.opacity'],
    [{ ...action, changes: { transform: {} } }, 'changes.transform'],
  ] as const) {
    expect(() => apply([invalid], graph)).toThrow(
      expect.objectContaining({
        code: 'STUDIO_INVALID_INPUT',
        issues: [expect.objectContaining({ path: `actions.0.${path}` })],
      }),
    );
  }
});

it('rejects a group opacity edit when one saved sprite has an opacity track', () => {
  const { saved, command, span, apply } = arrangementFixture();
  const animated = apply(
    [
      {
        type: 'keyframe.upsert',
        spanId: span.id,
        property: 'opacity',
        keyframe: { id: id(), frame: 0, value: 0.6 },
      },
    ],
    saved,
  ).graph;
  const before = getStudioProject(animated)!;
  const action = { type: 'sprite.group.update', spriteIds: command.spriteIds };
  expect(() => apply([{ ...action, changes: { opacity: 0.5, locked: true } }], animated)).toThrow(
    /“Artwork” has opacity keyframes in Score/,
  );
  expect(getStudioProject(animated)).toEqual(before);
  const { graph } = apply([{ ...action, changes: { locked: true } }], animated);
  expect(getStudioProject(graph)).toEqual({
    ...before,
    sprites: before.sprites.map((sprite) => ({ ...sprite, locked: true })),
  });
});

it('distributes untimed sprites without a position and rejects ambiguous or invisible targets', () => {
  const { saved, command, span, apply } = arrangementFixture();
  const { position, ...untimedCommand } = command;
  const noPosition = { ...untimedCommand, operation: 'distribute-centers' };
  const invalidActions = [
    [noPosition, 'spriteIds.0', 'Choose a visible untimed sprite'],
    [
      { ...command, position: { ...position, frame: 30 } },
      'spriteIds.0',
      'Choose a sprite visible',
    ],
    [{ ...command, position: { ...position, frame: 60 } }, 'position.frame', 'whole frame number'],
    [{ ...command, animationsEnabled: null }, 'animationsEnabled', 'Choose on or off'],
    [
      { ...command, spriteIds: [span.spriteId, span.spriteId] },
      'spriteIds',
      'Use distinct sprite IDs',
    ],
    [
      { ...command, spriteIds: Array(257).fill(span.spriteId) },
      'spriteIds',
      '2–256 saved sprite IDs',
    ],
  ] as const;
  for (const [action, field, message] of invalidActions)
    expect(() => apply([action], saved)).toThrow(
      expect.objectContaining({
        status: 422,
        code: 'STUDIO_INVALID_INPUT',
        issues: [
          expect.objectContaining({
            path: `actions.0.${field}`,
            message: expect.stringContaining(message),
          }),
        ],
      }),
    );

  const untimed = apply([{ type: 'span.remove', spanId: span.id }, noPosition], saved).graph;
  expect(getStudioProject(untimed)!.sprites.map(({ transform }) => transform.xPx)).toEqual([
    0, 40, 80,
  ]);
});

it('rejects a hidden transition or saved position keyframes without changing the saved sprites', () => {
  const { saved, command, span, apply } = arrangementFixture();
  const before = getStudioProject(saved)!;
  const fadesOut = {
    type: 'transition.upsert',
    point: {
      id: id(),
      sceneId: command.position.sceneId,
      kind: 'fadeOut',
      frame: 0,
      durationFrames: 5,
    },
  };
  expect(() => apply([fadesOut, command], saved)).toThrow(
    expect.objectContaining({
      status: 422,
      code: 'STUDIO_INVALID_INPUT',
      issues: [expect.objectContaining({ path: 'actions.1.position' })],
    }),
  );
  const moves = {
    type: 'keyframe.upsert',
    spanId: span.id,
    property: 'position',
    keyframe: { id: id(), frame: 0, value: { xPx: 1, yPx: 2 } },
  };
  expect(() => apply([moves, { ...command, animationsEnabled: false }], saved)).toThrow(
    expect.objectContaining({
      status: 422,
      code: 'STUDIO_INVALID_ACTION',
      issues: [
        expect.objectContaining({
          path: 'actions.1',
          message: expect.stringContaining('position keyframes'),
        }),
      ],
    }),
  );
  expect(getStudioProject(saved)).toEqual(before);
});

it('preserves opaque Studio extensions and removes an unused v4 definition without initializing Studio', () => {
  const { graph, definition } = fixture();
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  const removed = removeStudioBehaviorDefinition(graph, definition.id);
  expect(removed.diagram.settings.studio).toBeUndefined();
  expect(removed.diagram.settings.behaviors?.definitions ?? []).toEqual([]);
  expect(removeStudioBehaviorDefinition(removed, definition.id)).toBe(removed);

  const future = {
    ...graph,
    diagram: {
      ...graph.diagram,
      settings: { ...graph.diagram.settings, studio: { schemaVersion: 2, savedCode: 'keep' } },
    },
  };
  expect(() => removeStudioBehaviorDefinition(future, definition.id)).toThrow(
    'Open a supported Studio project first.',
  );
  expect(future.diagram.settings.behaviors?.definitions).toEqual([definition]);
});

it.each(['sprite', 'span', 'frame'] as const)(
  'protects a saved receiver when a %s sender attachment or its source is removed',
  (kind) => {
    const { graph, actions, ball, second } = fixture();
    const initialized = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
    const { scenes, spans } = getStudioProject(initialized)!;
    const scope = kind === 'frame' ? 'frame' : 'sprite';
    const target = {
      sprite: { spriteId: ball },
      span: { spanId: spans[0].id },
      frame: { sceneId: scenes[0].id, frame: 2 },
    }[kind];
    const source = {
      id: id(),
      name: 'Ready sender',
      version: 4,
      source: `parameter recipient as text\non ${scope}Entered\n  send "ready" to sprite recipient\nend`,
    };
    const sender = {
      id: id(),
      definitionId: source.id,
      enabled: true,
      parameters: { recipient: second },
    };
    const receiver = {
      id: id(),
      name: 'Only trust the ready sender',
      version: 4,
      source: `parameter expected as text = "${sender.id}"
on spriteMessage
  if event.senderBindingId == expected then
    signal score "ready received"
  end if
end`,
    };
    const listeningBinding = {
      id: id(),
      definitionId: receiver.id,
      enabled: false,
      parameters: {},
    };
    const listeningTarget = { spriteId: second };
    const before = applyStudioBridgeCommands(initialized, {
      baseVersion: 9,
      actions: [
        { type: 'behavior.definition.upsert', scope, definition: source },
        { type: 'behavior.binding.upsert', target, binding: sender },
        { type: 'behavior.definition.upsert', scope: 'sprite', definition: receiver },
        { type: 'behavior.binding.upsert', target: listeningTarget, binding: listeningBinding },
      ],
    }).graph;
    const bindingPath = kind === 'frame' ? 'frameBehaviors.1' : 'behaviorInstances.0';
    for (const [removal, code, path] of [
      [
        { type: 'behavior.binding.remove', target, bindingId: sender.id },
        'STUDIO_BEHAVIOR_BINDING_IN_USE',
        `diagram.settings.studio.${bindingPath}`,
      ],
      [
        { type: 'behavior.definition.remove', definitionId: source.id },
        'STUDIO_BEHAVIOR_DEFINITION_IN_USE',
        'diagram.settings.behaviors.definitions.1',
      ],
    ] as const) {
      expect(() =>
        applyStudioBridgeCommands(before, { baseVersion: 9, actions: [removal] }),
      ).toThrow(
        expect.objectContaining({
          status: 422,
          code,
          message: expect.stringContaining(receiver.name),
          issues: [expect.objectContaining({ path })],
        }),
      );
      const retargeted = { ...listeningBinding, parameters: { expected: listeningBinding.id } };
      const after = applyStudioBridgeCommands(before, {
        baseVersion: 9,
        actions: [
          { type: 'behavior.binding.upsert', target: listeningTarget, binding: retargeted },
          removal,
        ],
      }).graph;
      const project = getStudioProject(after)!;
      expect(project.behaviorInstances).toEqual([{ ...retargeted, spriteId: second }]);
      expect(project.frameBehaviors).toEqual(getStudioProject(initialized)!.frameBehaviors);
      expect(
        after.diagram.settings.behaviors?.definitions?.some(({ id }) => id === source.id),
      ).toBe(removal.type === 'behavior.binding.remove');
    }
  },
);

describe('Studio bridge edits', () => {
  it('creates a Chart node, places its sprite and animates it in one ordered batch', () => {
    const graph = blankGraph('Dispatch', 'mindmap');
    const baseVersion = graph.diagram.version;
    const nodeId = id();
    const create = {
      type: 'chartNode.create',
      nodeId,
      nodeType: 'process',
      title: '  Pack  ',
      x: -12.5,
      y: 0,
    };
    const scene = { id: id(), name: 'Dispatch', frameCount: 60 };
    const member = { id: id(), name: 'Package', content: { kind: 'chartNode' } };
    const spriteId = id();
    const spanId = id();
    const newChannelId = id();
    const position = { xPx: 20, yPx: 30 };
    const keys = [
      { id: id(), frame: 0, value: position },
      { id: id(), frame: 20, value: { xPx: 220, yPx: 90 } },
    ];
    const actions = [
      create,
      { type: 'scene.upsert', scene },
      { type: 'cast.upsert', member },
      {
        type: 'sprite.placeAtPlayhead',
        spriteId,
        nodeId,
        castId: member.id,
        position,
        sceneId: scene.id,
        frame: 5,
        spanId,
        newChannelId,
        stillDurationFrames: 21,
      },
      ...keys.map((keyframe) => ({
        type: 'keyframe.upsert',
        spanId,
        property: 'position',
        keyframe,
      })),
    ];
    expect(readStudioBridgeProjection(graph).capabilities.authoringActions).toContain(create.type);
    const { graph: saved, results } = applyStudioBridgeCommands(graph, { baseVersion, actions });
    validateGraph(saved);
    expect(saved.nodes).toMatchObject([
      {
        id: nodeId,
        diagramId: graph.diagram.id,
        title: 'Pack',
        nodeType: 'process',
        x: -12.5,
        y: 0,
        width: 220,
        height: 112,
      },
    ]);
    const project = getStudioProject(saved)!;
    expect(project.sprites).toMatchObject([{ id: spriteId, castId: member.id, nodeId }]);
    expect(project.spans).toMatchObject([
      { id: spanId, spriteId, channelId: newChannelId, firstFrame: 5, endFrame: 26 },
    ]);
    expect(project.tracks).toMatchObject([{ spanId, property: 'position', keyframes: keys }]);
    expect(
      projectStudioKeyframes(project, { sceneId: scene.id, frame: 15 }).get(spriteId)?.position,
    ).toMatchObject({ xPx: 120, yPx: 60 });
    expect(results.map(({ id }) => id)).toEqual([
      nodeId,
      scene.id,
      member.id,
      spriteId,
      ...keys.map(({ id }) => id),
    ]);
    expect(() =>
      applyStudioBridgeCommands(graph, { baseVersion, actions: [...actions.slice(1), create] }),
    ).toThrow(expect.objectContaining({ status: 422 }));
    expect(() =>
      applyStudioBridgeCommands(graph, { baseVersion, actions: [...actions, create] }),
    ).toThrow(
      expect.objectContaining({
        status: 409,
        code: 'STUDIO_ID_CONFLICT',
        issues: [expect.objectContaining({ path: 'actions.6.nodeId' })],
      }),
    );
    expect(graph.nodes).toEqual([]);
    expect(graph.diagram.settings.studio).toBeUndefined();
  });

  it('rejects duplicate Chart nodes, malformed fields and script input', () => {
    const { graph, node } = fixture();
    const create = {
      type: 'chartNode.create',
      nodeId: id(),
      nodeType: 'process',
      title: 'Pack',
      x: 0,
      y: 10,
    };
    const send = (changes: Record<string, unknown>) =>
      applyStudioBridgeCommands(graph, { baseVersion: 9, actions: [{ ...create, ...changes }] });
    expect(() => send({ nodeId: node.id })).toThrow(
      expect.objectContaining({ status: 409, code: 'STUDIO_ID_CONFLICT' }),
    );
    for (const changes of [
      { nodeId: 'Parcel' },
      { nodeType: 'sprite' },
      { title: '   ' },
      { title: 'a'.repeat(1001) },
      { x: Infinity },
      { x: -1e8 - 1 },
      { y: 1e8 + 1 },
      { y: '0' },
      { source: 'on startMovie\nend' },
    ]) {
      expect(() => send(changes)).toThrow(
        expect.objectContaining({
          status: 422,
          code: 'STUDIO_INVALID_INPUT',
          issues: [expect.objectContaining({ path: `actions.0.${Object.keys(changes)[0]}` })],
        }),
      );
    }
    expect(graph.nodes).toEqual([node]);
    expect(graph.diagram.settings.studio).toBeUndefined();
  });

  it('links or detaches an existing body without altering the body or sprite transform', () => {
    const { graph, actions, chartSprite, second } = fixture();
    const before = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
    const project = getStudioProject(before)!;
    const body = project.bodies![0];
    const link = (current: Graph, spriteId: string, bodyId: string | null) =>
      applyStudioBridgeCommands(current, {
        baseVersion: 9,
        actions: [{ type: 'physics.link', spriteId, bodyId }],
      });
    const linked = link(before, chartSprite, body.id);
    expect(linked).toEqual({
      graph: setStudioSpritePhysicsBody(before, chartSprite, body.id),
      results: [{ type: 'physics.link', id: chartSprite }],
    });
    expect(getStudioProject(linked.graph)).toEqual({
      ...project,
      sprites: project.sprites.map((sprite) =>
        sprite.id === chartSprite ? { ...sprite, bodyId: body.id } : sprite,
      ),
    });
    expect(link(linked.graph, chartSprite, body.id).graph).toBe(linked.graph);
    expect(link(linked.graph, chartSprite, null).graph).toEqual(before);
    expect(() => link(before, second, id())).toThrow(/Choose a saved physics body/);
    expect(() =>
      applyStudioBridgeCommands(before, {
        baseVersion: 9,
        actions: [{ type: 'physics.link', spriteId: second }],
      }),
    ).toThrow(
      expect.objectContaining({ issues: [expect.objectContaining({ path: 'actions.0.bodyId' })] }),
    );

    const span = { ...project.spans[0], id: id(), spriteId: second, firstFrame: 30, endFrame: 60 };
    const animated = applyStudioBridgeCommands(before, {
      baseVersion: 9,
      actions: [
        { type: 'span.upsert', span },
        {
          type: 'keyframe.upsert',
          spanId: span.id,
          property: 'scale',
          keyframe: { id: id(), frame: 0, value: 1.2 },
        },
      ],
    }).graph;
    expect(() => link(animated, second, body.id)).toThrow(
      /Physics owns position, scale and rotation/,
    );
    expect(
      getStudioProject(animated)!.sprites.find(({ id }) => id === second)?.bodyId,
    ).toBeUndefined();
    expect(getStudioProject(animated)!.tracks).toHaveLength(2);
  });

  it('supports independent playback editing and clears overrides when replacing shared content', () => {
    const { graph, actions, member, ball, second } = fixture();
    const apply = (source: Graph, ...actions: unknown[]) =>
      applyStudioBridgeCommands(source, { baseVersion: 9, actions }).graph;
    const upsert = (content: unknown) => ({ type: 'cast.upsert', member: { ...member, content } });
    const set = (spriteId: string, editable: unknown) => ({
      type: 'sprite.update',
      spriteId,
      changes: { editable },
    });
    const flags = (current: Graph) =>
      getStudioProject(current)!.sprites.map(({ editable }) => editable);
    const source = apply(graph, ...actions.slice(0, 5));
    expect(() => apply(source, set(ball, false))).toThrow(/Only text sprites/);
    const text = { kind: 'text', text: 'Country' };
    const changed = apply(source, upsert(text), set(ball, true), set(second, false));
    expect(flags(changed)).toEqual([true, false]);
    expect(() => apply(changed, set(ball, 'true'))).toThrow(/read-only/);
    expect(flags(apply(changed, set(ball, null)))).toEqual([undefined, false]);
    expect(flags(apply(changed, upsert({ ...text, text: 'New' })))).toEqual([true, false]);
    expect(flags(apply(changed, upsert({ ...text, editable: true })))).toEqual([
      undefined,
      undefined,
    ]);
    expect(flags(apply(changed, upsert(member.content)))).toEqual([undefined, undefined]);
    expect(flags(changed)).toEqual([true, false]);
  });

  it('patches just the requested transform axes and keeps a centered physics collider rigid', () => {
    const { graph, actions, ball } = fixture();
    const original = applyStudioBridgeCommands(graph, {
      baseVersion: 9,
      actions: [
        ...actions,
        { type: 'sprite.update', spriteId: ball, changes: { transform: { rotationRad: 0.5 } } },
      ],
    }).graph;
    const before = getStudioProject(original)!;
    const command = (source: Graph, ...patches: object[]) =>
      applyStudioBridgeCommands(source, {
        baseVersion: 9,
        actions: patches.map((changes) => ({ type: 'sprite.update', spriteId: ball, changes })),
      }).graph;
    const locked = command(original, { locked: true });
    expect(() => command(locked, { transform: { flipH: true } })).toThrow(/Unlock/);
    const skewed = command(
      locked,
      { locked: false, transform: { flipH: true, skewDeg: -21_474_836.48 } },
      { transform: { flipV: true } },
    );
    const read = (source: Graph) =>
      getStudioProject(source)!.sprites.find((s) => s.id === ball)!.transform;
    expect(read(skewed)).toEqual({
      ...read(original),
      flipH: true,
      flipV: true,
      skewDeg: -21_474_836.48,
    });
    expect(getStudioProject(skewed)!.bodies).toEqual(before.bodies);
    const reflected = command(skewed, { transform: { skewDeg: 21_474_836.47, flipH: false } });
    expect(read(reflected)).toEqual({
      ...read(original),
      flipH: false,
      flipV: true,
      skewDeg: 21_474_836.47,
    });
    const reset = command(reflected, { transform: { skewDeg: 0, flipV: false } });
    expect(read(reset)).toEqual({ ...read(original), flipH: false, flipV: false, skewDeg: 0 });
    for (const [field, value] of [
      ['flipH', 1],
      ['flipV', null],
      ['flipV', 'false'],
      ['skewDeg', '45'],
      ['skewDeg', Infinity],
      ['skewDeg', NaN],
      ['skewDeg', -21_474_836.49],
      ['skewDeg', 21_474_836.48],
    ] as const) {
      expect(() => command(skewed, { opacity: 0.2 }, { transform: { [field]: value } })).toThrow(
        expect.objectContaining({
          status: 422,
          issues: [expect.objectContaining({ path: `actions.1.changes.transform.${field}` })],
        }),
      );
    }
    expect(() => command(skewed, { flipV: true })).toThrow(
      expect.objectContaining({ status: 422 }),
    );
    expect(getStudioProject(skewed)!.sprites.find((s) => s.id === ball)!.opacity).toBe(1);
    expect(read(original)).not.toHaveProperty('skewDeg');
  });

  it('patches or resets four corners independently of shared artwork, rotation and the physics body', () => {
    const { graph, actions, ball, second } = fixture();
    const source = applyStudioBridgeCommands(graph, {
      baseVersion: 9,
      actions: [
        ...actions,
        { type: 'sprite.update', spriteId: ball, changes: { transform: { rotationRad: 0.25 } } },
      ],
    }).graph;
    const pose = (current: Graph, id = ball) =>
      getStudioProject(current)!.sprites.find((s) => s.id === id)!.transform;
    const send = (target: Graph, ...changes: object[]) =>
      applyStudioBridgeCommands(target, {
        baseVersion: 9,
        actions: changes.map((edit) => ({ type: 'sprite.update', spriteId: ball, changes: edit })),
      }).graph;
    const quad = perspectiveCorners();
    const warped = send(source, { transform: { quad } }, { locked: true });
    expect(pose(warped)).toEqual({ ...pose(source), quad });
    expect(pose(source)).not.toHaveProperty('quad');
    expect(pose(warped, second)).toEqual(pose(source, second));
    expect(getStudioProject(warped)!.cast).toEqual(getStudioProject(source)!.cast);
    expect(getStudioProject(warped)!.bodies).toEqual(getStudioProject(source)!.bodies);
    expect(() => send(warped, { transform: { quad: null } })).toThrow(/Unlock/);
    const orientation = { flipH: true, skewDeg: -20, rotationRad: Math.PI / 3 };
    const rotated = send(warped, { locked: false, transform: orientation });
    expect(pose(rotated)).toEqual({ ...pose(source), quad, ...orientation });
    const reset = send(rotated, { transform: { quad: null } });
    expect(pose(reset)).toEqual({ ...pose(source), ...orientation });
    expect(pose(reset)).not.toHaveProperty('quad');
    expect(pose(rotated).quad).toEqual(quad);
  });

  it('rejects invalid perspective corners before committing any changes in a batch', () => {
    const { graph, actions, ball } = fixture();
    const source = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
    const [a, b, c, d] = perspectiveCorners();
    for (const [quad, suffix] of [
      [false, ''],
      [[a, b, c], ''],
      [[a, b, c, d, a], ''],
      [[a, b, c, c], ''],
      [[a, c, b, d], ''],
      [[d, c, b, a], ''],
      [[{ x: 0.6, y: 0.6 }, b, c, d], ''],
      [[{ x: 0.5, y: 0.49999 }, b, c, d], ''],
      [[{ x: -16.01, y: 0 }, b, c, d], '.0.x'],
      [[a, b, { x: 1, y: 17.01 }, d], '.2.y'],
      [[a, { x: Infinity, y: 0 }, c, d], '.1.x'],
      [[a, b, c, { x: '0', y: 1 }], '.3.x'],
      [[{ ...a, z: 1 }, b, c, d], '.0.z'],
    ] as const) {
      expect(() =>
        applyStudioBridgeCommands(source, {
          baseVersion: 9,
          actions: [
            { type: 'sprite.update', spriteId: ball, changes: { opacity: 0.25 } },
            { type: 'sprite.update', spriteId: ball, changes: { transform: { quad } } },
          ],
        }),
      ).toThrow(
        expect.objectContaining({
          status: 422,
          issues: [expect.objectContaining({ path: 'actions.1.changes.transform.quad' + suffix })],
        }),
      );
    }
    expect(getStudioProject(source)!.sprites.find((s) => s.id === ball)!.opacity).toBe(1);
  });

  it('updates addressed sprite fields through the same locked and physics-aware editor command', () => {
    const { graph, actions, ball } = fixture();
    const source = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
    const original = getStudioProject(source)!.sprites.find(({ id }) => id === ball)!;
    const command = (current: Graph, changes: unknown) =>
      applyStudioBridgeCommands(current, {
        baseVersion: 9,
        actions: [{ type: 'sprite.update', spriteId: ball, changes }],
      });
    const locked = command(source, { locked: true }).graph;
    expect(() => command(locked, { transform: { xPx: 24 } })).toThrow(/Unlock the sprite/);
    const changes = {
      name: 'Moved register',
      opacity: 0.6,
      locked: false,
      transform: { widthPx: 80, xPx: 100 },
    };
    const updated = command(locked, changes);
    expect(updated).toEqual({
      graph: updateStudioSpriteWithBody(locked, ball, {
        ...changes,
        transform: { ...original.transform, ...changes.transform },
      }),
      results: [{ type: 'sprite.update', id: ball }],
    });
    const project = getStudioProject(updated.graph)!;
    expect(project.sprites.find(({ id }) => id === ball)?.transform).toMatchObject({
      xPx: 100,
      widthPx: 80,
      heightPx: 80,
    });
    expect(project.bodies?.find(({ id }) => id === original.bodyId)?.collider).toMatchObject({
      kind: 'circle',
      radiusM: 0.4,
    });
    expect(command(updated.graph, { name: changes.name }).graph).toBe(updated.graph);
    for (const [invalid, path] of [
      [{}, 'actions.0.changes'],
      [{ transform: {} }, 'actions.0.changes.transform'],
      [{ hidden: false }, 'actions.0.changes.hidden'],
      [{ transform: { xPx: '10' } }, 'actions.0.changes.transform.xPx'],
    ] as const)
      expect(() => command(source, invalid)).toThrow(
        expect.objectContaining({ status: 422, issues: [expect.objectContaining({ path })] }),
      );
  });

  it('removes unused Cast, keyframes and frame bindings without changing their shared sources', () => {
    const { graph, actions, member, binding, marker, keyframe } = fixture();
    const unused = { ...member, id: id(), name: 'Unused Cast member' };
    const source = applyStudioBridgeCommands(graph, {
      baseVersion: 9,
      actions: [...actions, { type: 'cast.upsert', member: unused }],
    }).graph;
    const [track] = getStudioProject(source)!.tracks!;
    const edits = [
      { type: 'cast.remove', castId: unused.id },
      { type: 'keyframe.remove', trackId: track.id, keyframeId: keyframe.id },
      {
        type: 'behavior.binding.remove',
        target: { sceneId: marker.sceneId, frame: 8 },
        bindingId: binding.id,
      },
    ];
    expect(() =>
      applyStudioBridgeCommands(source, {
        baseVersion: 9,
        actions: [...edits, { type: 'cast.remove', castId: member.id }],
      }),
    ).toThrow(/Remove the sprites/);
    expect(getStudioProject(source)!.cast).toContainEqual(unused);
    expect(getStudioProject(source)!.tracks).toEqual([track]);
    expect(getStudioProject(source)!.frameBehaviors).toHaveLength(1);

    const { graph: updated, results } = applyStudioBridgeCommands(source, {
      baseVersion: 9,
      actions: edits,
    });
    const projection = readStudioBridgeProjection(updated);
    expect(results).toEqual([
      { type: 'cast.remove', id: unused.id },
      { type: 'keyframe.remove', id: keyframe.id, trackId: track.id },
      { type: 'behavior.binding.remove', id: binding.id },
    ]);
    expect(projection.project?.cast).not.toContainEqual(unused);
    expect(projection.project?.tracks).toEqual([]);
    expect(projection.project?.frameBehaviors).toEqual([]);
    expect(projection.definitions).toEqual(readStudioBridgeProjection(source).definitions);
    expect(projection.capabilities).toEqual({
      maxBatchActions: 32,
      validateBatch: true,
      duplicateProject: true,
      castCollections: true,
      projectTransfers: true,
      behaviorTrials: true,
      preparePlayerPackage: true,
      stageFrameExport: true,
      stageFrameExportAnimationToggle: true,
      explainPlayback: true,
      chartActivation: true,
      spriteActivation: true,
      spanBehaviorBindings: true,
      behaviorFaultPause: true,
      studioMessages: true,
      studioMessagePayloads: true,
      studioMessageGroups: true,
      studioMessageArguments: true,
      studioMessageBroadcast: true,
      studioMessagePropagation: true,
      studioMath: true,
      studioRandom: true,
      studioFloatPrecision: true,
      studioValueExpressions: true,
      studioDecimalState: true,
      studioLingoClock: true,
      studioDateObjects: true,
      studioNumericConversions: true,
      studioMessageOutput: true,
      studioShowVariables: true,
      studioScriptTrace: true,
      studioTimers: true,
      studioLingoTimeouts: true,
      studioTimerObjects: true,
      studioDrawings: true,
      studioRuntimeSprites: true,
      studioRuntimeBitmaps: true,
      studioRuntimeVectors: true,
      studioScorePuppets: true,
      studioMoveableSprites: true,
      studioGeometryValues: true,
      studioSpriteHits: true,
      studioSpriteInk: true,
      studioSpriteBackdropInk: true,
      studioSpriteColorInk: true,
      studioSpriteTrails: true,
      studioSpriteRegistration: true,
      studioSpriteTransforms: true,
      studioSpriteQuad: true,
      studioVectorShapes: true,
      studioCastFrames: true,
      studioPointerEvents: true,
      studioPlaySequences: true,
      studioMediaTransport: true,
      studioSoundMix: true,
      studioMediaRanges: true,
      studioMediaCues: true,
      studioMediaWaits: true,
      studioInputWaits: true,
      studioTempoFps: true,
      studioVideoTracks: true,
      studioDirectToStage: true,
      studioVectorDirectToStage: true,
      studioMediaCueReads: true,
      studioPanoramas: true,
      studioPanoramaScripts: true,
      studioAnimatedGifs: true,
      studioGifPalettes: true,
      studioRuntimeGifs: true,
      studioAudioFormats: ['audio/wav', 'audio/mpeg', 'audio/ogg', 'audio/flac'],
      studioScoreEffects: true,
      studioPictureTransitions: true,
      studioPalettes: true,
      studioPaletteTransitions: true,
      studioIndexedPng: true,
      studioBitmapConversion: true,
      studioScoreTransport: true,
      studioFrameNavigation: true,
      studioPlayContinuations: true,
      studioInputState: true,
      studioPrimaryScripts: true,
      studioKeyboardEvents: true,
      studioLingoKeyHandlers: true,
      studioKeyNavigation: true,
      studioLingoKeys: true,
      studioLingoBranches: true,
      studioLingoLoops: true,
      studioEditableFields: true,
      studioRichPaste: true,
      studioFieldFormats: true,
      studioEditShortCuts: true,
      studioTextHits: true,
      studioTextChunks: true,
      studioRichTextChunks: true,
      studioListCommands: true,
      studioPropertyLists: true,
      studioFieldScroll: true,
      studioFieldMetrics: true,
      studioTextPoints: true,
      studioBooleanExpressions: true,
      studioSpriteEditability: true,
      studioTextRuns: true,
      studioSpriteMotion: true,
      studioFunctions: true,
      studioLifecycle: true,
      studioSharedScripts: true,
      studioScriptInheritance: true,
      studioGlobals: true,
      spriteHighlights: true,
      replacePreview: true,
      replaceReady: true,
      scoreSignalResetRevision: true,
      scoreTransport: true,
      physicsEnableBodyId: true,
      exploreAdmission: true,
      decimalExploreValues: true,
      decimalPhysicsVectors: true,
      scheduleAdditionalSpan: true,
      authoringActions: expect.arrayContaining(['sprite.update', ...edits.map(({ type }) => type)]),
    });
  });

  it('preserves inert link names only on bounded Cast text runs', () => {
    const { graph } = fixture();
    const member = { id: id(), name: 'Glossary' };
    const write = (link: string, style?: object) =>
      applyStudioBridgeCommands(graph, {
        baseVersion: 9,
        actions: [
          {
            type: 'cast.upsert',
            member: {
              ...member,
              content: {
                kind: 'text',
                text: 'Hi 🪐',
                runs: [{ start: 3, end: 5, link }],
                ...(style && { style }),
              },
            },
          },
        ],
      });
    const link = '🪐'.repeat(64);
    const saved = readStudioBridgeProjection(write(link).graph);
    expect(saved.project?.cast.find((item) => item.id === member.id)?.content).toEqual({
      kind: 'text',
      text: 'Hi 🪐',
      runs: [{ start: 3, end: 5, link }],
    });
    for (const invalid of ['', ' Paris', 'Paris ', 'a\tb', 'a\u007fb', link + '!'])
      expect(() => write(invalid)).toThrow(expect.objectContaining({ status: 422 }));
    expect(() => write('Paris', { link: 'Paris' })).toThrow(
      expect.objectContaining({ status: 422 }),
    );
  });

  it('updates typed Cast styles and button references through the same authoring batch', () => {
    const { graph, actions, member, marker } = fixture();
    const source = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
    const styled = {
      ...member,
      content: {
        ...member.content,
        style: { fill: '#ffd023', stroke: 'transparent', strokeWidthPx: 1.5 },
      },
    };
    const button = {
      id: id(),
      name: 'Review',
      content: {
        kind: 'button',
        text: 'Open review',
        action: { kind: 'goto', markerId: marker.id },
      },
    };
    const text = {
      id: id(),
      name: 'Title',
      content: {
        kind: 'text',
        text: 'Ready',
        style: { color: '#123456', fontSizePx: 24, textAlign: 'right' },
      },
    };
    const send = (...members: unknown[]) =>
      applyStudioBridgeCommands(source, {
        baseVersion: 9,
        actions: members.map((member) => ({ type: 'cast.upsert', member })),
      });
    const saved = send(styled, button, text);
    const members = readStudioBridgeProjection(saved.graph).project!.cast;
    expect(members.find(({ id }) => id === member.id)).toEqual(styled);
    expect(members.slice(-2)).toEqual([button, text]);
    expect(getStudioProject(saved.graph)?.sprites).toEqual(getStudioProject(source)?.sprites);
    expect(() =>
      send({ ...button, content: { ...button.content, action: { kind: 'goto', markerId: id() } } }),
    ).toThrow(
      expect.objectContaining({
        status: 422,
        issues: [expect.objectContaining({ path: 'actions.0.member.content.action.markerId' })],
      }),
    );
    expect(() =>
      send(styled, { ...text, content: { ...text.content, style: { fontSizePx: 250 } } }),
    ).toThrow(
      expect.objectContaining({
        status: 422,
        issues: [expect.objectContaining({ path: 'actions.1.member.content.style.fontSizePx' })],
      }),
    );
    expect(
      readStudioBridgeProjection(source).project?.cast.find(({ id }) => id === member.id),
    ).toEqual(member);
  });

  it('sets and clears the Stage frame without exposing a mutable origin or creating a project on clear', () => {
    const { graph, actions } = fixture();
    const verb = 'stageFrame.set';
    const frame = { widthPx: 1920, heightPx: 1080, background: 'transparent' };
    const send = (current: Graph, frame: unknown) =>
      applyStudioBridgeCommands(current, { baseVersion: 9, actions: [{ type: verb, frame }] });
    const cleared = send(graph, null);
    expect(cleared.graph).toBe(graph);
    expect(cleared.results).toEqual([{ type: verb, id: graph.diagram.id }]);
    const framed = send(graph, frame);
    expect(readStudioBridgeProjection(framed.graph).project?.stageFrame).toEqual(frame);
    expect(framed.results).toEqual(cleared.results);
    expect(send(framed.graph, frame).graph).toBe(framed.graph);

    const initialized = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
    const modified = send(initialized, frame).graph;
    expect(send(modified, null).graph).toEqual(initialized);
    expect(() => send(initialized, { ...frame, xPx: 20 })).toThrow(
      expect.objectContaining({
        code: 'STUDIO_INVALID_INPUT',
        issues: [expect.objectContaining({ path: 'actions.0.frame.xPx' })],
      }),
    );
    expect(() => send(initialized, { ...frame, widthPx: 8193 })).toThrow(
      expect.objectContaining({
        code: 'STUDIO_INVALID',
        issues: [expect.objectContaining({ path: 'diagram.settings.studio.stageFrame.widthPx' })],
      }),
    );
    expect(() => send(initialized, undefined)).toThrow(
      expect.objectContaining({ code: 'STUDIO_INVALID_INPUT' }),
    );
    expect(readStudioBridgeProjection(initialized).project?.stageFrame).toBeUndefined();
  });

  it('sets all Score effect switches together and retains the original authoring data', () => {
    const { graph, actions } = fixture();
    const verb = 'scoreEffects.set';
    const send = (current: Graph, disabled: unknown) =>
      applyStudioBridgeCommands(current, { baseVersion: 9, actions: [{ type: verb, disabled }] });
    expect(send(graph, []).graph).toBe(graph);
    expect(getStudioProject(send(graph, ['cues']).graph)?.disabledScoreEffects).toEqual(['cues']);
    const initialized = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
    const { capabilities, project } = readStudioBridgeProjection(initialized);
    expect(capabilities.authoringActions).toContain(verb);
    expect(capabilities.studioScoreEffects).toBe(true);
    expect(project).not.toHaveProperty('disabledScoreEffects');
    const all = ['cues', 'frameCode', 'tempo', 'palette', 'transition', 'audio'];
    const muted = send(initialized, [...all].reverse());
    expect(muted.results).toEqual([{ type: verb, id: graph.diagram.id }]);
    expect(readStudioBridgeProjection(muted.graph).project).toEqual({
      ...project,
      disabledScoreEffects: all,
    });
    expect(send(muted.graph, all).graph).toBe(muted.graph);
    expect(readStudioBridgeProjection(send(muted.graph, []).graph).project).toEqual(project);
    for (const invalid of [
      null,
      false,
      'cues',
      ['tempo', 'tempo'],
      [0],
      ['sprite'],
      ['Cues'],
      new Array(1),
      [...all, 'audio'],
    ]) {
      expect(() => send(muted.graph, invalid)).toThrow(
        expect.objectContaining({
          status: 422,
          issues: [expect.objectContaining({ path: 'actions.0.disabled' })],
        }),
      );
    }
    expect(getStudioProject(muted.graph)?.disabledScoreEffects).toEqual(all);
  });

  it('replaces preset and decimal FPS points atomically on the same Score frame', () => {
    const { graph, actions } = fixture();
    const initialized = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
    const { capabilities, project } = readStudioBridgeProjection(initialized);
    expect(capabilities.studioTempoFps).toBe(true);
    const base = { id: id(), sceneId: project!.scenes[0].id, frame: 4 };
    const send = (current: Graph, ...values: object[]) =>
      applyStudioBridgeCommands(current, {
        baseVersion: 9,
        actions: values.map((value) => ({ type: 'tempo.upsert', point: { ...base, ...value } })),
      }).graph;
    const preset = send(initialized, { rate: 2 });
    const film = send(preset, { fps: 24 }, { fps: 29.97 });
    const original = readStudioBridgeProjection(film);
    expect(original.project?.tempoPoints).toEqual([{ ...base, fps: 29.97 }]);
    expect(send(film, { fps: 29.97 })).toBe(film);
    expect(send(film, { rate: 2 })).toEqual(preset);
    for (const invalid of [
      {},
      { rate: 2, fps: 24 },
      { rate: 3 },
      { fps: '24' },
      { fps: null },
      { fps: 0.999 },
      { fps: 3000.01 },
      { fps: 30, extra: 1 },
    ]) {
      expect(() => send(film, { fps: 60 }, invalid), JSON.stringify(invalid)).toThrow(
        expect.objectContaining({ status: 422 }),
      );
      expect(readStudioBridgeProjection(film)).toEqual(original);
    }
  });

  it('advertises and saves Stage layer order while preserving projects that omit the setting', () => {
    const { graph, actions, ball } = fixture();
    const verb = 'stageLayerOrder.set';
    const send = (current: Graph, order: unknown) =>
      applyStudioBridgeCommands(current, { baseVersion: 9, actions: [{ type: verb, order }] });
    const initialized = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
    const { capabilities, project } = readStudioBridgeProjection(initialized);
    expect(capabilities.authoringActions).toContain(verb);
    expect(project?.stageLayerOrder).toBe('score');
    expect(send(initialized, 'score').graph).toBe(initialized);

    const legacyProject = { ...getStudioProject(initialized)! };
    delete legacyProject.stageLayerOrder;
    const legacy = withStudioProject(initialized, legacyProject);
    expect(getStudioStageLayerOrder(getStudioProject(legacy))).toBe('sprite');
    expect(readStudioBridgeProjection(legacy).project).not.toHaveProperty('stageLayerOrder');
    expect(send(legacy, 'sprite').graph).toBe(legacy);
    const optedIn = send(legacy, 'score');
    expect(optedIn.results).toEqual([{ type: verb, id: graph.diagram.id }]);
    expect(getStudioProject(optedIn.graph)).toEqual({ ...legacyProject, stageLayerOrder: 'score' });

    const manual = send(optedIn.graph, 'sprite').graph;
    expect(readStudioBridgeProjection(manual).project?.stageLayerOrder).toBe('sprite');
    const reordered = applyStudioBridgeCommands(optedIn.graph, {
      baseVersion: 9,
      actions: [{ type: 'sprite.reorder', spriteId: ball, order: 'front' }],
    }).graph;
    expect(readStudioBridgeProjection(reordered).project?.stageLayerOrder).toBe('score');
    expect(getStudioProject(reordered)?.sprites.at(-1)?.id).toBe(ball);
    expect(() => send(manual, 'auto')).toThrow(
      expect.objectContaining({
        status: 422,
        issues: [expect.objectContaining({ path: 'actions.0.order' })],
      }),
    );
    expect(() =>
      validateStudioGraph({
        ...legacy,
        diagram: {
          ...legacy.diagram,
          settings: {
            ...legacy.diagram.settings,
            studio: { ...legacyProject, stageLayerOrder: null },
          },
        },
      }),
    ).toThrow(
      expect.objectContaining({
        issues: [expect.objectContaining({ path: 'diagram.settings.studio.stageLayerOrder' })],
      }),
    );
  });

  it('moves a channel within its scene without changing other scenes or attached spans', () => {
    const { graph, actions } = fixture();
    const initialized = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
    const original = getStudioProject(initialized)!;
    const [channel] = original.channels;
    const [span] = original.spans;
    const otherScene = { id: id(), name: 'Other scene', frameCount: 60 };
    const other = { id: id(), name: 'Other channel', sceneId: otherScene.id };
    const third = { id: id(), name: 'Third channel', sceneId: channel.sceneId };
    const prepared = withStudioProject(initialized, {
      ...original,
      scenes: [...original.scenes, otherScene],
      channels: [channel, other, third],
    });
    const move = (current: Graph, index: number, channelId = channel.id) =>
      applyStudioBridgeCommands(current, {
        baseVersion: 9,
        actions: [{ type: 'channel.move', channelId, index }],
      });
    expect(readStudioBridgeProjection(prepared).capabilities.authoringActions).toContain(
      'channel.move',
    );
    expect(move(prepared, 0).graph).toBe(prepared);
    const moved = move(prepared, 1);
    expect(moved.results).toEqual([{ type: 'channel.move', id: channel.id }]);
    expect(getStudioProject(moved.graph)?.channels).toEqual([third, other, channel]);
    expect(getStudioProject(moved.graph)?.spans).toContainEqual(span);
    expect(getStudioProject(moved.graph)?.tracks).toEqual(original.tracks);
    expect(move(moved.graph, 1).graph).toBe(moved.graph);
    expect(() => move(prepared, 2)).toThrow(expect.objectContaining({ status: 422 }));
    expect(() => move(prepared, 0.5)).toThrow(expect.objectContaining({ status: 422 }));
    expect(() => move(prepared, 0, id())).toThrow(expect.objectContaining({ status: 422 }));
  });

  it('reorders scenes and removes their authored timeline while keeping reusable sprites', () => {
    const { graph, actions, ball, marker, binding } = fixture();
    const followup = { id: id(), name: 'Dispatch', frameCount: 90 };
    const { graph: prepared } = applyStudioBridgeCommands(graph, { baseVersion: 9, actions });
    const { graph: moved } = applyStudioBridgeCommands(prepared, {
      baseVersion: 9,
      actions: [
        { type: 'scene.upsert', scene: followup },
        { type: 'scene.move', sceneId: followup.id, index: 0 },
      ],
    });
    expect(getStudioProject(moved)?.scenes.map(({ id }) => id)).toEqual([
      followup.id,
      marker.sceneId,
    ]);
    const remove = { type: 'scene.remove', sceneId: marker.sceneId };
    const { graph: removed, results } = applyStudioBridgeCommands(moved, {
      baseVersion: 9,
      actions: [remove],
    });
    const project = readStudioBridgeProjection(removed).project!;
    expect(results).toEqual([{ type: 'scene.remove', id: marker.sceneId }]);
    expect(project).toMatchObject({
      scenes: [followup],
      channels: [],
      spans: [],
      tracks: [],
      cues: [],
      frameBehaviors: [],
      markers: [],
    });
    expect(project.sprites).toEqual(getStudioProject(prepared)?.sprites);
    expect(project.bodies).toEqual(getStudioProject(prepared)?.bodies);
    expect(project.sprites.some(({ id }) => id === ball)).toBe(true);
    expect(getStudioProject(prepared)?.frameBehaviors).toMatchObject([binding]);
    expect(applyStudioBridgeCommands(removed, { baseVersion: 9, actions: [remove] }).graph).toBe(
      removed,
    );
  });

  it('prepares one editable project from an ordinary diagram and returns compact stable result IDs', () => {
    const {
      graph,
      actions,
      ball,
      second,
      member,
      chartSprite,
      node,
      keyframe,
      definition,
      binding,
    } = fixture();
    expect(readStudioBridgeProjection(graph)).toEqual({
      diagramId: graph.diagram.id,
      baseVersion: 9,
      capabilities: {
        authoringActions: expect.arrayContaining(['cast.upsert', 'sprite.place', 'scene.upsert']),
        maxBatchActions: 32,
        validateBatch: true,
        duplicateProject: true,
        castCollections: true,
        projectTransfers: true,
        behaviorTrials: true,
        preparePlayerPackage: true,
        stageFrameExport: true,
        stageFrameExportAnimationToggle: true,
        explainPlayback: true,
        chartActivation: true,
        spriteActivation: true,
        spanBehaviorBindings: true,
        behaviorFaultPause: true,
        studioMessages: true,
        studioMessagePayloads: true,
        studioMessageGroups: true,
        studioMessageArguments: true,
        studioMessageBroadcast: true,
        studioMessagePropagation: true,
        studioMath: true,
        studioRandom: true,
        studioFloatPrecision: true,
        studioValueExpressions: true,
        studioDecimalState: true,
        studioLingoClock: true,
        studioDateObjects: true,
        studioNumericConversions: true,
        studioMessageOutput: true,
        studioShowVariables: true,
        studioScriptTrace: true,
        studioTimers: true,
        studioLingoTimeouts: true,
        studioTimerObjects: true,
        studioDrawings: true,
        studioRuntimeSprites: true,
        studioRuntimeBitmaps: true,
        studioRuntimeVectors: true,
        studioScorePuppets: true,
        studioMoveableSprites: true,
        studioGeometryValues: true,
        studioSpriteHits: true,
        studioSpriteInk: true,
        studioSpriteBackdropInk: true,
        studioSpriteColorInk: true,
        studioSpriteTrails: true,
        studioSpriteRegistration: true,
        studioSpriteTransforms: true,
        studioSpriteQuad: true,
        studioVectorShapes: true,
        studioCastFrames: true,
        studioPointerEvents: true,
        studioPlaySequences: true,
        studioMediaTransport: true,
        studioSoundMix: true,
        studioMediaRanges: true,
        studioMediaCues: true,
        studioMediaWaits: true,
        studioInputWaits: true,
        studioTempoFps: true,
        studioVideoTracks: true,
        studioDirectToStage: true,
        studioVectorDirectToStage: true,
        studioMediaCueReads: true,
        studioPanoramas: true,
        studioPanoramaScripts: true,
        studioAnimatedGifs: true,
        studioGifPalettes: true,
        studioRuntimeGifs: true,
        studioAudioFormats: ['audio/wav', 'audio/mpeg', 'audio/ogg', 'audio/flac'],
        studioScoreEffects: true,
        studioPictureTransitions: true,
        studioPalettes: true,
        studioPaletteTransitions: true,
        studioIndexedPng: true,
        studioBitmapConversion: true,
        studioScoreTransport: true,
        studioFrameNavigation: true,
        studioPlayContinuations: true,
        studioInputState: true,
        studioPrimaryScripts: true,
        studioKeyboardEvents: true,
        studioLingoKeyHandlers: true,
        studioKeyNavigation: true,
        studioLingoKeys: true,
        studioLingoBranches: true,
        studioLingoLoops: true,
        studioEditableFields: true,
        studioRichPaste: true,
        studioFieldFormats: true,
        studioEditShortCuts: true,
        studioTextHits: true,
        studioTextChunks: true,
        studioRichTextChunks: true,
        studioListCommands: true,
        studioPropertyLists: true,
        studioFieldScroll: true,
        studioFieldMetrics: true,
        studioTextPoints: true,
        studioBooleanExpressions: true,
        studioSpriteEditability: true,
        studioTextRuns: true,
        studioSpriteMotion: true,
        studioFunctions: true,
        studioLifecycle: true,
        studioSharedScripts: true,
        studioScriptInheritance: true,
        studioGlobals: true,
        spriteHighlights: true,
        replacePreview: true,
        replaceReady: true,
        scoreSignalResetRevision: true,
        scoreTransport: true,
        physicsEnableBodyId: true,
        exploreAdmission: true,
        decimalExploreValues: true,
        decimalPhysicsVectors: true,
        scheduleAdditionalSpan: true,
      },
      project: null,
      definitions: [],
    });
    const { graph: next, results } = applyStudioBridgeCommands(graph, { baseVersion: 9, actions });
    expect(graph.diagram.settings.studio).toBeUndefined();
    expect(next.diagram.version).toBe(9);
    expect(next.nodes).toEqual([node]);
    const { project, definitions } = readStudioBridgeProjection(next);
    expect(project?.sprites).toMatchObject([
      { id: ball, castId: member.id, bodyId: project?.bodies?.[0].id },
      { id: second, castId: member.id, name: 'Second copy' },
      { id: chartSprite, nodeId: node.id },
    ]);
    expect(project?.tracks?.[0]).toMatchObject({ property: 'opacity', keyframes: [keyframe] });
    expect(project?.frameBehaviors).toMatchObject([binding]);
    expect(project?.bodies).toMatchObject([
      { type: 'dynamic', massKg: 4, restitution: 0.8, friction: 0.1, linearDamping: 0.3 },
    ]);
    expect(project?.physics?.gravityMps2).toBe(12);
    expect(definitions).toEqual([definition]);
    expect(canRunBehavior(graph.diagram.id, definition)).toBe(false);
    expect(results).toHaveLength(actions.length);
    expect(results.filter(({ type }) => type === 'keyframe.upsert')).toEqual([
      { type: 'keyframe.upsert', id: keyframe.id, trackId: project?.tracks?.[0].id },
    ]);
    expect(results.filter(({ type }) => type === 'physics.material.update')[0].id).toBe(
      project?.bodies?.[0].id,
    );
  });

  it('retains a linked body on repeated enable and updates keys by identity', () => {
    const { graph, actions, ball, keyframe } = fixture();
    const first = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
    const before = getStudioProject(first)!;
    const updated = applyStudioBridgeCommands(first, {
      baseVersion: 9,
      actions: [
        { type: 'physics.enable', spriteId: ball },
        {
          ...actions.find(({ type }) => type === 'keyframe.upsert'),
          keyframe: { ...keyframe, value: 0.25 },
        },
      ],
    });
    const after = getStudioProject(updated.graph)!;
    expect(after.bodies).toEqual(before.bodies);
    expect(after.tracks?.[0]).toEqual({
      ...before.tracks?.[0],
      keyframes: [{ ...keyframe, value: 0.25 }],
    });
    expect(updated.results[0].id).toBe(before.bodies?.[0].id);
    expect(() =>
      applyStudioBridgeCommands(first, { baseVersion: 9, actions: [actions[3]] }),
    ).toThrow(expect.objectContaining({ status: 409, code: 'STUDIO_ID_CONFLICT' }));
  });

  it('creates and references a caller-identified body in one batch without implicitly relinking sprites', () => {
    const { graph, actions, ball, second } = fixture();
    const bodyId = id();
    const scenario = { id: id(), name: 'Ball only', initialBodyIds: [bodyId] };
    const create = actions.map((action) =>
      action.type === 'physics.enable' ? { ...action, bodyId } : action,
    );
    const enable = (spriteId: string, requestedId: unknown) => ({
      type: 'physics.enable',
      spriteId,
      bodyId: requestedId,
    });
    const apply = (source: typeof graph, edits: unknown[]) =>
      applyStudioBridgeCommands(source, { baseVersion: 9, actions: edits });
    expect(() => apply(graph, [...create, enable(second, bodyId)])).toThrow(
      expect.objectContaining({ status: 409, code: 'STUDIO_ID_CONFLICT' }),
    );
    expect(graph.diagram.settings.studio).toBeUndefined();

    const updated = apply(graph, [
      ...create,
      { type: 'physics.body.update', bodyId, changes: { angularDamping: 0.4 } },
      { type: 'physics.link', spriteId: second, bodyId },
      { type: 'physics.scenario.upsert', scenario },
    ]);
    expect(updated.results).toContainEqual({ type: 'physics.enable', id: bodyId });
    expect(getStudioProject(updated.graph)).toMatchObject({
      bodies: [{ id: bodyId, angularDamping: 0.4 }],
      sprites: [{ id: ball, bodyId }, { id: second, bodyId }, expect.anything()],
      physicsScenarios: [scenario],
    });
    const repeated = apply(updated.graph, [enable(ball, bodyId)]);
    expect(repeated.graph).toBe(updated.graph);
    expect(repeated.results).toEqual([{ type: 'physics.enable', id: bodyId }]);
    expect(() => apply(updated.graph, [enable(ball, id())])).toThrow(
      expect.objectContaining({ status: 409, code: 'STUDIO_ID_CONFLICT' }),
    );
    expect(() => apply(updated.graph, [enable(ball, null)])).toThrow(
      expect.objectContaining({ status: 422, code: 'STUDIO_INVALID_INPUT' }),
    );
  });

  it('applies signed rotation and outgoing easing while protecting linked physics bodies', () => {
    const { graph, actions, second } = fixture();
    const first = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
    const project = getStudioProject(first)!;
    const span = {
      id: id(),
      spriteId: second,
      channelId: project.channels[0].id,
      firstFrame: 30,
      endFrame: 48,
    };
    const authored = { id: id(), frame: 2, value: -Math.PI * 2, easing: 'ease-out' };
    const input = {
      type: 'keyframe.upsert',
      spanId: span.id,
      property: 'rotation',
      keyframe: authored,
    };
    const send = (current: Graph, ...actions: unknown[]) =>
      applyStudioBridgeCommands(current, { baseVersion: 9, actions });
    const created = send(first, { type: 'span.upsert', span }, input);
    const trackId = created.results.at(-1)?.trackId;
    const track = (graph: Graph) =>
      getStudioProject(graph)?.tracks?.find(({ id }) => id === trackId);
    expect(track(created.graph)).toMatchObject({ property: 'rotation', keyframes: [authored] });
    const changed = send(created.graph, {
      ...input,
      keyframe: { id: authored.id, frame: 3, value: -Math.PI },
    });
    expect(track(changed.graph)?.keyframes).toEqual([{ ...authored, frame: 3, value: -Math.PI }]);
    const linear = send(changed.graph, { ...input, keyframe: { ...authored, easing: 'linear' } });
    expect(track(linear.graph)?.keyframes[0].easing).toBe('linear');
    expect(() =>
      send(created.graph, { ...input, keyframe: { ...authored, easing: 'bounce' } }),
    ).toThrow(
      expect.objectContaining({
        status: 422,
        issues: [expect.objectContaining({ path: 'actions.0.keyframe.easing' })],
      }),
    );
    expect(() =>
      send(created.graph, {
        ...input,
        spanId: project.spans[0].id,
        keyframe: { ...authored, id: id() },
      }),
    ).toThrow('Physics owns position, scale and rotation');
  });

  it('sets and removes saved Chart activation bindings through strict ordered actions', () => {
    const { graph, actions, node, marker } = fixture();
    const set = { type: 'chartBinding.set', nodeId: node.id, markerId: marker.id };
    const remove = { type: 'chartBinding.remove', nodeId: node.id };
    const command = (current: typeof graph, ...commands: unknown[]) =>
      applyStudioBridgeCommands(current, { baseVersion: 9, actions: commands });
    expect(command(graph, remove)).toEqual({
      graph,
      results: [{ type: remove.type, id: node.id }],
    });
    const linked = command(graph, ...actions, set);
    const [binding] = readStudioBridgeProjection(linked.graph).project!.chartBindings!;
    expect(binding).toMatchObject({
      nodeId: node.id,
      trigger: 'activate',
      action: { kind: 'goto', markerId: marker.id },
    });
    expect(linked.results.at(-1)).toEqual({ type: set.type, id: binding.id });
    expect(command(linked.graph, set).graph).toBe(linked.graph);
    const removed = command(linked.graph, remove);
    expect(removed.results).toEqual([{ type: remove.type, id: binding.id }]);
    expect(readStudioBridgeProjection(removed.graph).project!.chartBindings).toBeUndefined();

    for (const [invalid, path] of [
      [{ ...set, markerId: id() }, 'actions.0.markerId'],
      [{ ...set, nodeId: 'title alias' }, 'actions.0.nodeId'],
      [{ ...set, action: 'unrecognized' }, 'actions.0.action'],
      [{ ...remove, nodeId: id() }, 'actions.0.nodeId'],
    ] as const)
      expect(() => command(linked.graph, invalid)).toThrow(
        expect.objectContaining({ status: 422, issues: [expect.objectContaining({ path })] }),
      );
    expect(readStudioBridgeProjection(linked.graph).project!.chartBindings).toEqual([binding]);
  });

  it('applies ordered Score removals and rejects a referenced marker atomically', () => {
    const { graph, actions, marker } = fixture();
    const original = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
    const [cue] = getStudioProject(original)!.cues!;
    const removeMarker = { type: 'marker.remove', markerId: marker.id };
    const removeCue = { type: 'cue.remove', cueId: cue.id };
    const batch = (...actions: unknown[]) =>
      applyStudioBridgeCommands(original, { baseVersion: 9, actions });
    const markerEdit = { ...marker, frame: 32, name: 'After checkout' };
    expect(() => batch({ type: 'marker.upsert', marker: markerEdit }, removeMarker)).toThrow(
      expect.objectContaining({ status: 422, code: 'STUDIO_MARKER_IN_USE' }),
    );
    expect(getStudioProject(original)?.markers).toEqual([marker]);
    expect(getStudioProject(original)?.cues).toEqual([cue]);
    const result = batch(removeCue, removeMarker);
    expect(result.results).toEqual([
      { type: removeCue.type, id: cue.id },
      { type: removeMarker.type, id: marker.id },
    ]);
    const project = getStudioProject(result.graph);
    expect(project?.markers).toBeUndefined();
    expect(project?.cues).toBeUndefined();
    expect(
      applyStudioBridgeCommands(result.graph, {
        baseVersion: 9,
        actions: [removeMarker, removeCue],
      }).graph,
    ).toBe(result.graph);
    expect(() => batch({ ...removeMarker, markerId: 'old alias' })).toThrow(
      expect.objectContaining({ status: 422, code: 'STUDIO_INVALID_INPUT' }),
    );
  });

  it('rejects stale versions and invalid late commands without changing the saved input graph', () => {
    const { graph, actions, member } = fixture();
    const original = structuredClone(graph);
    expect(() => applyStudioBridgeCommands(graph, { actions })).toThrow(
      expect.objectContaining({ status: 428, code: 'VERSION_REQUIRED' }),
    );
    expect(() => applyStudioBridgeCommands(graph, { baseVersion: 8, actions })).toThrow(
      expect.objectContaining({ status: 409, code: 'VERSION_CONFLICT' }),
    );
    expect(() =>
      applyStudioBridgeCommands(graph, {
        baseVersion: 9,
        actions: [
          ...actions,
          {
            type: 'marker.upsert',
            marker: { id: id(), sceneId: id(), frame: 0, name: 'Missing scene' },
          },
        ],
      }),
    ).toThrow(expect.objectContaining({ status: 422, code: 'STUDIO_INVALID' }));
    expect(() =>
      applyStudioBridgeCommands(graph, {
        baseVersion: 9,
        actions: [
          {
            type: 'cast.upsert',
            member: { ...member, content: { kind: 'asset', url: 'https://example.test/asset' } },
          },
        ],
      }),
    ).toThrow(expect.objectContaining({ status: 422, code: 'STUDIO_INVALID_INPUT' }));
    expect(() =>
      applyStudioBridgeCommands(graph, {
        baseVersion: 9,
        actions: [{ type: 'node.update', title: 'Injected' }],
      }),
    ).toThrow(expect.objectContaining({ code: 'STUDIO_INVALID_INPUT' }));
    expect(graph).toEqual(original);
  });

  it('reads asset metadata without original bytes and protects opaque project versions', () => {
    const { graph, actions } = fixture();
    const asset = {
      id: id(),
      formatVersion: 1 as const,
      encoding: 'base64' as const,
      mime: 'image/png' as const,
      data: 'AA==',
      byteLength: 1,
      widthPx: 6,
      heightPx: 10,
      sha256: '0'.repeat(64),
    };
    const native = withStudioProject(graph, { ...emptyStudioProject(), assets: [asset] });
    const { data: _data, ...metadata } = asset;
    expect(readStudioBridgeProjection(native).project?.assets).toEqual([metadata]);
    graph.diagram.settings.studio = { schemaVersion: 8, opaque: 'preserve' };
    expect(() => readStudioBridgeProjection(graph)).toThrow(
      expect.objectContaining({ code: 'STUDIO_UNSUPPORTED_VERSION' }),
    );
    expect(() => applyStudioBridgeCommands(graph, { baseVersion: 9, actions })).toThrow(
      expect.objectContaining({ code: 'STUDIO_UNSUPPORTED_VERSION' }),
    );
    expect(graph.diagram.settings.studio).toEqual({ schemaVersion: 8, opaque: 'preserve' });
  });

  it('accepts a Cast button before it has an action and validates any assigned marker', () => {
    const { graph } = fixture();
    const member = { id: id(), name: 'Review button', content: { kind: 'button', text: 'Review' } };
    const edit = (content: unknown) =>
      applyStudioBridgeCommands(graph, {
        baseVersion: 9,
        actions: [{ type: 'cast.upsert', member: { ...member, content } }],
      }).graph;
    expect(getStudioProject(edit(member.content))?.cast).toContainEqual(member);
    expect(() => edit({ ...member.content, action: null })).toThrow(
      expect.objectContaining({ status: 422 }),
    );
    expect(() => edit({ ...member.content, action: { kind: 'goto', markerId: id() } })).toThrow(
      expect.objectContaining({
        status: 422,
        issues: [expect.objectContaining({ path: 'actions.0.member.content.action.markerId' })],
      }),
    );
  });

  it('releases only superseded Cast originals absent from the final ordered batch', () => {
    const { graph } = fixture();
    const assets = imageAssets();
    const [first, second, unrelated] = assets;
    const cast = [first, second].map(({ id: assetId }, index) => ({
      id: id(),
      name: `Image ${index}`,
      content: { kind: 'asset' as const, assetId },
    }));
    const native = withStudioProject(graph, { ...emptyStudioProject(), assets, cast });
    const assign = (member: (typeof cast)[number], assetId: string) => ({
      type: 'cast.upsert',
      member: { ...member, content: { kind: 'asset', assetId } },
    });
    const edit = (current: Graph, actions: unknown[]) =>
      applyStudioBridgeCommands(current, { baseVersion: 9, actions }).graph;
    expect(edit(native, [assign(cast[0], first.id)])).toBe(native);

    const swap = [assign(cast[0], second.id), assign(cast[1], first.id)];
    const swapped = edit(native, swap);
    expect(getStudioProject(swapped)?.cast.map(({ content }) => content)).toEqual([
      { kind: 'asset', assetId: second.id },
      { kind: 'asset', assetId: first.id },
    ]);
    expect(getStudioProject(swapped)?.assets).toEqual(assets);
    const shared = edit(swapped, [assign(cast[1], second.id)]);
    expect(getStudioProject(shared)?.assets).toEqual([second, unrelated]);

    const shape = (member: (typeof cast)[number]) => ({
      type: 'cast.upsert',
      member: { ...member, content: { kind: 'shape', shape: 'rectangle' } },
    });
    const kept = edit(shared, [shape(cast[0])]);
    expect(getStudioProject(kept)?.assets).toEqual([second, unrelated]);
    expect(getStudioProject(edit(kept, [shape(cast[1])]))?.assets).toEqual([unrelated]);
    expect(() => edit(native, [...swap, assign(cast[1], id())])).toThrow(
      expect.objectContaining({ status: 422 }),
    );
    expect(getStudioProject(native)?.assets).toEqual(assets);
    expect(getStudioProject(native)?.cast).toEqual(cast);
  });

  it('checks the dev opt-in and denies active room owners as well as read-only roles', () => {
    const { graph } = fixture();
    feature.enabled = false;
    try {
      expect(() => assertStudioBridgeAccess(graph.diagram.id)).toThrow(
        expect.objectContaining({ status: 404, code: 'STUDIO_COMMAND_UNAVAILABLE' }),
      );
    } finally {
      feature.enabled = true;
    }
    expect(() => assertStudioBridgeAccess(graph.diagram.id)).not.toThrow();
    for (const role of ['owner', 'viewer'] as const) {
      const release = collaborationPermissions.bind(graph.diagram.id, {
        role,
        check() {},
        hasSharedChanges: () => false,
      });
      try {
        expect(() => assertStudioBridgeAccess(graph.diagram.id)).toThrow(
          expect.objectContaining({ status: 403, code: 'STUDIO_SHARED_UNSUPPORTED' }),
        );
      } finally {
        release();
      }
    }
  });
});

it('keeps movie and whole-scene scripts separate from frame zero through authoring and detachment', () => {
  const { graph, actions } = fixture();
  const saved = applyStudioBridgeCommands(graph, { baseVersion: 9, actions }).graph;
  const sceneId = getStudioProject(saved)!.scenes[0].id;
  const targets = [
    { scope: 'movie', target: { movie: true }, kind: 'movieStarted' },
    { scope: 'scene', target: { sceneId }, kind: 'scenePrepared' },
    { scope: 'frame', target: { sceneId, frame: 0 }, kind: 'frameExited' },
  ].map(({ scope, target, kind }) => ({
    scope,
    target,
    definition: {
      id: 'binding-' + kind,
      name: kind,
      version: 4,
      source: `on ${kind}\n  signal score "seen"\nend`,
    },
    binding: { id: id(), definitionId: 'binding-' + kind, enabled: true, parameters: {} },
  }));
  const next = applyStudioBridgeCommands(saved, {
    baseVersion: 9,
    actions: targets.flatMap(({ scope, target, definition, binding }) => [
      { type: 'behavior.definition.upsert', scope, definition },
      { type: 'behavior.binding.upsert', target, binding },
    ]),
  }).graph;
  const project = getStudioProject(next)!;
  expect(project.movieBehaviors).toEqual([targets[0].binding]);
  expect(project.sceneBehaviors).toEqual([{ ...targets[1].binding, sceneId }]);
  expect(project.frameBehaviors).toContainEqual({ ...targets[2].binding, sceneId, frame: 0 });
  expect(canRunBehavior(graph.diagram.id, targets[0].definition)).toBe(false);
  for (const target of [
    { movie: false },
    { movie: true, sceneId },
    { movie: true, frame: 0 },
    { sceneId, spanId: id() },
  ]) {
    expect(() =>
      applyStudioBridgeCommands(next, {
        baseVersion: 9,
        actions: [{ type: 'behavior.binding.remove', target, bindingId: targets[0].binding.id }],
      }),
    ).toThrow();
  }
  const detached = applyStudioBridgeCommands(next, {
    baseVersion: 9,
    actions: targets.slice(0, 2).map(({ target, binding }) => ({
      type: 'behavior.binding.remove',
      target,
      bindingId: binding.id,
    })),
  }).graph;
  const after = getStudioProject(detached)!;
  expect(after.movieBehaviors ?? []).toEqual([]);
  expect(after.sceneBehaviors ?? []).toEqual([]);
  expect(after.frameBehaviors).toEqual(project.frameBehaviors);
});
