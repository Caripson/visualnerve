import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createBehaviorDemo } from '../src/behaviors/demo';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import { canRunBehavior } from '../src/behaviors/trust';
import { blankGraph } from '../src/model/types';
import { createSimulationGraph } from '../src/simulation/document';
import { createBasicModel } from '../src/simulation/examples';
import { withStudioProject } from '../src/studio/authoring';
import type { StudioBehaviorFault } from '../src/studio/behavior-runtime';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import { createStudioFieldExample } from '../src/studio/field-example';
import { StudioBehaviorEditor } from '../src/studio/StudioBehaviorEditor';
import { StudioBehaviorFaultNotice } from '../src/studio/StudioBehaviorFaultNotice';
import { StudioModelBehaviors } from '../src/studio/StudioModelBehaviors';

it.each([
  {
    media: 'Video',
    subject: 'video sprite',
    command: 'set movieRate of sprite screen to 1',
    member: 'Movie',
  },
  {
    media: 'Panorama',
    subject: 'panorama sprite',
    command: 'set pan of sprite screen to pan(screen) + 1.0',
    member: 'Tour',
  },
  { media: 'GIF', subject: 'GIF sprite', command: 'pause gif sprite screen', member: 'Light' },
])(
  'offers only $media sprites for matching commands and lets an old selection be corrected',
  ({ media, subject, command, member }) => {
    const project = emptyStudioProject();
    const assetId = crypto.randomUUID();
    if (media === 'Video')
      project.mediaAssets = [
        {
          id: assetId,
          formatVersion: 1,
          encoding: 'base64',
          byteLength: 1,
          durationMs: 200,
          data: 'AA==',
          sha256: 'a'.repeat(64),
          kind: 'video',
          mime: 'video/webm',
          widthPx: 640,
          heightPx: 480,
        },
      ];
    const imageId = crypto.randomUUID();
    project.assets.push({
      id: imageId,
      formatVersion: 1,
      encoding: 'base64',
      byteLength: 1,
      data: 'AA==',
      sha256: 'b'.repeat(64),
      mime: 'image/png',
      widthPx: 512,
      heightPx: 256,
    });
    project.cast.push(
      { id: crypto.randomUUID(), name: 'Title', content: { kind: 'text', text: 'Intro' } },
      {
        id: crypto.randomUUID(),
        name: 'Light',
        content: { kind: 'animatedGif', frames: [{ assetId: imageId, delayMs: 100 }] },
      },
    );
    project.cast.push({
      id: crypto.randomUUID(),
      name: 'Tour',
      content: {
        kind: 'panorama',
        startNodeId: 1,
        widthPx: 640,
        heightPx: 360,
        nodes: [
          {
            id: 1,
            name: 'Island',
            pan: 0,
            tilt: 0,
            fieldOfView: 60,
            hotspots: [],
            assetId: imageId,
          },
        ],
      },
    });
    if (media === 'Video')
      project.cast.push({
        id: crypto.randomUUID(),
        name: 'Movie',
        content: { kind: 'media', assetId },
      });
    project.sprites = project.cast.map(({ id, name }) => ({
      id: crypto.randomUUID(),
      name,
      castId: id,
      opacity: 1,
      transform: { xPx: 0, yPx: 0, widthPx: 160, heightPx: 90, rotationRad: 0 },
    }));
    const definition = {
      id: 'cinema',
      name: 'Playback',
      version: 4,
      source: `parameter screen as text\non startMovie\n  ${command}\nend`,
    };
    const graph = setBehaviorLibrary(withStudioProject(blankGraph('Cinema'), project), {
      definitions: [definition],
      bindings: [],
    });
    const binding = {
      id: crypto.randomUUID(),
      definitionId: definition.id,
      enabled: false,
      parameters: { screen: project.sprites[0].id },
    };
    const onEditBinding = vi.fn();
    render(
      <StudioBehaviorEditor
        graph={graph}
        scope="movie"
        targetLabel="Movie"
        bindings={[binding]}
        onSaveDefinition={vi.fn()}
        onEditBinding={onEditBinding}
      />,
    );
    const selector = screen.getByRole('combobox', { name: `${media} sprite · screen` });
    expect(selector).toHaveValue('');
    expect(
      within(selector)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual([`Unavailable ${subject}`, member]);
    const value = project.sprites.find(({ name }) => name === member)!.id;
    fireEvent.change(selector, { target: { value } });
    expect(onEditBinding).toHaveBeenCalledWith({
      kind: 'parameter',
      original: binding,
      definition,
      name: 'screen',
      value,
    });
  },
);

it('keeps the captured fault source when its exact frame attachment is moved or removed', () => {
  const definition = {
    id: 'command',
    name: 'Change the state',
    version: 4,
    source: 'on frameEntered\n  signal score "change"\nend',
  };
  const binding = {
    id: 'frame-cue',
    definitionId: definition.id,
    sceneId: 'published-scene',
    frame: 2,
    parameters: {},
    enabled: true,
  };
  const capturedProject = {
    ...emptyStudioProject(),
    scenes: [{ id: binding.sceneId, name: 'Captured scene', frameCount: 15 }],
    frameBehaviors: [binding],
  };
  const fault: StudioBehaviorFault = {
    instanceId: binding.id,
    definitionId: definition.id,
    name: definition.name,
    line: 2,
    column: 3,
    message: 'Score signal chain is too deep.',
    event: {
      kind: 'frameEntered',
      sceneId: binding.sceneId,
      frame: binding.frame,
      tick: 20,
      arrivalOrdinal: 5,
    },
  };
  const onOpenTarget = vi.fn();
  const props = {
    fault,
    capture: { diagramVersion: 4, project: capturedProject, behaviorSources: [definition] },
    onOpenTarget,
    onReset: vi.fn(),
    onStop: vi.fn(),
  };
  const { rerender } = render(
    <StudioBehaviorFaultNotice {...props} savedProject={capturedProject} />,
  );
  const inspect = screen.getByRole('button', { name: 'Inspect fault source' });
  fireEvent.click(inspect);
  const dialog = within(screen.getByRole('dialog', { name: 'Captured Behavior fault' }));
  const source = dialog.getByLabelText(`${definition.name} source`);
  expect(source.textContent).toBe(definition.source);
  expect(dialog.getByText('Line 2, column 3')).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: 'Open target' }));
  expect(onOpenTarget).toHaveBeenCalledWith(definition.id, {
    kind: 'frame',
    sceneId: binding.sceneId,
    frame: binding.frame,
    bindingId: binding.id,
  });
  fireEvent.click(inspect);
  for (const frameBehaviors of [[{ ...binding, frame: 9 }], []]) {
    rerender(
      <StudioBehaviorFaultNotice
        {...props}
        savedProject={{ ...capturedProject, frameBehaviors }}
      />,
    );
    const reopened = within(screen.getByRole('dialog', { name: 'Captured Behavior fault' }));
    expect(reopened.queryByRole('button', { name: 'Open target' })).toBeNull();
    expect(reopened.getByLabelText(`${definition.name} source`).textContent).toBe(
      definition.source,
    );
    expect(reopened.getByText('Line 2, column 3')).toBeVisible();
  }
  expect(onOpenTarget).toHaveBeenCalledTimes(1);
});

