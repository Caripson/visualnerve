import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { emptyStudioProject, type StudioScoreCue } from '../src/studio/document';
import type { StudioScoreSnapshot } from '../src/studio/score-runtime';
import { StudioScore } from '../src/studio/StudioScore';
import { StudioScoreControls } from '../src/studio/StudioScoreControls';
import { StudioPlayerScoreReview } from '../src/studio/StudioPlayerPlaybackReview';

const sceneId = 'opening';
const action = { kind: 'waitMedia', target: 'audio', targetId: 'clip' } as const;
const cue: StudioScoreCue = {
  id: 'media',
  sceneId,
  frame: 3,
  action: { ...action, markerId: 'end', cuePointMs: 200 },
};

function fixture() {
  const project = emptyStudioProject();
  project.scenes = [{ id: sceneId, name: 'Opening', frameCount: 60 }];
  project.markers = [{ id: 'end', name: 'Finish', sceneId, frame: 48 }];
  const asset = {
    formatVersion: 1,
    encoding: 'base64',
    data: 'AA==',
    byteLength: 1,
    durationMs: 2000,
    sha256: 'a'.repeat(64),
  } as const;
  project.mediaAssets = [
    { ...asset, id: 'song', kind: 'audio', mime: 'audio/wav' },
    { ...asset, id: 'movie', kind: 'video', mime: 'video/webm', widthPx: 320, heightPx: 240 },
  ];
  project.cast = [
    {
      id: 'sound',
      name: 'Music',
      content: {
        kind: 'media',
        assetId: 'song',
        cuePoints: [
          { name: 'Early', timeMs: 199 },
          { name: 'Beat', timeMs: 200 },
          { name: '', timeMs: 250 },
          { name: 'Outside', timeMs: 500 },
        ],
      },
    },
    { id: 'video', name: 'Film', content: { kind: 'media', assetId: 'movie' } },
  ];
  project.audioClips = [
    {
      id: 'clip',
      name: 'Theme',
      sceneId,
      castId: 'sound',
      firstFrame: 0,
      endFrame: 12,
      offsetFrames: 3,
      volume: 1,
    },
  ];
  project.channels = [{ id: 'channel', sceneId, name: 'Screen' }];
  project.sprites = [
    {
      id: 'sprite',
      name: 'Monitor',
      castId: 'video',
      opacity: 1,
      transform: { xPx: 0, yPx: 0, widthPx: 320, heightPx: 240, rotationRad: 0 },
    },
  ];
  project.spans = [
    { id: 'span', channelId: 'channel', spriteId: 'sprite', firstFrame: 2, endFrame: 15 },
  ];
  return {
    project,
    sceneId,
    running: false,
    onPreviewFrame: vi.fn(),
    onDropCast: vi.fn(),
    onSelect: vi.fn(),
    onPlay: vi.fn(),
    onPause: vi.fn(),
    onReset: vi.fn(),
    onIntent: vi.fn(),
    onPreview: vi.fn(),
    onLeavePreview: vi.fn(),
    onEditScoreEntry: vi.fn().mockResolvedValue(undefined),
  };
}

const button = (name: string) => screen.getByRole('button', { name });
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it('opens an input cue at a Tempo cell, keeps unsaved speed changes and saves the chosen device', async () => {
  const props = fixture();
  render(<StudioScore {...props} playheadFrame={5} />);
  const tempo = button('Add tempo point at playhead');
  fireEvent.click(tempo);
  change('Tempo rate', '2');
  expect(screen.getByLabelText('Wait cue')).toBeDisabled();
  change('Tempo rate', '1');
  change('Tempo frame', '6');
  change('Wait cue', 'waitInput');
  const dialog = within(await screen.findByRole('dialog', { name: 'Add cue' }));
  expect(dialog.getByLabelText('Cue frame')).toHaveValue(6);
  expect(dialog.getByLabelText('Cue action')).toHaveValue('waitInput');
  expect(dialog.getByLabelText('Input device')).toHaveValue('either');
  change('Input device', 'key');
  change('Cue destination', 'end');
  fireEvent.click(dialog.getByRole('button', { name: 'Add cue' }));
  await waitFor(() => expect(tempo).toHaveFocus());
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'cue',
    edit: {
      point: {
        id: expect.any(String),
        sceneId,
        frame: 6,
        action: { kind: 'waitInput', device: 'key', markerId: 'end' },
      },
    },
  });
});

