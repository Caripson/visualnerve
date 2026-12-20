import { prepareSequenceAppearance } from '../src/studio/sequence-appearance';
import { File as NodeFile } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import {
  applyStudioAnimatedGif,
  applyStudioSequence,
  prepareStudioAnimatedGif,
  readStudioSequence,
} from '../src/studio/image-sequence';
import { StudioCastPanel } from '../src/studio/StudioCastPanel';
import StudioImageSequence, { type SequenceSelection } from '../src/studio/StudioImageSequence';
import { StudioSpriteInspector } from '../src/studio/StudioSpriteInspector';

const data = readFileSync('tests/fixtures/studio/three-colors.gif');
const file = () => new File([Uint8Array.from(data)], 'Traffic.GIF', { type: 'image/gif' });
const set = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  // jsdom's File lacks arrayBuffer. Use the actual GIF decoder and PNG encoder.
  vi.stubGlobal('File', NodeFile);
  vi.stubGlobal('createImageBitmap', async () => ({ width: 48, height: 32, close: vi.fn() }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function imported() {
  const items = await readStudioSequence([file()]);
  const { graph, result } = applyStudioSequence(blankGraph('Test'), items, {
    indices: [0, 1, 2],
    animatedGif: 'Traffic',
    placement: { firstFrame: 0, durations: [90], name: 'Traffic' },
  });
  const project = getStudioProject(graph)!;
  return { graph, project, result, sprite: project.sprites[0], member: project.cast[0] };
}

it('imports one member and one timed sprite, reusing verified frames on later import', async () => {
  const { graph, project, result } = await imported();
  expect(project.cast).toHaveLength(1);
  const content = project.cast[0].content;
  expect(content).toEqual({
    kind: 'animatedGif',
    loopCount: 0,
    frames: project.assets.map(({ id }) => ({ assetId: id, delayMs: 500 })),
  });
  expect(project.assets).toHaveLength(3);
  expect(project.sprites).toMatchObject([
    { id: result.spriteId, castId: result.castId, transform: { widthPx: 48, heightPx: 32 } },
  ]);
  expect(project.spans).toMatchObject([{ spriteId: result.spriteId, firstFrame: 0, endFrame: 90 }]);
  expect(project.spans[0]).not.toHaveProperty('castFrames');
  const prepared = await prepareStudioAnimatedGif(file());
  const id = crypto.randomUUID();
  const copy = applyStudioAnimatedGif(graph, prepared, 'Again', id);
  expect(copy.castId).toBe(id);
  expect(getStudioProject(copy.graph)!.assets).toHaveLength(3);
  expect(getStudioProject(copy.graph)!.cast[1]).toEqual({ id, name: 'Again', content });
});

it('limits animated import to a single GIF and refuses an aborted or unreadable source', async () => {
  const mixed = await readStudioSequence([file(), file()]);
  expect(mixed[0].gif).toBeUndefined();
  expect(() =>
    applyStudioSequence(blankGraph('Test'), mixed, { indices: [0], animatedGif: 'Bad' }),
  ).toThrow('one GIF file');
  const aborted = new AbortController();
  aborted.abort();
  await expect(prepareStudioAnimatedGif(file(), aborted.signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
  await expect(
    prepareStudioAnimatedGif(new File(['not a gif'], 'Wrong.gif')),
  ).rejects.toMatchObject({ status: 422 });
});

async function dialog() {
  const items = await readStudioSequence([file()]);
  const onSave = vi
    .fn<(selection: SequenceSelection) => Promise<void>>()
    .mockResolvedValue(undefined);
  render(
    <StudioImageSequence
      items={items}
      fromCast={false}
      initialIndex={0}
      initialFrame={0}
      project={emptyStudioProject()}
      onSave={onSave}
      onCancel={vi.fn()}
    />,
  );
  expect(screen.getByLabelText('Import as')).toHaveValue('sequence');
  expect(screen.getByLabelText('Import as')).toHaveFocus();
  set('Import as', 'animatedGif');
  expect(screen.getByLabelText('Sequence name')).toHaveValue('Traffic');
  expect(screen.getByLabelText('GIF span (frames)')).toHaveValue(90);
  return { items, onSave };
}

it('keeps the selection and GIF delays when reversing a list and changing the span length', async () => {
  const { items, onSave } = await dialog();
  fireEvent.click(screen.getByLabelText('Include frame 2'));
  fireEvent.click(button('Reverse order'));
  set('GIF span (frames)', '0');
  expect(button('Import animated GIF')).toBeDisabled();
  set('GIF span (frames)', '240');
  set('Sequence name', '  Lights  ');
  fireEvent.click(button('Import animated GIF'));
  expect(onSave).toHaveBeenCalledWith({
    indices: [2, 0],
    animatedGif: 'Lights',
    placement: { firstFrame: 0, name: 'Lights', durations: [240] },
  });
  const { graph } = applyStudioSequence(blankGraph('Test'), items, onSave.mock.calls[0][0]);
  const project = getStudioProject(graph)!;
  expect(project.spans[0].endFrame).toBe(240);
  expect(project.assets).toHaveLength(2);
  expect(items[2].src).toContain(project.assets[0].data);
  expect(items[0].src).toContain(project.assets[1].data);
});

it('imports a single GIF directly to Cast with no placement or scene', async () => {
  const { items, onSave } = await dialog();
  fireEvent.click(screen.getByLabelText('Place on Score'));
  expect(screen.queryByLabelText('GIF span (frames)')).toBeNull();
  fireEvent.click(button('Import animated GIF'));
  const { graph } = applyStudioSequence(blankGraph('Test'), items, onSave.mock.calls[0][0]);
  expect(getStudioProject(graph)).toMatchObject({
    cast: [{ name: 'Traffic', content: { kind: 'animatedGif', loopCount: 0 } }],
    sprites: [],
    spans: [],
    scenes: [],
  });
});

it('offers a local preview with independent play, seek, pause and rewind in Cast', async () => {
  const { project, member } = await imported();
  const onPaint = vi.fn();
  render(
    <StudioCastPanel
      project={project}
      selectedCastId={member.id}
      busy={false}
      onSelect={vi.fn()}
      onImport={vi.fn()}
      onPlace={vi.fn()}
      onReplace={vi.fn()}
      onPaint={onPaint}
      onChartNodeChange={vi.fn()}
    />,
  );
  expect(button('Traffic')).toHaveAccessibleDescription(/Animated GIF · 3 frames/);
  fireEvent.doubleClick(button('Traffic'));
  expect(onPaint).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Preview GIF'));
  const slider = await screen.findByRole('slider', { name: 'GIF preview frame' });
  expect(slider).toHaveValue('1');
  vi.useFakeTimers();
  fireEvent.click(button('Play GIF preview'));
  act(() => vi.advanceTimersByTime(500));
  expect(slider).toHaveValue('2');
  fireEvent.click(button('Pause GIF preview'));
  act(() => vi.advanceTimersByTime(500));
  expect(slider).toHaveValue('2');
  set('GIF preview frame', '3');
  expect(screen.getByAltText('GIF preview')).toHaveAttribute(
    'src',
    'data:image/png;base64,' + project.assets[2].data,
  );
  fireEvent.click(button('Rewind GIF preview'));
  expect(slider).toHaveValue('1');
});

it('edits playback on the selected sprite and uses a one-based first frame in Inspector', async () => {
  const { sprite, member } = await imported();
  const onUpdate = vi.fn();
  render(
    <StudioSpriteInspector
      sprite={sprite}
      member={member}
      onUpdate={onUpdate}
      onRevealNode={vi.fn()}
    />,
  );
  expect(screen.queryByLabelText('Trails')).toBeNull();
  expect(button('Use Cast registration point')).toBeInTheDocument();
  set('GIF timing', 'fixed');
  set('GIF frame rate', '121');
  expect(button('Apply GIF playback')).toBeDisabled();
  set('GIF frame rate', '24');
  set('First GIF frame', '4');
  expect(button('Apply GIF playback')).toBeDisabled();
  set('First GIF frame', '3');
  set('GIF play count', 'custom');
  set('Total plays', '3');
  fireEvent.click(screen.getByLabelText('Start paused'));
  fireEvent.click(button('Apply GIF playback'));
  expect(onUpdate).toHaveBeenCalledWith(
    'gif',
    { mode: 'fixed', fixedRate: 24, startFrame: 2, loopCount: 3, paused: true },
    null,
  );
  await waitFor(() => expect(screen.getByLabelText('GIF timing')).toHaveFocus());
  expect(button('Apply GIF playback')).toBeDisabled();
});

it('protects another edit while a lock-step change is pending, then restores GIF defaults', async () => {
  const { sprite, member } = await imported();
  const onUpdate = vi.fn();
  const props = { sprite, member, onUpdate, onRevealNode: vi.fn() };
  const { rerender } = render(<StudioSpriteInspector {...props} />);
  set('GIF timing', 'lockStep');
  const changed = { paused: true };
  rerender(<StudioSpriteInspector {...props} sprite={{ ...sprite, gif: changed }} />);
  expect(screen.getByRole('alert')).toHaveTextContent('playback settings changed');
  expect(button('Apply GIF playback')).toBeDisabled();
  fireEvent.click(button('Discard GIF edits'));
  expect(screen.getByLabelText('Start paused')).toBeChecked();
  fireEvent.click(button('Use GIF defaults'));
  fireEvent.click(button('Apply GIF playback'));
  await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('gif', null, changed));
});

it('keeps file slots on reordered PNG sequences and rejects unrepresentable GIFs atomically', async () => {
  const { frames } = await prepareStudioAnimatedGif(file());
  const signal = new AbortController().signal;
  const selected = [frames[2], frames[0]];
  const appearance = await prepareSequenceAppearance(
    selected,
    { mode: 'index' },
    ['#ef1200', '#fefefe'],
    signal,
  );
  const items = await readStudioSequence([file()]);
  const graph = blankGraph('Sequence');
  const next = applyStudioSequence(graph, items, { indices: [2, 0], appearance }).graph;
  expect(getStudioProject(next)!.cast.map((m) => m.content)).toMatchObject(
    selected.map((f) => ({ kind: 'asset', paletteIndices: f.gifPalette!.indexed!.indices })),
  );
  expect(getStudioProject(next)!.assets.every((a) => !('paletteIndices' in a))).toBe(true);
  const choice = {
    mode: 'import',
    name: 'Imported',
    paletteId: crypto.randomUUID(),
    useAsMovie: true,
  } as const;
  const colors = Array.from({ length: 257 }, (_, i) => '#' + i.toString(16).padStart(6, '0'));
  const full = { ...frames[0], gifPalette: { colors } };
  await expect(prepareSequenceAppearance([full], choice, undefined, signal)).rejects.toThrow(
    'more than 256',
  );
  const complex = { ...frames[0], gifPalette: { colors: colors.slice(0, 256) } };
  await expect(prepareSequenceAppearance([complex], choice, undefined, signal)).rejects.toThrow(
    'losslessly',
  );
  const saved = await prepareSequenceAppearance(
    [complex],
    { ...choice, useAsMovie: false },
    undefined,
    signal,
  );
  expect(saved.images[0]).toBe(complex.original);
  expect(saved.palette?.colors).toHaveLength(256);
  expect(graph.diagram.settings.studio).toBeUndefined();
});