it('selects and focuses the requested saved Behavior and allows later manual selection', () => {
  const [first, second] = ['first', 'second'].map((id) => ({
    id,
    name: id,
    version: 4,
    source: `on spriteEntered\n  signal score "${id}"\nend`,
  }));
  const graph = setBehaviorLibrary(blankGraph('Cast navigation'), {
    definitions: [first, second],
    bindings: [],
  });
  const props = {
    graph,
    scope: 'sprite' as const,
    targetLabel: 'Checkout staff',
    bindings: [],
    onSaveDefinition: vi.fn(),
    onEditBinding: vi.fn(),
  };
  const { rerender } = render(<StudioBehaviorEditor {...props} />);
  const savedBehavior = screen.getByRole('combobox', { name: 'Saved Behavior' });
  const request = { definitionId: second.id };
  rerender(<StudioBehaviorEditor {...props} selectionRequest={request} />);
  expect(savedBehavior).toHaveValue(second.id);
  expect(savedBehavior).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Review saved source' })).toBeVisible();
  expect(canRunBehavior(graph.diagram.id, second)).toBe(false);

  fireEvent.change(savedBehavior, { target: { value: first.id } });
  rerender(<StudioBehaviorEditor {...props} selectionRequest={request} />);
  expect(savedBehavior).toHaveValue(first.id);
  rerender(<StudioBehaviorEditor {...props} selectionRequest={{ definitionId: second.id }} />);
  expect(savedBehavior).toHaveValue(second.id);
  rerender(<StudioBehaviorEditor {...props} selectionRequest={{ definitionId: 'missing' }} />);
  expect(savedBehavior).toHaveValue(second.id);
  expect(props.onSaveDefinition).not.toHaveBeenCalled();
  expect(props.onEditBinding).not.toHaveBeenCalled();
});

