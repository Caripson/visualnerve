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
  await waitFor(() => expect(onSave).toHaveBeenLastCalledWith({ ...content, editable: false }));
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

it('formats a selected word with shortcuts and icon buttons, previews it and keeps typed text safe', async () => {
  const onSave = vi.fn();
  const content = {
    kind: 'text' as const,
    text: '<i>Å & Ö</i>\r\nTrio Motor Company',
    style: { color: '#005533' },
  };
  render(<StudioCastContentEditor member={{ ...text, content }} onSave={onSave} />);
  const field = screen.getByLabelText<HTMLTextAreaElement>('Text', { exact: true });
  const bold = screen.getByRole('button', { name: 'Bold selection' });
  const italic = screen.getByRole('button', { name: 'Italic selection' });
  const offset = field.value.indexOf('Motor');
  expect(bold).toBeDisabled();
  field.focus();
  field.setSelectionRange(offset, offset + 5);
  fireEvent.select(field);
  expect(bold).toBeEnabled();
  expect(bold.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument();
  fireEvent.click(bold);
  expect(fireEvent.keyDown(field, { key: 'i', metaKey: true })).toBe(false);
  expect(bold).toHaveAttribute('aria-pressed', 'true');
  expect(italic).toHaveAttribute('aria-pressed', 'true');
  const size = screen.getByLabelText('Selection size (px)');
  const color = screen.getByLabelText('Selection color');
  fireEvent.change(size, { target: { value: '27' } });
  fireEvent.change(color, { target: { value: '#7b318d' } });
  const preview = screen.getByRole('group', { name: 'Formatted text preview' });
  expect(preview.textContent).toBe(field.value);
  expect(preview.querySelector('i')).toBeNull();
  expect(preview.querySelector('span')).toHaveTextContent('Motor');
  expect(preview.querySelector('span')).toHaveStyle({
    fontSize: '27px',
    fontWeight: 'bold',
    fontStyle: 'italic',
    color: '#7b318d',
  });
  expect(field.selectionStart).toBe(offset);
  expect(field.selectionEnd).toBe(offset + 5);
  fireEvent.click(screen.getByRole('button', { name: 'Save content' }));
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      ...content,
      text: content.text.replace('\r\n', '\n'),
      runs: [
        {
          start: offset,
          end: offset + 5,
          fontWeight: 'bold',
          fontStyle: 'italic',
          fontSizePx: 27,
          color: '#7b318d',
        },
      ],
    }),
  );
});

it('names an internal link, clears its styling independently and unlinks only the selected text', async () => {
  const onSave = vi.fn();
  render(<StudioCastContentEditor member={text} onSave={onSave} />);
  const field = screen.getByLabelText<HTMLTextAreaElement>('Text', { exact: true });
  const select = (start: number, end: number) => {
    field.focus();
    field.setSelectionRange(start, end);
    fireEvent.select(field);
  };
  select(0, 9);
  const name = screen.getByRole('textbox', { name: 'Link name' });
  name.focus();
  fireEvent.change(name, { target: { value: 'Read ' } });
  expect(name).toHaveValue('Read ');
  fireEvent.change(name, { target: { value: 'Read more ' } });
  fireEvent.blur(name);
  expect(name).toHaveValue('Read more');
  const preview = screen.getByRole('group', { name: 'Formatted text preview' });
  expect(preview.querySelector('span')).toHaveStyle({ textDecoration: 'underline' });
  expect(preview.querySelector('a, [href]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Bold selection' }));
  const clear = screen.getByRole('button', { name: 'Clear selection formatting' });
  fireEvent.click(clear);
  expect(clear).toBeDisabled();
  expect(name).toHaveValue('Read more');
  select(0, 4);
  fireEvent.click(screen.getByRole('button', { name: 'Italic selection' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove link' }));
  expect(name).toHaveValue('');
  select(0, 9);
  expect(name).toHaveAttribute('placeholder', 'Mixed links');
  fireEvent.click(screen.getByRole('button', { name: 'Save content' }));
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      ...text.content,
      runs: [
        { start: 0, end: 4, fontStyle: 'italic' },
        { start: 4, end: 9, link: 'Read more' },
      ],
    }),
  );
});

