import { islandMovie } from './studio-e2e/indexed-png-fixture';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { blankGraph, newEdge, newNode } from '../src/model/types';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  getStudioProject,
  getStudioStageLayerOrder,
  createStudioIdMap,
  emptyStudioProject,
  type StudioAssetV1,
  type StudioEnvelope,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { removeStudioSprite } from '../src/studio/authoring';
import { digitsOnlySource } from '../src/studio/field-example';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { studioBehaviorBindingLimit } from '../src/studio/behavior-runtime';
import {
  saveStudioBehaviorDefinition,
  setStudioBehaviorBinding,
} from '../src/studio/behavior-authoring';
import { createStudioExploreExample } from '../src/studio/explore-examples';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';
import { removeStudioMarker } from '../src/studio/score-authoring';
import {
  createStudioPlayerCapture,
  projectStudioPlayer,
  studioPlayerExposedScenarios,
  validateStudioPlayerContent,
} from '../src/studio/player/document';
import queueFixture from './fixtures/studio/queue-behaviors.json?raw';

const id = () => crypto.randomUUID();
const defaultRun = { seed: 42, durationSeconds: 8 };

function makeAsset(): StudioAssetV1 {
  const data =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  const bytes = Buffer.from(data, 'base64');
  return {
    id: id(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data,
    byteLength: bytes.length,
    widthPx: 1,
    heightPx: 1,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

function projectedFixture() {
  const graph = blankGraph('Selected publication');
  graph.diagram.metadata = { private: 'Private diagram metadata' };
  graph.diagram.folder = 'Private folder';
  graph.diagram.settings.privateEditorSetting = 'Keep out';
  const parent = newNode(graph.diagram.id, { title: 'Lane' });
  const chart = newNode(graph.diagram.id, {
    title: 'Continue',
    parentId: parent.id,
    notes: 'Private comment',
    url: 'https://example.test/hidden',
    metadata: { editor: 'private' },
  });
  const decoy = newNode(graph.diagram.id, { title: 'Private chart' });
  const edge = newEdge(graph.diagram.id, parent.id, chart.id, {
    label: 'Visible edge',
    metadata: { opaque: true },
  });
  graph.nodes.push(parent, chart, decoy);
  graph.edges.push(edge);
  const studio = emptyStudioProject();
  const [opening, waitTarget, buttonTarget, chartTarget, omitted] = [
    'Opening',
    'Wait target',
    'Button target',
    'Chart target',
    'Never published',
  ].map((name) => ({ id: id(), name, frameCount: 6 }));
  studio.scenes.push(chartTarget, opening, waitTarget, buttonTarget, omitted);
  const [waitMarker, buttonMarker, chartMarker] = [waitTarget, buttonTarget, chartTarget].map(
    (scene, index) => ({ id: id(), sceneId: scene.id, name: `Marker ${index}`, frame: 2 }),
  );
  studio.markers = [waitMarker, buttonMarker, chartMarker];
  studio.cues = [
    {
      id: id(),
      sceneId: opening.id,
      frame: 1,
      action: { kind: 'wait', signal: 'go', markerId: waitMarker.id },
    },
  ];
  const sharedAsset = makeAsset();
  const privateAsset = makeAsset();
  const makeSprite = (
    name: string,
    content: (typeof studio.cast)[number]['content'],
    scene?: typeof opening,
  ) => {
    const member = { id: id(), name, content };
    const sprite = {
      id: id(),
      name,
      castId: member.id,
      transform: { xPx: 0, yPx: 0, widthPx: 64, heightPx: 64, rotationRad: 0 },
      opacity: 1,
    };
    studio.cast.push(member);
    studio.sprites.push({
      ...sprite,
      ...(content.kind === 'chartNode' ? { nodeId: chart.id } : {}),
    });
    if (scene) {
      const channel = { id: id(), name: 'Stage', sceneId: scene.id };
      studio.channels.push(channel);
      studio.spans.push({
        id: id(),
        channelId: channel.id,
        spriteId: sprite.id,
        firstFrame: 0,
        endFrame: 3,
      });
    }
    return sprite.id;
  };
  const global = makeSprite('Global background', { kind: 'asset', assetId: sharedAsset.id });
  const button = makeSprite(
    'Next button',
    { kind: 'button', text: 'Show more', action: { kind: 'goto', markerId: buttonMarker.id } },
    waitTarget,
  );
  const linked = makeSprite('Linked Chart', { kind: 'chartNode' }, buttonTarget);
  const hidden = makeSprite(
    'Private scheduled sprite',
    { kind: 'asset', assetId: privateAsset.id },
    omitted,
  );
  studio.assets = [sharedAsset, privateAsset];
  studio.chartBindings = [
    {
      id: id(),
      nodeId: chart.id,
      trigger: 'activate',
      action: { kind: 'goto', markerId: chartMarker.id },
    },
  ];
  const firstStep = {
    id: id(),
    title: 'Opening explanation',
    instruction: 'Show the Stage.',
    nodeIds: [],
    edgeIds: [edge.id],
    pauseForExperiment: true,
  };
  studio.explainSteps = [
    firstStep,
    { ...firstStep, id: id(), title: 'Private explanation', nodeIds: [decoy.id] },
  ];
  const definition = {
    id: id(),
    name: 'Shared appearance',
    version: 4,
    source: 'on spriteEntered\n  set opacity of sprite to 80\nend',
    draftSource: 'Private draft',
  };
  studio.behaviorInstances = [linked, hidden].map((spriteId) => ({
    id: id(),
    definitionId: definition.id,
    spriteId,
    enabled: true,
    parameters: { obsolete: 'Unused private input' },
  }));
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  graph.diagram.settings.studio = studio;
  return {
    graph,
    studio,
    opening,
    waitTarget,
    buttonTarget,
    chartTarget,
    omitted,
    firstStep,
    global,
    button,
    linked,
    edge,
    parent,
    chart,
    hidden,
    sharedAsset,
  };
}

it.each(['sprite', 'score', undefined] as const)(
  'preserves saved Stage layer order %s through Player preparation and capture',
  (order) => {
    const { graph, studio, opening } = projectedFixture();
    if (order === undefined) delete studio.stageLayerOrder;
    else studio.stageLayerOrder = order;
    const selection = { sceneIds: [opening.id], explainStepIds: [], controlIds: [] };
    const { content } = projectStudioPlayer(graph, selection, defaultRun);
    const opened = validateStudioPlayerContent(content);
    const { project } = createStudioPlayerCapture(opened, id());
    expect(project.stageLayerOrder).toBe(order);
    expect(getStudioStageLayerOrder(project)).toBe(order ?? 'sprite');
    expect(Object.hasOwn(project, 'stageLayerOrder')).toBe(order !== undefined);
  },
);

it('omits muted Score data and its private dependencies from the package while preserving the original', () => {
  const { graph, studio, opening, waitTarget } = projectedFixture();
  const sceneId = opening.id;
  const source = {
    id: id(),
    name: 'Private frame',
    version: 4,
    source: 'on frameEntered\n  signal score "private"\nend',
  };
  graph.diagram.settings.behaviors!.definitions.push(source);
  studio.frameBehaviors = [
    { id: id(), definitionId: source.id, sceneId, frame: 1, parameters: {}, enabled: true },
  ];
  studio.tempoPoints = [{ id: id(), sceneId, frame: 0, rate: 2 }];
  studio.transitionPoints = [{ id: id(), sceneId, frame: 0, kind: 'fadeIn', durationFrames: 3 }];
  studio.disabledScoreEffects = ['cues', 'frameCode', 'tempo', 'transition'];
  const before = structuredClone(graph);
  const selection = { sceneIds: [sceneId], explainStepIds: [], controlIds: [] };
  const { content, dependencies } = projectStudioPlayer(graph, selection, defaultRun);
  const { project } = createStudioPlayerCapture(validateStudioPlayerContent(content), id());
  expect(project.disabledScoreEffects).toEqual(studio.disabledScoreEffects);
  expect(dependencies.sceneIds).toEqual([sceneId]);
  for (const prop of ['cues', 'frameBehaviors', 'tempoPoints', 'transitionPoints'])
    expect(project).not.toHaveProperty(prop);
  expect(JSON.stringify(content)).not.toContain('Private frame');
  expect(graph).toEqual(before);
  delete studio.disabledScoreEffects;
  const restored = projectStudioPlayer(graph, selection, defaultRun);
  expect(restored.dependencies.sceneIds).toContain(waitTarget.id);
  expect(JSON.stringify(restored.content)).toContain('Private frame');
  const exported = getStudioProject(restored.content.graph)!;
  for (const effect of ['cues', 'frameCode', 'tempo', 'transition'] as const) {
    restored.content.graph.diagram.settings.studio = {
      ...exported,
      disabledScoreEffects: [effect],
    };
    expect(() => validateStudioPlayerContent(restored.content)).toThrow(/disabled Score effects/);
  }
});

it('rejects Player selections and opened packages beyond the shared Studio attachment budget', () => {
  const { graph, studio, opening, global } = projectedFixture();
  const frameSource = {
    id: id(),
    name: 'Frame signal',
    version: 4,
    source: 'on frameEntered\n  signal score "ready"\nend',
  };
  const library = getBehaviorLibrary(graph);
  graph.diagram.settings.behaviors = {
    ...library,
    definitions: [...library.definitions, frameSource],
  };
  const spriteBinding = { ...studio.behaviorInstances![0], spriteId: global };
  studio.behaviorInstances = Array.from({ length: studioBehaviorBindingLimit - 1 }, () => ({
    ...spriteBinding,
    id: id(),
  }));
  const frameBinding = {
    id: id(),
    sceneId: opening.id,
    frame: 2,
    enabled: true,
    definitionId: frameSource.id,
    parameters: {},
  };
  studio.frameBehaviors = [frameBinding];
  const selection = { sceneIds: [opening.id], explainStepIds: [], controlIds: [] };
  const { content } = projectStudioPlayer(graph, selection, defaultRun);
  expect(validateStudioPlayerContent(content)).toEqual(content);

  const extra = { ...frameBinding, id: id(), frame: 3 };
  studio.frameBehaviors = [...studio.frameBehaviors, extra];
  expect(() => projectStudioPlayer(graph, selection, defaultRun)).toThrow(
    expect.objectContaining({ code: 'STUDIO_BEHAVIOR_BINDING_LIMIT' }),
  );
  const published = getStudioProject(content.graph)!;
  content.graph.diagram.settings.studio = {
    ...published,
    frameBehaviors: [...published.frameBehaviors!, extra],
  };
  expect(() => validateStudioPlayerContent(content)).toThrow(
    expect.objectContaining({ code: 'STUDIO_BEHAVIOR_BINDING_LIMIT' }),
  );
});

it('projects explicitly selected Chart objects and their dependencies for a saved Explain view', () => {
  const { graph, studio } = projectedFixture();
  const [parent, action, privateNode] = graph.nodes;
  const [edge] = graph.edges;
  const [chartTarget] = studio.scenes;
  const step = {
    id: id(),
    title: 'Review the diagram',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    view: { mode: '2d' as const, viewport: { x: 20, y: 30, zoom: 1.5 } },
    pauseForExperiment: true,
  };
  studio.explainSteps = [step];
  const selection = { sceneIds: [], explainStepIds: [step.id], controlIds: [] };
  expect(() => projectStudioPlayer(graph, selection, defaultRun)).toThrow(
    'uses a saved Chart view',
  );

  const withNode = projectStudioPlayer(graph, { ...selection, nodeIds: [action.id] }, defaultRun);
  expect(withNode.dependencies).toMatchObject({
    addedSceneIds: [chartTarget.id],
    nodeIds: [parent.id, action.id],
    edgeIds: [],
  });
  const withConnection = projectStudioPlayer(
    graph,
    { ...selection, edgeIds: [edge.id] },
    defaultRun,
  );
  expect(withConnection.dependencies).toMatchObject({
    addedSceneIds: [chartTarget.id],
    nodeIds: [parent.id, action.id],
    edgeIds: [edge.id],
  });
  const published = getStudioProject(withConnection.content.graph);
  expect(published?.explainSteps).toEqual([step]);
  expect(published?.chartBindings).toEqual(studio.chartBindings);
  expect(withConnection.content.graph.nodes).not.toContainEqual(privateNode);
  expect(validateStudioPlayerContent(withConnection.content)).toEqual(withConnection.content);
});

it('retains scripted marker destinations in Player and remaps only the bound marker on copy', () => {
  const { graph, studio, opening, global } = projectedFixture();
  const scene = { id: id(), name: 'Script destination', frameCount: 6 };
  const marker = { id: id(), sceneId: scene.id, name: 'Details', frame: 2 };
  studio.scenes.push(scene);
  studio.markers!.push(marker);
  const definition = {
    id: id(),
    name: 'Open details',
    version: 4,
    source: 'parameter target as text\non spriteActivated\n  go to marker target\nend',
  };
  const source = saveStudioBehaviorDefinition(graph, 'sprite', definition);
  const binding = {
    id: id(),
    definitionId: definition.id,
    enabled: true,
    parameters: { target: marker.id },
  };
  const target = { spriteId: global };
  expect(() =>
    setStudioBehaviorBinding(source, target, { ...binding, parameters: { target: id() } }),
  ).toThrow('Choose a Score marker in this project');
  const attached = setStudioBehaviorBinding(source, target, binding);
  expect(() => removeStudioMarker(attached, marker.id)).toThrow(
    expect.objectContaining({
      code: 'STUDIO_MARKER_IN_USE',
      message: expect.stringContaining('Open details'),
    }),
  );
  const clone = remapStudioGraph(attached, new Map(), { clone: true });
  const copied = getStudioProject(clone)!;
  const copiedMarker = copied.markers!.find(({ name }) => name === marker.name)!;
  const copiedBinding = copied.behaviorInstances!.find(
    ({ definitionId }) => definitionId === definition.id,
  )!;
  expect(copiedMarker.id).not.toBe(marker.id);
  expect(copiedBinding.parameters).toEqual({ target: copiedMarker.id });
  expect(getBehaviorLibrary(clone).definitions.find(({ id }) => id === definition.id)?.source).toBe(
    definition.source,
  );

  const { content, dependencies } = projectStudioPlayer(
    attached,
    { sceneIds: [opening.id], explainStepIds: [], controlIds: [] },
    defaultRun,
  );
  expect(dependencies.addedSceneIds).toContain(scene.id);
  expect(getStudioProject(content.graph)?.markers).toContainEqual(marker);
  expect(validateStudioPlayerContent(content)).toEqual(content);
});

it.each([
  'set constraint of sprite to track',
  'set x of sprite to constrainH(track, spriteRight(track))',
])('publishes and copies transitive Stage targets and their timing for %s', (statement) => {
  const { graph, studio, opening, global, hidden, omitted } = projectedFixture();
  const placement = studio.spans.find(({ spriteId }) => spriteId === hidden)!;
  const scene = { ...omitted, id: id(), name: 'Indirect target' };
  const lane = {
    ...studio.channels.find(({ id }) => id === placement.channelId)!,
    id: id(),
    sceneId: scene.id,
  };
  const indirect = { ...studio.sprites.find(({ id }) => id === hidden)!, id: id(), name: 'Rail' };
  const span = { ...placement, id: id(), channelId: lane.id, spriteId: indirect.id };
  studio.scenes.push(scene);
  studio.channels.push(lane);
  studio.sprites.push(indirect);
  studio.spans.push(span);
  const source = {
    id: id(),
    name: 'Move',
    version: 4,
    source: `parameter track as text\non spriteEntered\n  ${statement}\nend`,
  };
  let attached = saveStudioBehaviorDefinition(graph, 'sprite', source);
  for (const [spriteId, track] of [
    [global, hidden],
    [hidden, indirect.id],
  ])
    attached = setStudioBehaviorBinding(
      attached,
      { spriteId },
      { id: id(), definitionId: source.id, enabled: true, parameters: { track } },
    );
  const { content, dependencies } = projectStudioPlayer(
    attached,
    { sceneIds: [opening.id], explainStepIds: [], controlIds: [] },
    defaultRun,
  );
  const published = getStudioProject(validateStudioPlayerContent(content).graph)!;
  expect(dependencies.addedSceneIds).toEqual(expect.arrayContaining([omitted.id, scene.id]));
  expect(published.spans).toEqual(expect.arrayContaining([placement, span]));
  const idMap = createStudioIdMap();
  const copy = getStudioProject(
    remapStudioGraph(content.graph, new Map(), { clone: true, idMap }),
  )!;
  for (const [spriteId, target] of [
    [global, hidden],
    [hidden, indirect.id],
  ]) {
    const track = idMap.sprites.get(target);
    expect(track).toBeDefined();
    expect(track).not.toBe(target);
    expect(
      copy.behaviorInstances?.find(
        (binding) =>
          binding.definitionId === source.id && binding.spriteId === idMap.sprites.get(spriteId),
      )?.parameters,
    ).toEqual({ track });
  }
});

function fieldFixture(staticLabel = false) {
  const { graph, studio, opening, global, hidden, omitted } = projectedFixture();
  for (const { id, castId } of studio.sprites) {
    if (id !== global && id !== hidden) continue;
    studio.cast.find((member) => member.id === castId)!.content = {
      kind: 'text',
      ...(!staticLabel || id !== hidden ? { editable: true } : {}),
      text: id === hidden ? 'Other field value' : '',
    };
  }
  const attach = (source: string, parameters: Record<string, string> = {}) => {
    const definition = { id: id(), name: 'Field script', version: 4, source };
    return setStudioBehaviorBinding(
      saveStudioBehaviorDefinition(graph, 'sprite', definition),
      { spriteId: global },
      { id: id(), definitionId: definition.id, enabled: true, parameters },
    );
  };
  const selection = { sceneIds: [opening.id], explainStepIds: [], controlIds: [] };
  return { attach, selection, omitted, global, hidden };
}

it('preserves inert field link names in the serialized Player and rejects malformed targets', () => {
  const { graph, studio, opening, global } = projectedFixture();
  const castId = studio.sprites.find(({ id }) => id === global)!.castId;
  const runs = [{ start: 0, end: 4, link: 'Read more' }];
  const field = { kind: 'text' as const, text: 'Info', editable: true, runs };
  studio.cast.find(({ id }) => id === castId)!.content = field;
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [opening.id], explainStepIds: [], controlIds: [] },
    defaultRun,
  );
  const opened = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
  const published = getStudioProject(opened.graph)!.cast.find(({ id }) => id === castId)!;
  expect(published.content).toEqual(field);
  published.content = { ...field, runs: [{ ...runs[0], link: 'bad\nname' }] };
  expect(() => validateStudioPlayerContent(opened)).toThrow();
});

it('publishes an explicitly addressed static text sprite without enabling editing', () => {
  const { attach, selection, hidden, omitted } = fieldFixture(true);
  const graph = attach(
    `parameter caption as text
on spriteEntered
  local n as number = pointToChar(caption, point(1,2))
end`,
    { caption: hidden },
  );
  expect(() => removeStudioSprite(graph, hidden)).toThrow('text sprite reference');
  const { content, dependencies } = projectStudioPlayer(graph, selection, defaultRun);
  expect(dependencies.addedSceneIds).toContain(omitted.id);
  const studio = getStudioProject(validateStudioPlayerContent(content).graph)!;
  const member = studio.cast.find(
    ({ id }) => id === studio.sprites.find(({ id }) => id === hidden)!.castId,
  )!;
  expect(member.content).toEqual({ kind: 'text', text: 'Other field value' });
  member.content = { kind: 'shape', shape: 'rectangle' };
  expect(() => validateStudioPlayerContent(content)).toThrow('missing text sprite');
});

it('keeps ordinary reads strict when IDs are also used as point targets', () => {
  const { attach, selection, hidden } = fieldFixture(true);
  const graph = attach(`on spriteEntered
  local n as number = pointToChar("${hidden}", point(1,2))
  local label as text = fieldText("${hidden}")
end`);
  expect(() => projectStudioPlayer(graph, selection, defaultRun)).toThrow(
    'missing editable text field',
  );
});

it('keeps event point targets local and requires explicit scenes for computed text IDs', () => {
  const { attach, selection, hidden, omitted } = fieldFixture(true);
  const from = (target: string) =>
    attach(`on spriteEntered
  local n as number = pointToChar(${target},point(1,2))
end`);
  const published = projectStudioPlayer(from('event.spriteId'), selection, defaultRun);
  expect(published.dependencies.sceneIds).not.toContain(omitted.id);
  expect(JSON.stringify(validateStudioPlayerContent(published.content))).not.toContain(
    'Other field value',
  );
  const computed = from(`concat("${hidden}","")`);
  expect(() => projectStudioPlayer(computed, selection, defaultRun)).toThrow(
    'Select every scene containing text sprites',
  );
  expect(() =>
    projectStudioPlayer(
      computed,
      { ...selection, sceneIds: [...selection.sceneIds, omitted.id] },
      defaultRun,
    ),
  ).not.toThrow();
});

it('retains the next editable field from the digits-only example when publishing and cloning', () => {
  const { attach, selection, omitted, global, hidden } = fieldFixture();
  const graph = attach(digitsOnlySource, { nextField: hidden });
  expect(() => removeStudioSprite(graph, hidden)).toThrow('editable field reference');
  const { content, dependencies } = projectStudioPlayer(graph, selection, defaultRun);
  expect(dependencies.addedSceneIds).toContain(omitted.id);
  expect(validateStudioPlayerContent(content)).toEqual(content);
  const idMap = createStudioIdMap();
  const copy = remapStudioGraph(content.graph, new Map(), { clone: true, idMap });
  const next = getStudioProject(copy)!.behaviorInstances!.find(
    ({ spriteId }) => spriteId === idMap.sprites.get(global),
  )!.parameters.nextField;
  expect(next).toBe(idMap.sprites.get(hidden));
  expect(next).not.toBe(hidden);
  const published = getStudioProject(content.graph)!;
  const member = published.sprites.find(({ id }) => id === hidden)!.castId;
  published.cast.find(({ id }) => id === member)!.content = { kind: 'text', text: 'Read only' };
  expect(() => validateStudioPlayerContent(content)).toThrow('missing editable text field');
  for (const nextField of [
    id(),
    published.sprites.find(({ id }) => id !== hidden && id !== global)!.id,
  ])
    expect(() =>
      projectStudioPlayer(attach(digitsOnlySource, { nextField }), selection, defaultRun),
    ).toThrow('missing editable text field');
});

it('keeps a read-only field addressable when the only editable sibling is in a private scene', () => {
  const { attach, selection, omitted, global, hidden } = fieldFixture();
  const graph = attach(`on spriteActivated
  if fieldEditable(event.spriteId) == false then
    set editable of member to true
  end if
end`);
  const original = getStudioProject(graph)!;
  const { castId } = original.sprites.find(({ id }) => id === global)!;
  const member = original.cast.find(({ id }) => id === castId)!;
  member.content = { kind: 'text', text: 'Hi' };
  const sibling = original.sprites.find(({ id }) => id === hidden)!;
  sibling.castId = castId;
  sibling.editable = true;
  const { content, dependencies } = projectStudioPlayer(graph, selection, defaultRun);
  expect(dependencies.addedSceneIds).not.toContain(omitted.id);
  const published = getStudioProject(validateStudioPlayerContent(content).graph)!;
  expect(published.sprites.some(({ id }) => id === hidden)).toBe(false);
  expect(published.cast.find(({ id }) => id === castId)?.content).toEqual({
    kind: 'text',
    text: 'Hi',
    editable: false,
  });
  expect(member.content).toEqual({ kind: 'text', text: 'Hi' });
});

it.each([
  'fieldText',
  'scrollTop',
  'fieldEditable',
  'fieldStart',
  'fieldEnd',
  'selectedText',
  'selectionStyle',
])('resolves %s through aliases and defaults', (reader) => {
  const { attach, selection, omitted, hidden } = fieldFixture();
  const graph = attach(`parameter other as text = "${hidden}"
on spriteEntered
  local target as text = other
  local result as ${reader === 'fieldEditable' ? 'boolean' : ['fieldStart', 'fieldEnd', 'scrollTop'].includes(reader) ? 'number' : 'text'} = ${reader}(target${reader === 'selectionStyle' ? ', "color"' : ''})
end`);
  expect(() => removeStudioSprite(graph, hidden)).toThrow('editable field reference');
  const { content, dependencies } = projectStudioPlayer(graph, selection, defaultRun);
  expect(dependencies.addedSceneIds).toContain(omitted.id);
  expect(validateStudioPlayerContent(content)).toEqual(content);
});

it.each(['scrollByLine target, 1', 'scrollByPage target, -1', 'set scrollTop of target to 12'])(
  'publishes a field used only by %s',
  (command) => {
    const { attach, selection, omitted, hidden } = fieldFixture();
    const graph = attach(`on spriteEntered
  local target as text = "${hidden}"
  ${command}
end`);
    expect(() => removeStudioSprite(graph, hidden)).toThrow('editable field reference');
    const { content, dependencies } = projectStudioPlayer(graph, selection, defaultRun);
    expect(dependencies.addedSceneIds).toContain(omitted.id);
    expect(validateStudioPlayerContent(content)).toEqual(content);
  },
);

it('retains and remaps fields read only in a short-circuited boolean helper', () => {
  const { attach, selection, omitted, hidden } = fieldFixture();
  const graph = attach(`function canEdit() as boolean
  return not fieldEditable("${hidden}") or fieldFocus() == "${hidden}"
end function
on spriteEntered
  local available as boolean = true or canEdit()
end`);
  expect(() => removeStudioSprite(graph, hidden)).toThrow('editable field reference');
  const { content, dependencies } = projectStudioPlayer(graph, selection, defaultRun);
  expect(dependencies.addedSceneIds).toContain(omitted.id);
  expect(validateStudioPlayerContent(content)).toEqual(content);
  const idMap = createStudioIdMap();
  const copy = remapStudioGraph(content.graph, new Map(), { clone: true, idMap });
  const next = idMap.sprites.get(hidden);
  expect(next).toBeDefined();
  expect(next).not.toBe(hidden);
  const saved = getBehaviorLibrary(copy).definitions.find(({ name }) => name === 'Field script')!;
  expect(saved.source).toContain(`not fieldEditable("${next}") or fieldFocus() == "${next}"`);
});

it('keeps focus modes, current-sprite reads and unused functions local to the selected scenes', () => {
  const { attach, selection, omitted, hidden } = fieldFixture();
  const graph = attach(`parameter target as text = "disabled"
function unused() as text
  return fieldText("${hidden}")
end function
on spriteEntered
  set fieldText of sprite to fieldText(event.spriteId)
  local first as number = fieldStart(fieldFocus())
  set fieldFocus to "score"
  set fieldFocus to target
end`);
  const { content, dependencies } = projectStudioPlayer(graph, selection, defaultRun);
  expect(dependencies.sceneIds).not.toContain(omitted.id);
  expect(dependencies.spriteIds).not.toContain(hidden);
  expect(JSON.stringify(validateStudioPlayerContent(content))).not.toContain('Other field value');
});

it('requires explicit selection for computed field targets without exporting private text by default', () => {
  const { attach, selection, omitted, hidden } = fieldFixture();
  const graph = attach(`on spriteEntered
  set fieldFocus to concat("${hidden}", "")
end`);
  expect(() => projectStudioPlayer(graph, selection, defaultRun)).toThrow(
    'Select every scene containing editable fields',
  );
  expect(() => remapStudioGraph(graph, new Map(), { clone: true })).toThrow(/computed ID/);
  const { content } = projectStudioPlayer(
    graph,
    { ...selection, sceneIds: [...selection.sceneIds, omitted.id] },
    defaultRun,
  );
  expect(validateStudioPlayerContent(content)).toEqual(content);
});

it('publishes the timing of direct message recipients from selected sprite and frame senders', () => {
  const { graph, studio, opening, global, hidden } = projectedFixture();
  const hiddenSpan = studio.spans.find(({ spriteId }) => spriteId === hidden)!;
  const channel = studio.channels.find(({ id }) => id === hiddenSpan.channelId)!;
  const repeat = { id: id(), name: 'Second recipient placement', frameCount: 6 };
  const frameDestination = { id: id(), name: 'Frame recipient placement', frameCount: 6 };
  const unused = { id: id(), name: 'Unpublished sender', frameCount: 6 };
  const unusedDestination = { id: id(), name: 'Unpublished recipient', frameCount: 6 };
  studio.scenes.push(repeat, frameDestination, unused, unusedDestination);
  const place = (spriteId: string, sceneId: string) => {
    const lane = { ...channel, id: id(), sceneId };
    const span = { ...hiddenSpan, id: id(), channelId: lane.id, spriteId };
    studio.channels.push(lane);
    studio.spans.push(span);
    return span;
  };
  const sharedCast = studio.sprites.find(({ id }) => id === hidden)!;
  const frameRecipient = { ...sharedCast, id: id(), name: 'Frame recipient' };
  const unusedRecipient = { ...sharedCast, id: id(), name: 'Unpublished recipient' };
  studio.sprites.push(frameRecipient, unusedRecipient);
  const secondSpan = place(hidden, repeat.id);
  const frameSpan = place(frameRecipient.id, frameDestination.id);
  place(unusedRecipient.id, unusedDestination.id);

  const spriteSource = {
    id: id(),
    name: 'Sprite sender',
    version: 4,
    source:
      'parameter recipient as text\non spriteActivated\n  send "present" to sprite recipient\nend',
  };
  const frameSource = {
    id: id(),
    name: 'Frame sender',
    version: 4,
    source:
      'parameter recipient as text\non frameEntered\n  send "present" to sprite recipient\nend',
  };
  const definitions = saveStudioBehaviorDefinition(
    saveStudioBehaviorDefinition(graph, 'sprite', spriteSource),
    'frame',
    frameSource,
  );
  const withSpriteSender = setStudioBehaviorBinding(
    definitions,
    { spriteId: global },
    {
      id: id(),
      definitionId: spriteSource.id,
      enabled: true,
      parameters: { recipient: hidden },
    },
  );
  const withFrames = [
    { sceneId: opening.id, recipient: frameRecipient.id },
    { sceneId: unused.id, recipient: unusedRecipient.id },
  ].reduce(
    (current, { sceneId, recipient }) =>
      setStudioBehaviorBinding(
        current,
        { sceneId, frame: 2 },
        {
          id: id(),
          definitionId: frameSource.id,
          enabled: true,
          parameters: { recipient },
        },
      ),
    withSpriteSender,
  );

  const { content, dependencies } = projectStudioPlayer(
    withFrames,
    { sceneIds: [opening.id], explainStepIds: [], controlIds: [] },
    defaultRun,
  );
  const published = getStudioProject(content.graph)!;
  expect(published.spans).toEqual(expect.arrayContaining([hiddenSpan, secondSpan, frameSpan]));
  expect(dependencies.addedSceneIds).toEqual(
    expect.arrayContaining([channel.sceneId, repeat.id, frameDestination.id]),
  );
  expect(dependencies.sceneIds).not.toContain(unused.id);
  expect(dependencies.sceneIds).not.toContain(unusedDestination.id);
  expect(dependencies.spriteIds).not.toContain(unusedRecipient.id);
  expect(published.frameBehaviors).toHaveLength(1);
  expect(validateStudioPlayerContent(content)).toEqual(content);
});

it('retains each span Behavior and its marker closure only when that exact span is published', () => {
  const graph = blankGraph('Scoped package bindings');
  const project = emptyStudioProject();
  const [opening, outtake, destination, hidden] = [
    'Opening',
    'Outtake',
    'Details',
    'Private scene',
  ].map((name) => ({ id: id(), name, frameCount: 6 }));
  project.scenes = [opening, outtake, destination, hidden];
  const member = { id: id(), name: 'Badge', content: { kind: 'text', text: 'Badge' } as const };
  const sprite = {
    id: id(),
    name: 'Badge',
    castId: member.id,
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 50, heightPx: 30, rotationRad: 0 },
  };
  project.cast = [member];
  project.sprites = [sprite];
  project.channels = [opening, outtake].map(({ id: sceneId }) => ({
    id: id(),
    sceneId,
    name: 'Badge',
  }));
  project.spans = project.channels.map(({ id: channelId }) => ({
    id: id(),
    spriteId: sprite.id,
    channelId,
    firstFrame: 0,
    endFrame: 6,
  }));
  const [openingSpan, outtakeSpan] = project.spans;
  const [includedMarker, privateMarker] = [destination, hidden].map(({ id: sceneId, name }) => ({
    id: id(),
    sceneId,
    name,
    frame: 2,
  }));
  project.markers = [includedMarker, privateMarker];
  graph.diagram.settings.studio = project;

  const [includedSource, privateSource] = ['Open Details', 'Private Script'].map((name) => ({
    id: id(),
    name,
    version: 4,
    source: 'parameter target as text\non spriteActivated\n  go to marker target\nend',
  }));
  const withIncluded = setStudioBehaviorBinding(
    saveStudioBehaviorDefinition(graph, 'sprite', includedSource),
    { spanId: openingSpan.id },
    {
      id: id(),
      definitionId: includedSource.id,
      enabled: true,
      parameters: { target: includedMarker.id },
    },
  );
  const withBoth = setStudioBehaviorBinding(
    saveStudioBehaviorDefinition(withIncluded, 'sprite', privateSource),
    { spanId: outtakeSpan.id },
    {
      id: id(),
      definitionId: privateSource.id,
      enabled: true,
      parameters: { target: privateMarker.id },
    },
  );

  const publish = (sceneId: string) =>
    projectStudioPlayer(
      withBoth,
      { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
      defaultRun,
    );
  const { content, dependencies } = publish(opening.id);
  const captured = createStudioPlayerCapture(content, 'opening-only');
  expect(dependencies.sceneIds).toEqual([opening.id, destination.id]);
  expect(captured.project.sprites).toEqual([sprite]);
  expect(captured.project.spans).toEqual([openingSpan]);
  expect(captured.project.behaviorInstances).toMatchObject([
    { spanId: openingSpan.id, spriteId: sprite.id, definitionId: includedSource.id },
  ]);
  expect(captured.behaviorSources).toEqual([includedSource]);
  expect(captured.project.markers).toEqual([includedMarker]);
  expect(JSON.stringify(content)).not.toContain('Private');
  expect(validateStudioPlayerContent(JSON.parse(JSON.stringify(content)))).toEqual(content);

  const other = publish(outtake.id);
  expect(other.dependencies.sceneIds).toEqual([outtake.id, hidden.id]);
  expect(createStudioPlayerCapture(other.content, 'outtake-only').behaviorSources).toEqual([
    privateSource,
  ]);
});

it('retains and plays tempo for selected and dependent scenes without leaking omitted points', () => {
  const { graph, studio, opening, waitTarget, omitted } = projectedFixture();
  const openingTempo = { id: id(), sceneId: opening.id, frame: 0, rate: 2 } as const;
  const dependentTempo = { id: id(), sceneId: waitTarget.id, frame: 2, rate: 0.5 } as const;
  const omittedTempo = { id: id(), sceneId: omitted.id, frame: 1, rate: 0.25 } as const;
  studio.tempoPoints = [omittedTempo, dependentTempo, openingTempo];
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [opening.id], explainStepIds: [], controlIds: [] },
    { ...defaultRun, start: { sceneId: opening.id, frame: 0 } },
  );
  const portable = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
  const capture = createStudioPlayerCapture(portable, 'with-tempo');
  expect(capture.project.tempoPoints).toEqual([dependentTempo, openingTempo]);
  expect(studio.tempoPoints).toEqual([omittedTempo, dependentTempo, openingTempo]);

  const run = new StudioWorkerRun(capture);
  run.play();
  expect(run.advance(50)).toBe(true);
  expect(run.state().trace.filter(({ kind }) => kind === 'arrival')).toMatchObject([
    { tick: 0, position: { sceneId: opening.id, frame: 0 } },
    { tick: 50, position: { sceneId: opening.id, frame: 1 } },
  ]);
  expect(run.state().score.waits).toMatchObject([{ signal: 'go' }]);

  const leaked = structuredClone(content);
  getStudioProject(leaked.graph)!.tempoPoints!.push(omittedTempo);
  expect(() => validateStudioPlayerContent(leaked)).toThrow('Choose a scene in this project.');
});

