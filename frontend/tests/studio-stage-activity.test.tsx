import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StorageError } from '../src/model/errors';
import type { StudioStageActivityIntent } from '../src/simulation/protocol';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { getStudioProject, type StudioEnvelope } from '../src/studio/document';
import { projectStudioPlayer } from '../src/studio/player/document';
import { StudioPlayerRuntime } from '../src/studio/player/runtime';
import { studioStageActivityEvents } from '../src/studio/stage-activity';
import quizFixture from '../src/studio/template-fixtures/quiz.json?raw';

const pointer = { kind: 'stage-activity', input: 'pointer' } as const;
const keyboard = { kind: 'stage-activity', input: 'keyboard' } as const;

function player(activity?: 'pointer' | 'keyboard' | 'both') {
  const { graph } = JSON.parse(quizFixture) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  if (activity) {
    const definitionId = crypto.randomUUID();
    graph.diagram.settings.behaviors!.definitions.push({
      id: definitionId,
      version: 4,
      name: 'Idle',
      source: `on movieStarted\n  set timeout to 100 ms using ${activity}\nend`,
    });
    project.movieBehaviors = [
      { id: crypto.randomUUID(), definitionId, enabled: true, parameters: {} },
    ];
  }
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [project.scenes[0].id], explainStepIds: [], controlIds: [] },
    { seed: 1, durationSeconds: 2 },
  );
  const accept = vi.fn<(intent: StudioStageActivityIntent) => void>();
  const runtime = new StudioPlayerRuntime(content, (capture, update) => {
    const run = new StudioWorkerRun(capture);
    const publish = () => update({ kind: 'studio-state', state: run.state(), resetRevision: 0 });
    publish();
    return {
      dispose: () => run.dispose(),
      send(command) {
        if (command.kind === 'studio-play') {
          run.play();
          run.advance(0);
        } else if (command.kind === 'studio-pause') run.pause();
        else throw new Error('Expected playback control.');
        publish();
      },
      async sendActivation(intent) {
        if (intent.kind !== 'stage-activity') throw new Error('Expected Stage activity.');
        accept(intent);
        const tick = run.input(intent);
        run.advance(tick);
        publish();
        return tick;
      },
    };
  });
  for (const source of runtime.sources) runtime.approve(source.id, source.version, source.source);
  return { runtime, accept };
}

it('observes touch, pointer and keyboard only on Stage and leaves sprite clicks and capture intact', async () => {
  const { runtime } = player('both');
  await runtime.play();
  const send = vi.fn();
  const click = vi.fn();
  const capture = vi.fn();
  render(
    <div aria-label="Stage" {...studioStageActivityEvents(runtime.getState().live, send)}>
      <button>Pause</button>
      <div data-studio-stage-surface>
        <div onPointerDown={capture}>Artwork</div>
        <button data-stage-activation onClick={click}>
          <span>Activate</span>
        </button>
        <div className="react-flow__controls">
          <button>Zoom</button>
        </div>
      </div>
    </div>,
  );
  const artwork = screen.getByText('Artwork');
  const action = screen.getByText('Activate');
  fireEvent.pointerDown(screen.getByText('Pause'));
  fireEvent.pointerDown(screen.getByText('Zoom'));
  fireEvent.pointerDown(action, { pointerType: 'touch' });
  fireEvent.keyDown(action, { key: 'Enter' });
  fireEvent.keyDown(action, { key: ' ' });
  fireEvent.click(action);
  expect(click).toHaveBeenCalledOnce();
  expect(send).not.toHaveBeenCalled();
  expect(fireEvent.pointerDown(artwork, { pointerType: 'mouse' })).toBe(true);
  fireEvent.pointerDown(artwork, { pointerType: 'touch' });
  expect(capture).toHaveBeenCalledTimes(2);
  expect(fireEvent.keyDown(screen.getByLabelText('Stage'), { key: 'a' })).toBe(true);
  fireEvent.keyDown(action, { key: 'ArrowDown' });
  fireEvent.keyDown(action, { key: 'ArrowDown', repeat: true });
  expect(send.mock.calls).toEqual([[pointer], [pointer], [keyboard], [keyboard]]);
  runtime.clear();
});

it.each(['keyboard', 'pointer', undefined] as const)(
  'only journals matching activity during a live run with timeout mode %s',
  async (mode) => {
    const { runtime, accept } = player(mode);
    const handlers = () => studioStageActivityEvents(runtime.getState().live, vi.fn());
    await runtime.stageActivity(pointer);
    expect(runtime.getState().live).toBeUndefined();
    await runtime.play();
    expect(!!handlers()?.onKeyDownCapture).toBe(mode === 'keyboard');
    expect(!!handlers()?.onPointerDownCapture).toBe(mode === 'pointer');
    await runtime.stageActivity(pointer);
    await runtime.stageActivity(keyboard);
    const state = runtime.getState().live!;
    if (mode) {
      const intent = { kind: 'stage-activity', input: mode };
      expect(accept).toHaveBeenCalledExactlyOnceWith(intent);
      expect(state.inputs).toEqual([{ tick: 1, sequence: 1, intent }]);
      expect(state.behaviors?.inactivity?.dueTick).toBe(301);
      accept.mockImplementationOnce(() => {
        throw new StorageError(409, 'Timeout cancelled.');
      });
      await runtime.stageActivity({ kind: 'stage-activity', input: mode });
      expect(runtime.getState().error).toBeUndefined();
    } else {
      expect(accept).not.toHaveBeenCalled();
      expect(state.inputs).toEqual([]);
      expect(state.behaviors).not.toHaveProperty('inactivity');
    }
    await runtime.pause();
    accept.mockClear();
    expect(handlers()).toBeUndefined();
    await runtime.stageActivity(pointer);
    await runtime.stageActivity(keyboard);
    expect(accept).not.toHaveBeenCalled();
    expect(runtime.getState().live?.status).toBe('paused');
    runtime.clear();
  },
);
