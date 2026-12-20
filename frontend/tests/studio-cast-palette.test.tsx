import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { StudioCastPanel } from '../src/studio/StudioCastPanel';
import {
  placeStudioMember,
  studioSpriteCastMemberChoices,
  withStudioProject,
} from '../src/studio/authoring';
import {
  deleteStudioCastMember,
  renameStudioCastMember,
  saveStudioPalette,
  upsertStudioCastMember,
} from '../src/studio/cast-authoring';
import { studioCastScriptTargets } from '../src/studio/cast-behaviors';
import {
  createStudioCastCollection,
  importStudioCastCollection,
} from '../src/studio/cast-collections';
import { emptyStudioProject, getStudioProject, type CastMember } from '../src/studio/document';

function fixture() {
  const project = emptyStudioProject();
  const palette: CastMember = {
    id: crypto.randomUUID(),
    name: 'Day',
    content: { kind: 'palette', colors: ['#ffcc11', '#225577', '#441100'] },
  };
  const sceneId = crypto.randomUUID();
  const point = {
    id: crypto.randomUUID(),
    sceneId,
    frame: 2,
    castId: palette.id,
    cycle: { first: 0, last: 2, intervalFrames: 2 },
  };
  project.scenes.push({ id: sceneId, name: 'Intro', frameCount: 40 });
  project.cast.push(palette, {
    id: crypto.randomUUID(),
    name: 'Ball',
    content: {
      kind: 'shape',
      shape: 'ellipse',
      style: { fill: '#FFCC11', stroke: '#225577' },
    },
  });
  project.paletteCastId = palette.id;
  project.palettePoints = [point];
  return {
    palette,
    point,
    props: {
      project,
      selectedCastId: palette.id,
      onSelect: vi.fn(),
      onImport: vi.fn(),
      onReplace: vi.fn(),
      onPlace: vi.fn(),
      onRevealUsage: vi.fn(),
      onOpenMemberScripts: vi.fn(),
      onDelete: vi.fn(),
      onSavePalette: vi.fn().mockResolvedValue(undefined),
      onChartNodeChange: vi.fn(),
      busy: false,
    },
  };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });

it('treats Score points and the movie base as palette uses without offering sprite placement or scripts', () => {
  const { props, point, palette } = fixture();
  render(<StudioCastPanel {...props} />);
  fireEvent.change(screen.getByLabelText('Cast type'), { target: { value: 'palette' } });
  expect(screen.queryByRole('button', { name: 'Ball' })).toBeNull();
  expect(button('Day')).toHaveAccessibleDescription('Color palette · 3 colors · 2 uses');
  expect(button('Day')).toHaveAttribute('draggable', 'false');
  expect(screen.getByText('Movie base palette')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Place untimed|Open Cast scripts/ })).toBeNull();
  expect(button('Delete')).toBeDisabled();
  fireEvent.click(button('Show Palette in Score, Intro, frame 2'));
  expect(props.onRevealUsage).toHaveBeenCalledWith({ kind: 'palette', pointId: point.id });
  expect(studioCastScriptTargets(props.project).some((entry) => entry.id === palette.id)).toBe(
    false,
  );
});

