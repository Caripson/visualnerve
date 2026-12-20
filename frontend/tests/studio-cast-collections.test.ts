import { createHash } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import {
  getBehaviorLibrary,
  setBehaviorLibrary,
  type BehaviorDefinition,
} from '../src/behaviors/document';
import { approveBehaviorSource, canRunBehavior, resetBehaviorTrust } from '../src/behaviors/trust';
import { compileStudioBehavior } from '../src/behaviors/language';
import { blankGraph } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import { withStudioProject } from '../src/studio/authoring';
import { updateStudioCastContent } from '../src/studio/cast-authoring';
import { studioCastBehaviors } from '../src/studio/cast-behaviors';
import {
  createStudioCastCollection,
  importStudioCastCollection,
  previewStudioCastCollectionImport,
  readStudioCastCollections,
  studioCastCollectionImportReview,
  validateStudioCastCollection,
} from '../src/studio/cast-collections';
import { emptyStudioProject, getStudioProject, type StudioAssetV1 } from '../src/studio/document';
import type { StudioMediaAssetV1 } from '../src/studio/media-definition';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { decodeProjectTransfer, encodeProjectTransfer } from '../src/studio/transfer';

vi.mock(import('../src/studio/feature'), async (load) => ({
  ...(await load()),
  studioEnabled: true,
}));

const id = () => crypto.randomUUID();
const bytes =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const wavBytes = 'UklGRiwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQgAAACAgICAgICAgA==';

function fixture() {
  const sceneId = id();
  const otherSceneId = id();
  const markerId = id();
  const otherMarkerId = id();
  const asset: StudioAssetV1 = {
    id: id(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data: bytes,
    byteLength: Buffer.from(bytes, 'base64').length,
    sha256: createHash('sha256').update(Buffer.from(bytes, 'base64')).digest('hex'),
    widthPx: 1,
    heightPx: 1,
  };
  const media = {
    id: id(),
    kind: 'audio' as const,
    formatVersion: 1 as const,
    mime: 'audio/wav' as const,
    encoding: 'base64' as const,
    data: wavBytes,
    sha256: createHash('sha256').update(Buffer.from(wavBytes, 'base64')).digest('hex'),
    byteLength: Buffer.from(wavBytes, 'base64').length,
    durationMs: 1,
  };
  const project = {
    ...emptyStudioProject(),
    scenes: [
      { id: sceneId, name: 'Opening', frameCount: 20 },
      { id: otherSceneId, name: 'Details', frameCount: 20 },
    ],
    markers: [
      { id: markerId, name: 'Start', sceneId, frame: 2 },
      { id: otherMarkerId, name: 'Start', sceneId: otherSceneId, frame: 3 },
    ],
    assets: [asset],
    mediaAssets: [media],
    cast: [
      { id: id(), name: 'Logo', content: { kind: 'asset' as const, assetId: asset.id } },
      { id: id(), name: 'Logo background', content: { kind: 'asset' as const, assetId: asset.id } },
      {
        id: id(),
        name: 'Read more',
        content: {
          kind: 'button' as const,
          text: 'Read',
          action: { kind: 'goto' as const, markerId },
        },
      },
      {
        id: id(),
        name: 'Next',
        content: {
          kind: 'button' as const,
          text: 'Next',
          action: { kind: 'goto' as const, markerId: otherMarkerId },
        },
      },
      { id: id(), name: 'Sound', content: { kind: 'media' as const, assetId: media.id } },
      { id: id(), name: 'Omitted', content: { kind: 'text' as const, text: 'Do not copy' } },
    ],
  };
  const definitions: BehaviorDefinition[] = [
    {
      id: id(),
      name: 'Read more',
      version: 4,
      source:
        'parameter destination as text\nparameter recipient as text\non spriteActivated\n  send "ready" to sprite recipient\n  go to marker destination\nend',
      draftSource: 'on spriteActivated\n  apply impulse 1 4 to body "draft-body"\nend',
    },
    {
      id: id(),
      name: 'Queue notice',
      version: 2,
      source: 'parameter receiver as node\non queueChanged\n  send "ready" to node receiver\nend',
    },
    { id: id(), name: 'Future source', version: 90, source: 'Future language remains editable.' },
  ];
  const graph = setBehaviorLibrary(withStudioProject(blankGraph('Source project'), project), {
    definitions,
    bindings: [],
  });
  const selection = {
    memberIds: project.cast.slice(0, -1).map(({ id }) => id),
    behaviorIds: definitions.map(({ id }) => id),
  };
  return { graph, project, definitions, selection };
}

afterEach(() => {
  useEditor.getState().setGraph(null);
  resetBehaviorTrust();
});

it('keeps only an explicit selection and previews external references and name conflicts', () => {
  const { graph, project, definitions, selection } = fixture();
  const collection = createStudioCastCollection(graph, '  Reusable parts  ', selection);
  expect(collection.name).toBe('Reusable parts');
  expect(collection.members).toEqual(project.cast.slice(0, -1));
  expect(collection.assets).toEqual(project.assets);
  expect(collection.mediaAssets).toEqual(project.mediaAssets);
  expect(collection.markers).toEqual(project.markers.map(({ id, name }) => ({ id, name })));
  expect(collection.behaviors).toEqual(definitions);
  expect(collection).not.toHaveProperty('scenes');
  expect(collection).not.toHaveProperty('bindings');
  expect(
    readStudioCastCollections(
      JSON.parse(JSON.stringify({ formatVersion: 1, collections: [collection] })),
    ),
  ).toEqual([collection]);

  const target = setBehaviorLibrary(
    withStudioProject(blankGraph('Target project'), {
      ...emptyStudioProject(),
      cast: [{ id: id(), name: 'logo', content: { kind: 'text', text: 'Already here' } }],
    }),
    { definitions: [{ ...definitions[0], name: 'read more' }], bindings: [] },
  );
  const preview = previewStudioCastCollectionImport(target, collection, selection);
  expect(preview.members[0].name).toBe('Logo (2)');
  expect(preview.members[2].marker).toEqual(collection.markers[0]);
  expect(preview.behaviors[0]).toMatchObject({
    name: 'Read more (2)',
    references: expect.arrayContaining([
      { kind: 'marker', name: 'destination' },
      { kind: 'sprite', name: 'recipient' },
      { kind: 'body', name: 'draft-body', value: 'draft-body', draft: true },
    ]),
  });
  expect(preview.behaviors[1].references).toEqual([{ kind: 'node', name: 'receiver' }]);
  expect(preview.behaviors[2].references).toMatchObject([{ kind: 'unknown' }]);
  expect(
    previewStudioCastCollectionImport(blankGraph('New project'), collection, {
      memberIds: [],
      behaviorIds: [],
    }),
  ).toEqual({ members: [], behaviors: [] });
});

it('copies a closed subset of saved scripts and drafts and rewrites only their import IDs', () => {
  const handler = {
    id: 'handler',
    name: 'Handler',
    version: 4,
    source: `instance left = new "counter" (total = 3)
instance right = new "counter"
on spriteActivated
  local n as number = left.bump(right.bump(1))
  signal score "counter"
end`,
    draftSource: 'use "preview" as Preview\r\ninstance left = new "counter"\r\non spriteActivated',
  };
  const parent = {
    id: 'counter',
    name: 'Counter',
    version: 4,
    source: `parent
use "math" as MathLib
property total as number = 0
function bump(amount as number) as number
  set total to total + MathLib.score(amount)
  return total
end function`,
  };
  const math = {
    id: 'math',
    name: 'Math',
    version: 4,
    source: 'module\nfunction score(n as number) as number\n  return n * 2\nend function',
  };
  const draftOnly = { ...math, id: 'preview', name: 'Preview' };
  const other = { ...math, id: 'other', name: 'Other' };
  const graph = setBehaviorLibrary(blankGraph('Scripts'), {
    definitions: [handler, parent, math, draftOnly, other],
    bindings: [],
  });
  const selection = { memberIds: [], behaviorIds: [handler.id] };
  const saved = createStudioCastCollection(graph, 'Shared', selection);
  expect(saved.behaviors).toEqual([handler, parent, math, draftOnly]);
  saved.behaviors.push(other);
  const preview = previewStudioCastCollectionImport(graph, saved, selection);
  expect(preview.behaviors.map(({ source }) => source.id)).toEqual([
    'handler',
    'counter',
    'math',
    'preview',
  ]);
  expect(preview.behaviors[0].references.every(({ draft }) => draft)).toBe(true);
  const imported = importStudioCastCollection(graph, saved, selection);
  const copies = getBehaviorLibrary(imported.graph).definitions.slice(5);
  const [handlerCopy, parentCopy, mathCopy, previewCopy] = copies;
  expect(imported.behaviorIds).toEqual(copies.map(({ id }) => id));
  expect(copies).toHaveLength(4);
  expect(handlerCopy.source).toBe(
    handler.source.replaceAll('new "counter"', `new "${parentCopy.id}"`),
  );
  expect(handlerCopy.draftSource).toBe(
    handler.draftSource.replace('preview', previewCopy.id).replace('counter', parentCopy.id),
  );
  expect(parentCopy.source).toBe(parent.source.replace('"math"', JSON.stringify(mathCopy.id)));
  expect(compileStudioBehavior(handlerCopy.source, 4, 'sprite', copies)).toMatchObject({
    ok: true,
    program: { dependencies: [parentCopy.id, mathCopy.id] },
  });
  expect(saved.behaviors).toEqual([handler, parent, math, draftOnly, other]);
});

it('copies each ancestor once, including draft ancestors, and rejects inherited cycles', () => {
  const handler = {
    id: 'handler',
    name: 'Handler',
    version: 4,
    source: `instance left = new "child"
instance right = new "child"
on spriteActivated
  signal score left.ancestor.title()
end`,
  };
  const base = {
    id: 'base',
    name: 'Base',
    version: 4,
    source: 'parent\nfunction title() as text\n  return "base"\nend function',
  };
  const middle = {
    id: 'middle',
    name: 'Middle',
    version: 4,
    source: 'parent extends "base"\nfunction id() as text\n  return "middle"\nend function',
  };
  const child = {
    id: 'child',
    name: 'Child',
    version: 4,
    source: 'parent extends "middle"\nfunction label() as text\n  return "middle"\nend function',
    draftSource: 'parent extends "alternate"\r\nfunction label(',
  };
  const alternate = { ...base, id: 'alternate', name: 'Alternate' };
  const graph = setBehaviorLibrary(blankGraph('Actors'), {
    definitions: [handler, child, middle, base, alternate],
    bindings: [],
  });
  const selection = { memberIds: [], behaviorIds: [handler.id] };
  const collection = createStudioCastCollection(graph, 'Actors', selection);
  const imported = importStudioCastCollection(graph, collection, selection);
  const copies = getBehaviorLibrary(imported.graph).definitions.slice(5);
  expect(copies).toHaveLength(5);
  const [handlerCopy, childCopy, middleCopy, baseCopy, alternateCopy] = copies;
  expect(handlerCopy.source).toBe(
    handler.source.replaceAll('"child"', JSON.stringify(childCopy.id)),
  );
  expect(childCopy.source).toBe(child.source.replace('"middle"', JSON.stringify(middleCopy.id)));
  expect(childCopy.draftSource).toBe(child.draftSource.replace('alternate', alternateCopy.id));
  expect(middleCopy.source).toBe(middle.source.replace('base', baseCopy.id));
  const result = compileStudioBehavior(handlerCopy.source, 4, 'sprite', copies);
  if (!result.ok) throw new Error(result.error.message);
  expect(result.program.dependencies).toEqual([childCopy.id, middleCopy.id, baseCopy.id]);
  collection.behaviors[3] = {
    ...base,
    source: 'parent extends "child"\nfunction title() as text\n  return "base"\nend function',
  };
  expect(() => importStudioCastCollection(graph, collection, selection)).toThrow(/circular/);
});

it('previews each group recipient and any event identity sent in a payload', () => {
  const caller = {
    id: 'group',
    name: 'Group',
    version: 4,
    source: `parameter left as text
parameter right as text
on frameEntered
  send "ready" to sprites [left, right] with event.sceneId
end`,
    draftSource:
      'parameter other as text\non frameEntered\n  send "ready" to sprites [other] with 3\nend',
  };
  const graph = setBehaviorLibrary(blankGraph('Groups'), { definitions: [caller], bindings: [] });
  const selection = { memberIds: [], behaviorIds: [caller.id] };
  const collection = createStudioCastCollection(graph, 'Shared', selection);
  const preview = previewStudioCastCollectionImport(graph, collection, selection);
  expect(preview.behaviors[0].references).toEqual([
    { kind: 'sprite', name: 'left' },
    { kind: 'sprite', name: 'right' },
    { kind: 'scene', name: 'Computed value' },
    { kind: 'sprite', name: 'other', draft: true },
  ]);
});

it('lists sprite geometry references in saved Cast scripts and drafts', () => {
  const definition = {
    id: 'mover',
    name: 'Move',
    version: 4,
    source: 'parameter track as text\non spriteEntered\n  set constraint of sprite to track\nend',
    draftSource:
      'parameter boundary as text\non spriteEntered\n  set x of sprite to spriteLeft(boundary)\nend',
  };
  const graph = setBehaviorLibrary(blankGraph('Drawing'), {
    definitions: [definition],
    bindings: [],
  });
  const selection = { memberIds: [], behaviorIds: [definition.id] };
  const collection = createStudioCastCollection(graph, 'Movement', selection);
  const preview = previewStudioCastCollectionImport(graph, collection, selection);
  expect(preview.behaviors[0].references).toEqual([
    { kind: 'sprite', name: 'track' },
    { kind: 'sprite', name: 'boundary', draft: true },
  ]);
});

it('distinguishes dynamic message references from explicit recipients in Cast previews', () => {
  const caller = {
    id: 'relay',
    name: 'Relay',
    version: 4,
    source: `on spriteMessage
  remove body textArgument(2)
  send "ready" to all sprites with 1, "hello", event.spanId
end`,
  };
  const graph = setBehaviorLibrary(blankGraph('Broadcast'), {
    definitions: [caller],
    bindings: [],
  });
  const selection = { memberIds: [], behaviorIds: [caller.id] };
  const collection = createStudioCastCollection(graph, 'Shared', selection);
  const preview = previewStudioCastCollectionImport(graph, collection, selection);
  expect(preview.behaviors[0].references).toEqual([
    { kind: 'body', name: 'Computed value' },
    { kind: 'span', name: 'Computed value' },
  ]);
});

it('preserves cue edits through undo, transfer and collection import while reusing audio bytes', () => {
  const { graph, project } = fixture();
  const audio = project.cast[4];
  const cuePoints = [{ name: 'Intro', timeMs: 0 }];
  useEditor.getState().setGraph(graph);
  useEditor.getState().command('Edit cue', (current) =>
    updateStudioCastContent(current, audio.id, {
      kind: 'media',
      assetId: project.mediaAssets[0].id,
      cuePoints,
    }),
  );
  useEditor.getState().undo();
  expect(getStudioProject(useEditor.getState().graph!)!.cast[4].content).toEqual(audio.content);
  useEditor.getState().redo();
  const marked = decodeProjectTransfer(
    JSON.parse(JSON.stringify(encodeProjectTransfer(useEditor.getState().graph!))),
  );
  const selection = { memberIds: [audio.id], behaviorIds: [] };
  const collection = createStudioCastCollection(marked, 'Music', selection);
  const imported = importStudioCastCollection(graph, collection, selection);
  const copy = getStudioProject(imported.graph)!;
  expect(copy.mediaAssets).toHaveLength(1);
  expect(copy.cast.find(({ id }) => id === audio.id)?.content).toEqual(audio.content);
  expect(copy.cast.find(({ id }) => id === imported.memberIds[0])?.content).toEqual({
    ...audio.content,
    cuePoints,
  });
});

it.each(['castCuePassed', 'castMediaEnded'])(
  'binds %s to audio without a Stage sprite',
  (event) => {
    const { graph, project } = fixture();
    const audio = project.cast[4];
    const handler = { id: 'relay', name: 'Relay', version: 4, source: `on ${event}\nend` };
    const source = setBehaviorLibrary(graph, { definitions: [handler], bindings: [] });
    const binding = {
      id: id(),
      castId: audio.id,
      definitionId: handler.id,
      enabled: true,
      parameters: {},
    };
    const saved = withStudioProject(source, { ...project, castBehaviors: [binding] });
    expect(studioCastBehaviors(saved, getStudioProject(saved))).toMatchObject([
      {
        acceptsAudio: true,
        target: { kind: 'cast', castId: audio.id, bindingId: binding.id },
      },
    ]);
  },
);

it('retargets event.castId only for selected members and rejects message-only audio attachments', () => {
  const { graph, project } = fixture();
  const [logo, , , , audio] = project.cast;
  const handler = {
    id: 'relay',
    name: 'Relay',
    version: 4,
    source: `on castMessage
  if event.castId == "${logo.id}" then
    pass
  end if
end`,
    draftSource: `parameter artwork as text = "${logo.id}"
on castMessage
  if event.castId == artwork then
    pass
  end if
end`,
  };
  const source = setBehaviorLibrary(graph, { definitions: [handler], bindings: [] });
  const binding = {
    id: id(),
    castId: logo.id,
    definitionId: handler.id,
    enabled: true,
    parameters: {},
  };
  expect(() =>
    withStudioProject(source, { ...project, castBehaviors: [{ ...binding, castId: audio.id }] }),
  ).toThrow(/Cast member.*Stage/);
  const attached = withStudioProject(source, { ...project, castBehaviors: [binding] });
  const selection = { memberIds: [logo.id], behaviorIds: [handler.id] };
  const collection = createStudioCastCollection(attached, 'Relay', selection);
  const destination = blankGraph('Import');
  const preview = previewStudioCastCollectionImport(destination, collection, selection);
  expect(preview.behaviors[0].references).toEqual([
    { kind: 'cast', name: logo.id, value: logo.id },
    { kind: 'cast', name: 'artwork', value: logo.id, draft: true },
  ]);
  const imported = importStudioCastCollection(destination, collection, selection);
  expect(getBehaviorLibrary(imported.graph).definitions[0].source).toBe(
    handler.source.replace(logo.id, imported.memberIds[0]),
  );
  expect(getBehaviorLibrary(imported.graph).definitions[0].draftSource).toBe(
    handler.draftSource.replace(logo.id, imported.memberIds[0]),
  );
  expect(getStudioProject(imported.graph)?.castBehaviors).toBeUndefined();
  const onlyScript = { ...selection, memberIds: [] };
  const missing = previewStudioCastCollectionImport(destination, collection, onlyScript);
  expect(missing.behaviors[0].references).toEqual([
    { kind: 'cast', name: logo.id, value: logo.id, missing: true },
    { kind: 'cast', name: 'artwork', value: logo.id, draft: true, missing: true },
  ]);
  expect(
    getBehaviorLibrary(importStudioCastCollection(destination, collection, onlyScript).graph)
      .definitions[0].source,
  ).toBe(handler.source);
  collection.behaviors[0].source = handler.source.replace(`"${logo.id}"`, 'textArgument(1)');
  expect(() => importStudioCastCollection(destination, collection, selection)).toThrow(
    /computed ID/,
  );
});

it('flags computed global references when previewing Cast scripts', () => {
  const caller = {
    id: 'caller',
    name: 'Caller',
    version: 4,
    source: `global lastScene as text = ""
global target as text = ""
on frameEntered
  set lastScene to event.sceneId
  remove body target
end`,
  };
  const graph = setBehaviorLibrary(blankGraph('Globals'), { definitions: [caller], bindings: [] });
  const selection = { memberIds: [], behaviorIds: [caller.id] };
  const saved = createStudioCastCollection(graph, 'Shared', selection);
  const preview = previewStudioCastCollectionImport(graph, saved, selection);
  expect(preview.behaviors[0].references).toEqual(
    expect.arrayContaining([
      { kind: 'scene', name: 'Computed value' },
      { kind: 'body', name: 'Computed value' },
    ]),
  );
});

it('rejects missing and circular Cast imports before they can bind to a destination script', () => {
  const helper = {
    id: 'helper',
    name: 'Helper',
    version: 4,
    source: 'module\nfunction n() as number\n  return 1\nend function',
  };
  const caller = {
    id: 'caller',
    name: 'Caller',
    version: 4,
    source: 'use "helper" as Shared\non frameEntered\nend',
  };
  const graph = setBehaviorLibrary(blankGraph('Scripts'), {
    definitions: [caller, helper],
    bindings: [],
  });
  const selection = { memberIds: [], behaviorIds: [caller.id] };
  const collection = createStudioCastCollection(graph, 'Shared', selection);
  collection.behaviors.pop();
  expect(() => importStudioCastCollection(graph, collection, selection)).toThrow(/saved module/);
  collection.behaviors.push({ ...helper, source: 'module\nuse "helper" as Self' });
  expect(() => validateStudioCastCollection(collection)).toThrow(/circular/);
  collection.behaviors[1] = { ...helper, source: 'parent' };
  expect(() => validateStudioCastCollection(collection)).toThrow(/saved module/);
  expect(getBehaviorLibrary(graph).definitions).toEqual([caller, helper]);
});

it('shows missing event identity references while preserving exact Behavior sources', () => {
  const graph = createStudioPhysicsExample('bounce');
  const project = getStudioProject(graph)!;
  const body = project.bodies!.find(({ type }) => type === 'static')!;
  const sceneId = project.scenes[0].id;
  const ordinarySignal = id();
  const definition: BehaviorDefinition = {
    ...getBehaviorLibrary(graph).definitions[0],
    source: `parameter floor as text = "${body.id}"
on spriteContactBegin
  local surface as text = event.otherColliderId
  if event.tick > 3000 then
    set surface to "late contact"
  end if
  if event.otherBodyId == floor and surface == "${body.collider.id}" then
    signal score "${ordinarySignal}"
  end if
end`,
    draftSource: `on spriteContactBegin
  if event.sceneId == "${sceneId}" then
    signal score "${ordinarySignal}"
  end if
end`,
  };
  const source = setBehaviorLibrary(graph, { definitions: [definition], bindings: [] });
  const selection = { memberIds: [], behaviorIds: [definition.id] };
  const collection = createStudioCastCollection(source, 'Contact behavior', selection);
  const destination = createStudioPhysicsExample('bounce');

  const preview = previewStudioCastCollectionImport(destination, collection, selection);
  const references = preview.behaviors[0].references;
  expect(references).toHaveLength(3);
  expect(references).toEqual(
    expect.arrayContaining([
      { kind: 'body', name: 'floor', value: body.id, missing: true },
      { kind: 'collider', name: body.collider.id, value: body.collider.id, missing: true },
      { kind: 'scene', name: sceneId, value: sceneId, draft: true, missing: true },
    ]),
  );
  const reviewedSource = studioCastCollectionImportReview(
    previewStudioCastCollectionImport(source, collection, selection),
  );
  expect(reviewedSource.behaviors[0].references).toEqual(
    references.map(({ missing: _missing, ...reference }) => reference),
  );
  expect(reviewedSource.behaviors[0].name).toBe(preview.behaviors[0].name);
  expect(() =>
    importStudioCastCollection(destination, collection, selection, {}, reviewedSource),
  ).toThrow(
    expect.objectContaining({ status: 409, message: expect.stringContaining('preview changed') }),
  );

  const renamed = {
    ...destination,
    diagram: {
      ...destination.diagram,
      name: 'Renamed destination',
      version: destination.diagram.version + 1,
    },
  };
  const imported = importStudioCastCollection(
    renamed,
    collection,
    selection,
    {},
    studioCastCollectionImportReview(preview),
  );
  expect(imported.graph.diagram.name).toBe('Renamed destination');
  expect(getBehaviorLibrary(imported.graph).definitions.at(-1)).toEqual({
    ...definition,
    id: imported.behaviorIds[0],
    name: `${definition.name} (2)`,
  });
});

it('imports atomically with fresh IDs, explicit destination markers and independent source review', () => {
  const { graph, project, definitions, selection } = fixture();
  const collection = createStudioCastCollection(graph, 'Reusable parts', selection);
  const sceneId = id();
  const markerId = id();
  const memberId = project.cast[0].id;
  const target = setBehaviorLibrary(
    withStudioProject(blankGraph('Target project'), {
      ...emptyStudioProject(),
      cast: [{ ...project.cast[0], content: { kind: 'text', text: 'Destination original' } }],
      assets: [{ ...project.assets[0], id: id(), sha256: project.assets[0].sha256.toUpperCase() }],
      scenes: [{ id: sceneId, name: 'Target scene', frameCount: 20 }],
      markers: [{ id: markerId, name: 'Target marker', sceneId, frame: 6 }],
    }),
    { definitions: [definitions[0]], bindings: [] },
  );
  const initial = structuredClone(target);
  expect(() =>
    importStudioCastCollection(target, collection, selection, {
      [project.cast[2].id]: project.markers[0].id,
    }),
  ).toThrow('Choose a destination Score marker');
  expect(target).toEqual(initial);
  const destinations = { [project.cast[2].id]: markerId, [project.cast[3].id]: markerId };
  expect(() =>
    importStudioCastCollection(target, collection, selection, {
      ...destinations,
      [project.cast[0].id]: markerId,
    }),
  ).toThrow('Map destination markers only for selected Cast buttons');
  const savedMarker = getStudioProject(target)!.markers![0];
  expect(() =>
    importStudioCastCollection(target, collection, selection, {
      [project.cast[2].id]: { ...savedMarker, frame: savedMarker.frame - 1 },
      [project.cast[3].id]: savedMarker,
    }),
  ).toThrow('changed. Choose it again.');
  expect(target).toEqual(initial);
  useEditor.getState().setGraph(target);
  approveBehaviorSource(target.diagram.id, definitions[0]);
  useEditor
    .getState()
    .command(
      'Import Cast collection',
      (current) => importStudioCastCollection(current, collection, selection, destinations).graph,
    );
  const imported = useEditor.getState().graph!;
  const next = getStudioProject(imported)!;
  expect(next.cast[0]).toEqual(getStudioProject(target)!.cast[0]);
  expect(next.cast[1]).toMatchObject({ name: 'Logo (2)', content: { assetId: next.assets[0].id } });
  expect(next.cast[1].id).not.toBe(memberId);
  expect(next.cast[2].content).toEqual(next.cast[1].content);
  expect(next.assets).toEqual(getStudioProject(target)!.assets);
  expect(next.cast.slice(3, 5).map(({ content }) => content)).toMatchObject([
    { kind: 'button', action: { markerId } },
    { kind: 'button', action: { markerId } },
  ]);
  expect(next.mediaAssets?.[0]).toEqual({
    ...project.mediaAssets[0],
    id: next.mediaAssets?.[0].id,
  });
  expect(next.mediaAssets?.[0].id).not.toBe(project.mediaAssets[0].id);
  expect(next.sprites).toEqual([]);
  expect(next.markers).toEqual(getStudioProject(target)!.markers);
  const library = getBehaviorLibrary(imported);
  expect(library.definitions[1]).toEqual({
    ...definitions[0],
    id: library.definitions[1].id,
    name: 'Read more (2)',
  });
  expect(library.definitions[1].id).not.toBe(definitions[0].id);
  expect(library.definitions[3]).toMatchObject({ version: 90, source: definitions[2].source });
  expect(canRunBehavior(target.diagram.id, definitions[0])).toBe(true);
  expect(canRunBehavior(target.diagram.id, library.definitions[1])).toBe(false);
  expect(library.bindings).toEqual([]);

  useEditor.getState().undo();
  expect(getStudioProject(useEditor.getState().graph!)).toEqual(getStudioProject(target));
  expect(getBehaviorLibrary(useEditor.getState().graph!)).toEqual(getBehaviorLibrary(target));
  useEditor.getState().redo();
  const reopened = decodeProjectTransfer(
    JSON.parse(JSON.stringify(encodeProjectTransfer(useEditor.getState().graph!))),
  );
  expect(getStudioProject(reopened)).toEqual(next);
  expect(getBehaviorLibrary(reopened)).toEqual(library);
});

it('rejects unknown selection, missing or inconsistent originals, duplicate names and extra authority fields', () => {
  const { graph, project, definitions, selection } = fixture();
  const collection = createStudioCastCollection(graph, 'Reusable', selection);
  expect(() =>
    createStudioCastCollection(graph, 'No selection', { memberIds: [], behaviorIds: [] }),
  ).toThrow('at least one');
  expect(() =>
    createStudioCastCollection(graph, 'Missing member', { memberIds: [id()], behaviorIds: [] }),
  ).toThrow('no longer available');
  expect(() => validateStudioCastCollection({ ...collection, assets: [] })).toThrow(
    'invalid member, original or source marker',
  );
  expect(() =>
    readStudioCastCollections({
      formatVersion: 1,
      collections: [collection, { ...collection, id: id(), name: 'reusable' }],
    }),
  ).toThrow('unique');
  expect(() =>
    validateStudioCastCollection({
      ...collection,
      behaviors: [{ ...definitions[0], approved: true }],
    }),
  ).toThrow('Invalid Cast collection fields');

  const destination = withStudioProject(blankGraph('Target project'), {
    ...emptyStudioProject(),
    assets: [{ ...project.assets[0], id: id(), widthPx: 2 }],
  });
  expect(() =>
    importStudioCastCollection(destination, collection, {
      memberIds: [project.cast[0].id],
      behaviorIds: [],
    }),
  ).toThrow('inconsistent data or metadata');
  expect(getStudioProject(destination)?.cast).toEqual([]);
  const fromNew = importStudioCastCollection(blankGraph('New project'), collection, {
    memberIds: [],
    behaviorIds: [definitions[0].id],
  });
  const newDefinition = getBehaviorLibrary(fromNew.graph).definitions[0];
  expect(newDefinition.id).not.toBe(definitions[0].id);
  expect(newDefinition.source).toBe(definitions[0].source);
  expect(getStudioProject(fromNew.graph)).toEqual(emptyStudioProject());
});

it('reuses collected MP4 bytes when another browser rounded their duration or size differently', () => {
  const bytes = Buffer.from('000000106674797069736f6d00000000', 'hex');
  const asset: StudioMediaAssetV1 = {
    id: id(),
    kind: 'video',
    formatVersion: 1,
    mime: 'video/mp4',
    encoding: 'base64',
    data: bytes.toString('base64'),
    sha256: createHash('sha256').update(bytes).digest('hex'),
    byteLength: bytes.length,
    durationMs: 948,
    widthPx: 128,
    heightPx: 72,
  };
  const member = {
    id: id(),
    name: 'Portable video',
    content: { kind: 'media', assetId: asset.id },
  } as const;
  const source = withStudioProject(blankGraph('One browser'), {
    ...emptyStudioProject(),
    mediaAssets: [asset],
    cast: [member],
  });
  const selection = { memberIds: [member.id], behaviorIds: [] };
  const collection = createStudioCastCollection(source, 'Traveling Cast', selection);
  const local = { ...asset, id: id(), durationMs: 904, widthPx: 129 };
  const destination = withStudioProject(blankGraph('Another browser'), {
    ...emptyStudioProject(),
    mediaAssets: [local],
  });
  const imported = getStudioProject(
    importStudioCastCollection(destination, collection, selection).graph,
  )!;
  expect(imported.cast[0].content).toEqual({ kind: 'media', assetId: local.id });
  expect(imported.mediaAssets).toEqual([local]);
  expect(collection.mediaAssets).toEqual([asset]);
  for (const inconsistent of [
    { ...asset, durationMs: 955 },
    { ...asset, widthPx: 131 },
    { ...asset, heightPx: 73 },
  ])
    expect(() =>
      importStudioCastCollection(
        destination,
        { ...collection, mediaAssets: [inconsistent] },
        selection,
      ),
    ).toThrow('inconsistent data or metadata');
});