it('keeps only bindings for published sprites and validates their sources', () => {
  const { graph, studio, opening, omitted, global, hidden } = projectedFixture();
  const queue = (JSON.parse(queueFixture) as StudioEnvelope).graph;
  graph.diagram.type = queue.diagram.type;
  graph.simulation = queue.simulation!;
  graph.nodes.push(...queue.nodes.map((node) => ({ ...node, diagramId: graph.diagram.id })));
  graph.edges.push(...queue.edges.map((edge) => ({ ...edge, diagramId: graph.diagram.id })));
  const workId = graph.simulation.nodes.find(({ type }) => type === 'work')!.id;
  studio.propertyBindings = [
    {
      id: id(),
      spriteId: global,
      source: { kind: 'work', nodeId: workId, metric: 'queueLength' },
      min: 0,
      max: 10,
      target: { kind: 'opacity', from: 0, to: 1 },
    },
    {
      id: id(),
      spriteId: hidden,
      source: { kind: 'body', bodyId: id(), metric: 'xM' },
      min: 0,
      max: 10,
      target: { kind: 'rotation', from: 0, to: 1 },
    },
  ];
  const publish = (sceneId: string) =>
    projectStudioPlayer(
      graph,
      { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
      defaultRun,
    );
  const { content } = publish(opening.id);
  const portable = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
  const parsed = getStudioProject(portable.graph)!;
  expect(parsed.propertyBindings).toEqual([studio.propertyBindings[0]]);
  expect(() => publish(omitted.id)).toThrow('references a missing Work node or physics body');

  parsed.propertyBindings![0].source = { kind: 'work', nodeId: 'deleted', metric: 'queueLength' };
  portable.graph.diagram.settings.studio = parsed;
  expect(() => validateStudioPlayerContent(portable)).toThrow(
    'references a missing Work node or physics body',
  );
});

it('retains the movie palette for a published indexed PNG before any Score points and omits muted data', async () => {
  const { graph } = await islandMovie();
  const studio = graph.diagram.settings.studio as ReturnType<typeof emptyStudioProject>;
  const base = studio.paletteCastId!;
  const png = studio.cast.find(({ content }) => content.kind === 'asset')!;
  const publish = () => {
    const { content } = projectStudioPlayer(
      graph,
      { sceneIds: [studio.scenes[0].id], explainStepIds: [], controlIds: [] },
      defaultRun,
    );
    return getStudioProject(
      validateStudioPlayerContent(JSON.parse(JSON.stringify(content))).graph,
    )!;
  };
  delete studio.palettePoints;
  const kept = publish();
  expect(kept.paletteCastId).toBe(base);
  expect(kept.palettePoints).toBeUndefined();
  expect(kept.cast.filter(({ content }) => content.kind === 'palette').map(({ id }) => id)).toEqual(
    [base],
  );
  expect(kept.cast).toContainEqual(png);
  studio.disabledScoreEffects = ['palette'];
  const muted = publish();
  expect(muted.paletteCastId).toBeUndefined();
  expect(muted.cast.some(({ content }) => content.kind === 'palette')).toBe(false);
  expect(muted.cast.find((m) => m.id === png.id)?.content).not.toHaveProperty('paletteIndices');
  expect(png.content).toHaveProperty('paletteIndices');
  expect(muted.assets).toEqual(studio.assets);
  // A mapped Cast original in a different scene should not pull its palette into the package.
  delete studio.disabledScoreEffects;
  const hidden = { id: id(), name: 'Out of scope', frameCount: 1800 };
  studio.scenes.push(hidden);
  studio.channels[0].sceneId = hidden.id;
  const other = publish();
  expect(other.paletteCastId).toBeUndefined();
  expect(other.cast.some((m) => m.id === png.id || m.id === base)).toBe(false);
  expect(other.assets).toEqual([]);
});

it('publishes the base palette and reachable palette points only while their Score effect is enabled', () => {
  const { graph, studio, opening, waitTarget, omitted } = projectedFixture();
  const [base, night, privatePalette] = ['Movie base', 'Night', 'Private palette'].map((name) => ({
    id: id(),
    name,
    content: { kind: 'palette' as const, colors: ['#aaaabb', '#ccccdd'] },
  }));
  studio.cast.push(base, night, privatePalette);
  studio.paletteCastId = base.id;
  const active = { id: id(), sceneId: waitTarget.id, frame: 2, castId: night.id, fadeFrames: 3 };
  const excluded = { id: id(), sceneId: omitted.id, frame: 0, castId: privatePalette.id };
  studio.palettePoints = [excluded, active];
  const publish = () =>
    projectStudioPlayer(
      graph,
      { sceneIds: [opening.id], explainStepIds: [], controlIds: [] },
      defaultRun,
    );
  const { content, dependencies } = publish();
  expect(dependencies.castIds).toEqual(expect.arrayContaining([base.id, night.id]));
  expect(dependencies.castIds).not.toContain(privatePalette.id);
  const portable = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
  const capture = createStudioPlayerCapture(portable, 'palettes');
  expect(capture.project).toMatchObject({ paletteCastId: base.id, palettePoints: [active] });
  expect(JSON.stringify(content)).not.toContain('Private palette');
  getStudioProject(content.graph)!.disabledScoreEffects = ['palette'];
  expect(() => validateStudioPlayerContent(content)).toThrow(/disabled Score effects/);

  for (const disabled of ['palette', 'cues'] as const) {
    studio.disabledScoreEffects = [disabled];
    const muted = publish();
    const exported = getStudioProject(validateStudioPlayerContent(muted.content).graph)!;
    expect(exported).not.toHaveProperty('paletteCastId');
    expect(exported).not.toHaveProperty('palettePoints');
    expect(exported.cast.some(({ content }) => content.kind === 'palette')).toBe(false);
    expect(studio.palettePoints).toEqual([excluded, active]);
    expect(studio.paletteCastId).toBe(base.id);
  }
});

it('retains only the transitions of selected and dependent Player scenes', () => {
  const { graph, studio, opening, waitTarget, omitted } = projectedFixture();
  const fadeIn = {
    id: id(),
    sceneId: opening.id,
    frame: 0,
    durationFrames: 2,
    kind: 'fadeIn',
  } as const;
  const fadeOut = {
    id: id(),
    sceneId: waitTarget.id,
    frame: 2,
    durationFrames: 2,
    kind: 'fadeOut',
  } as const;
  const excluded = {
    id: id(),
    sceneId: omitted.id,
    frame: 0,
    durationFrames: 2,
    kind: 'fadeIn',
  } as const;
  studio.transitionPoints = [fadeOut, excluded, fadeIn];
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [opening.id], explainStepIds: [], controlIds: [] },
    defaultRun,
  );
  const portable = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
  expect(createStudioPlayerCapture(portable, 'with-transitions').project.transitionPoints).toEqual([
    fadeOut,
    fadeIn,
  ]);
  expect(studio.transitionPoints).toEqual([fadeOut, excluded, fadeIn]);

  const leaked = structuredClone(content);
  getStudioProject(leaked.graph)!.transitionPoints!.push(excluded);
  expect(() => validateStudioPlayerContent(leaked)).toThrow('Choose a scene in this project.');
});

