import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import { Workspace } from '../src/storage/workspace';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import { prepareStudioImage } from '../src/studio/images';
import StudioBitmapPalette from '../src/studio/StudioBitmapPalette';
import { StudioCastPanel } from '../src/studio/StudioCastPanel';

// Two pixels with an embedded red, green color table.
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABAQMAAADO7O3JAAAABlBMVEX/AAAA/wDSh+9xAAAACklEQVR4nGNwAAAAQgBBKTf07wAAAABJRU5ErkJggg==';
const colors = ['#ff0000', '#00ff00'];
const choose = (value: string) =>
  fireEvent.change(screen.getByLabelText('Bitmap colors'), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

function dialog(mapped?: boolean, embedded = colors) {
  const project = emptyStudioProject();
  if (mapped !== undefined) {
    project.paletteCastId = crypto.randomUUID();
    project.cast = [
      { id: project.paletteCastId, name: 'Sunset', content: { kind: 'palette', colors } },
    ];
  }
  const onApply = vi.fn(async () => {});
  const close = vi.fn();
  render(
    <StudioBitmapPalette
      project={project}
      colors={embedded}
      name="Tile.png"
      mapped={mapped}
      onApply={onApply}
      close={close}
    />,
  );
  return { onApply, close };
}

it('defaults to keeping the original PNG and only enables remapping with a movie palette', async () => {
  const { onApply, close } = dialog();
  expect(screen.getByLabelText('Bitmap colors')).toHaveValue('original');
  expect(screen.getByRole('option', { name: 'Remap to nearest colors' })).toBeDisabled();
  expect(screen.getByRole('option', { name: 'Use same indices' })).toBeDisabled();
  choose('import');
  expect(screen.getByLabelText('Use as movie palette')).toBeChecked();
  expect(screen.getByLabelText('Palette name')).toHaveValue('Tile palette');
  choose('original');
  click('Import image');
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(onApply).toHaveBeenCalledWith({ mode: 'original' });
});

it('preserves a previous movie palette unless replacement is explicitly selected', async () => {
  const { onApply, close } = dialog(true);
  expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  choose('import');
  const replace = screen.getByLabelText('Use as movie palette');
  expect(replace).not.toBeChecked();
  fireEvent.click(replace);
  expect(screen.getByText(/Replacing “Sunset”/)).toBeVisible();
  fireEvent.click(replace);
  click('Apply');
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(onApply).toHaveBeenCalledWith({
    mode: 'import',
    paletteId: expect.any(String),
    name: 'Tile palette',
    useAsMovie: false,
  });
});

it.each(['index', 'nearest', 'original'])(
  'allows %s on a mapped image without sufficient colors to import',
  async (mode) => {
    const { onApply, close } = dialog(true, ['#ff0000', '#ff0000']);
    expect(screen.getByRole('option', { name: 'Import embedded palette' })).toBeDisabled();
    expect(screen.getByRole('option', { name: 'Restore original colors' })).toBeEnabled();
    choose(mode);
    click('Apply');
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(onApply).toHaveBeenCalledWith({ mode });
  },
);

it('cancels without saving', () => {
  const { onApply, close } = dialog();
  choose('import');
  click('Cancel');
  expect(onApply).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce();
});

it('keeps Cast, Stage and Score in one revision, rejects stale reviews and reopens original colors', async () => {
  const db = new WorkspaceDatabase('bitmap-palette-' + crypto.randomUUID());
  await db.initialize();
  await db.settings.put({ key: 'storage-consent', value: true });
  const workspace = new Workspace(new Repository(db));
  vi.stubGlobal('createImageBitmap', async () => ({ width: 2, height: 1, close: vi.fn() }));
  try {
    await workspace.start();
    await workspace.create(blankGraph('Palette'));
    const graph = () => useEditor.getState().graph!;
    const version = () => graph().diagram.version;
    const current = () => getStudioProject(graph())!;
    const destination = {
      diagramId: graph().diagram.id,
      documentSession: useEditor.getState().documentSession,
      workspaceIdentity: workspace.backupRestoreDestination,
    };
    const buffer = Uint8Array.from(atob(png), (c) => c.charCodeAt(0)).buffer;
    const file = new File([buffer], 'Tile.png');
    Object.defineProperty(file, 'arrayBuffer', { value: async () => buffer });
    const original = await prepareStudioImage(file);
    const paletteId = crypto.randomUUID();
    const review = {
      version: version(),
      choice: { mode: 'import', paletteId, name: 'Red and green', useAsMovie: true },
    } as const;
    const castId = await workspace.saveStudioCastAsset(
      destination,
      { kind: 'image', original },
      undefined,
      review,
    );
    expect(version()).toBe(review.version + 1);
    expect(current().paletteCastId).toBe(paletteId);
    expect(current().cast).toHaveLength(2);
    expect(current().cast[0].content).toMatchObject({ paletteIndices: [0, 1] });

    const onBitmapPalette = vi.fn();
    render(
      <StudioCastPanel
        project={current()}
        selectedCastId={castId}
        busy={false}
        onBitmapPalette={onBitmapPalette}
        onSelect={vi.fn()}
        onImport={vi.fn()}
        onReplace={vi.fn()}
        onPlace={vi.fn()}
        onChartNodeChange={vi.fn()}
      />,
    );
    click('Bitmap palette');
    expect(onBitmapPalette).toHaveBeenCalledWith(current().cast[0], colors);

    const stage = { version: version(), choice: { mode: 'nearest' } } as const;
    const placed = await workspace.importStudioStageImage(
      destination,
      original,
      { xPx: 4, yPx: 5 },
      { frame: 8 },
      stage,
    );
    expect(version()).toBe(stage.version + 1);
    expect(current().assets).toHaveLength(1);
    expect(current().spans[0]).toMatchObject({ spriteId: placed.spriteId, firstFrame: 8 });
    expect(current().cast[2].content).toMatchObject({ paletteIndices: [0, 1] });
    await expect(
      workspace.saveStudioImagePalette(destination, castId, {
        version: stage.version,
        choice: { mode: 'original' },
      }),
    ).rejects.toMatchObject({ status: 409 });
    await workspace.saveStudioImagePalette(destination, castId, {
      version: version(),
      choice: { mode: 'original' },
    });
    await workspace.open(destination.diagramId);
    expect(current().cast[0].content).not.toHaveProperty('paletteIndices');
    expect(current().cast[2].content).toMatchObject({ paletteIndices: [0, 1] });
    expect(current().assets[0].data).toEqual(png);
  } finally {
    vi.unstubAllGlobals();
    workspace.stop();
    useEditor.getState().setGraph(null);
    await db.delete();
  }
});