it('reopens the timed wait on a shared frame and accepts only exact milliseconds within the limit', async () => {
  const props = fixture();
  const timed = { ...cue, id: 'timeout', action: { kind: 'waitTime', durationMs: 1250 } } as const;
  props.project.cues = [
    { ...cue, id: 'input', action: { kind: 'waitInput', device: 'pointer' } },
    timed,
    { ...timed, id: 'later', frame: 20 },
  ];
  render(<StudioScore {...props} playheadFrame={3} />);
  expect(button('Cue at frame 3, Wait for click')).toBeVisible();
  expect(button('Cue at frame 3, Wait for 1.25 s')).toBeVisible();
  fireEvent.click(button('Add tempo point at playhead'));
  change('Wait cue', 'waitTime');
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit cue' }));
  const label = 'Wait duration (seconds)';
  expect(dialog.getByLabelText(label)).toHaveValue(1.25);
  const save = dialog.getByRole('button', { name: 'Save cue' });
  change('Cue frame', '20');
  expect(dialog.getByRole('status')).toHaveTextContent('one timed wait');
  expect(save).toBeDisabled();
  change('Cue frame', '3');
  expect(dialog.getByText(/first wait to finish/)).toBeVisible();
  for (const value of ['', '0', '-0.25', '0.0009', '3600.001']) {
    change(label, value);
    expect(save).toBeDisabled();
    expect(dialog.getByRole('status')).toHaveTextContent('0.001–3600 seconds');
  }
  for (const value of ['0.001', '3600', '1.001']) {
    change(label, value);
    expect(save).toBeEnabled();
  }
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'cue',
    edit: {
      original: timed,
      point: { ...timed, action: { kind: 'waitTime', durationMs: 1001 } },
    },
  });
});

it('adds an unrestricted input wait without markers and rejects another input wait at the same frame', async () => {
  const props = fixture();
  delete props.project.markers;
  props.project.cues = [{ ...cue, action: { kind: 'waitInput', device: 'key' } }];
  render(<StudioScoreControls {...props} />);
  fireEvent.click(screen.getByText('Markers and cues'));
  const form = within(await screen.findByRole('form', { name: 'Add Score cue' }));
  expect(button('Edit cue at frame 3, Wait for key press')).toBeVisible();
  change('Cue action', 'waitInput');
  change('Cue frame', '3');
  change('Input device', 'pointer');
  const save = form.getByRole('button', { name: 'Add cue' });
  expect(save).toBeDisabled();
  expect(form.getByRole('status')).toHaveTextContent(/one input wait/);
  change('Cue frame', '4');
  change('Input device', 'either');
  expect(save).toBeEnabled();
  fireEvent.click(save);
  await waitFor(() => expect(save).toBeEnabled());
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'cue',
    edit: {
      point: {
        id: expect.any(String),
        sceneId,
        frame: 4,
        action: { kind: 'waitInput' },
      },
    },
  });
});

it('opens an audio wait from Tempo at the chosen frame, with source times limited to the trimmed range', async () => {
  const props = fixture();
  render(<StudioScore {...props} />);
  const tempo = button('Add tempo point at playhead');
  fireEvent.click(tempo);
  change('Tempo frame', '3');
  change('Wait cue', 'waitMedia');
  const dialog = within(await screen.findByRole('dialog', { name: 'Add cue' }));
  expect(dialog.getByLabelText('Cue frame')).toHaveValue(3);
  expect(dialog.getByLabelText('Cue action')).toHaveValue('waitMedia');
  const save = dialog.getByRole('button', { name: 'Add cue' });
  expect(save).toBeDisabled();
  expect(dialog.getByRole('option', { name: 'Audio · Theme' })).toHaveValue('audio:clip');
  expect(dialog.getByRole('option', { name: 'Video · Monitor' })).toHaveValue('video:span');
  change('Media source', 'audio:clip');
  expect(
    within(dialog.getByLabelText('Wait until'))
      .getAllByRole('option')
      .map((item) => item.textContent),
  ).toEqual(['End of clip', 'Next cue point', 'Beat · 200 ms', 'Unnamed · 250 ms']);
  change('Wait until', '200');
  change('Cue destination', 'end');
  change('Cue frame', '4');
  expect(save).toBeDisabled();
  expect(dialog.getByRole('status')).toHaveTextContent(/at or after this frame/);
  change('Cue frame', '3');
  fireEvent.click(save);
  await waitFor(() => expect(tempo).toHaveFocus());
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'cue',
    edit: { point: { ...cue, id: expect.any(String) } },
  });
});