it('publishes the whole scene supplying a transition picture only while the effect is on', () => {
  const { graph, studio, opening, omitted, hidden } = projectedFixture();
  const source = { sceneId: omitted.id, frame: 1 };
  const start = { sceneId: opening.id, frame: 0 };
  studio.transitionPoints = [
    { id: id(), ...start, kind: 'push', direction: 'right', from: source, durationFrames: 2 },
    { id: id(), ...source, kind: 'dissolve', from: start, durationFrames: 2 },
  ];
  const publish = () =>
    projectStudioPlayer(
      graph,
      { sceneIds: [opening.id], explainStepIds: [], controlIds: [] },
      defaultRun,
    );
  const { content, dependencies } = publish();
  expect(dependencies.sceneIds).toContain(omitted.id);
  const exported = getStudioProject(validateStudioPlayerContent(content).graph)!;
  expect(exported.transitionPoints).toEqual(studio.transitionPoints);
  expect(exported.sprites.map(({ id }) => id)).toContain(hidden);
  expect(exported.assets).toHaveLength(2);
  studio.disabledScoreEffects = ['transition'];
  const muted = publish();
  expect(muted.dependencies.sceneIds).not.toContain(omitted.id);
  const withoutSource = getStudioProject(validateStudioPlayerContent(muted.content).graph)!;
  expect(withoutSource.transitionPoints).toBeUndefined();
  expect(withoutSource.assets).toHaveLength(1);
  expect(JSON.stringify(muted.content)).not.toContain(hidden);
});

