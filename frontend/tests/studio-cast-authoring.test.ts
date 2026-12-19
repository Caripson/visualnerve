import { afterEach, expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import {
  addStudioKeyframe,
  addStudioSpan,
  placeStudioMember,
  removeStudioSprite,
  updateStudioSprite,
  withStudioProject,
} from '../src/studio/authoring';
import {
  saveStudioBehaviorDefinition,
  setStudioBehaviorBinding,
} from '../src/studio/behavior-authoring';
import {
  addStudioStageMember,
  updateStudioCastContent,
  upsertStudioCastMember,
} from '../src/studio/cast-authoring';
import {
  createStudioCastCollection,
  importStudioCastCollection,
} from '../src/studio/cast-collections';
import {
  emptyStudioProject,
  getStudioProject,
  validateStudioCastContent,
  type CastContent,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { drawStudioShape } from '../src/studio/physics-authoring';
import { removeStudioMarker, removeStudioScene } from '../src/studio/score-authoring';
import { decodeProjectTransfer, encodeProjectTransfer } from '../src/studio/transfer';

vi.mock(import('../src/studio/feature'), async (load) => ({
  ...(await load()),
  studioEnabled: true,
}));

const id = () => crypto.randomUUID();
const position = { xPx: 20, yPx: 30, widthPx: 90, heightPx: 60 };

function fixture() {
  const scene = { id: id(), name: 'Intro', frameCount: 60 };
  const other = { id: id(), name: 'Details', frameCount: 60 };
  const channel = { id: id(), name: 'Stage text', sceneId: scene.id };
  const marker = { id: id(), name: 'Start', sceneId: scene.id, frame: 0 };
  const otherMarker = { id: id(), name: 'Open details', sceneId: other.id, frame: 0 };
  const graph = withStudioProject(blankGraph('Stage editor'), {
    ...emptyStudioProject(),
    scenes: [scene, other],
    channels: [channel],
    markers: [marker, otherMarker],
  });
  return { graph, scene, channel, marker, otherMarker };
}

afterEach(() => useEditor.getState().setGraph(null));

it('keeps Matte local to a placement and clears it when the new artwork no longer supports it', () => {
  const first = addStudioStageMember(fixture().graph, {
    name: 'Marker',
    content: { kind: 'shape', shape: 'ellipse' },
    position,
  });
  const second = placeStudioMember(first.graph, first.castId, position, { matte: true });
  const before = getStudioProject(second.graph)!;
  expect(before.sprites.map(({ matte }) => matte)).toEqual([undefined, true]);
  const changed = updateStudioCastContent(second.graph, first.castId, {
    kind: 'shape',
    shape: 'rectangle',
  });
  expect(getStudioProject(changed)?.sprites).toEqual(before.sprites);
  const caption = addStudioStageMember(changed, {
    name: 'Caption',
    content: { kind: 'text', text: 'Start' },
    position,
  });
  const reassigned = updateStudioSprite(caption.graph, second.spriteId, { castId: caption.castId });
  expect(getStudioProject(reassigned)!.sprites[1]).not.toHaveProperty('matte');
  for (const matte of [true, false])
    expect(() => updateStudioSprite(reassigned, second.spriteId, { matte })).toThrow(
      'Matte requires a shape or PNG',
    );
  expect(() =>
    updateStudioSprite(changed, second.spriteId, { matte: 'false' as unknown as boolean }),
  ).toThrow('Matte must be a boolean');
  const replaced = updateStudioCastContent(changed, first.castId, { kind: 'text', text: 'Note' });
  expect(getStudioProject(replaced)?.sprites[1]).not.toHaveProperty('matte');
  expect(before.sprites[1]).toHaveProperty('matte', true);
});

it('creates a Stage member and its first sprite together and edits shared content through undo and transfer', () => {
  const legacy = blankGraph('Blank Stage');
  const shape = addStudioStageMember(legacy, {
    name: '  Highlight  ',
    content: {
      kind: 'shape',
      shape: 'rectangle',
      style: { fill: 'transparent', stroke: '#c42329', strokeWidthPx: 2.5 },
    },
    position,
  });
  expect(getStudioProject(legacy)).toBeUndefined();
  expect(getStudioProject(shape.graph)).toMatchObject({
    scenes: [],
    spans: [],
    cast: [{ id: shape.castId, name: 'Highlight', content: { style: { strokeWidthPx: 2.5 } } }],
    sprites: [
      { id: shape.spriteId, castId: shape.castId, transform: { ...position, rotationRad: 0 } },
    ],
  });

  const { graph, channel } = fixture();
  const first = addStudioStageMember(graph, {
    name: 'Shared title',
    content: { kind: 'text', text: 'Start' },
    position,
  });
  const second = placeStudioMember(
    first.graph,
    first.castId,
    { ...position, xPx: 180, widthPx: 140 },
    { name: 'Wide copy' },
  );
  const timed = addStudioSpan(second.graph, first.spriteId, channel.id);
  const animated = addStudioKeyframe(timed.graph, timed.spanId, 'opacity', {
    frame: 12,
    value: 0.6,
  });
  const saved = getStudioProject(animated)!;
  const styled: CastContent = {
    kind: 'text',
    text: 'Updated',
    intrinsicSize: { widthPx: position.widthPx, heightPx: position.heightPx },
    style: {
      color: '#1244Aa',
      fontSizePx: 24.5,
      fontWeight: 'bold',
      fontStyle: 'italic',
      textAlign: 'center',
    },
  };
  useEditor.getState().setGraph(animated);
  useEditor
    .getState()
    .command('Edit Cast title', (current) =>
      updateStudioCastContent(current, first.castId, styled),
    );
  const edited = useEditor.getState().graph!;
  const updated = getStudioProject(edited)!;
  expect(updated.cast[0]).toEqual({ ...saved.cast[0], content: styled });
  expect(updated.sprites).toEqual(saved.sprites);
  expect(updated.spans).toEqual(saved.spans);
  expect(updated.tracks).toEqual(saved.tracks);
  useEditor.getState().undo();
  expect(getStudioProject(useEditor.getState().graph!)).toEqual(saved);
  useEditor.getState().redo();
  const reopened = decodeProjectTransfer(
    JSON.parse(JSON.stringify(encodeProjectTransfer(useEditor.getState().graph!))),
  );
  expect(getStudioProject(reopened)).toEqual(updated);
});

it('keeps per-sprite playback editing through text changes and duplication until the shared setting changes', () => {
  const { graph } = fixture();
  const content = { kind: 'text' as const, text: 'Location', editable: true };
  const first = addStudioStageMember(graph, { name: 'Shared', content, position });
  const second = placeStudioMember(first.graph, first.castId, position);
  const other = addStudioStageMember(second.graph, { name: 'Other', content, position });
  const changed = updateStudioSprite(
    updateStudioSprite(other.graph, first.spriteId, { editable: false, locked: true }),
    other.spriteId,
    { editable: false },
  );
  const edited = updateStudioCastContent(changed, first.castId, {
    ...content,
    text: 'City',
    autoTab: false,
  });
  const flags = (current: typeof graph) =>
    getStudioProject(current)!.sprites.map(({ editable }) => editable);
  expect(flags(edited)).toEqual([false, undefined, false]);
  expect(flags(decodeProjectTransfer(encodeProjectTransfer(edited)))).toEqual(flags(edited));
  expect(flags(remapStudioGraph(edited, new Map(), { clone: true }))).toEqual(flags(edited));
  const reset = updateStudioCastContent(edited, first.castId, { ...content, editable: false });
  expect(flags(reset)).toEqual([undefined, undefined, false]);
  expect(getStudioProject(reset)!.sprites[0].locked).toBe(true);
  const enabled = updateStudioSprite(reset, second.spriteId, { editable: true });
  expect(flags(updateStudioCastContent(enabled, first.castId, content))).toEqual([
    undefined,
    undefined,
    false,
  ]);
  expect(flags(updateStudioSprite(enabled, second.spriteId, { castId: other.castId }))).toEqual([
    undefined,
    undefined,
    false,
  ]);
  expect(
    flags(updateStudioSprite(enabled, second.spriteId, { castId: other.castId, editable: false })),
  ).toEqual([undefined, false, false]);
});

it('protects a sibling field when removing, clearing or moving its only declared placement', () => {
  const { graph } = fixture();
  const content = { kind: 'text' as const, text: 'City' };
  const first = addStudioStageMember(graph, { name: 'Shared', content, position });
  const second = placeStudioMember(first.graph, first.castId, position);
  const other = addStudioStageMember(second.graph, { name: 'Other', content, position });
  const declared = updateStudioSprite(other.graph, second.spriteId, { editable: true });
  const attach = (statement: string) => {
    const definition = {
      id: id(),
      name: 'Check city',
      version: 4,
      source: `on spriteActivated\n  ${statement}\nend`,
    };
    return setStudioBehaviorBinding(
      saveStudioBehaviorDefinition(declared, 'sprite', definition),
      { spriteId: first.spriteId },
      { id: id(), definitionId: definition.id, enabled: true, parameters: {} },
    );
  };
  const bound = attach(`local check as boolean = fieldEditable("${first.spriteId}")`);
  const protectedField = /editable field reference/;
  expect(() =>
    removeStudioSprite(attach('set editable of sprite to true'), second.spriteId),
  ).toThrow(protectedField);
  expect(() =>
    removeStudioSprite(
      attach('local check as boolean = fieldEditable(event.spriteId)'),
      second.spriteId,
    ),
  ).toThrow(protectedField);
  expect(() => removeStudioSprite(bound, second.spriteId)).toThrow(protectedField);
  expect(() => updateStudioSprite(bound, second.spriteId, { editable: null })).toThrow(
    protectedField,
  );
  expect(() => updateStudioSprite(bound, second.spriteId, { castId: other.castId })).toThrow(
    protectedField,
  );
  expect(() =>
    updateStudioCastContent(bound, first.castId, { kind: 'button', text: 'Go' }),
  ).toThrow(protectedField);
  const preserved = updateStudioSprite(bound, first.spriteId, { editable: false });
  expect(() => removeStudioSprite(preserved, second.spriteId)).not.toThrow();
});

it('keeps exact-frame placement inside the available gap on the selected channel', () => {
  const { graph, channel } = fixture();
  const original = addStudioStageMember(graph, {
    name: 'Shared title',
    content: { kind: 'text', text: 'Start' },
    position,
  });
  const occupied = addStudioSpan(original.graph, original.spriteId, channel.id, 12);
  useEditor.getState().setGraph(occupied.graph);
  useEditor.getState().command('Place Cast member in Score', (current) => {
    const placed = placeStudioMember(current, original.castId, position);
    return addStudioSpan(placed.graph, placed.spriteId, channel.id, 7).graph;
  });
  const placed = getStudioProject(useEditor.getState().graph!)!;
  expect(placed.spans).toEqual([
    expect.objectContaining({ id: occupied.spanId, firstFrame: 12, endFrame: 42 }),
    expect.objectContaining({
      channelId: channel.id,
      firstFrame: 7,
      endFrame: 12,
      spriteId: placed.sprites[1].id,
    }),
  ]);
  const invalid = placeStudioMember(useEditor.getState().graph!, original.castId, position);
  expect(() => addStudioSpan(invalid.graph, invalid.spriteId, channel.id, 11)).toThrow('occupied');
  expect(() => addStudioSpan(invalid.graph, invalid.spriteId, channel.id, 60)).toThrow(
    'within the Score scene',
  );
  useEditor.getState().undo();
  expect(getStudioProject(useEditor.getState().graph!)).toEqual(getStudioProject(occupied.graph));
});

const stageContents = [
  { kind: 'shape', shape: 'ellipse' },
  { kind: 'text', text: 'Opening note' },
  { kind: 'button', text: 'Continue' },
] as const;

it.each(stageContents)(
  'reuses the original size of a drawn $kind after resizing, removal and transfer',
  (content) => {
    const intrinsicSize = { widthPx: content.kind === 'shape' ? 65.5 : 126.25, heightPx: 65.5 };
    const bounds = { ...position, ...intrinsicSize };
    const graph = blankGraph('Cast original');
    const drawn =
      content.kind === 'shape'
        ? drawStudioShape(graph, 'circle', bounds)
        : addStudioStageMember(graph, { name: 'Reusable artwork', content, position: bounds });
    const authored = getStudioProject(drawn.graph)!;
    const [member] = authored.cast;
    const [sprite] = authored.sprites;
    expect(member.content).toEqual({ ...content, intrinsicSize });

    const resized = updateStudioSprite(drawn.graph, sprite.id, {
      transform: { ...sprite.transform, widthPx: 90, heightPx: 110 },
    });
    expect(getStudioProject(resized)!.cast).toEqual(authored.cast);
    const atCenter = { xPx: 100, yPx: 100, anchor: 'center' as const };
    const second = placeStudioMember(resized, member.id, { ...atCenter, widthPx: 49 });
    expect(getStudioProject(second.graph)!.sprites.at(-1)?.transform).toEqual({
      xPx: 75.5,
      yPx: 67.25,
      widthPx: 49,
      heightPx: 65.5,
      rotationRad: 0,
    });
    const removed = removeStudioSprite(resized, sprite.id);
    const reopened = decodeProjectTransfer(
      JSON.parse(JSON.stringify(encodeProjectTransfer(removed))),
    );
    expect(getStudioProject(reopened)!.cast).toEqual(authored.cast);
    expect(
      getStudioProject(placeStudioMember(reopened, member.id, atCenter).graph)!.sprites[0]
        .transform,
    ).toMatchObject(intrinsicSize);

    const collection = createStudioCastCollection(reopened, 'Reusable artwork', {
      memberIds: [member.id],
      behaviorIds: [],
    });
    const destination = importStudioCastCollection(blankGraph('Another project'), collection, {
      memberIds: [member.id],
      behaviorIds: [],
    }).graph;
    const [reused] = getStudioProject(destination)!.cast;
    expect(reused.content).toEqual(member.content);
    expect(
      getStudioProject(placeStudioMember(destination, reused.id, atCenter).graph)!.sprites[0]
        .transform,
    ).toMatchObject(intrinsicSize);
  },
);

it.each(stageContents)(
  'keeps legacy $kind placement defaults without inferring an original size',
  (content) => {
    const { graph } = fixture();
    const castId = id();
    const catalog = upsertStudioCastMember(graph, { id: castId, name: 'Legacy artwork', content });
    const original = placeStudioMember(catalog, castId, position);
    const placement = { xPx: 100, yPx: 50 };
    const second = placeStudioMember(original.graph, castId, placement);
    expect(getStudioProject(second.graph)!.sprites.at(-1)?.transform).toMatchObject({
      ...placement,
      widthPx: position.widthPx,
      heightPx: position.heightPx,
    });
    const removed = removeStudioSprite(original.graph, original.spriteId);
    const withoutReference = getStudioProject(placeStudioMember(removed, castId, placement).graph)!;
    expect(withoutReference.sprites[0].transform).toMatchObject({
      ...placement,
      widthPx: 180,
      heightPx: 80,
    });
    expect(withoutReference.cast[0].content).toEqual(content);
  },
);

it('saves and clears an individual sprite color with Undo, Redo and project transfer', () => {
  const { graph, channel } = fixture();
  const first = addStudioStageMember(graph, {
    name: 'Shared panel',
    content: { kind: 'shape', shape: 'rectangle', style: { fill: '#123456' } },
    position,
  });
  const second = placeStudioMember(first.graph, first.castId, { ...position, xPx: 130 });
  const timed = addStudioSpan(second.graph, first.spriteId, channel.id);
  const locked = updateStudioSprite(timed.graph, first.spriteId, { locked: true });
  const original = getStudioProject(locked)!;
  useEditor.getState().setGraph(locked);
  useEditor
    .getState()
    .command('Set sprite color', (current) =>
      updateStudioSprite(current, first.spriteId, { color: '#A04F30' }),
    );
  const captured = useEditor.getState().graph!;
  const colored = getStudioProject(captured)!;
  expect(colored).toEqual({
    ...original,
    sprites: [{ ...original.sprites[0], color: '#A04F30' }, original.sprites[1]],
  });
  expect(updateStudioSprite(captured, first.spriteId, { color: '#A04F30' })).toBe(captured);
  useEditor.getState().undo();
  expect(getStudioProject(useEditor.getState().graph!)).toEqual(original);
  useEditor.getState().redo();
  const reopened = decodeProjectTransfer(
    JSON.parse(JSON.stringify(encodeProjectTransfer(useEditor.getState().graph!))),
  );
  expect(getStudioProject(reopened)).toEqual(colored);

  const edited = updateStudioSprite(reopened, first.spriteId, { opacity: 0.5 });
  expect(getStudioProject(edited)!.sprites[0].color).toBe('#A04F30');
  const cleared = updateStudioSprite(edited, first.spriteId, { color: null });
  expect(getStudioProject(cleared)!.sprites[0]).toEqual({ ...original.sprites[0], opacity: 0.5 });
  expect(updateStudioSprite(cleared, first.spriteId, { color: null })).toBe(cleared);
  expect(getStudioProject(captured)!.sprites[0].color).toBe('#A04F30');
});

it('validates saved colors and keeps the existing Cast replacement behavior', () => {
  const { graph, castId, spriteId } = drawStudioShape(
    blankGraph('Color validation'),
    'rectangle',
    position,
  );
  expect(() => updateStudioSprite(graph, spriteId, { color: '#f80' })).toThrow(
    expect.objectContaining({
      code: 'STUDIO_INVALID',
      issues: [expect.objectContaining({ path: 'diagram.settings.studio.sprites.0.color' })],
    }),
  );
  const colored = updateStudioSprite(graph, spriteId, { color: '#ff8800' });
  const retyped = updateStudioCastContent(colored, castId, { kind: 'text', text: 'Replacement' });
  expect(() => updateStudioSprite(retyped, spriteId, { color: '#345678' })).toThrow(
    'Only shapes, images and videos can have a sprite color.',
  );
  expect(getStudioProject(retyped)!.sprites[0].color).toBe('#ff8800');
  expect(
    getStudioProject(updateStudioSprite(retyped, spriteId, { color: null }))!.sprites[0],
  ).not.toHaveProperty('color');
});

it('keeps Cast buttons on their canonical marker through copy and protects their references during removal', () => {
  const { graph, scene, marker, otherMarker } = fixture();
  const { graph: linked, castId } = addStudioStageMember(graph, {
    name: 'Read more',
    content: { kind: 'button', text: 'Open', action: { kind: 'goto', markerId: marker.id } },
    position,
  });
  const clone = getStudioProject(remapStudioGraph(linked, new Map(), { clone: true }))!;
  expect(clone.cast[0]).toMatchObject({
    id: expect.any(String),
    content: { kind: 'button', action: { kind: 'goto', markerId: clone.markers![0].id } },
  });
  expect(clone.cast[0].id).not.toBe(castId);
  expect(clone.markers![0].id).not.toBe(marker.id);
  expect(clone.sprites[0].castId).toBe(clone.cast[0].id);
  expect(() => removeStudioMarker(linked, marker.id)).toThrow('Cast button “Read more”');
  expect(() => removeStudioScene(linked, scene.id)).toThrow('Cast button “Read more”');

  const retargeted = updateStudioCastContent(linked, castId, {
    kind: 'button',
    text: 'Open details',
    action: { kind: 'goto', markerId: otherMarker.id },
  });
  const removed = removeStudioScene(retargeted, scene.id);
  expect(getStudioProject(removed)?.cast).toEqual(getStudioProject(retargeted)?.cast);
  expect(getStudioProject(removed)?.sprites).toEqual(getStudioProject(linked)?.sprites);
  expect(getStudioProject(removed)?.markers).toEqual([otherMarker]);
  expect(() =>
    updateStudioCastContent(removed, castId, {
      kind: 'button',
      text: 'Orphan',
      action: { kind: 'goto', markerId: marker.id },
    }),
  ).toThrow('missing Score marker');
});

it('rejects invalid Cast style values and button targets at their exact fields', () => {
  const malformed = [
    [{ kind: 'text', text: 'A', style: { color: 'transparent' } }, 'style.color'],
    [{ kind: 'text', text: 'A', style: { fontSizePx: 193 } }, 'style.fontSizePx'],
    [{ kind: 'text', text: 'A', style: { fontWeight: 'light' } }, 'style.fontWeight'],
    [{ kind: 'text', text: 'A', style: { fontStyle: 'oblique' } }, 'style.fontStyle'],
    [{ kind: 'text', text: 'A', style: { textAlign: 'justify' } }, 'style.textAlign'],
    [{ kind: 'shape', shape: 'ellipse', style: { fill: '#fff' } }, 'style.fill'],
    [{ kind: 'shape', shape: 'ellipse', style: { stroke: 'red' } }, 'style.stroke'],
    [{ kind: 'shape', shape: 'ellipse', style: { strokeWidthPx: -0.5 } }, 'style.strokeWidthPx'],
    [{ kind: 'shape', shape: 'ellipse', style: { strokeWidthPx: 65 } }, 'style.strokeWidthPx'],
    [{ kind: 'shape', shape: 'ellipse', intrinsicSize: { widthPx: 50 } }, 'intrinsicSize'],
    [
      { kind: 'shape', shape: 'ellipse', intrinsicSize: { widthPx: 0, heightPx: 50 } },
      'intrinsicSize.widthPx',
    ],
    [
      { kind: 'shape', shape: 'ellipse', intrinsicSize: { widthPx: 50, heightPx: Infinity } },
      'intrinsicSize.heightPx',
    ],
    [{ kind: 'shape', shape: 'ellipse', intrinsicSize: null }, 'intrinsicSize'],
    [{ kind: 'text', text: 'A', intrinsicSize: { widthPx: 100 } }, 'intrinsicSize'],
    [
      { kind: 'text', text: 'A', intrinsicSize: { widthPx: 100, heightPx: 40, units: 'px' } },
      'intrinsicSize.units',
    ],
    [
      { kind: 'button', text: 'Open', intrinsicSize: { widthPx: 100, heightPx: 0 } },
      'intrinsicSize.heightPx',
    ],
    [{ kind: 'button', text: '  ', action: { kind: 'goto', markerId: id() } }, 'text'],
    [{ kind: 'button', text: 'Open', action: { kind: 'loop', markerId: id() } }, 'action.kind'],
    [
      { kind: 'button', text: 'Open', action: { kind: 'goto', markerId: 'old name' } },
      'action.markerId',
    ],
  ] as const;
  for (const [content, field] of malformed)
    expect(() => validateStudioCastContent(content, 'content')).toThrow(
      expect.objectContaining({
        code: 'STUDIO_INVALID',
        issues: [expect.objectContaining({ path: `content.${field}` })],
      }),
    );
  expect(() =>
    validateStudioCastContent(
      { kind: 'text', text: 'A', style: { color: '#1244AA', fontSizePx: 6 } },
      'content',
    ),
  ).not.toThrow();
  expect(() =>
    validateStudioCastContent(
      { kind: 'shape', shape: 'rectangle', style: { fill: 'transparent', strokeWidthPx: 64 } },
      'content',
    ),
  ).not.toThrow();
});
