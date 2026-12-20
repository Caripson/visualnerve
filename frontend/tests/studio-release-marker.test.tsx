import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { compileStudioBehavior } from '../src/behaviors/language';
import { blankGraph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import {
  attachStudioBehavior,
  saveStudioBehaviorDefinition,
  setStudioBehaviorBinding,
  studioBehaviorBindingsForTarget,
  studioBehaviorTargetScope,
  type StudioBehaviorTarget,
} from '../src/studio/behavior-authoring';
import {
  createStudioCastCollection,
  previewStudioCastCollectionImport,
} from '../src/studio/cast-collections';
import {
  createStudioIdMap,
  emptyStudioProject,
  getStudioProject,
  studioBehaviorInstances,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import {
  createStudioPlayerCapture,
  projectStudioPlayer,
  validateStudioPlayerContent,
} from '../src/studio/player/document';
import {
  removeStudioMarker,
  removeStudioScene,
  upsertStudioMarker,
} from '../src/studio/score-authoring';
import { StudioBehaviorEditor } from '../src/studio/StudioBehaviorEditor';
import { decodeProjectTransfer, encodeProjectTransfer } from '../src/studio/transfer';

vi.mock(import('../src/studio/feature'), async (original) => ({
  ...(await original()),
  studioEnabled: true,
}));

const id = () => crypto.randomUUID();

function releaseProject(event = 'castPointer', command = 'go to marker') {
  const project = emptyStudioProject();
  const [opening, selected, omitted] = ['Menu', 'East', 'West'].map((name) => ({
    id: id(),
    name,
    frameCount: 6,
  }));
  project.scenes.push(opening, selected, omitted);
  const [marker, other] = [selected, omitted].map(({ id: sceneId }) => ({
    id: id(),
    sceneId,
    name: 'Start',
    frame: 2,
  }));
  project.markers = [marker, other];
  const member = { id: id(), name: 'Arrow', content: { kind: 'button' as const, text: 'Open' } };
  const sprite = {
    id: id(),
    name: 'Menu arrow',
    castId: member.id,
    opacity: 1,
    transform: { xPx: 40, yPx: 50, widthPx: 66, heightPx: 38, rotationRad: 0 },
  };
  const channel = { id: id(), sceneId: opening.id, name: 'Navigation' };
  const span = { id: id(), spriteId: sprite.id, channelId: channel.id, firstFrame: 0, endFrame: 6 };
  project.cast.push(member);
  project.sprites.push(sprite);
  project.channels.push(channel);
  project.spans.push(span);
  const condition =
    event === 'frameEntered'
      ? 'event.frame == 0'
      : 'event.phase == "up" and event.button == "primary"';
  const definition = {
    id: id(),
    name: 'Turn',
    version: 4,
    source: `parameter whereTo as text
on ${event}
  if ${condition} then
    ${command} whereTo
  end if
end`,
  };
  const target: StudioBehaviorTarget =
    event === 'spritePointer'
      ? { spanId: span.id }
      : event === 'castPointer'
        ? { castId: member.id }
        : event === 'framePointer' || event === 'frameEntered'
          ? { sceneId: opening.id, frame: 0 }
          : { movie: true };
  const scope = studioBehaviorTargetScope(target);
  const saved = saveStudioBehaviorDefinition(
    withStudioProject(blankGraph('Pick a coast'), project),
    scope,
    definition,
  );
  const { graph, bindingId } = attachStudioBehavior(saved, target, definition.id);
  const binding = {
    id: bindingId,
    definitionId: definition.id,
    parameters: { whereTo: marker.id },
    enabled: true,
  };
  return { graph, scope, definition, binding, target, opening, marker, other };
}

it.each([
  ...['castPointer', 'spritePointer', 'framePointer', 'moviePointer', 'primaryPointer'].map(
    (event) => [event, 'go to marker'],
  ),
  ['castPointer', 'play marker'],
  ['frameEntered', 'play marker'],
])(
  'tracks %s %s IDs through edits, cloning, transfer and selective Player export',
  (event, command) => {
    const { graph, scope, definition, target, binding, opening, marker, other } = releaseProject(
      event,
      command,
    );
    const selection = { sceneIds: [opening.id], explainStepIds: [], controlIds: [] };
    const options = { seed: 1, durationSeconds: 10 };
    expect(projectStudioPlayer(graph, selection, options).dependencies.addedSceneIds).toEqual([]);
    const literal = definition.source.replace(`${command} whereTo`, `${command} "${marker.id}"`);
    expect(compileStudioBehavior(literal, 4, scope)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('required text parameter') },
    });
    expect(() =>
      setStudioBehaviorBinding(graph, target, { ...binding, parameters: { whereTo: id() } }),
    ).toThrow('Choose a Score marker in this project');
    const attached = setStudioBehaviorBinding(graph, target, binding);
    const renamed = { ...marker, name: 'Arrival', frame: 3 };
    const updated = upsertStudioMarker(attached, renamed);
    const savedBindings = studioBehaviorBindingsForTarget(getStudioProject(attached)!, target);
    expect(savedBindings).toMatchObject([binding]);
    expect(studioBehaviorBindingsForTarget(getStudioProject(updated)!, target)).toEqual(
      savedBindings,
    );
    expect(() => removeStudioMarker(updated, marker.id)).toThrow(
      expect.objectContaining({
        code: 'STUDIO_MARKER_IN_USE',
        message: expect.stringContaining('Behavior “Turn”'),
      }),
    );
    expect(() => removeStudioScene(updated, marker.sceneId)).toThrow(
      expect.objectContaining({
        code: 'STUDIO_SCENE_IN_USE',
        message: expect.stringContaining('Behavior “Turn”'),
      }),
    );
    const copy = JSON.parse(JSON.stringify(encodeProjectTransfer(updated)));
    const imported = decodeProjectTransfer(structuredClone(copy));
    expect(imported).toEqual(updated);
    copy.graph.diagram.settings.studio.markers = [other];
    expect(() => decodeProjectTransfer(copy)).toThrow('Choose a Score marker in this project');
    const idMap = createStudioIdMap();
    const clone = remapStudioGraph(imported, new Map(), { clone: true, idMap });
    const copied = getStudioProject(clone)!;
    expect(idMap.markers.get(marker.id)).not.toBe(marker.id);
    expect(studioBehaviorInstances(copied)[0].parameters).toEqual({
      whereTo: idMap.markers.get(marker.id),
    });
    expect(getBehaviorLibrary(clone).definitions[0].source).toBe(definition.source);
    const { content, dependencies } = projectStudioPlayer(imported, selection, options);
    expect(dependencies.addedSceneIds).toEqual([marker.sceneId]);
    expect(JSON.stringify(content)).not.toContain(other.sceneId);
    const player = validateStudioPlayerContent(JSON.parse(JSON.stringify(content)));
    const capture = createStudioPlayerCapture(player, 'release');
    expect(capture.project.markers).toEqual([renamed]);
    expect(studioBehaviorBindingsForTarget(capture.project, target)).toEqual(savedBindings);
    const invalid = structuredClone(content);
    getStudioProject(invalid.graph)!.markers = [];
    expect(() => validateStudioPlayerContent(invalid)).toThrow(/Score marker/);
  },
);