it('reopens the existing media cue through Tempo and stores Next separately from a fixed point', async () => {
  const props = fixture();
  props.project.cues = [cue];
  render(<StudioScore {...props} playheadFrame={3} />);
  expect(
    button('Cue at frame 3, Wait for audio Theme · Beat (200 ms), then go to Finish'),
  ).toBeVisible();
  fireEvent.click(button('Add tempo point at playhead'));
  change('Wait cue', 'waitMedia');
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit cue' }));
  expect(dialog.getByLabelText('Wait until')).toHaveValue('200');
  change('Wait until', 'next');
  expect(dialog.getByRole('status')).toHaveTextContent('Beat · 200 ms');
  change('Media source', 'video:span');
  expect(dialog.getByLabelText('Wait until')).toHaveValue('end');
  change('Wait until', 'next');
  expect(dialog.getByRole('status')).toHaveTextContent(/play to its end/);
  change('Cue destination', '');
  fireEvent.click(dialog.getByRole('button', { name: 'Save cue' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'cue',
    edit: {
      original: cue,
      point: {
        ...cue,
        action: { kind: 'waitMedia', target: 'video', targetId: 'span', nextCue: true },
      },
    },
  });
});

it('allows clip end without markers and rejects duplicate or out of range media waits in Score controls', async () => {
  const props = fixture();
  delete props.project.markers;
  props.project.cues = [{ ...cue, action }];
  render(<StudioScoreControls {...props} />);
  fireEvent.click(screen.getByText('Markers and cues'));
  const form = within(await screen.findByRole('form', { name: 'Add Score cue' }));
  expect(button('Edit cue at frame 3, Wait for audio Theme · end of clip')).toBeVisible();
  change('Cue action', 'waitMedia');
  change('Cue frame', '3');
  change('Media source', 'video:span');
  const save = form.getByRole('button', { name: 'Add cue' });
  expect(save).toBeDisabled();
  expect(form.getByRole('status')).toHaveTextContent(/one media wait/);
  change('Cue frame', '15');
  expect(save).toBeDisabled();
  expect(form.getByLabelText('Media source')).toBeDisabled();
  change('Cue frame', '14');
  expect(save).toBeEnabled();
  fireEvent.click(save);
  await waitFor(() => expect(save).toBeEnabled());
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'cue',
    edit: {
      point: {
        id: expect.any(String),
        sceneId,
        frame: 14,
        action: { kind: 'waitMedia', target: 'video', targetId: 'span' },
      },
    },
  });
});

it('reports the resolved live target from the captured project, keeps signal controls separate and describes published cues', async () => {
  const props = fixture();
  props.project.cues = [cue];
  const capture = { id: 'run', resetRevision: 0, project: props.project };
  const snapshot: StudioScoreSnapshot = {
    position: { sceneId, frame: 3 },
    tick: 320,
    arrivalOrdinal: 4,
    started: true,
    held: false,
    activeSpriteIds: ['sprite'],
    activeSpanIds: ['span'],
    waits: [{ cueId: 'signal', arrivalOrdinal: 4, signal: 'enter' }],
    mediaWait: {
      target: 'audio',
      targetId: 'clip',
      castId: 'sound',
      cueId: 'media',
      arrivalOrdinal: 4,
      fromTick: 300,
      untilTick: 450,
      sourceTick: 600,
      targetTick: 750,
      nextCue: true,
      cuePointMs: 250,
    },
  };
  const live = {
    ...props,
    project: { ...props.project, audioClips: [] },
    capture,
    snapshot,
    running: true,
  };
  const view = render(<StudioScoreControls {...live} />);
  expect(screen.getByText('Waiting for audio Theme · Unnamed (250 ms)')).toBeVisible();
  expect(button('Send enter signal')).toBeVisible();
  expect(screen.getAllByRole('button', { name: /^Send/ })).toHaveLength(1);
  view.rerender(<StudioScoreControls {...live} preview={{ sceneId, frame: 2 }} />);
  expect(screen.queryByText(/Waiting for/)).toBeNull();
  view.rerender(<StudioPlayerScoreReview project={props.project} />);
  fireEvent.click(screen.getByText('Included Score scenes and timing'));
  expect(await screen.findByRole('list', { name: 'Opening cues' })).toHaveTextContent(
    'Frame 3 · Wait for audio Theme · Beat (200 ms) · Then go to marker Finish · Opening · Frame 48',
  );
});
