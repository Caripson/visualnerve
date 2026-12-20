import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import StudioCastCuePoints from '../src/studio/StudioCastCuePoints';
import type { CastContent } from '../src/studio/document';

type MediaContent = Extract<CastContent, { kind: 'media' }>;

const original: MediaContent = {
  kind: 'media',
  assetId: 'original',
  cuePoints: [{ name: 'First', timeMs: 200 }],
};
const button = (name: string) => screen.getByRole('button', { name });
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

function fixture() {
  const player = { current: document.createElement('audio') };
  player.current.pause = vi.fn();
  const save = vi.fn().mockResolvedValue(undefined);
  function Editor() {
    const [content, setContent] = useState(original);
    return (
      <StudioCastCuePoints
        player={player}
        durationMs={1000}
        content={content}
        onSave={async (prior, next) => {
          await save(prior, next);
          setContent(next);
        }}
      />
    );
  }
  render(<Editor />);
  return { save, media: player.current };
}

it('samples live playback and sorts newly saved and moved cues without mutating the original', async () => {
  const { save, media } = fixture();
  media.currentTime = 0.0512;
  fireEvent.click(button('Add cue at playhead'));
  expect(media.pause).toHaveBeenCalled();
  expect(screen.getByLabelText('Cue time (ms)')).toHaveValue(51);
  change('Cue name', '  Start  ');
  change('Cue time (ms)', '200');
  expect(screen.getByRole('alert')).toHaveTextContent(/already exists/);
  expect(button('Save cue point')).toBeDisabled();
  for (const time of ['1000', '1.5', '-1', '']) {
    change('Cue time (ms)', time);
    fireEvent.click(button('Save cue point'));
    expect(save).not.toHaveBeenCalled();
  }
  change('Cue time (ms)', '51');
  fireEvent.click(button('Save cue point'));
  expect(await screen.findByText('Start')).toBeVisible();
  const marked = {
    ...original,
    cuePoints: [
      { name: 'Start', timeMs: 51 },
      { name: 'First', timeMs: 200 },
    ],
  };
  expect(save).toHaveBeenCalledWith(original, marked);
  expect(original.cuePoints).toHaveLength(1);
  fireEvent.click(button('Go to cue 2'));
  expect(media.currentTime).toBe(0.2);
  fireEvent.click(button('Edit cue 1'));
  expect(media.currentTime).toBe(0.051);
  change('Cue name', '');
  change('Cue time (ms)', '400');
  fireEvent.click(button('Save cue point'));
  await waitFor(() => expect(button('Go to cue 2')).toHaveTextContent('400 ms'));
  expect(save).toHaveBeenLastCalledWith(marked, {
    ...original,
    cuePoints: [
      { name: 'First', timeMs: 200 },
      { name: '', timeMs: 400 },
    ],
  });
  expect(media.currentTime).toBe(0.4);
});

it('keeps a failed deletion open for retry, removes the final list, and clamps an end cue', async () => {
  const { save, media } = fixture();
  save.mockRejectedValueOnce(new Error('Document changed'));
  fireEvent.click(button('Edit cue 1'));
  fireEvent.click(button('Delete cue point'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Document changed');
  expect(button('Go to cue 1')).toBeVisible();
  fireEvent.click(button('Delete cue point'));
  await waitFor(() => expect(screen.queryByRole('list')).toBeNull());
  expect(save).toHaveBeenLastCalledWith(original, { kind: 'media', assetId: 'original' });
  change('Cue playhead (ms)', '1000');
  expect(media.currentTime).toBe(1);
  fireEvent.click(button('Add cue at playhead'));
  expect(screen.getByLabelText('Cue time (ms)')).toHaveValue(999);
  fireEvent.keyDown(screen.getByLabelText('Cue name'), { key: 'Escape' });
  expect(screen.queryByRole('form')).toBeNull();
  expect(save).toHaveBeenCalledTimes(2);
});

it('allows read-only navigation in a collection preview', () => {
  const player = { current: document.createElement('video') };
  player.current.pause = vi.fn();
  render(<StudioCastCuePoints content={original} durationMs={1000} player={player} />);
  expect(screen.queryByRole('button', { name: /Edit cue|Add cue/ })).toBeNull();
  fireEvent.click(button('Go to cue 1'));
  expect(player.current.currentTime).toBe(0.2);
});
