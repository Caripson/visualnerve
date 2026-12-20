import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioMediaEvents } from '../src/behaviors/language-contract';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
  parseStudioBehaviorTrialEvent,
  studioBehaviorEventScope,
} from '../src/studio/behavior-diagnostics';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';

it('allows sound at Cast, frame and movie level, and video at every media handler', () => {
  for (const kind of studioMediaEvents) {
    const scope = studioBehaviorEventScope(kind);
    const base = defaultStudioBehaviorTrialEvent(kind);
    const sound = { ...base, mediaKind: 'audio', channel: 8, spriteId: '', spanId: '', bodyId: '' };
    const video = { ...base, mediaKind: 'video', spriteId: 'film', channel: 0 };
    expect(parseStudioBehaviorTrialEvent(video, scope)).toEqual({ ok: true, event: video });
    const audio = parseStudioBehaviorTrialEvent(sound, scope);
    if (scope === 'sprite') {
      expect(audio).toMatchObject({ ok: false, path: 'event.mediaKind' });
      continue;
    }
    expect(audio).toEqual({ ok: true, event: sound });
    for (const field of ['spriteId', 'spanId', 'bodyId'])
      expect(parseStudioBehaviorTrialEvent({ ...sound, [field]: 'x' }, scope)).toMatchObject({
        ok: false,
        path: 'event.' + field,
      });
    for (const channel of [0, 9, 1.5])
      expect(parseStudioBehaviorTrialEvent({ ...sound, channel }, scope)).toMatchObject({
        ok: false,
        path: 'event.channel',
      });
  }
});

it('checks media time and IDs, field availability, cue ordering numbers and UTF-16 limits', () => {
  const cue = defaultStudioBehaviorTrialEvent('cuePassed');
  const video = {
    ...cue,
    mediaKind: 'video',
    spriteId: 'film',
    spanId: 'span',
    bodyId: 'body',
    channel: 1_000_000,
  };
  for (const cuePointName of ['', 'Door', '🌐'.repeat(40)]) {
    const event = { ...video, cuePointName, cuePointNumber: 256, timeMs: 0 };
    expect(parseStudioBehaviorTrialEvent(event, 'movie')).toEqual({ ok: true, event });
  }
  for (const [field, values] of Object.entries({
    mediaKind: ['music', null],
    channel: [-1, 1.5, 1_000_001],
    timeMs: [-1, 1.1, Number.MAX_SAFE_INTEGER + 1, '500'],
    castId: ['', '  ', undefined],
    spriteId: ['', ' ', null],
    bodyId: [null, undefined],
    spanId: [null, undefined],
    cuePointNumber: [0, 1.5, 257, null],
    cuePointName: [
      null,
      1,
      ' a',
      'a ',
      'a\u007fb',
      'a\u0081b',
      'a\tb',
      'a\uD800',
      '\uDC00b',
      '🌐'.repeat(40) + '!',
    ],
  }))
    for (const value of values)
      expect(parseStudioBehaviorTrialEvent({ ...video, [field]: value }, 'movie')).toMatchObject({
        ok: false,
        path: 'event.' + field,
      });
  expect(parseStudioBehaviorTrialEvent({ ...cue, kind: 'mediaEnded' }, 'movie')).toMatchObject({
    ok: false,
    path: 'event.cuePointNumber',
  });
  expect(parseStudioBehaviorTrialEvent({ ...cue, kind: 'frameCuePassed' }, 'movie')).toMatchObject({
    ok: false,
    path: 'event.kind',
  });
});

const source = {
  id: 'media',
  name: 'Doorway',
  version: 4,
  source: `on cuePassed
  if event.cuePointName == "Door" then
    signal score "open"
    pass
  end if
end
on mediaEnded
  stopEvent
  play score
end`,
};

it('lets the author switch media types without leaking video IDs into the audio trial', () => {
  render(<StudioBehaviorDiagnostics open definitions={[source]} onOpenTarget={vi.fn()} />);
  const change = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const run = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
    return screen.getByRole('region', { name: 'Trial result' });
  };
  fireEvent.click(screen.getByRole('button', { name: 'Handler trial' }));
  change('Trial source', 'saved:media');
  expect(screen.getByLabelText('Trial event')).toHaveValue('cuePassed');
  expect(screen.queryByLabelText('Sprite ID')).toBeNull();
  change('Media type', 'video');
  change('Sprite ID', 'curtain');
  change('Channel', '9');
  change('Cue name', 'Door');
  change('Source time (ms)', '520');
  expect(run()).toHaveTextContent('"signal": "open"');
  change('Media type', 'audio');
  expect(screen.queryByLabelText('Sprite ID')).toBeNull();
  expect(screen.getByLabelText('Channel')).toHaveValue(1);
  expect(run()).toHaveTextContent('"spriteId": ""');
  change('Media type', 'video');
  expect(screen.getByLabelText('Sprite ID')).toHaveValue('curtain');
  change('Trial event', 'mediaEnded');
  expect(screen.queryByLabelText('Cue name')).toBeNull();
  expect(run()).toHaveTextContent('playScore');
  expect(
    evaluateStudioBehaviorTrial({
      scope: 'movie',
      source,
      event: defaultStudioBehaviorTrialEvent('mediaEnded'),
    }),
  ).toMatchObject({ ok: true, propagation: 'stopEvent', effects: [{ kind: 'playScore' }] });
});