it('edits inherited and mixed attributes, clears them over a subrange and preserves marks on replacement', async () => {
  const onSave = vi.fn();
  const content = {
    kind: 'text' as const,
    text: 'abcdefg',
    editable: true,
    style: { fontWeight: 'bold' as const, fontSizePx: 22.5 },
    runs: [{ start: 2, end: 5, fontWeight: 'normal' as const, fontSizePx: 18 }],
  };
  render(<StudioCastContentEditor member={{ ...text, content }} onSave={onSave} />);
  const field = screen.getByLabelText<HTMLTextAreaElement>('Text', { exact: true });
  const select = (start: number, end: number) => {
    field.focus();
    field.setSelectionRange(start, end);
    fireEvent.select(field);
  };
  select(0, 7);
  const bold = screen.getByRole('button', { name: 'Bold selection' });
  expect(bold).toHaveAttribute('aria-pressed', 'mixed');
  expect(fireEvent.keyDown(field, { key: 'b', ctrlKey: true })).toBe(false);
  expect(bold).toHaveAttribute('aria-pressed', 'true');
  select(2, 5);
  fireEvent.click(screen.getByRole('button', { name: 'Italic selection' }));
  select(3, 4);
  fireEvent.click(screen.getByRole('button', { name: 'Clear selection formatting' }));
  select(2, 3);
  fireEvent.change(field, { target: { value: 'ab🪐defg', selectionStart: 4, selectionEnd: 4 } });
  fireEvent.click(screen.getByRole('button', { name: 'Save content' }));
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      ...content,
      text: 'ab🪐defg',
      runs: [
        { start: 2, end: 4, fontStyle: 'italic', fontSizePx: 18 },
        { start: 5, end: 6, fontStyle: 'italic', fontSizePx: 18 },
      ],
    }),
  );
});

it('resets the size control after clearing formatting and preserves adjacent runs at the style limit', () => {
  const runs = Array.from({ length: 128 }, (_, i) => ({
    start: i * 2,
    end: i * 2 + 1,
    fontStyle: 'italic' as const,
  }));
  const content = { kind: 'text' as const, text: 'x '.repeat(128), runs };
  render(<StudioCastContentEditor member={{ ...text, content }} onSave={vi.fn()} />);
  const field = screen.getByLabelText<HTMLTextAreaElement>('Text', { exact: true });
  field.focus();
  field.setSelectionRange(1, 2);
  fireEvent.select(field);
  const size = screen.getByLabelText('Selection size (px)');
  const clear = screen.getByRole('button', { name: 'Clear selection formatting' });
  expect(clear).toBeDisabled();
  fireEvent.change(size, { target: { value: '19' } });
  expect(screen.getByRole('alert')).toHaveTextContent('128');
  expect(size).toHaveValue(null);
  field.setSelectionRange(0, 1);
  fireEvent.select(field);
  fireEvent.change(size, { target: { value: '1' } });
  expect(size).toHaveValue(1);
  expect(size).toBeInvalid();
  fireEvent.change(size, { target: { value: '19' } });
  expect(size).toHaveValue(19);
  expect(size).toBeValid();
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(clear);
  expect(size).toHaveValue(null);
  expect(clear).toBeDisabled();
  expect(
    screen.getByRole('group', { name: 'Formatted text preview' }).querySelectorAll('span'),
  ).toHaveLength(127);
});

it('moves formatted text to a new caret through a Cast cut and paste without losing the link', async () => {
  const save = vi.fn();
  const member: CastMember = {
    ...text,
    content: {
      kind: 'text',
      text: 'Hi 🏝',
      runs: [{ start: 0, end: 2, link: 'Port', fontStyle: 'italic' }],
    },
  };
  render(<StudioCastContentEditor member={member} onSave={save} />);
  const field = screen.getByRole('textbox', { name: 'Text' }) as HTMLTextAreaElement;
  const formats = new Map<string, string>();
  const clipboardData = {
    get types() {
      return [...formats.keys()];
    },
    setData(mime: string, value: string) {
      formats.set(mime, value);
    },
    getData(mime: string) {
      return formats.get(mime) ?? '';
    },
  };
  field.focus();
  field.setSelectionRange(0, 2);
  expect(fireEvent.cut(field, { clipboardData })).toBe(false);
  expect(field).toHaveValue(' 🏝');
  expect(field.selectionStart).toBe(0);
  expect(formats.get('text/plain')).toBe('Hi');
  field.setSelectionRange(3, 3);
  expect(fireEvent.paste(field, { clipboardData })).toBe(false);
  expect(field).toHaveValue(' 🏝Hi');
  expect(field.selectionStart).toBe(5);
  fireEvent.click(screen.getByRole('button', { name: 'Save content' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith({
      kind: 'text',
      text: ' 🏝Hi',
      runs: [{ start: 3, end: 5, link: 'Port', fontStyle: 'italic' }],
    }),
  );
});

it('keeps the Cast draft when adding a rich paste would exceed the formatting limit', () => {
  const member: CastMember = {
    ...text,
    content: {
      kind: 'text',
      text: 'ab'.repeat(128),
      runs: Array.from({ length: 128 }, (_, i) => ({ start: i * 2, end: i * 2 + 1, link: 'X' })),
    },
  };
  render(<StudioCastContentEditor member={member} onSave={vi.fn()} />);
  const field = screen.getByRole('textbox', { name: 'Text' }) as HTMLTextAreaElement;
  field.setSelectionRange(256, 256);
  const clipboardData = {
    types: ['text/html'],
    getData: (type: string) => (type === 'text/html' ? '<i>Å</i>' : ''),
  };
  fireEvent.paste(field, { clipboardData });
  expect(screen.getByRole('alert')).toHaveTextContent('128 formatted ranges');
  expect(field).toHaveValue('ab'.repeat(128));
  expect(screen.getByRole('button', { name: 'Save content' })).toBeDisabled();
});