it('retains the complete cue, Stage button and Chart dependency chain without unpublished sprites or metadata', () => {
  const fixture = projectedFixture();
  const {
    graph,
    opening,
    waitTarget,
    buttonTarget,
    chartTarget,
    firstStep,
    edge,
    parent,
    chart,
    global,
    button,
    linked,
    sharedAsset,
  } = fixture;
  const selection = { sceneIds: [opening.id], explainStepIds: [firstStep.id], controlIds: [] };
  const { content, dependencies } = projectStudioPlayer(graph, selection, defaultRun);
  const studio = getStudioProject(content.graph)!;
  expect(dependencies).toMatchObject({
    sceneIds: [chartTarget.id, opening.id, waitTarget.id, buttonTarget.id],
    addedSceneIds: [chartTarget.id, waitTarget.id, buttonTarget.id],
    explainStepIds: [firstStep.id],
    spriteIds: [global, button, linked],
    assetIds: [sharedAsset.id],
    nodeIds: [parent.id, chart.id],
    edgeIds: [edge.id],
  });
  expect(content.options.start).toEqual({ sceneId: opening.id, frame: 0 });
  expect(createStudioPlayerCapture(content, 'opening').start).toEqual(content.options.start);
  expect(studio.explainSteps).toEqual([firstStep]);
  expect(studio.spans.map(({ spriteId }) => spriteId)).toEqual([button, linked]);
  expect(
    studio.behaviorInstances?.map(({ spriteId, parameters }) => ({ spriteId, parameters })),
  ).toEqual([{ spriteId: linked, parameters: {} }]);
  expect(studio.assets).toEqual([sharedAsset]);
  expect(content.graph.diagram.id).toBe(graph.diagram.id);
  expect(content.graph.edges[0].id).toBe(edge.id);
  expect(JSON.stringify(content)).not.toMatch(/Private|Keep out|example\.test/);
  expect(validateStudioPlayerContent(JSON.parse(JSON.stringify(content)))).toEqual(content);
  expect(fixture.studio.sprites.some(({ id }) => id === fixture.hidden)).toBe(true);
});