it('samples artwork, reorders and edits unique colors and keeps the draft after failed saves', async () => {
  const { props } = fixture();
  props.onSavePalette.mockRejectedValueOnce(new Error('Storage unavailable'));
  render(<StudioCastPanel {...props} />);
  fireEvent.click(button('New color palette'));
  await screen.findByRole('dialog', { name: 'New color palette' });
  expect(screen.getByLabelText('Hex 0')).toHaveValue('#ffcc11');
  expect(screen.getByLabelText('Hex 1')).toHaveValue('#225577');
  expect(button('Remove color 0')).toBeDisabled();
  fireEvent.click(button('Add color'));
  fireEvent.change(screen.getByLabelText('Palette name'), { target: { value: 'Night' } });
  fireEvent.change(screen.getByLabelText('Hex 2'), { target: { value: '#FFCC11' } });
  expect(button('Save palette')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Color 2'), { target: { value: '#115599' } });
  fireEvent.click(button('Move color 2 up'));
  fireEvent.click(button('Remove color 2'));
  fireEvent.click(button('Save palette'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Storage unavailable');
  expect(screen.getByLabelText('Hex 1')).toHaveValue('#115599');
  fireEvent.click(button('Save palette'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const [created, expected] = props.onSavePalette.mock.calls[1];
  expect(expected).toBeUndefined();
  expect(created).toMatchObject({
    name: 'Night',
    content: { kind: 'palette', colors: ['#ffcc11', '#115599'] },
  });
  expect(props.onSelect).toHaveBeenCalledWith(created.id);
});

it('edits the selected member in place and duplicates the palette without modifying its Score references', async () => {
  const { props, palette } = fixture();
  render(<StudioCastPanel {...props} />);
  fireEvent.doubleClick(button('Day'));
  await screen.findByRole('dialog', { name: 'Edit color palette' });
  expect(button('Remove color 2')).toBeDisabled();
  expect(screen.getByText(/cycle in Score uses index 2/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('Hex 0'), { target: { value: '#667788' } });
  fireEvent.click(button('Save palette'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(props.onSavePalette).toHaveBeenCalledWith(
    { ...palette, content: { kind: 'palette', colors: ['#667788', '#225577', '#441100'] } },
    palette,
  );
  fireEvent.click(button('Duplicate palette'));
  expect(await screen.findByLabelText('Palette name')).toHaveValue('Day copy');
  expect(button('Remove color 2')).toBeEnabled();
  fireEvent.click(button('Save palette'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const [copy, expected] = props.onSavePalette.mock.calls[1];
  expect(copy.id).not.toBe(palette.id);
  expect(copy.content).toEqual(palette.content);
  expect(expected).toBeUndefined();
});

it('protects used palette references, stale edits and cycle ranges while allowing independent Cast collection reuse', () => {
  const { props, palette } = fixture();
  const graph = withStudioProject(blankGraph('Color changes'), props.project);
  const short = {
    ...palette,
    content: { kind: 'palette' as const, colors: ['#000000', '#ffffff'] },
  };
  expect(() => saveStudioPalette(graph, short, palette)).toThrow(/Cycle/);
  expect(() =>
    upsertStudioCastMember(graph, { ...palette, content: { kind: 'text', text: 'Hello' } }),
  ).toThrow(/Palette channel/);
  expect(() => deleteStudioCastMember(graph, palette.id)).toThrow(/Palette channel/);
  expect(() => placeStudioMember(graph, palette.id, { xPx: 0, yPx: 0 })).toThrow(/Palette channel/);
  const placed = placeStudioMember(graph, props.project.cast[1].id, { xPx: 0, yPx: 0 });
  const project = getStudioProject(placed.graph)!;
  expect(studioSpriteCastMemberChoices(project, project.sprites[0])).not.toContainEqual(palette);
  const renamed = renameStudioCastMember(graph, palette.id, 'Afternoon');
  expect(() => saveStudioPalette(renamed, palette, palette)).toThrow(/saved palette changed/);
  const selection = { memberIds: [palette.id], behaviorIds: [] };
  const collection = createStudioCastCollection(renamed, 'Swatches', selection);
  const imported = importStudioCastCollection(blankGraph('Other'), collection, selection);
  const result = getStudioProject(imported.graph)!;
  expect(result.cast[0].content).toEqual(palette.content);
  expect(result.paletteCastId).toBeUndefined();
  expect(getStudioProject(deleteStudioCastMember(imported.graph, result.cast[0].id))!.cast).toEqual(
    [],
  );
  expect(getStudioProject(saveStudioPalette(blankGraph('New'), palette))?.cast).toEqual([palette]);
});
