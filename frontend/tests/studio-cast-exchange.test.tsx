import { createHash } from 'node:crypto';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import { studioSpanCastAt } from '../src/studio/keyframes';
import {
  applyStudioScoreSpanEdit,
  type StudioScoreSpanChange,
} from '../src/studio/score-authoring';
import { StudioScore } from '../src/studio/StudioScore';
import { reverseStudioSpanSequence } from '../src/studio/score-sequence';

const uuid = () => crypto.randomUUID();

function score() {
  const project = emptyStudioProject();
  const sceneId = uuid(),
    channelId = uuid(),
    spriteId = uuid();
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount: 60 });
  project.channels.push({ id: channelId, name: 'Wave', sceneId });
  for (const [name, color] of [
    ['Low', '#112233'],
    ['High', '#446688'],
    ['Splash', '#aaeedd'],
  ]) {
    const assetId = uuid();
    const png = encodeBitmapPng(createBitmap(3, 3, color));
    project.assets.push({
      id: assetId,
      formatVersion: 1,
      mime: 'image/png',
      encoding: 'base64',
      widthPx: 3,
      heightPx: 3,
      byteLength: png.length,
      data: Buffer.from(png).toString('base64'),
      sha256: createHash('sha256').update(png).digest('hex'),
    });
    project.cast.push({ id: uuid(), name, content: { kind: 'asset', assetId } });
  }
  const [low, high, splash] = project.cast.map(({ id }) => id);
  project.sprites.push({
    id: spriteId,
    name: 'Water',
    castId: low,
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 40, rotationRad: 0 },
  });
  project.spans.push(
    {
      id: uuid(),
      spriteId,
      channelId,
      firstFrame: 5,
      endFrame: 12,
      moveable: true,
      castFrames: [
        { frame: 2, castId: high },
        { frame: 5, castId: low },
      ],
    },
    { id: uuid(), spriteId, channelId, firstFrame: 20, endFrame: 30 },
  );
  const graph = withStudioProject(blankGraph('Tide', 'freeform'), structuredClone(project));
  const latest = getStudioProject(graph)!;
  let result = latest;
  const onEditSpans = vi.fn(async (change: StudioScoreSpanChange) => {
    result = getStudioProject(applyStudioScoreSpanEdit(graph, change))!;
  });
  const props = {
    project,
    sceneId,
    selectedSpriteId: spriteId,
    selectedSpanId: project.spans[0].id,
    playheadFrame: 8,
    onSelect: vi.fn(),
    onDropCast: vi.fn(),
    onEditSpans,
  };
  return { props, graph, latest, onEditSpans, low, high, splash, saved: () => result };
}

