import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StudioCastContentEditor } from '../src/studio/StudioCastContentEditor';
import type { CastMember, StudioMarker } from '../src/studio/document';

const text: CastMember = {
  id: 'title',
  name: 'Shared title',
  content: { kind: 'text', text: 'Old title' },
};

it('enables playback text entry and independently configures the Tab key without changing the saved style', async () => {
  const onSave = vi.fn();
  const content = {
    kind: 'text' as const,
    text: 'Heading',
    style: { color: '#005533' },
    intrinsicSize: { widthPx: 240, heightPx: 88 },
  };
  const { unmount } = render(
    <StudioCastContentEditor member={{ ...text, content }} onSave={onSave} />,
  );
  expect(screen.queryByLabelText('Tab moves to the next field')).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('Editable during playback'));
  const tab = screen.getByLabelText('Tab moves to the next field');
  expect(tab).toBeChecked();
  fireEvent.click(tab);
  fireEvent.click(screen.getByRole('button', { name: 'Save content' }));
  const editable = { ...content, editable: true, autoTab: false };
  await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith(editable));
  unmount();
  render(<StudioCastContentEditor member={{ ...text, content: editable }} onSave={onSave} />);
  expect(screen.getByLabelText('Tab moves to the next field')).not.toBeChecked();
  fireEvent.click(screen.getByLabelText('Editable during playback'));
  fireEvent.click(screen.getByRole('button', { name: 'Save content' }));
  await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(content));
});

it('preserves legacy theme defaults and saves optional text appearance with shared content', async () => {
  const onSave = vi.fn();
  render(<StudioCastContentEditor member={text} onSave={onSave} />);
  const value = screen.getByLabelText('Text', { exact: true });
  expect(value).toHaveValue('Old title');
  expect(screen.getByLabelText('Font size (px)')).toHaveValue(null);
  expect(screen.getByLabelText('Text color', { exact: true })).toHaveValue('inherit');
  fireEvent.change(value, { target: { value: 'Shared\nHeading' } });
  fireEvent.change(screen.getByLabelText('Text color', { exact: true }), {
    target: { value: 'solid' },
  });
  fireEvent.change(screen.getByLabelText('Text background', { exact: true }), {
    target: { value: 'transparent' },
  });
  fireEvent.change(screen.getByLabelText('Text color value'), { target: { value: '#1e4470' } });
  fireEvent.change(screen.getByLabelText('Font size (px)'), { target: { value: '22.5' } });
  fireEvent.change(screen.getByLabelText('Font weight'), { target: { value: 'bold' } });
  fireEvent.change(screen.getByLabelText('Font style'), { target: { value: 'italic' } });
  fireEvent.change(screen.getByLabelText('Text alignment'), { target: { value: 'left' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save content' }));
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      kind: 'text',
      text: 'Shared\nHeading',
      style: {
        color: '#1e4470',
        background: 'transparent',
        fontSizePx: 22.5,
        fontWeight: 'bold',
        fontStyle: 'italic',
        textAlign: 'left',
      },
    }),
  );
});

it('keeps the original shape size when setting a transparent fill and valid zero stroke width', async () => {
  const onSave = vi.fn();
  const member: CastMember = {
    id: 'circle',
    name: 'Circle',
    content: { kind: 'shape', shape: 'ellipse', intrinsicSize: { widthPx: 50, heightPx: 50 } },
  };
  render(<StudioCastContentEditor member={member} onSave={onSave} />);
  const form = screen.getByRole('form', { name: 'Cast content' });
  const width = screen.getByLabelText('Stroke width (px)');
  fireEvent.change(width, { target: { value: '65' } });
  fireEvent.submit(form);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Stroke width must be between 0 and 64 px.',
  );
  expect(onSave).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText('Fill', { exact: true }), {
    target: { value: 'transparent' },
  });
  fireEvent.change(width, { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save content' }));
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      kind: 'shape',
      shape: 'ellipse',
      intrinsicSize: { widthPx: 50, heightPx: 50 },
      style: { fill: 'transparent', strokeWidthPx: 0 },
    }),
  );
});

it('uses the exact marker ID for a button and keeps an unavailable target unselected for saving', async () => {
  const onSave = vi.fn();
  const marker: StudioMarker = { id: 'new', name: 'Review', frame: 2, sceneId: 'review' };
  const markers: StudioMarker[] = [
    marker,
    { id: 'other', name: 'Review', frame: 8, sceneId: 'intro' },
  ];
  const member: CastMember = {
    id: 'review-button',
    name: 'Review button',
    content: { kind: 'button', text: 'Review', action: { kind: 'goto', markerId: 'deleted' } },
  };
  render(
    <StudioCastContentEditor
      member={member}
      markers={markers}
      scenes={[
        { id: 'review', name: 'Review scene' },
        { id: 'intro', name: 'Intro scene' },
      ]}
      onSave={onSave}
    />,
  );
  const destination = screen.getByLabelText('Score marker');
  expect(destination).toHaveValue('deleted');
  expect(screen.getByRole('option', { name: 'Marker unavailable' })).toBeDisabled();
  expect(screen.getByRole('option', { name: 'Review · Review scene · Frame 2' })).toHaveValue(
    marker.id,
  );
  fireEvent.change(screen.getByLabelText('Button label'), { target: { value: 'Start review' } });
  const save = screen.getByRole('button', { name: 'Save content' });
  expect(save).toBeDisabled();
  fireEvent.change(destination, { target: { value: marker.id } });
  fireEvent.click(save);
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      kind: 'button',
      text: 'Start review',
      action: { kind: 'goto', markerId: marker.id },
    }),
  );
});

it('preserves a draft on rerender and prompts to reload externally changed shared content', () => {
  const onSave = vi.fn();
  const { rerender } = render(<StudioCastContentEditor member={text} onSave={onSave} />);
  const value = screen.getByLabelText('Text', { exact: true });
  fireEvent.change(value, { target: { value: 'Draft title' } });
  rerender(
    <StudioCastContentEditor member={{ ...text, name: 'Renamed member' }} onSave={onSave} />,
  );
  expect(value).toHaveValue('Draft title');

  rerender(
    <StudioCastContentEditor
      member={{ ...text, content: { kind: 'text', text: 'Updated elsewhere' } }}
      onSave={onSave}
    />,
  );
  expect(value).toHaveValue('Draft title');
  expect(screen.getByRole('alert')).toHaveTextContent('The saved Cast content changed');
  expect(screen.getByRole('button', { name: 'Save content' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Reload content' }));
  expect(value).toHaveValue('Updated elsewhere');
  expect(onSave).not.toHaveBeenCalled();
});

it('creates an unchanged default when the initial button target is valid', async () => {
  const onSave = vi.fn();
  const marker: StudioMarker = { id: 'next', name: 'Next', frame: 2, sceneId: 'review' };
  const member: CastMember = {
    id: 'next-button',
    name: 'Button',
    content: { kind: 'button', text: 'Continue', action: { kind: 'goto', markerId: marker.id } },
  };
  render(<StudioCastContentEditor create member={member} markers={[marker]} onSave={onSave} />);
  const create = screen.getByRole('button', { name: 'Create content' });
  expect(create).toBeEnabled();
  fireEvent.click(create);
  await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith(member.content));
});