it('keeps canonical native topology, script-only controls and the selected scenario snapshot', () => {
  const { graph } = JSON.parse(queueFixture) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const model = graph.simulation!;
  const library = graph.diagram.settings.behaviors!;
  const watcher = library.bindings[0];
  const workId = model.nodes.find(({ type }) => type === 'work')!.id;
  const extra = makeAsset().id;
  project.exploreControls = [
    {
      id: extra,
      label: 'Private until exposed',
      help: '',
      unit: '',
      target: { kind: 'work-capacity', nodeId: workId },
      input: {
        kind: 'choice',
        initial: 1,
        options: [
          { label: 'One', value: 1 },
          { label: 'Two', value: 2 },
        ],
      },
    },
    {
      id: id(),
      label: 'Open connection',
      help: '',
      unit: '',
      target: { kind: 'edge-enabled', edgeId: model.edges[0].id },
      input: { kind: 'boolean', initial: true },
    },
  ];
  model.nodes[0].metadata = { tracking: 'excluded' };
  model.scenarios = [
    {
      id: 'rush',
      name: 'Rush',
      overrides: { behaviors: { [watcher.id]: { parameters: { threshold: 8 } } } },
    },
    {
      id: 'quiet',
      name: 'Quiet',
      overrides: {
        behaviors: { [watcher.id]: { enabled: false, parameters: { obsolete: 'Private' } } },
      },
    },
    { id: 'unpublished', name: 'Unpublished', overrides: {} },
  ];
  const quietStep = {
    id: id(),
    title: 'Quiet scenario',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    score: { markerId: project.markers![0].id, mode: 'reset' as const, scenarioId: 'quiet' },
    pauseForExperiment: false,
  };
  project.explainSteps = [quietStep];
  const { content } = projectStudioPlayer(
    graph,
    {
      sceneIds: [project.scenes[0].id],
      explainStepIds: [quietStep.id],
      controlIds: [project.exploreControls[1].id],
    },
    { ...defaultRun, scenarioId: 'rush', useModelBehaviors: true },
  );
  expect(content.exposedControlIds).toEqual([project.exploreControls[1].id]);
  expect(getStudioProject(content.graph)?.exploreControls).toEqual(project.exploreControls);
  expect(content.graph.simulation?.nodes.map(({ id }) => id)).toEqual(
    model.nodes.map(({ id }) => id),
  );
  expect(content.graph.simulation?.nodes[0].metadata).toBeUndefined();
  expect(content.graph.simulation?.scenarios.map(({ id }) => id)).toEqual(['rush', 'quiet']);
  expect(content.exposedScenarioIds).toEqual(['rush']);
  expect(studioPlayerExposedScenarios(content).map(({ id }) => id)).toEqual(['rush']);
  expect(() => validateStudioPlayerContent({ ...content, exposedScenarioIds: ['quiet'] })).toThrow(
    'starting model scenario',
  );
  expect(() =>
    validateStudioPlayerContent({ ...content, exposedScenarioIds: ['rush', 'rush'] }),
  ).toThrow('only once');
  expect(content.graph.simulation?.scenarios[1].overrides.behaviors).toEqual({
    [watcher.id]: { enabled: false },
  });
  const capture = createStudioPlayerCapture(content, 'player');
  expect(
    capture.options.behaviors?.bindings.find(({ id }) => id === watcher.id)?.parameters.threshold,
  ).toBe(8);
  expect(capture.options.scenarioId).toBe('rush');
  expect(
    createStudioPlayerCapture(content, 'baseline', { scenarioId: undefined }).options.scenarioId,
  ).toBeUndefined();
  expect(() =>
    createStudioPlayerCapture(content, 'unpublished', { scenarioId: 'unpublished' }),
  ).toThrow('published');
  expect(capture.behaviorSources?.some(({ source }) => source.includes('signal score'))).toBe(true);
});

