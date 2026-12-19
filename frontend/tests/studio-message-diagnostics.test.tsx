import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { StudioRunState } from '../src/simulation/protocol';
import type { StudioSimulationView } from '../src/simulation/service';
import { defaultStudioBehaviorTrialEvent } from '../src/studio/behavior-diagnostics';
import { emptyStudioProject } from '../src/studio/document';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';

const source = {
  id: 'receiver',
  name: 'Receiver',
  version: 4,
  source: `on spriteMessage
  signal score event.payloadType
end
on spriteEntered
end`,
};

function capturedMessage() {
  const event = defaultStudioBehaviorTrialEvent('spriteMessage');
  if (event.kind !== 'spriteMessage') throw new Error('Expected sprite message fixture');
  const state: Partial<StudioRunState> = {
    status: 'paused',
    tick: 27,
    behaviors: {
      spriteOpacity: [],
      spriteColor: [],
      instanceProperties: [],
      trace: [
        {
          instanceId: 'binding',
          definitionId: source.id,
          name: source.name,
          line: 2,
          column: 3,
          outcome: 'applied',
          event: { ...event, payload: { type: 'decimal', value: 2 } },
          message: {
            name: 'forward',
            senderBindingId: 'binding',
            senderSpriteId: event.spriteId,
            recipientSpriteId: 'other',
            sentTick: 0,
            dueTick: 1,
            sequence: 1,
            outcome: 'queued',
            payload: { type: 'text', value: 'ready' },
          },
        },
      ],
    },
  };
  const capture: Pick<StudioSimulationView, 'diagramVersion' | 'project' | 'behaviorSources'> & {
    state: Partial<StudioRunState>;
  } = {
    diagramVersion: 4,
    project: emptyStudioProject(),
    behaviorSources: [source],
    state,
  };
  return capture as StudioSimulationView;
}

function resolveTrial() {
  fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  const trial = screen.getByRole('region', { name: 'Trial result' });
  const resolved = trial.querySelector('details pre');
  expect(resolved).toBeInTheDocument();
  return JSON.parse(resolved!.textContent!).event;
}

it('distinguishes forwarded and received payloads and seeds the trial with the original event', () => {
  const run = capturedMessage();
  render(
    <StudioBehaviorDiagnostics open definitions={[source]} run={run} onOpenTarget={vi.fn()} />,
  );
  const rows = screen.getByRole('list', { name: 'Behavior trace rows' });
  expect(rows).toHaveTextContent('Payload · text · "ready"');
  expect(rows).toHaveTextContent('Event payload · decimal · 2');
  fireEvent.click(within(rows).getByRole('button', { name: 'Use event in trial' }));
  const type = screen.getByRole('combobox', { name: 'Payload type' });
  expect(type).toHaveValue('decimal');
  expect(screen.getByRole('spinbutton', { name: 'Payload value' })).toHaveValue(2);
  expect(resolveTrial()).toEqual(run.state?.behaviors?.trace[0].event);
  fireEvent.change(type, { target: { value: 'none' } });
  expect(screen.queryByLabelText('Payload value')).toBeNull();
  expect(resolveTrial()).not.toHaveProperty('payload');
  expect(run.state?.behaviors?.trace[0].event).toHaveProperty('payload.type', 'decimal');
});

it('edits typed payloads, reports invalid values and resets the fields on an event switch', () => {
  render(<StudioBehaviorDiagnostics open definitions={[source]} onOpenTarget={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Handler trial' }));
  fireEvent.change(screen.getByLabelText('Trial source'), { target: { value: 'saved:receiver' } });
  const event = screen.getByLabelText('Trial event');
  fireEvent.change(event, { target: { value: 'spriteMessage' } });
  const type = screen.getByRole('combobox', { name: 'Payload type' });
  expect(type).toHaveValue('none');
  for (const [kind, value] of [
    ['number', -2],
    ['decimal', 0.25],
    ['boolean', false],
    ['text', 'First\nSecond'],
  ] as const) {
    fireEvent.change(type, { target: { value: kind } });
    expect(screen.queryByRole('region', { name: 'Trial result' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Payload value'), { target: { value: String(value) } });
    expect(resolveTrial().payload).toEqual({ type: kind, value });
  }
  fireEvent.change(type, { target: { value: 'number' } });
  fireEvent.change(screen.getByLabelText('Payload value'), { target: { value: '0.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  expect(screen.getByRole('region', { name: 'Trial result' })).toHaveTextContent('event.payload');
  fireEvent.change(event, { target: { value: 'spriteEntered' } });
  expect(screen.queryByLabelText('Payload type')).toBeNull();
  expect(resolveTrial()).not.toHaveProperty('payload');
});
