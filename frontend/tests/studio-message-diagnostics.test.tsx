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

const listenerIds = [
  '00000000-0000-4000-8000-000000000033',
  '00000000-0000-4000-8000-000000000022',
];
const broadcast = {
  ...source,
  source: `property heard as boolean = false
on spriteMessage
  send "forward" to all sprites with event.argumentCount, event.payloadType into heard
end`,
};
function capturedMessage(multiple = false) {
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
          ...(multiple && { listenerSpriteIds: listenerIds }),
          event: multiple
            ? {
                ...event,
                args: [
                  { type: 'decimal', value: 2 },
                  { type: 'boolean', value: false },
                ],
              }
            : { ...event, payload: { type: 'decimal', value: 2 } },
          message: {
            name: 'forward',
            senderBindingId: 'binding',
            senderSpriteId: event.spriteId,
            recipientSpriteId: 'other',
            sentTick: 0,
            dueTick: 1,
            sequence: 1,
            outcome: 'queued',
            ...(multiple
              ? {
                  args: [
                    { type: 'number' as const, value: 2 },
                    { type: 'text' as const, value: 'decimal' },
                  ],
                }
              : { payload: { type: 'text' as const, value: 'ready' } }),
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
    behaviorSources: [multiple ? broadcast : source],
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

it('edits ordered arguments and simulated listeners without changing the captured delivery', () => {
  const run = capturedMessage(true);
  render(
    <StudioBehaviorDiagnostics open definitions={[broadcast]} run={run} onOpenTarget={vi.fn()} />,
  );
  const rows = screen.getByRole('list', { name: 'Behavior trace rows' });
  expect(rows).toHaveTextContent('Argument 1 · number · 2');
  expect(rows).toHaveTextContent('Event argument 2 · boolean · false');
  expect(rows).toHaveTextContent('Active listeners · 2');
  fireEvent.click(within(rows).getByRole('button', { name: 'Use event in trial' }));
  expect(screen.getByLabelText('Payload type')).toHaveValue('decimal');
  expect(screen.getByLabelText('Argument 2 type')).toHaveValue('boolean');
  expect(screen.getByLabelText('Argument 2 value')).toHaveValue('false');
  fireEvent.click(screen.getByText('Simulated listeners'));
  const listeners = screen.getByLabelText('Listener sprite IDs');
  expect(listeners).toHaveValue(listenerIds.join('\n'));
  expect(resolveTrial()).toEqual(run.state?.behaviors?.trace[0].event);
  const effects = screen.getByRole('list', { name: 'Proposed effects' });
  expect(effects).toHaveTextContent('spriteBroadcast');
  expect(JSON.parse(effects.querySelector('pre')!.textContent!)).toMatchObject({
    spriteIds: listenerIds,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Add argument' }));
  fireEvent.change(screen.getByLabelText('Argument 3 type'), { target: { value: 'text' } });
  fireEvent.change(screen.getByLabelText('Argument 3 value'), { target: { value: 'hi' } });
  fireEvent.change(listeners, { target: { value: listenerIds[1] } });
  expect(resolveTrial().args).toEqual([
    { type: 'decimal', value: 2 },
    { type: 'boolean', value: false },
    { type: 'text', value: 'hi' },
  ]);
  const resolved = screen
    .getByRole('region', { name: 'Trial result' })
    .querySelector('details pre');
  expect(JSON.parse(resolved!.textContent!).listenerSpriteIds).toEqual([listenerIds[1]]);
  fireEvent.click(screen.getByRole('button', { name: 'Remove argument 2' }));
  expect(screen.getByLabelText('Argument 2 value')).toHaveValue('hi');
  fireEvent.click(screen.getByRole('button', { name: 'Remove argument 1' }));
  const single = resolveTrial();
  expect(single).toHaveProperty('payload', { type: 'text', value: 'hi' });
  expect(single).not.toHaveProperty('args');
  fireEvent.change(listeners, { target: { value: 'invalid' } });
  fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  expect(screen.getByRole('region', { name: 'Trial result' })).toHaveTextContent(
    'listenerSpriteIds',
  );
  expect(run.state?.behaviors?.trace[0].listenerSpriteIds).toEqual(listenerIds);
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