async function open(props: ReturnType<typeof score>['props']) {
  const view = render(<StudioScore {...props} />);
  const form = screen.getByRole('form', { name: 'Selected Score span' });
  fireEvent.click(within(form).getByRole('button', { name: 'Exchange Cast Member' }));
  const dialog = await screen.findByRole('dialog', { name: 'Exchange Cast Member' });
  return { ...view, dialog };
}
function set(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
async function commit(name = 'Apply exchange') {
  fireEvent.click(screen.getByRole('button', { name }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

it('marks exchanges in absolute time and holds a new original until the next exchange', async () => {
  const { props, saved, splash, high, low } = score();
  const { container } = await open(props);
  expect(
    [...container.querySelectorAll('[data-cast-frame]')].map((element) =>
      element.getAttribute('data-cast-frame'),
    ),
  ).toEqual(['7', '10']);
  expect(screen.getByLabelText('Score frame')).toHaveValue(8);
  expect(screen.getByLabelText('Cast member')).toHaveValue(high);
  expect(screen.getByText(/Hold this image through frame 9/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Remove exchange' })).toBeDisabled();
  set('Cast member', splash);
  await commit();
  expect(saved().spans[0].castFrames).toEqual([
    { frame: 2, castId: high },
    { frame: 3, castId: splash },
    { frame: 5, castId: low },
  ]);
  expect(saved().spans[0].moveable).toBe(true);
  expect(saved().spans[1]).toEqual(props.project.spans[1]);
  expect(saved().cast).toEqual(props.project.cast);
  expect(saved().sprites).toEqual(props.project.sprites);
});

it.each([
  [5, 0],
  [7, 2],
  [8, 3],
  [9, 4],
  [11, 6],
])('exchanges just Score frame %i without changing either neighbor', async (frame, relative) => {
  const { props, saved, splash, low } = score();
  const original = props.project.spans[0];
  await open({ ...props, playheadFrame: frame });
  set('Cast member', splash);
  fireEvent.click(screen.getByLabelText('This frame only'));
  await commit();
  const span = saved().spans[0];
  for (let i = 0; i < 7; i++) {
    expect(studioSpanCastAt(span, i) ?? low).toBe(
      i === relative ? splash : (studioSpanCastAt(original, i) ?? low),
    );
  }
  expect(span.castFrames?.every(({ frame }) => frame < 7)).toBe(true);
});

it('navigates to an exchange and removes only that marker', async () => {
  const { props, low, saved } = score();
  await open({ ...props, playheadFrame: 30 });
  expect(screen.getByLabelText('Score frame')).toHaveValue(5);
  set('Jump to exchange', '2');
  expect(screen.getByLabelText('Score frame')).toHaveValue(7);
  await commit('Remove exchange');
  expect(saved().spans[0].castFrames).toEqual([{ frame: 5, castId: low }]);
});

it('starts an exchange on a plain bitmap span and restores its base member', async () => {
  const { props, splash, low, saved } = score();
  await open({ ...props, selectedSpanId: props.project.spans[1].id });
  set('Score frame', '30');
  expect(screen.getByRole('alert')).toHaveTextContent('from 20 to 29');
  set('Score frame', '22');
  set('Cast member', splash);
  fireEvent.click(screen.getByLabelText('This frame only'));
  await commit();
  expect(saved().spans[1].castFrames).toEqual([
    { frame: 2, castId: splash },
    { frame: 3, castId: low },
  ]);
});

it('excludes non-PNG originals for Matte and disables an exchange while the span range is pending', async () => {
  const { props } = score();
  props.project.sprites[0].matte = true;
  props.project.assets[2].mime = 'image/jpeg';
  const { dialog } = await open(props);
  expect(within(dialog).getByRole('option', { name: 'Splash' })).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  set('First frame', '6');
  expect(screen.getByRole('button', { name: 'Exchange Cast Member' })).toBeDisabled();
});

it('previews shapes and keeps the size of the active pose through a one-frame exchange', async () => {
  const { props, latest, high, splash, saved } = score();
  props.project.cast[0].content = { kind: 'shape', shape: 'rectangle' };
  props.project.cast[1].content = {
    kind: 'shape',
    shape: 'ellipse',
    style: { fill: '#33aabb', strokeWidthPx: 0 },
  };
  props.project.sprites[0].matte = true;
  const dimensions = { widthScale: 2, heightScale: 0.5 };
  Object.assign(props.project.spans[0].castFrames![0], dimensions);
  Object.assign(latest, structuredClone(props.project));
  await open(props);
  const current = screen.getByRole('img', { name: 'Current Cast image' });
  expect(current).toHaveAttribute('viewBox', '0 0 80 20');
  expect(current.querySelector('ellipse')).toHaveAttribute('fill', '#33aabb');
  set('Cast member', props.project.cast[0].id);
  expect(
    screen.getByRole('img', { name: 'Replacement Cast image' }).querySelector('rect'),
  ).not.toBeNull();
  set('Cast member', splash);
  expect(screen.getByRole('img', { name: 'Replacement Cast image' })).toHaveAttribute(
    'src',
    expect.stringContaining('data:image/png;'),
  );
  fireEvent.click(screen.getByLabelText('This frame only'));
  await commit();
  expect(saved().spans[0].castFrames!.slice(1, 3)).toEqual([
    { frame: 3, castId: splash, ...dimensions },
    { frame: 4, castId: high, ...dimensions },
  ]);
});

it('detects an image replacement during review and leaves the draft available on failure', async () => {
  const { props, latest, splash } = score();
  await open(props);
  set('Cast member', splash);
  latest.cast[2].content = { kind: 'asset', assetId: latest.assets[0].id };
  fireEvent.click(screen.getByRole('button', { name: 'Apply exchange' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('shared image changed');
  expect(screen.getByLabelText('Cast member')).toHaveValue(splash);
  expect(latest.spans).toEqual(props.project.spans);
});

it('scales Cast exchanges without requiring a transform track', async () => {
  const { props, high, low, saved } = score();
  render(<StudioScore {...props} />);
  set('End frame (exclusive)', '19');
  fireEvent.click(screen.getByRole('button', { name: 'Scale animation' }));
  await waitFor(() => expect(saved().spans[0].endFrame).toBe(19));
  expect(saved().spans[0].castFrames).toEqual([
    { frame: 4, castId: high },
    { frame: 10, castId: low },
  ]);
});

it('reverses a single selected bitmap sequence with the existing Score command', () => {
  const { props, graph, low, splash } = score();
  const span = props.project.spans[0];
  // Give the final exposure a different image from the implicit first one.
  span.castFrames![1].castId = splash;
  getStudioProject(graph)!.spans[0] = structuredClone(span);
  const reverse = vi.fn((ids: readonly string[]) =>
    reverseStudioSpanSequence(graph, props.sceneId, ids),
  );
  render(<StudioScore {...props} onReverseSequence={reverse} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit Score' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reverse Sequence' }));
  expect(reverse).toHaveBeenCalledWith([span.id]);
  const reversed = getStudioProject(reverse.mock.results[0].value)!.spans[0];
  for (let i = 0; i < 7; i++) {
    expect(studioSpanCastAt(reversed, i) ?? low).toBe(studioSpanCastAt(span, 6 - i) ?? low);
  }
});
