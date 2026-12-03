import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { emptyStudioProject } from '../src/studio/document';
import type { StudioScoreSnapshot } from '../src/studio/score-runtime';
import { StudioScoreControls } from '../src/studio/StudioScoreControls';

const sceneId = 'opening';

function controlsProps() {
  const project = emptyStudioProject();
  project.scenes = [
    { id: sceneId, name: 'Opening', frameCount: 60 },
    { id: 'later', name: 'Later', frameCount: 30 },
  ];
  project.markers = [
    { id: 'normal', sceneId, name: 'Normal day', frame: 0 },
    { id: 'rush', sceneId: 'later', name: 'Rush hour', frame: 18 },
  ];
  project.cues = [
    {
      id: 'wait',
      sceneId,
      frame: 11,
      action: { kind: 'wait', signal: 'queue.rush', markerId: 'rush' },
    },
  ];
  return {
    project,
    sceneId,
    running: false,
    onPlay: vi.fn(),
    onPause: vi.fn(),
    onReset: vi.fn(),
    onIntent: vi.fn(),
    onPreview: vi.fn(),
    onLeavePreview: vi.fn(),
    onAddMarker: vi.fn(),
    onAddCue: vi.fn(),
  };
}

function snapshot(overrides: Partial<StudioScoreSnapshot> = {}): StudioScoreSnapshot {
  return {
    position: { sceneId, frame: 11 },
    tick: 600,
    arrivalOrdinal: 12,
    started: true,
    held: false,
    waits: [],
    activeSpanIds: [],
    activeSpriteIds: [],
    ...overrides,
  };
}

it('starts at a chosen marker and resumes a paused live run from its existing position', () => {
  const props = controlsProps();
  const { rerender } = render(<StudioScoreControls {...props} />);
  const marker = screen.getByRole('combobox', { name: 'Score marker' });
  expect(
    within(marker).getByRole('option', { name: 'Later · Rush hour · frame 18' }),
  ).toBeVisible();
  fireEvent.change(marker, { target: { value: 'rush' } });
  fireEvent.click(screen.getByRole('button', { name: 'Play' }));
  expect(props.onPlay).toHaveBeenLastCalledWith('rush');
  rerender(<StudioScoreControls {...props} snapshot={snapshot()} />);
  expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Hold Score' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Play' }));
  expect(props.onPlay).toHaveBeenLastCalledWith(undefined);
  expect(props.onIntent).not.toHaveBeenCalled();
});