it('validates reserve closing against scenarios retained by published Explain steps', () => {
  const { graph } = JSON.parse(queueFixture) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const { id: workId } = graph.simulation!.nodes.find(({ type }) => type === 'work')!;
  const scenario = {
    id: 'without-watchers',
    name: 'Without watchers',
    overrides: {
      behaviors: Object.fromEntries(
        graph.diagram.settings.behaviors!.bindings.map(({ id }) => [id, { enabled: false }]),
      ),
    },
  };
  graph.simulation!.scenarios = [scenario];
  const step = {
    id: id(),
    title: 'Review without watchers',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    score: { markerId: project.markers![0].id, mode: 'reset' as const, scenarioId: scenario.id },
    pauseForExperiment: true,
  };
  project.explainSteps = [step];
  const selection = { sceneIds: [project.scenes[0].id], explainStepIds: [], controlIds: [] };
  const options = {
    ...defaultRun,
    useModelBehaviors: true,
    queueSignals: {
      upper: 20,
      lower: 10,
      upSignal: 'rush',
      downSignal: 'normal',
      closeReserveNodeId: workId,
    },
  };

  const { content } = projectStudioPlayer(graph, selection, options);
  expect(content.graph.simulation?.scenarios).toEqual([]);
  expect(createStudioPlayerCapture(content, 'base').options.behaviors?.bindings).toHaveLength(2);
  expect(() =>
    projectStudioPlayer(graph, { ...selection, explainStepIds: [step.id] }, options),
  ).toThrow('Player reserve closing needs enabled native Behaviors for “Without watchers”.');
  expect(() =>
    projectStudioPlayer(graph, { ...selection, scenarioIds: [scenario.id] }, options),
  ).toThrow('Player reserve closing needs enabled native Behaviors for “Without watchers”.');
  expect(() =>
    projectStudioPlayer(graph, { ...selection, scenarioIds: ['unknown'] }, options),
  ).toThrow('Missing model scenario ID');
});