it('selects editable placements by name and focus modes in the postal code example', async () => {
  const graph = createStudioFieldExample('Parcel');
  const [binding] = getStudioProject(graph)!.behaviorInstances!;
  const onEditBinding = vi.fn();
  render(
    <StudioBehaviorEditor
      graph={graph}
      scope="sprite"
      targetLabel="Postal code"
      bindings={[binding]}
      onSaveDefinition={vi.fn()}
      onEditBinding={onEditBinding}
    />,
  );
  const picker = screen.getByRole('combobox', { name: 'Field focus · nextField' });
  expect(picker).toHaveValue(String(binding.parameters.nextField));
  expect(
    within(picker)
      .getAllByRole('option')
      .map((item) => item.textContent),
  ).toEqual(['Choose field focus', 'Score', 'Disabled', 'Postal code', 'City']);
  fireEvent.change(picker, { target: { value: 'disabled' } });
  await waitFor(() => expect(picker).toBeEnabled());
  expect(onEditBinding).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ kind: 'parameter', name: 'nextField', value: 'disabled' }),
  );
});

it('offers ordinary text only for point-only parameters and keeps focus and read targets strict', async () => {
  const example = createStudioFieldExample('Postal');
  const project = getStudioProject(example)!;
  const [saved] = project.behaviorInstances!;
  const label = project.sprites.find(({ name }) => name === 'Heading')!;
  const definition = {
    ...getBehaviorLibrary(example).definitions[0],
    source: `parameter caption as text
parameter mixed as text
on spriteEntered
  local n as number = pointToChar(caption, point(1,2))
  local m as number = pointToLine(mixed, point(1,2))
  set fieldFocus to mixed
end`,
  };
  const graph = setBehaviorLibrary(example, { definitions: [definition], bindings: [] });
  const binding = {
    ...saved,
    enabled: false,
    parameters: { caption: label.id, mixed: saved.spriteId },
  };
  const onEditBinding = vi.fn();
  render(
    <StudioBehaviorEditor
      graph={graph}
      scope="sprite"
      targetLabel="Field"
      bindings={[binding]}
      onSaveDefinition={vi.fn()}
      onEditBinding={onEditBinding}
    />,
  );
  const point = screen.getByRole('combobox', { name: 'Text sprite · caption' });
  expect(point).toHaveValue(label.id);
  expect(within(point).queryByRole('option', { name: 'Top rule' })).not.toBeInTheDocument();
  expect(within(point).queryByRole('option', { name: 'Score' })).not.toBeInTheDocument();
  const mixed = screen.getByRole('combobox', { name: 'Editable field · mixed' });
  expect(within(mixed).queryByRole('option', { name: 'Heading' })).not.toBeInTheDocument();
  expect(within(mixed).queryByRole('option', { name: 'Score' })).not.toBeInTheDocument();
  fireEvent.change(point, { target: { value: saved.spriteId } });
  await waitFor(() =>
    expect(onEditBinding).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'caption', value: saved.spriteId }),
    ),
  );
});

