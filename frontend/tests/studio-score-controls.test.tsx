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

it.each([
  { opening: 'a preview frame', start: { sceneId: 'later', frame: 14 } },
  { opening: 'a removed marker', start: { markerId: 'no-longer-saved' } },
])('keeps $opening separate from the scene start option', ({ start }) => {
  const props = controlsProps();
  const capture = { id: 'existing', resetRevision: 0, start, project: props.project };
  const ready = snapshot({ started: false });
  const { rerender } = render(
    <StudioScoreControls {...props} capture={capture} snapshot={ready} />,
  );
  const choose = screen.getByRole('combobox', { name: 'Score marker' });
  const play = screen.getByRole('button', { name: 'Play' });
  const captured = within(choose).getByRole('option', { name: 'Captured start' });
  expect(choose).toHaveValue((captured as HTMLOptionElement).value);
  fireEvent.click(play);
  expect(props.onPlay).toHaveBeenLastCalledWith(undefined);
  fireEvent.change(choose, { target: { value: '' } });
  fireEvent.click(play);
  expect(props.onPlay).toHaveBeenLastCalledWith(null);
  rerender(
    <StudioScoreControls {...props} capture={{ ...capture, resetRevision: 1 }} snapshot={ready} />,
  );
  fireEvent.click(play);
  expect(props.onPlay).toHaveBeenLastCalledWith(undefined);
});

it('uses captured scene names after a saved scene is removed and hides markers absent from the capture', () => {
  const props = controlsProps();
  const captured = { id: 'existing', resetRevision: 0, project: props.project };
  const project = {
    ...props.project,
    scenes: props.project.scenes.filter(({ id }) => id === sceneId),
    markers: props.project.markers?.filter((marker) => marker.sceneId === sceneId),
    cues: [],
  };
  const atDeletedScene = snapshot({ position: { sceneId: 'later', frame: 18 } });
  const { rerender } = render(
    <StudioScoreControls
      {...props}
      project={project}
      capture={captured}
      snapshot={atDeletedScene}
    />,
  );
  const chooser = screen.getByRole('combobox', { name: 'Score marker' });
  expect(
    within(chooser).getByRole('option', { name: 'Later · Rush hour · frame 18' }),
  ).toBeVisible();
  expect(screen.getByText('Live frame 18 · Later')).toBeVisible();

  rerender(
    <StudioScoreControls
      {...props}
      capture={{ ...captured, project: { scenes: props.project.scenes } }}
      snapshot={snapshot()}
    />,
  );
  expect(within(chooser).getAllByRole('option')).toHaveLength(1);
  expect(within(chooser).getByRole('option', { name: 'Choose marker' })).toBeVisible();
});

it('routes Pause and Reset independently of Hold, Resume, Next and Goto', () => {
  const props = controlsProps();
  const { rerender } = render(<StudioScoreControls {...props} running snapshot={snapshot()} />);
  for (const name of ['Play', 'Pause', 'Reset', 'Next frame']) {
    const control = screen.getByRole('button', { name });
    expect(control).toHaveAttribute('title', name);
    expect(control).toHaveTextContent(/^$/);
    expect(control.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  }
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

it('edits saved marker and cue IDs and routes removal through accessible controls', () => {
  const props = {
    ...controlsProps(),
    onUpdateMarker: vi.fn(),
    onRemoveMarker: vi.fn(),
    onUpdateCue: vi.fn(),
    onRemoveCue: vi.fn(),
  };
  render(<StudioScoreControls {...props} />);
  fireEvent.click(screen.getByText('Markers and cues'));
  const editMarker = screen.getByRole('button', { name: 'Edit marker Normal day' });
  fireEvent.click(editMarker);
  const marker = within(screen.getByRole('form', { name: 'Edit Score marker' }));
  const name = marker.getByRole('textbox', { name: 'Marker name' });
  expect(name).toHaveValue('Normal day');
  expect(name).toHaveFocus();
  fireEvent.change(name, { target: { value: '  Opening check  ' } });
  fireEvent.change(marker.getByRole('spinbutton', { name: 'Marker frame' }), {
    target: { value: '8' },
  });
  fireEvent.click(marker.getByRole('button', { name: 'Save marker' }));
  expect(props.onUpdateMarker).toHaveBeenCalledExactlyOnceWith('normal', 'Opening check', 8);
  fireEvent.click(marker.getByRole('button', { name: 'Close marker editor' }));
  expect(editMarker).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Remove marker Normal day' }));
  expect(props.onRemoveMarker).toHaveBeenCalledExactlyOnceWith('normal');

  fireEvent.click(screen.getByRole('button', { name: /Edit cue at frame 11/ }));
  const cue = within(screen.getByRole('form', { name: 'Edit Score cue' }));
  expect(cue.getByRole('spinbutton', { name: 'Cue frame' })).toHaveValue(11);
  expect(cue.getByRole('textbox', { name: 'Signal name' })).toHaveValue('queue.rush');
  expect(cue.getByRole('combobox', { name: 'Cue destination' })).toHaveValue('rush');
  fireEvent.change(cue.getByRole('combobox', { name: 'Cue action' }), {
    target: { value: 'goto' },
  });
  fireEvent.change(cue.getByRole('combobox', { name: 'Cue destination' }), {
    target: { value: 'normal' },
  });
  fireEvent.click(cue.getByRole('button', { name: 'Save cue' }));
  expect(props.onUpdateCue).toHaveBeenCalledExactlyOnceWith('wait', 11, {
    kind: 'goto',
    markerId: 'normal',
  });
  fireEvent.click(screen.getByRole('button', { name: /Remove cue at frame 11/ }));
  expect(props.onRemoveCue).toHaveBeenCalledExactlyOnceWith('wait');
  expect(props.onAddMarker).not.toHaveBeenCalled();
  expect(props.onAddCue).not.toHaveBeenCalled();
});

it('preserves exact wait names when editing the cue frame or signal', () => {
  const props = { ...controlsProps(), onUpdateCue: vi.fn() };
  props.project.cues![0].action = { kind: 'wait', signal: ' queue.rush ', markerId: 'rush' };
  render(<StudioScoreControls {...props} />);
  fireEvent.click(screen.getByText('Markers and cues'));
  fireEvent.click(screen.getByRole('button', { name: /Edit cue at frame 11/ }));
  const form = within(screen.getByRole('form', { name: 'Edit Score cue' }));
  fireEvent.change(form.getByRole('spinbutton', { name: 'Cue frame' }), {
    target: { value: '12' },
  });
  fireEvent.click(form.getByRole('button', { name: 'Save cue' }));
  expect(props.onUpdateCue).toHaveBeenCalledExactlyOnceWith('wait', 12, {
    kind: 'wait',
    signal: ' queue.rush ',
    markerId: 'rush',
  });
  fireEvent.change(form.getByRole('textbox', { name: 'Signal name' }), {
    target: { value: '  next wait ' },
  });
  fireEvent.click(form.getByRole('button', { name: 'Save cue' }));
  expect(props.onUpdateCue).toHaveBeenLastCalledWith('wait', 12, {
    kind: 'wait',
    signal: '  next wait ',
    markerId: 'rush',
  });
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
