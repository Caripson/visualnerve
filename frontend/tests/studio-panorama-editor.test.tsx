import { File as NodeFile } from 'node:buffer';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { workspace } from '../src/storage/workspace';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import { getStudioProject } from '../src/studio/document';
import { appendPanoramaViews } from '../src/studio/panorama-images';
import { applyStudioPanorama } from '../src/studio/panorama-authoring';
import { StudioCastPanel } from '../src/studio/StudioCastPanel';
import { StudioPlayerImageReview } from '../src/studio/StudioPlayerImageReview';
import { StudioPlayerStageReview } from '../src/studio/StudioPlayerStageReview';

vi.mock('../src/storage/workspace', () => ({
  workspace: {
    captureStudioAssetAuthoringOperation: vi.fn(),
    saveStudioPanorama: vi.fn(),
  },
}));

const save = vi.mocked(workspace.saveStudioPanorama);
const dispose = vi.fn();

beforeEach(() => {
  vi.stubGlobal('File', NodeFile);
  vi.stubGlobal('createImageBitmap', async () => ({ width: 64, height: 32, close: vi.fn() }));
  vi.mocked(workspace.captureStudioAssetAuthoringOperation).mockResolvedValue({
    operation: { signal: new AbortController().signal, dispose },
    workspaceIdentity: 'local',
    check: vi.fn().mockResolvedValue(undefined),
  } as unknown as Awaited<ReturnType<typeof workspace.captureStudioAssetAuthoringOperation>>);
  save.mockResolvedValue(crypto.randomUUID());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const graph = blankGraph('Tour');
const button = (name: string) => screen.getByRole('button', { name });
const set = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const image = (name: string, color = '#113355') =>
  new File([encodeBitmapPng(createBitmap(64, 32, color)).slice().buffer], name + '.png', {
    type: 'image/png',
  });
const props = () => ({
  canEditPanorama: true,
  busy: false,
  onReplace: vi.fn(),
  onChartNodeChange: vi.fn(),
  onSelect: vi.fn(),
  graph,
  documentSession: 7,
  onImport: vi.fn(),
  onPlace: vi.fn(),
  project: undefined,
});

async function create() {
  const view = render(<StudioCastPanel {...props()} />);
  fireEvent.click(button('Add panorama'));
  const files = await screen.findByLabelText('Panorama files');
  fireEvent.change(files, { target: { files: [image('Bay'), image('Hill', '#006699')] } });
  expect(await screen.findByLabelText('Cast name')).toHaveValue('Bay');
  return view;
}

it('links two images from a map and edits camera, destination, bounds and playback in one Cast edit', async () => {
  await create();
  const map = button('Panorama map');
  vi.spyOn(map, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 720, 360));
  fireEvent.click(map, { detail: 1, clientX: 550, clientY: 120 });
  expect(screen.getByLabelText('Hotspot pan (°)')).toHaveValue(90);
  expect(screen.getByLabelText('Hotspot tilt (°)')).toHaveValue(40);
  expect(screen.getByLabelText('Destination')).toHaveValue('2');
  set('Cast name', '  Island  ');
  set('Width (°)', '18');
  set('Height (°)', '12.5');
  set('Hotspot name', 'Climb');
  fireEvent.click(button('Move hotspot'));
  fireEvent.click(map, { detail: 1, clientX: 20, clientY: 240 });
  // A hotspot crossing the 180° seam appears on both edges, with one accessible control.
  expect(document.querySelectorAll('.panorama-spot')).toHaveLength(2);
  expect(button('Select hotspot 1 · Climb')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(button('Set camera'));
  fireEvent.click(map, { detail: 1, clientX: 190, clientY: 200 });
  set('Field of view (°)', '35');
  fireEvent.click(button('Go to destination'));
  expect(screen.getByLabelText('View name')).toHaveValue('Hill');
  fireEvent.click(button('Panorama map'));
  fireEvent.click(screen.getByLabelText('Enabled during playback'));
  set('Start view', '2');
  fireEvent.click(button('Save panorama'));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  const [destination, version, prepared, castId] = save.mock.calls[0];
  expect(castId).toBeUndefined();
  expect(destination).toEqual({
    workspaceIdentity: 'local',
    diagramId: graph.diagram.id,
    documentSession: 7,
  });
  expect(version).toBe(graph.diagram.version);
  expect(prepared.name).toBe('Island');
  expect(prepared.content).toMatchObject({
    startNodeId: 2,
    nodes: [
      {
        name: 'Bay',
        pan: -90,
        tilt: 0,
        fieldOfView: 35,
        hotspots: [
          { id: 1, name: 'Climb', pan: -175, tilt: -20, width: 18, height: 12.5, targetNodeId: 2 },
        ],
      },
      { name: 'Hill', hotspots: [{ name: 'Bay', targetNodeId: 1, disabled: true }] },
    ],
  });
  const result = applyStudioPanorama(graph, prepared);
  expect(getStudioProject(result.graph)!.assets).toHaveLength(2);
  await waitFor(() => expect(dispose).toHaveBeenCalledOnce());
});

it('keeps the original hotspot precision, reports stale writes and updates an existing member without reimport', async () => {
  const prepared = await appendPanoramaViews(
    [image('Coast')],
    undefined,
    new AbortController().signal,
  );
  prepared.content.nodes[0].hotspots.push({
    id: 9,
    name: 'Reset',
    pan: 11.456784,
    tilt: 0,
    width: 20,
    height: 30,
    targetNodeId: 1,
  });
  const result = applyStudioPanorama(graph, prepared);
  const project = getStudioProject(result.graph)!;
  render(
    <StudioCastPanel
      {...props()}
      graph={result.graph}
      project={project}
      selectedCastId={result.castId}
    />,
  );
  expect(button('Coast')).toHaveAccessibleDescription(/Panorama · 1 view/);
  fireEvent.doubleClick(button('Coast'));
  await waitFor(() => expect(screen.getByLabelText('Hotspot pan (°)')).toBeEnabled());
  expect(screen.getByLabelText('Hotspot pan (°)')).toHaveValue(11.46);
  set('Width (°)', '16.3');
  save.mockRejectedValueOnce(new Error('Project changed'));
  fireEvent.click(button('Save panorama'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Project changed');
  expect(save.mock.calls[0][3]).toBe(result.castId);
  expect(save.mock.calls[0][2].images).toEqual([]);
  expect(save.mock.calls[0][2].content.nodes[0].hotspots[0]).toMatchObject({
    pan: 11.456784,
    width: 16.3,
  });
  expect(prepared.content.nodes[0].hotspots[0].width).toBe(20);
  fireEvent.click(button('Cancel'));
  fireEvent.click(button('Edit panorama'));
  expect(await screen.findByLabelText('Width (°)')).toHaveValue(20);
});

it('confirms removing incoming links and releases only the removed pending image', async () => {
  await create();
  fireEvent.click(button('Panorama map'));
  fireEvent.click(button('Go to destination'));
  set('Start view', '2');
  fireEvent.click(button('Remove view'));
  expect(screen.getByText(/1 incoming/)).toBeVisible();
  fireEvent.click(button('Remove'));
  expect(screen.getByLabelText('Start view')).toHaveValue('1');
  expect(button('Remove hotspot')).toBeDisabled();
  fireEvent.click(button('Save panorama'));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  const prepared = save.mock.calls[0][2];
  expect(prepared.images).toHaveLength(1);
  expect(prepared.content.nodes).toMatchObject([{ id: 1, hotspots: [] }]);
  expect(() => applyStudioPanorama(graph, prepared)).not.toThrow();
});

it('rejects mixed file types, non-2:1 images and excess views without partially appending files', async () => {
  const signal = new AbortController().signal;
  const one = await appendPanoramaViews([image('One')], undefined, signal);
  await expect(
    appendPanoramaViews([new File([], 'Tour.mov'), image('Two')], undefined, signal),
  ).rejects.toThrow('one QuickTime VR');
  await expect(appendPanoramaViews(Array(32).fill(image('Two')), one, signal)).rejects.toThrow(
    '32',
  );
  vi.stubGlobal('createImageBitmap', async () => ({ width: 32, height: 32, close: vi.fn() }));
  const square = new File(
    [encodeBitmapPng(createBitmap(32, 32, '#113355')).slice().buffer],
    'Square.png',
  );
  await expect(appendPanoramaViews([square], one, signal)).rejects.toThrow('2:1');
  expect(one.content.nodes).toHaveLength(1);
});

it('lists all panorama originals and incoming destinations in the Player review', async () => {
  const prepared = await appendPanoramaViews(
    [image('Coast'), image('Hill')],
    undefined,
    new AbortController().signal,
  );
  prepared.content.nodes[0].hotspots.push({
    id: 7,
    name: 'Climb',
    pan: 40,
    tilt: 10,
    width: 30,
    height: 10,
    targetNodeId: 2,
  });
  const project = getStudioProject(applyStudioPanorama(graph, prepared).graph)!;
  render(
    <>
      <StudioPlayerImageReview project={project} />
      <StudioPlayerStageReview project={project} nodes={[]} />
    </>,
  );
  fireEvent.click(screen.getByText('Included image originals (1)'));
  expect(await screen.findByText(/Coast · Coast, Coast · Hill/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Included Stage artwork (1)'));
  fireEvent.click(await screen.findByText('Panorama · Coast'));
  fireEvent.click(await screen.findByText(/View 1 · Coast/));
  expect(screen.getByText(/Climb → Hill/)).toBeVisible();
});
