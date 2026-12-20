import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import { blankGraph, newNode } from '../src/model/types';
import {
  StudioCastBehaviorAttachment,
  StudioCastPanel,
  studioCastDragType,
} from '../src/studio/StudioCastPanel';
import { emptyStudioProject, type StudioAssetV1 } from '../src/studio/document';

const asset: StudioAssetV1 = {
  id: '00000000-0000-4000-8000-000000000001',
  formatVersion: 1,
  mime: 'image/png',
  encoding: 'base64',
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  byteLength: 68,
  widthPx: 1,
  heightPx: 1,
  sha256: '5e3d382db4dd83d59aa5742793ad6b7903409e865c83bcbc54835049f043bc15',
};
const imageId = '00000000-0000-4000-8000-000000000002';
const shapeId = '00000000-0000-4000-8000-000000000003';

function panelProps() {
  const project = emptyStudioProject();
  project.assets = [asset];
  project.cast = [
    { id: imageId, name: 'Whiteboard', content: { kind: 'asset', assetId: asset.id } },
    { id: shapeId, name: 'Circle', content: { kind: 'shape', shape: 'ellipse' } },
  ];
  project.sprites = [1, 2].map((number) => ({
    id: `00000000-0000-4000-8000-00000000000${number + 3}`,
    castId: imageId,
    name: `Placed image ${number}`,
    transform: { xPx: 0, yPx: 0, widthPx: 10, heightPx: 10, rotationRad: 0 },
    opacity: 1,
  }));
  return {
    project,
    onSelect: vi.fn(),
    onImport: vi.fn(),
    onReplace: vi.fn(),
    onPlace: vi.fn(),
    onChartNodeChange: vi.fn(),
    busy: false,
  };
}

it('distinguishes overlapping Chart nodes with the same title before placing a Cast member', () => {
  const props = panelProps();
  const graph = blankGraph('Overlapping nodes');
  const [first, second] = [1, 2].map(() =>
    newNode(graph.diagram.id, { title: 'Untitled node', x: 16, y: 32 }),
  );
  graph.nodes = [first, second];
  props.project.cast = [{ id: shapeId, name: 'Chart card', content: { kind: 'chartNode' } }];
  props.project.sprites = [];
  render(<StudioCastPanel {...props} graph={graph} selectedCastId={shapeId} />);

  const chooser = screen.getByRole('combobox', { name: 'Chart node' });
  const options = within(chooser).getAllByRole('option', { name: /^Untitled node/ });
  expect(options).toHaveLength(2);
  expect(options[0].textContent).not.toBe(options[1].textContent);
  expect(screen.getByRole('button', { name: 'Place untimed on Stage' })).toBeDisabled();
  fireEvent.change(chooser, { target: { value: second.id } });
  expect(props.onChartNodeChange).toHaveBeenCalledWith(shapeId, second.id);
});