it('pins the whole solver capture including a collider without Stage art and reuses the actual physics worker', () => {
  const graph = createStudioPhysicsExample('bounce');
  const project = getStudioProject(graph)!;
  const ground = project.bodies!.find(({ type }) => type === 'static')!;
  const bodyId = id();
  const headless = {
    ...ground,
    id: bodyId,
    collider: { ...ground.collider, id: id() },
    pose: { ...ground.pose, xM: 50 },
  };
  project.bodies!.push(headless);
  const { content, dependencies } = projectStudioPlayer(
    graph,
    { sceneIds: [project.scenes[0].id], explainStepIds: [], controlIds: [] },
    defaultRun,
  );
  expect(dependencies.bodyIds).toContain(bodyId);
  expect(getStudioProject(content.graph)?.bodies).toContainEqual(headless);
  const capture = createStudioPlayerCapture(content, 'physics-player');
  const worker = new StudioWorkerRun(capture, StudioPhysicsRuntime);
  worker.play();
  while (!worker.advance(5_000)) {}
  expect(worker.state().physics?.contacts).toContainEqual(
    expect.objectContaining({ kind: 'impact' }),
  );
  expect(worker.state().physics?.engine).toBe('planck@1.4.2');
  expect(
    worker.state().behaviors?.instanceProperties.some(({ values }) => Number(values.hits) > 0),
  ).toBe(true);
});