it.each(['go to marker', 'play marker'])(
  'protects the %s target and keeps its ID out of a portable Cast script',
  (command) => {
    const { graph, target, binding, definition, marker } = releaseProject('castPointer', command);
    const attached = setStudioBehaviorBinding(graph, target, binding);
    expect(() => removeStudioMarker(attached, marker.id)).toThrow(
      'Behavior “Turn” on Cast member “Arrow”',
    );
    const selection = { memberIds: [], behaviorIds: [definition.id] };
    const collection = createStudioCastCollection(attached, 'Navigation', selection);
    expect(JSON.stringify(collection)).not.toContain(marker.id);
    const preview = previewStudioCastCollectionImport(graph, collection, selection);
    expect(preview.behaviors[0].references).toEqual([{ kind: 'marker', name: 'whereTo' }]);
  },
);

it('does not block removal of a scene that owns both the marker and the only referring frame', () => {
  const { graph, target, binding, marker, opening } = releaseProject('framePointer');
  const moved = upsertStudioMarker(graph, { ...marker, sceneId: opening.id });
  const result = removeStudioScene(setStudioBehaviorBinding(moved, target, binding), opening.id);
  expect(getStudioProject(result)?.frameBehaviors).toEqual([]);
});

it.each(['castPointer', 'spritePointer'])(
  'binds a %s script to the correct scene when marker names repeat',
  (event) => {
    const { graph, scope, target, definition, marker, other } = releaseProject(event);
    const bindings = studioBehaviorBindingsForTarget(getStudioProject(graph)!, target);
    const onEditBinding = vi.fn();
    render(
      <StudioBehaviorEditor
        graph={graph}
        scope={scope}
        targetLabel="Arrow"
        bindings={bindings}
        onSaveDefinition={vi.fn()}
        onEditBinding={onEditBinding}
      />,
    );
    const picker = screen.getByRole('combobox', { name: 'Score marker · whereTo' });
    expect(within(picker).getByRole('option', { name: 'Start · East · Frame 2' })).toHaveValue(
      marker.id,
    );
    expect(within(picker).getByRole('option', { name: 'Start · West · Frame 2' })).toHaveValue(
      other.id,
    );
    fireEvent.change(picker, { target: { value: other.id } });
    expect(onEditBinding).toHaveBeenCalledExactlyOnceWith({
      original: bindings[0],
      kind: 'parameter',
      definition,
      name: 'whereTo',
      value: other.id,
    });
  },
);