it('uses a field default, restores it after an override and rejects stale or non-field choices', async () => {
  const example = createStudioFieldExample('Postal');
  const project = getStudioProject(example)!;
  const [saved] = project.behaviorInstances!;
  const first = saved.spriteId;
  const second = String(saved.parameters.nextField);
  const label = project.sprites.find(({ id }) => id !== first && id !== second)!;
  project.sprites.find(({ id }) => id === first)!.name = 'City';
  const definition = {
    ...getBehaviorLibrary(example).definitions[0],
    source: `parameter destination as text = "${first}"
parameter caption as text
on spriteEntered
  local selected as text = destination
  set fieldFocus to destination
  set fieldText of sprite to concat(caption, fieldText(selected))
end`,
  };
  const graph = setBehaviorLibrary(example, { definitions: [definition], bindings: [] });
  const binding = { ...saved, enabled: false, parameters: { caption: 'Field' } };
  const props = {
    graph,
    scope: 'sprite' as const,
    targetLabel: 'Field',
    onSaveDefinition: vi.fn(),
    onEditBinding: vi.fn(),
  };
  const { rerender } = render(<StudioBehaviorEditor {...props} bindings={[binding]} />);
  const picker = screen.getByRole('combobox', { name: 'Editable field · destination' });
  expect(screen.getByRole('textbox', { name: 'caption' })).toHaveValue('Field');
  expect(picker).toHaveValue(first);
  expect(
    within(picker)
      .getAllByRole('option')
      .map((item) => item.textContent),
  ).toEqual(['Choose an editable field', `City · ${first} (default)`, `City · ${second}`]);
  fireEvent.change(picker, { target: { value: second } });
  await waitFor(() => expect(picker).toBeEnabled());
  expect(props.onEditBinding).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: 'destination', value: second }),
  );
  const stale = { ...binding, parameters: { ...binding.parameters, destination: label.id } };
  rerender(<StudioBehaviorEditor {...props} bindings={[stale]} />);
  expect(picker).toHaveValue('');
  expect(within(picker).getByRole('option', { name: 'Unavailable editable field' })).toBeDisabled();
  fireEvent.change(picker, { target: { value: 'score' } });
  expect(props.onEditBinding).toHaveBeenCalledTimes(1);
  fireEvent.change(picker, { target: { value: 'default' } });
  await waitFor(() => expect(picker).toBeEnabled());
  expect(props.onEditBinding).toHaveBeenLastCalledWith(
    expect.objectContaining({ original: stale, name: 'destination', value: undefined }),
  );
});