it('publishes the selected physics scenarios and includes a named start as a dependency', () => {
  const graph = createStudioPhysicsExample('impulse');
  const nativeScenario = { id: 'quiet', name: 'Quiet', overrides: {} };
  graph.diagram.type = 'process-simulator';
  graph.simulation = { ...createEmptySimulationModel(), scenarios: [nativeScenario] };
  const project = getStudioProject(graph)!;
  const first = { id: id(), name: 'No initial bodies', initialBodyIds: [] };
  const alternative = {
    id: id(),
    name: 'One initial body',
    initialBodyIds: [project.bodies![0].id],
  };
  const privateScenario = { id: id(), name: 'Private physics test', initialBodyIds: [] };
  project.physicsScenarios = [first, alternative, privateScenario];
  const selection = { sceneIds: [project.scenes[0].id], explainStepIds: [], controlIds: [] };
  const { content, dependencies } = projectStudioPlayer(
    graph,
    { ...selection, physicsScenarioIds: [alternative.id] },
    { ...defaultRun, scenarioId: nativeScenario.id, physicsScenarioId: first.id },
  );
  expect(getStudioProject(content.graph)?.physicsScenarios).toEqual([first, alternative]);
  expect(getStudioProject(content.graph)?.bodies).toEqual(project.bodies);
  expect(dependencies.physicsScenarioIds).toEqual([first.id, alternative.id]);
  expect(content).not.toHaveProperty('exposedPhysicsScenarioIds');
  expect(() =>
    validateStudioPlayerContent({ ...content, exposedPhysicsScenarioIds: [alternative.id] }),
  ).toThrow('starting physics scenario');
  expect(() =>
    validateStudioPlayerContent({ ...content, exposedPhysicsScenarioIds: [first.id, first.id] }),
  ).toThrow('only once');
  expect(() =>
    validateStudioPlayerContent({ ...content, exposedPhysicsScenarioIds: [first.id] }),
  ).toThrow('unused physics scenario');
  expect(createStudioPlayerCapture(content, 'named-default')).toMatchObject({
    physicsScenarioId: first.id,
    initialBodyIds: [],
    options: { scenarioId: nativeScenario.id },
  });
  expect(
    createStudioPlayerCapture(content, 'alternative', { physicsScenarioId: alternative.id }),
  ).toMatchObject({
    physicsScenarioId: alternative.id,
    initialBodyIds: alternative.initialBodyIds,
    options: { scenarioId: nativeScenario.id },
  });
  const baseModel = createStudioPlayerCapture(content, 'base-model', { scenarioId: undefined });
  expect(baseModel.options).not.toHaveProperty('scenarioId');
  expect(baseModel).toMatchObject({ physicsScenarioId: first.id, initialBodyIds: [] });
  expect(
    createStudioPlayerCapture(content, 'all-bodies', { physicsScenarioId: undefined }),
  ).not.toHaveProperty('initialBodyIds');
  expect(() =>
    validateStudioPlayerContent({
      ...content,
      options: { ...content.options, physicsScenarioId: privateScenario.id },
    }),
  ).toThrow('physics scenario');
  expect(() =>
    projectStudioPlayer(
      graph,
      { ...selection, physicsScenarioIds: [alternative.id, alternative.id] },
      defaultRun,
    ),
  ).toThrow('only once');

  const legacy = projectStudioPlayer(graph, selection, defaultRun).content;
  expect(getStudioProject(legacy.graph)).not.toHaveProperty('physicsScenarios');
  delete project.physicsScenarios;
  expect(legacy).toEqual(projectStudioPlayer(graph, selection, defaultRun).content);
});

it('supports Explore without Score and rejects unrecognized, unsafe or dangling packaged data', () => {
  const graph = createStudioExploreExample('redundancy');
  const control = getStudioProject(graph)!.exploreControls!.find(
    ({ target }) => target.kind === 'edge-enabled',
  )!;
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [], explainStepIds: [], controlIds: [control.id] },
    defaultRun,
  );
  expect(getStudioProject(content.graph)?.scenes).toEqual([]);
  expect(() => new StudioWorkerRun(createStudioPlayerCapture(content, 'explore'))).not.toThrow();
  expect(() => validateStudioPlayerContent({ ...content, formatVersion: 2 })).toThrow(
    'Unsupported Player content version',
  );
  expect(() => validateStudioPlayerContent({ ...content, exposedControlIds: [id()] })).toThrow(
    'Missing Explore control',
  );
  const withWorkspace = structuredClone(content);
  withWorkspace.graph.diagram.settings.mcpGrant = 'unexpected';
  expect(() => validateStudioPlayerContent(withWorkspace)).toThrow(
    'Unsupported Player diagram settings',
  );
  const missingTarget = structuredClone(content);
  const bound = getStudioProject(missingTarget.graph)!.exploreControls!.find(
    ({ id }) => id === control.id,
  )!;
  if (bound.target.kind !== 'edge-enabled') throw new Error('Expected native Explore connection');
  bound.target.edgeId = id();
  expect(() => validateStudioPlayerContent(missingTarget)).toThrow('needs a simulation connection');
  const fixture = projectedFixture();
  const valid = projectStudioPlayer(
    fixture.graph,
    { sceneIds: [fixture.opening.id], explainStepIds: [fixture.firstStep.id], controlIds: [] },
    defaultRun,
  ).content;
  const damaged = structuredClone(valid);
  damaged.graph.edges = [];
  expect(() => validateStudioPlayerContent(damaged)).toThrow('references missing Chart objects');
  getStudioProject(valid.graph)!.assets = [];
  expect(() => validateStudioPlayerContent(valid)).toThrow('Choose an asset');
});