it('shows Cast member identity, media, use counts and independent keyboard-accessible actions', () => {
  const props = panelProps();
  const { rerender } = render(<StudioCastPanel {...props} />);
  const list = screen.getByRole('list', { name: 'Cast members' });
  const image = within(list).getByRole('button', { name: 'Whiteboard' });
  expect(image).toHaveAccessibleDescription('image/png · 2 uses');
  expect(image.querySelector('img')).toHaveAttribute('src', `data:image/png;base64,${asset.data}`);
  expect(within(list).getByRole('button', { name: 'Circle' })).toHaveAccessibleDescription(
    'Ellipse · 0 uses',
  );
  expect(screen.getByRole('button', { name: 'Place untimed on Stage' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Replace' })).toBeDisabled();
  image.focus();
  expect(image).toHaveFocus();
  fireEvent.click(image);
  expect(props.onSelect).toHaveBeenCalledWith(imageId);
  rerender(<StudioCastPanel {...props} selectedCastId={imageId} />);
  expect(image).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Place untimed on Stage' }));
  expect(props.onPlace).toHaveBeenCalledWith(imageId);
  expect(props.onImport).not.toHaveBeenCalled();
  expect(props.onReplace).not.toHaveBeenCalled();
});

it('opens scripts for an unplaced Cast member and protects its bindings from accidental removal', () => {
  const props = panelProps();
  props.project.sprites = [];
  const definition = { id: 'bell', name: 'Ring', version: 4, source: 'on castMessage\nend' };
  const graph = setBehaviorLibrary(blankGraph('Cast script'), {
    definitions: [definition],
    bindings: [],
  });
  const onOpenMemberScripts = vi.fn();
  const onOpenBehavior = vi.fn();
  const onDelete = vi.fn();
  const handlers = { onOpenMemberScripts, onOpenBehavior, onDelete };
  const view = render(
    <StudioCastPanel {...props} graph={graph} selectedCastId={shapeId} {...handlers} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open Cast scripts · Circle' }));
  expect(onOpenMemberScripts).toHaveBeenCalledWith(shapeId);
  const binding = {
    id: 'cast-binding',
    castId: shapeId,
    enabled: false,
    definitionId: definition.id,
    parameters: {},
  };
  const project = { ...props.project, castBehaviors: [binding] };
  view.rerender(
    <StudioCastPanel
      {...props}
      graph={graph}
      project={project}
      selectedCastId={shapeId}
      {...handlers}
    />,
  );
  expect(screen.getByRole('button', { name: 'Circle' })).toHaveAccessibleDescription(/1 Behavior/);
  const remove = screen.getByRole('button', { name: 'Delete' });
  expect(remove).toBeDisabled();
  expect(remove).toHaveAccessibleDescription(/Detach the Behaviors in Code/);
  fireEvent.click(screen.getByText('Behaviors (1)'));
  expect(screen.getByText('v4 · Cast')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Open in Code · Ring' }));
  expect(onOpenBehavior).toHaveBeenCalledWith(definition.id, {
    kind: 'cast',
    castId: shapeId,
    bindingId: binding.id,
  });
});

it('targets video and unplaced members by ID and offers audio only to media event handlers', async () => {
  const props = panelProps();
  const { project } = props;
  project.sprites = [];
  const audio = {
    id: 'sound',
    formatVersion: 1 as const,
    encoding: 'base64' as const,
    data: 'AA==',
    byteLength: 1,
    sha256: '0'.repeat(64),
    durationMs: 2000,
    kind: 'audio' as const,
    mime: 'audio/wav' as const,
  };
  project.mediaAssets = [
    audio,
    { ...audio, id: 'clip', kind: 'video', mime: 'video/webm', widthPx: 40, heightPx: 30 },
  ];
  project.cast.push(
    { id: 'audio', name: 'Tune', content: { kind: 'media', assetId: 'sound' } },
    { id: 'video', name: 'Circle', content: { kind: 'media', assetId: 'clip' } },
  );
  const onOpenMemberScripts = vi.fn();
  const view = render(
    <StudioCastPanel {...props} selectedCastId="audio" onOpenMemberScripts={onOpenMemberScripts} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open Cast scripts · Tune' }));
  expect(onOpenMemberScripts).toHaveBeenCalledWith('audio');
  view.unmount();
  const onAttach = vi.fn().mockResolvedValue(undefined);
  const attachment = render(
    <StudioCastBehaviorAttachment
      project={project}
      selectedCastId={shapeId}
      scopes={['cast']}
      name="Handler"
      onAttach={onAttach}
      onAttached={vi.fn()}
      close={vi.fn()}
    />,
  );
  const picker = screen.getByRole('combobox', { name: 'Cast member for attachment' });
  expect(picker).toHaveValue(shapeId);
  expect(within(picker).queryByRole('option', { name: 'Tune' })).toBeNull();
  expect(within(picker).getAllByRole('option', { name: /Circle ·/ })).toHaveLength(2);
  fireEvent.change(picker, { target: { value: 'video' } });
  fireEvent.click(screen.getByRole('button', { name: 'Attach Behavior' }));
  await waitFor(() =>
    expect(onAttach).toHaveBeenCalledWith({ castId: 'video' }, expect.any(String)),
  );
  attachment.unmount();
  render(
    <StudioCastBehaviorAttachment
      project={project}
      selectedCastId="audio"
      scopes={['cast']}
      acceptsAudio
      name="On cue"
      onAttach={onAttach}
      onAttached={vi.fn()}
      close={vi.fn()}
    />,
  );
  expect(screen.getByLabelText('Cast member for attachment')).toHaveValue('audio');
  fireEvent.click(screen.getByRole('button', { name: 'Attach Behavior' }));
  await waitFor(() =>
    expect(onAttach).toHaveBeenCalledWith({ castId: 'audio' }, expect.any(String)),
  );
});

it('places the selected member at the displayed Score frame using a valid channel', () => {
  const props = panelProps();
  const placement = {
    sceneId: 'checkout',
    sceneName: 'Checkout',
    frame: 0,
    channels: [
      { id: 'notes', name: 'Notes' },
      { id: 'actors', name: 'Actors' },
    ],
    onPlace: vi.fn(),
  };
  const { rerender } = render(
    <StudioCastPanel {...props} scorePlacement={placement} compact selectedCastId={imageId} />,
  );
  const group = within(screen.getByRole('group', { name: 'Score placement' }));
  const channel = group.getByRole('combobox', { name: 'Score channel' });
  const place = group.getByRole('button', { name: 'Place at Score frame' });
  expect(channel).toHaveValue('');
  expect(place).toHaveAccessibleDescription('Checkout · Frame 0');
  fireEvent.change(channel, { target: { value: 'actors' } });
  expect(channel).toHaveValue('actors');

  rerender(
    <StudioCastPanel
      {...props}
      scorePlacement={{
        ...placement,
        frame: 12,
        channels: [{ id: 'background', name: 'Background' }, ...placement.channels],
      }}
      compact
      selectedCastId={shapeId}
    />,
  );
  expect(channel).toHaveValue('actors');
  expect(place).toHaveAccessibleDescription('Checkout · Frame 12');
  fireEvent.click(place);
  expect(placement.onPlace).toHaveBeenCalledExactlyOnceWith(shapeId, 'actors');
  expect(props.onPlace).not.toHaveBeenCalled();

  rerender(
    <StudioCastPanel
      {...props}
      scorePlacement={{ ...placement, channels: placement.channels.slice(0, 1) }}
      compact
      selectedCastId={shapeId}
    />,
  );
  expect(channel).toHaveValue('');
  expect(place).toHaveAccessibleDescription('Checkout · Frame 0');
  fireEvent.click(place);
  expect(placement.onPlace).toHaveBeenLastCalledWith(shapeId, undefined);

  rerender(
    <StudioCastPanel
      {...props}
      scorePlacement={{ ...placement, sceneId: 'opening', sceneName: 'Opening' }}
      compact
      busy
      selectedCastId={shapeId}
    />,
  );
  const opening = within(screen.getByRole('group', { name: 'Score placement' }));
  expect(opening.getByRole('combobox', { name: 'Score channel' })).toHaveValue('');
  expect(opening.getByRole('button', { name: 'Place at Score frame' })).toBeDisabled();
  expect(placement.onPlace).toHaveBeenCalledTimes(2);
});

it('imports file picker selections and preserves the replacement target when selection changes', () => {
  const props = panelProps();
  const { rerender } = render(<StudioCastPanel {...props} selectedCastId={imageId} />);
  const original = screen.getByLabelText<HTMLInputElement>('Import image to Cast');
  const replacement = screen.getByLabelText<HTMLInputElement>('Replacement Cast image');
  expect(original.accept).toContain('image/webp');
  const file = new File(['image'], 'whiteboard.webp', { type: 'image/webp' });
  fireEvent.change(original, { target: { files: [file] } });
  expect(props.onImport).toHaveBeenCalledExactlyOnceWith(file);
  fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
  rerender(<StudioCastPanel {...props} selectedCastId={shapeId} />);
  expect(screen.getByRole('button', { name: 'Replace' })).toBeDisabled();
  fireEvent.change(replacement, { target: { files: [file] } });
  expect(props.onReplace).toHaveBeenCalledExactlyOnceWith(imageId, file);
});

it('reveals sprite references in compact Cast and keeps rename and deletion on the selected member', async () => {
  const props = {
    ...panelProps(),
    compact: true,
    onRename: vi.fn().mockResolvedValue(undefined),
    onDelete: vi.fn().mockResolvedValue(undefined),
    onRevealUsage: vi.fn(),
  };
  const { rerender } = render(<StudioCastPanel {...props} selectedCastId={imageId} />);
  const cast = screen.getByRole('complementary', { name: 'Cast' });
  expect(cast).toHaveAttribute('data-compact', 'true');
  const remove = within(cast).getByRole('button', { name: 'Delete' });
  expect(remove).toBeDisabled();
  expect(remove).toHaveAccessibleDescription(
    'Used by 2 sprites Remove these sprites in Inspector before deleting this Cast member.',
  );
  fireEvent.click(within(cast).getByText('Used by 2 sprites'));
  const usages = within(cast).getByRole('list', { name: 'Sprites using this Cast member' });
  expect(within(usages).getAllByRole('listitem')).toHaveLength(2);
  fireEvent.click(
    within(usages).getByRole('button', {
      name: 'Show Placed image 2 in Inspector, Untimed, X 0, Y 0',
    }),
  );
  expect(props.onRevealUsage).toHaveBeenCalledExactlyOnceWith({
    kind: 'sprite',
    spriteId: props.project.sprites[1].id,
  });
  fireEvent.click(remove);
  expect(props.onDelete).not.toHaveBeenCalled();

  fireEvent.click(within(cast).getByRole('button', { name: 'Rename' }));
  const name = within(cast).getByRole('textbox', { name: 'Cast member name' });
  expect(name).toHaveFocus();
  expect(name).toHaveValue('Whiteboard');
  const save = within(cast).getByRole('button', { name: 'Save name' });
  const cancel = within(cast).getByRole('button', { name: 'Cancel' });
  expect(save).toHaveAttribute('title', 'Save name');
  expect(cancel).toHaveAttribute('title', 'Cancel');
  expect(save.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  expect(cancel.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  fireEvent.change(name, { target: { value: '  Checkout sketch  ' } });
  fireEvent.click(save);
  expect(props.onRename).toHaveBeenCalledExactlyOnceWith(imageId, 'Whiteboard', 'Checkout sketch');
  await waitFor(() =>
    expect(
      within(cast).queryByRole('textbox', { name: 'Cast member name' }),
    ).not.toBeInTheDocument(),
  );

  expect(within(cast).getByRole('button', { name: 'Rename' })).toHaveFocus();
  rerender(<StudioCastPanel {...props} selectedCastId={shapeId} />);
  expect(remove).toBeEnabled();
  fireEvent.click(remove);
  expect(props.onDelete).toHaveBeenCalledExactlyOnceWith(props.project.cast[1]);
  await waitFor(() => expect(remove).toBeEnabled());
});

it('captures file drops during import and emits Cast drags as copy operations', () => {
  const props = panelProps();
  const { rerender } = render(<StudioCastPanel {...props} selectedCastId={imageId} />);
  const panel = screen.getByRole('complementary', { name: 'Cast' });
  const imported = new File(['image'], 'whiteboard.png', { type: 'image/png' });
  const globalDrop = vi.fn();
  window.addEventListener('drop', globalDrop);
  try {
    const dataTransfer = { types: ['Files'], files: [imported], dropEffect: 'none' };
    fireEvent.dragEnter(panel, { dataTransfer });
    expect(panel).toHaveAttribute('data-dropping', 'true');
    fireEvent.dragOver(panel, { dataTransfer });
    expect(dataTransfer.dropEffect).toBe('copy');
    fireEvent.drop(panel, { dataTransfer: { ...dataTransfer, files: [imported, imported] } });
    expect(screen.getByRole('alert')).toHaveTextContent('Drop one file at a time.');
    expect(props.onImport).not.toHaveBeenCalled();
    fireEvent.drop(panel, { dataTransfer });
    expect(props.onImport).toHaveBeenCalledExactlyOnceWith(imported);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(panel).toHaveAttribute('data-dropping', 'false');
    const castDrag = { effectAllowed: 'none', setData: vi.fn() };
    fireEvent.dragStart(screen.getByRole('button', { name: 'Whiteboard' }), {
      dataTransfer: castDrag,
    });
    expect(castDrag.effectAllowed).toBe('copy');
    expect(castDrag.setData).toHaveBeenCalledExactlyOnceWith(studioCastDragType, imageId);
    rerender(<StudioCastPanel {...props} selectedCastId={imageId} busy />);
    expect(screen.getByRole('list', { name: 'Cast members' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Add image' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Updating Cast');
    fireEvent.drop(panel, { dataTransfer });
    expect(props.onImport).toHaveBeenCalledTimes(1);
    expect(globalDrop).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('drop', globalDrop);
  }
});

it('shows canonical Behavior types and attachments and opens the corresponding editors by ID', () => {
  const props = panelProps();
  const { project } = props;
  const [first, second] = project.sprites;
  project.scenes = [{ id: 'rush', name: 'Rush hour', frameCount: 8 }];
  project.behaviorInstances = [first, second].map((sprite, index) => ({
    id: `sprite-binding-${index}`,
    definitionId: 'dim',
    spriteId: sprite.id,
    enabled: index === 0,
    parameters: {},
  }));
  project.frameBehaviors = [
    {
      id: 'frame-binding',
      definitionId: 'notify',
      sceneId: 'rush',
      frame: 4,
      enabled: true,
      parameters: {},
    },
  ];
  const baseGraph = blankGraph('Checkout');
  const node = newNode(baseGraph.diagram.id, { title: 'Cash desk' });
  baseGraph.nodes.push(node);
  const graph = setBehaviorLibrary(baseGraph, {
    definitions: [
      {
        id: 'dim',
        name: 'Fade card',
        version: 4,
        source: 'on spriteEntered\n  set opacity of sprite to 50\nend',
      },
      {
        id: 'notify',
        name: 'Notify queue',
        version: 4,
        source: 'on frameEntered\n  signal score "rush"\nend',
      },
      {
        id: 'status',
        name: 'Set status',
        version: 2,
        source: 'on connectionAdded\n  set status of event.target to "done"\nend',
      },
      { id: 'future', name: 'Future definition', version: 50, source: 'future source' },
    ],
    bindings: [
      { id: 'native-bind', definitionId: 'status', nodeId: node.id, enabled: true, parameters: {} },
    ],
  });
  const original = JSON.stringify({ library: getBehaviorLibrary(graph), project });
  const onOpenBehavior = vi.fn();
  const onOpenBehaviorLibrary = vi.fn();
  render(
    <StudioCastPanel
      {...props}
      graph={graph}
      onOpenBehavior={onOpenBehavior}
      onOpenBehaviorLibrary={onOpenBehaviorLibrary}
      compact
    />,
  );
  fireEvent.click(screen.getByText('Behaviors (4)'));
  const list = within(screen.getByRole('list', { name: 'Behavior definitions' }));
  expect(list.getByText('v4 · Sprite')).toBeVisible();
  expect(list.getByText('v4 · Frame')).toBeVisible();
  expect(list.getByText('v2 · Diagram')).toBeVisible();
  expect(list.getByText('v50 · Unsupported language')).toBeVisible();
  expect(list.getByText('Unused')).toBeVisible();

  fireEvent.click(list.getByText('2 uses'));
  const uses = within(list.getByRole('list', { name: 'Uses of Fade card' }));
  expect(uses.getByText('Sprite · Placed image 1')).toBeVisible();
  expect(uses.getByText('Sprite · Placed image 2 · Disabled')).toBeVisible();
  list
    .getAllByText('1 use', { selector: 'summary' })
    .forEach((summary) => fireEvent.click(summary));
  expect(list.getByText('Rush hour · Frame 4')).toBeVisible();
  expect(list.getByText('Node · Cash desk')).toBeVisible();

  fireEvent.click(list.getByRole('button', { name: 'Open in Inspector · Fade card' }));
  fireEvent.click(list.getByRole('button', { name: 'Open in Code · Notify queue' }));
  fireEvent.click(list.getByRole('button', { name: 'Open in Behavior library · Set status' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open Behavior library' }));
  expect(onOpenBehavior.mock.calls).toEqual([
    ['dim', { kind: 'sprite', spriteId: first.id, bindingId: 'sprite-binding-0' }],
    ['notify', { kind: 'frame', sceneId: 'rush', frame: 4, bindingId: 'frame-binding' }],
    ['status', { kind: 'library' }],
  ]);
  expect(onOpenBehaviorLibrary).toHaveBeenCalledOnce();
  expect(JSON.stringify({ library: getBehaviorLibrary(graph), project })).toBe(original);
});

it('shows missing Studio targets without offering navigation to another sprite', () => {
  const props = panelProps();
  props.project.behaviorInstances = [
    {
      id: 'missing-binding',
      definitionId: 'dim',
      spriteId: 'missing-sprite',
      enabled: true,
      parameters: {},
    },
  ];
  const graph = setBehaviorLibrary(blankGraph('Cast'), {
    definitions: [
      {
        id: 'dim',
        name: 'Fade card',
        version: 4,
        source: 'on spriteEntered\n  set opacity of sprite to 50\nend',
      },
    ],
    bindings: [],
  });
  const onOpenBehavior = vi.fn();
  render(<StudioCastPanel {...props} graph={graph} onOpenBehavior={onOpenBehavior} />);
  fireEvent.click(screen.getByText('Behaviors (1)'));
  fireEvent.click(screen.getByText('1 use', { selector: 'summary' }));
  const list = within(screen.getByRole('list', { name: 'Behavior definitions' }));
  expect(list.getByText('Missing sprite')).toBeVisible();
  expect(list.queryByRole('button', { name: /Fade card/ })).not.toBeInTheDocument();
  expect(onOpenBehavior).not.toHaveBeenCalled();
});

it('filters and sorts members while preserving the original selection, actions and preview toggle', () => {
  const props = panelProps();
  render(<StudioCastPanel {...props} selectedCastId={imageId} compact />);
  const members = within(screen.getByRole('list', { name: 'Cast members' }));
  const names = () =>
    members.getAllByRole('button').map((button) => button.getAttribute('aria-label'));
  const type = screen.getByRole('combobox', { name: 'Cast type' });
  const sort = screen.getByRole('combobox', { name: 'Sort Cast' });
  const query = screen.getByRole('searchbox', { name: 'Search Cast by name' });
  expect(names()).toEqual(['Whiteboard', 'Circle']);

  fireEvent.change(sort, { target: { value: 'name' } });
  expect(names()).toEqual(['Circle', 'Whiteboard']);
  fireEvent.change(sort, { target: { value: 'usage' } });
  expect(names()).toEqual(['Whiteboard', 'Circle']);
  fireEvent.change(type, { target: { value: 'shape' } });
  expect(names()).toEqual(['Circle']);
  expect(screen.getByText('Selected outside filters:')).toBeVisible();
  expect(screen.getByRole('button', { name: /^Replace$/ })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Place untimed on Stage' }));
  expect(props.onPlace).toHaveBeenCalledExactlyOnceWith(imageId);

  const reveal = screen.getByRole('button', { name: 'Show selection' });
  expect(reveal).toHaveAttribute('title', 'Show selection');
  expect(reveal).toHaveTextContent(/^$/);
  expect(reveal.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument();
  fireEvent.click(reveal);
  const selected = members.getByRole('button', { name: 'Whiteboard' });
  expect(selected).toHaveFocus();
  expect(selected).toHaveAttribute('aria-pressed', 'true');
  fireEvent.change(query, { target: { value: '  WHItE ' } });
  expect(names()).toEqual(['Whiteboard']);
  expect(props.onSelect).not.toHaveBeenCalled();

  const compact = screen.getByRole('button', { name: 'Compact Cast rows' });
  expect(selected.querySelector('img')).not.toBeNull();
  fireEvent.click(compact);
  expect(compact).toHaveAttribute('aria-pressed', 'true');
  expect(selected.querySelector('img')).toBeNull();
  expect(selected).toHaveAttribute('draggable', 'true');
  fireEvent.click(compact);
  expect(selected.querySelector('img')).not.toBeNull();
  expect(props.project.cast.map(({ id }) => id)).toEqual([imageId, shapeId]);
});

it('searches and filters the canonical Behavior entries with the same discovery controls', () => {
  const props = panelProps();
  const onOpenBehavior = vi.fn();
  const graph = setBehaviorLibrary(blankGraph('Cast discovery'), {
    definitions: [
      { id: 'rush', name: 'Rush check', version: 2, source: '' },
      { id: 'arrive', name: 'Arrival notice', version: 2, source: '' },
    ],
    bindings: [],
  });
  render(<StudioCastPanel {...props} graph={graph} onOpenBehavior={onOpenBehavior} />);
  const query = screen.getByRole('searchbox', { name: 'Search Cast by name' });
  fireEvent.change(query, { target: { value: 'arrival' } });
  const list = screen.getByRole('list', { name: 'Behavior definitions' });
  expect(screen.queryByRole('list', { name: 'Cast members' })).not.toBeInTheDocument();
  expect(list).toHaveTextContent('Arrival notice');
  expect(list).not.toHaveTextContent('Rush check');
  fireEvent.click(
    within(list).getByRole('button', { name: 'Open in Behavior library · Arrival notice' }),
  );
  expect(onOpenBehavior).toHaveBeenCalledExactlyOnceWith('arrive', { kind: 'library' });

  fireEvent.change(screen.getByRole('combobox', { name: 'Cast type' }), {
    target: { value: 'behaviors' },
  });
  fireEvent.change(query, { target: { value: 'missing' } });
  expect(screen.getByText('No matching Behaviors.')).toBeVisible();
  fireEvent.change(query, { target: { value: '' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Sort Cast' }), {
    target: { value: 'name' },
  });
  expect(
    within(screen.getByRole('list', { name: 'Behavior definitions' }))
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label')),
  ).toEqual(['Open in Behavior library · Arrival notice', 'Open in Behavior library · Rush check']);
});

it('opens a new bitmap or edits the selected Cast image by ID in Paint', () => {
  const props = panelProps();
  const onPaint = vi.fn();
  const { rerender } = render(
    <StudioCastPanel {...props} onPaint={onPaint} selectedCastId={imageId} />,
  );
  const image = () => screen.getByRole('button', { name: 'Whiteboard' });
  const action = () => screen.queryByRole('button', { name: 'Edit image in Paint' });
  fireEvent.click(screen.getByRole('button', { name: 'New bitmap in Paint' }));
  fireEvent.doubleClick(image());
  fireEvent.click(action()!);
  expect(onPaint.mock.calls).toEqual([[], [imageId], [imageId]]);
  rerender(
    <StudioCastPanel {...props} onPaint={onPaint} selectedCastId={imageId} assetSavePending />,
  );
  expect(action()).toBeDisabled();
  fireEvent.doubleClick(image());
  rerender(<StudioCastPanel {...props} onPaint={onPaint} selectedCastId={shapeId} />);
  expect(action()).not.toBeInTheDocument();
  fireEvent.doubleClick(screen.getByRole('button', { name: 'Circle' }));
  expect(onPaint).toHaveBeenCalledTimes(3);
});

it('opens registration editing for the selected bitmap by ID', () => {
  const props = panelProps();
  const onEditContent = vi.fn();
  const { rerender } = render(
    <StudioCastPanel {...props} onEditContent={onEditContent} selectedCastId={imageId} />,
  );
  const button = () => screen.queryByRole('button', { name: 'Edit registration point' });
  fireEvent.click(button()!);
  expect(onEditContent).toHaveBeenCalledExactlyOnceWith(imageId);
  rerender(
    <StudioCastPanel {...props} onEditContent={onEditContent} selectedCastId={imageId} busy />,
  );
  expect(button()).toBeDisabled();
  rerender(<StudioCastPanel {...props} onEditContent={onEditContent} selectedCastId={shapeId} />);
  expect(button()).not.toBeInTheDocument();
});

it('finds buttons in Cast and opens the selected shared member by ID', () => {
  const props = panelProps();
  const onEditContent = vi.fn();
  const id = 'shared-button';
  props.project.cast.push({
    id,
    name: 'Start review',
    content: { kind: 'button', text: 'Review', action: { kind: 'goto', markerId: 'review' } },
  });
  const { rerender } = render(
    <StudioCastPanel {...props} onEditContent={onEditContent} selectedCastId={imageId} />,
  );
  expect(screen.queryByRole('button', { name: 'Edit content' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox', { name: 'Cast type' }), {
    target: { value: 'button' },
  });
  const list = within(screen.getByRole('list', { name: 'Cast members' }));
  expect(list.getAllByRole('button')).toHaveLength(1);
  const button = list.getByRole('button', { name: 'Start review' });
  expect(button).toHaveAccessibleDescription('Button · 0 uses');
  expect(button).toHaveAttribute('draggable', 'true');
  fireEvent.click(button);
  expect(props.onSelect).toHaveBeenCalledExactlyOnceWith(id);

  rerender(<StudioCastPanel {...props} onEditContent={onEditContent} selectedCastId={id} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit content' }));
  expect(onEditContent).toHaveBeenCalledExactlyOnceWith(id);
});