it.each([
  ['sprite', 'spriteActivated'],
  ['frame', 'frameEntered'],
  ['cast', 'castMessage'],
  ['frame', 'frameMessage'],
  ['movie', 'movieMessage'],
] as const)(
  'binds a direct message recipient by saved sprite ID in %s Behaviors',
  (scope, event) => {
    const member = {
      id: crypto.randomUUID(),
      name: 'Lamp',
      content: { kind: 'text' as const, text: 'Lamp' },
    };
    const sprites = [1, 2].map(() => ({
      id: crypto.randomUUID(),
      name: member.name,
      castId: member.id,
      transform: { xPx: 0, yPx: 0, widthPx: 100, heightPx: 44, rotationRad: 0 },
      opacity: 1,
    }));
    const definition = {
      id: crypto.randomUUID(),
      name: 'Light a lamp',
      version: 4,
      source: `parameter recipient as text\non ${event}\n  send "light" to sprite recipient\nend`,
    };
    const graph = setBehaviorLibrary(
      withStudioProject(blankGraph('Lamps'), { ...emptyStudioProject(), cast: [member], sprites }),
      { definitions: [definition], bindings: [] },
    );
    const binding = {
      id: crypto.randomUUID(),
      definitionId: definition.id,
      enabled: false,
      parameters: {},
    };
    const onEditBinding = vi.fn();
    render(
      <StudioBehaviorEditor
        graph={graph}
        scope={scope}
        targetLabel="Lamp"
        bindings={[binding]}
        onSaveDefinition={vi.fn()}
        onEditBinding={onEditBinding}
      />,
    );
    const recipient = screen.getByRole('combobox', { name: 'Message recipient · recipient' });
    expect(
      within(recipient)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Choose a sprite', ...sprites.map(({ id }) => `Lamp · ${id}`)]);
    fireEvent.change(recipient, { target: { value: sprites[1].id } });
    expect(onEditBinding).toHaveBeenCalledWith({
      kind: 'parameter',
      original: binding,
      definition,
      name: 'recipient',
      value: sprites[1].id,
    });
  },
);

it.each([
  ['sprite', 'spriteActivated'],
  ['frame', 'frameEntered'],
] as const)('picks a saved Explore control for a %s script parameter', async (scope, event) => {
  const saved = createSimulationGraph('Route editor', createBasicModel());
  const [route, reserve] = saved.simulation!.edges.slice(0, 2).map(({ id: edgeId }, index) => ({
    id: crypto.randomUUID(),
    label: index === 0 ? 'Primary route' : 'Fallback route',
    help: '',
    unit: '',
    target: { kind: 'edge-enabled' as const, edgeId },
    input: { kind: 'boolean' as const, initial: true },
  }));
  const definition = {
    id: crypto.randomUUID(),
    name: 'Change network route',
    version: 4,
    source: `parameter route as text = "${route.id}"
parameter caption as text
on ${event}
  local selected as text = route
  set control selected to false
  signal score caption
end`,
  };
  const graph = setBehaviorLibrary(
    withStudioProject(saved, {
      ...emptyStudioProject(),
      exploreControls: [route, reserve],
    }),
    { definitions: [definition], bindings: [] },
  );
  const binding = {
    id: crypto.randomUUID(),
    definitionId: definition.id,
    enabled: false,
    parameters: { caption: 'Route changed' },
  };
  const props = {
    graph,
    scope,
    targetLabel: 'Checkout route',
    onSaveDefinition: vi.fn(),
    onEditBinding: vi.fn(),
  };
  const { rerender } = render(<StudioBehaviorEditor {...props} bindings={[binding]} />);
  const target = screen.getByRole('combobox', { name: 'Explore control · route' });
  expect(target).toHaveValue(route.id);
  expect(within(target).getByRole('option', { name: 'Primary route (default)' })).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'caption' })).toHaveValue('Route changed');

  const legacyBinding = {
    ...binding,
    parameters: { ...binding.parameters, route: crypto.randomUUID() },
  };
  rerender(<StudioBehaviorEditor {...props} bindings={[legacyBinding]} />);
  expect(target).toHaveValue('');
  expect(
    within(target).getByRole('option', { name: 'Unavailable Explore control' }),
  ).toBeDisabled();
  expect(props.onEditBinding).not.toHaveBeenCalled();

  fireEvent.change(target, { target: { value: legacyBinding.parameters.route } });
  expect(props.onEditBinding).not.toHaveBeenCalled();
  fireEvent.change(target, { target: { value: reserve.id } });
  await waitFor(() => expect(target).toBeEnabled());
  expect(props.onEditBinding).toHaveBeenCalledExactlyOnceWith({
    kind: 'parameter',
    original: legacyBinding,
    definition,
    name: 'route',
    value: reserve.id,
  });
  expect(props.onSaveDefinition).not.toHaveBeenCalled();
  expect(canRunBehavior(graph.diagram.id, definition)).toBe(false);
});

it('opens Model Behaviors at the eligible saved source for review and keeps approval explicit', () => {
  const graph = createBehaviorDemo('behaviors-cashier');
  const [first, second] = getBehaviorLibrary(graph).definitions;
  const props = {
    graph,
    enabled: false,
    reserveNode: '',
    locked: false,
    onEnable: vi.fn(),
    onReserveNode: vi.fn(),
  };
  const { rerender } = render(
    <StudioModelBehaviors {...props} selectionRequest={{ definitionId: 'missing' }} />,
  );
  const summary = screen.getByText('Model Behaviors', { exact: true });
  const details = summary.closest('details');
  expect(details).not.toHaveAttribute('open');

  const request = { definitionId: second.id };
  rerender(<StudioModelBehaviors {...props} selectionRequest={request} />);
  expect(details).toHaveAttribute('open');
  const source = screen.getByLabelText(`Saved source for ${second.name}`);
  expect(source.textContent).toBe(second.source);
  expect(source).toHaveFocus();
  expect(screen.queryByLabelText(`Saved source for ${first.name}`)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: `Allow ${second.name}` })).toBeVisible();
  expect(canRunBehavior(graph.diagram.id, second)).toBe(false);
  expect(props.onEnable).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: `Review ${first.name}` }));
  rerender(<StudioModelBehaviors {...props} selectionRequest={request} />);
  expect(screen.getByLabelText(`Saved source for ${first.name}`)).toBeVisible();
  rerender(<StudioModelBehaviors {...props} selectionRequest={{ definitionId: second.id }} />);
  expect(screen.getByLabelText(`Saved source for ${second.name}`)).toHaveFocus();
});