it('routes Pause and Reset independently of Hold, Resume, Next and Goto', () => {
  const props = controlsProps();
  const { rerender } = render(<StudioScoreControls {...props} running snapshot={snapshot()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Hold Score' }));
  fireEvent.click(screen.getByRole('button', { name: 'Next frame' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Score marker' }), {
    target: { value: 'normal' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Go to marker' }));
  rerender(<StudioScoreControls {...props} running snapshot={snapshot({ held: true })} />);
  fireEvent.click(screen.getByRole('button', { name: 'Resume Score' }));
  expect(props.onIntent.mock.calls).toEqual([
    [{ kind: 'hold' }],
    [{ kind: 'next' }],
    [{ kind: 'goto', markerId: 'normal' }],
    [{ kind: 'resume' }],
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
  expect(props.onPause).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(props.onReset).toHaveBeenCalledOnce();
  expect(props.onIntent).toHaveBeenCalledTimes(4);
});

it('previews another scene without mutating clocks and returns without resuming live playback', () => {
  const props = controlsProps();
  const state = snapshot();
  const { rerender } = render(
    <StudioScoreControls {...props} running snapshot={state} modelTick={1200} />,
  );
  fireEvent.change(screen.getByRole('combobox', { name: 'Preview scene' }), {
    target: { value: 'later' },
  });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Preview frame' }), {
    target: { value: '24' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
  expect(props.onPreview).toHaveBeenCalledExactlyOnceWith({ sceneId: 'later', frame: 24 });
  expect(props.onIntent).not.toHaveBeenCalled();
  rerender(
    <StudioScoreControls
      {...props}
      snapshot={state}
      modelTick={1200}
      preview={{ sceneId: 'later', frame: 24 }}
    />,
  );
  expect(screen.getByText('Previewing Later, frame 24')).toBeVisible();
  expect(screen.getByText('Live frame 11')).toBeVisible();
  expect(screen.getByText('Simulation 0.400 s')).toHaveAttribute('title', 'Simulation tick 1200');
  expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Next frame' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Return to live Score' }));
  expect(props.onLeavePreview).toHaveBeenCalledOnce();
  expect(props.onPlay).not.toHaveBeenCalled();
});

it('authors a marker and typed wait, loop and goto cues', () => {
  const props = controlsProps();
  render(<StudioScoreControls {...props} />);
  fireEvent.click(screen.getByText('Markers and cues'));
  const marker = within(screen.getByRole('form', { name: 'Add Score marker' }));
  fireEvent.change(marker.getByRole('textbox', { name: 'Marker name' }), {
    target: { value: '  Return  ' },
  });
  fireEvent.change(marker.getByRole('spinbutton', { name: 'Marker frame' }), {
    target: { value: '36' },
  });
  fireEvent.click(marker.getByRole('button', { name: 'Add marker' }));
  expect(props.onAddMarker).toHaveBeenCalledExactlyOnceWith('Return', 36);
  const cues = within(screen.getByRole('form', { name: 'Add Score cue' }));
  fireEvent.change(cues.getByRole('spinbutton', { name: 'Cue frame' }), {
    target: { value: '23' },
  });
  fireEvent.change(cues.getByRole('textbox', { name: 'Signal name' }), {
    target: { value: 'queue.normal' },
  });
  fireEvent.click(cues.getByRole('button', { name: 'Add cue' }));
  fireEvent.change(cues.getByRole('combobox', { name: 'Cue destination' }), {
    target: { value: 'rush' },
  });
  fireEvent.click(cues.getByRole('button', { name: 'Add cue' }));
  const action = cues.getByRole('combobox', { name: 'Cue action' });
  fireEvent.change(action, { target: { value: 'loop' } });
  fireEvent.click(cues.getByRole('button', { name: 'Add cue' }));
  fireEvent.change(action, { target: { value: 'goto' } });
  fireEvent.click(cues.getByRole('button', { name: 'Add cue' }));
  expect(props.onAddCue.mock.calls).toEqual([
    [23, { kind: 'wait', signal: 'queue.normal' }],
    [23, { kind: 'wait', signal: 'queue.normal', markerId: 'rush' }],
    [23, { kind: 'loop', markerId: 'rush' }],
    [23, { kind: 'goto', markerId: 'rush' }],
  ]);
  const track = screen.getByRole('list', { name: 'Markers and cues in this scene' });
  expect(within(track).getByText('Marker Normal day')).toBeVisible();
  expect(within(track).getByText('Wait for queue.rush, then go to Rush hour')).toBeVisible();
});

it('targets a wait by its arrival and shows faults from the captured run', () => {
  const props = controlsProps();
  const waiting = snapshot({
    held: true,
    waits: [{ cueId: 'wait', signal: 'queue.rush', arrivalOrdinal: 12 }],
  });
  const { rerender } = render(<StudioScoreControls {...props} running snapshot={waiting} />);
  fireEvent.click(screen.getByRole('button', { name: 'Send queue.rush signal' }));
  expect(props.onIntent).toHaveBeenCalledExactlyOnceWith({
    kind: 'signal',
    signal: 'queue.rush',
    arrivalOrdinal: 12,
  });
  rerender(
    <StudioScoreControls
      {...props}
      snapshot={snapshot({
        fault: { code: 'cue-hop-limit', message: 'Score exceeded the cue limit.' },
      })}
    />,
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Score exceeded the cue limit.');
  expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
});
