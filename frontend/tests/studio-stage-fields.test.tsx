import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import type { StudioRunState, StudioRuntimeIntent } from '../src/simulation/protocol';
import { emptyStudioProject } from '../src/studio/document';
import { studioFieldCutKeys, studioFieldInsertKeys } from '../src/studio/field-input';
import { StudioFields, type StudioFieldSnapshot } from '../src/studio/field-runtime';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { useStageFields } from '../src/studio/stage-fields';
import { useStageKeyboard } from '../src/studio/stage-keyboard';
import { stagePointerHit } from '../src/studio/stage-pointer-hit';
import { StudioStageSprites } from '../src/studio/StudioStageSprites';

vi.mock('@xyflow/react', () => ({
  ViewportPortal: ({ children }: { children: ReactNode }) => children,
  useStore: () => 1,
  useReactFlow: () => ({ screenToFlowPosition: vi.fn() }),
}));

const graph = blankGraph('Address');
const project = emptyStudioProject();
project.cast = [
  { id: 'address', name: 'Address line', content: { kind: 'text', text: '', editable: true } },
  {
    id: 'notes',
    name: 'Notes',
    content: { kind: 'text', text: '✉', editable: true, autoTab: false },
  },
  { id: 'title', name: 'Title', content: { kind: 'text', text: 'Destination' } },
];
project.sprites = ['city', 'postal', 'notes', 'title'].map((id, i) => ({
  id,
  castId: i < 2 ? 'address' : id,
  name: id,
  opacity: 1,
  transform: { xPx: 20, yPx: i * 50, widthPx: 200, heightPx: 42, rotationRad: 0 },
}));
project.scenes.push({ id: 'scene', name: 'Delivery', frameCount: 20 });
for (const spriteId of ['postal', 'city', 'notes']) {
  const channelId = 'channel-' + spriteId;
  project.channels.push({ id: channelId, sceneId: 'scene', name: spriteId });
  project.spans.push({ id: 'span-' + spriteId, channelId, spriteId, firstFrame: 0, endFrame: 20 });
}
const animation = projectStudioKeyframes(project, { sceneId: 'scene', frame: 0 }, true);
const sent: StudioRuntimeIntent[] = [];
const initial = new StudioFields(project).state;
const send = (intent: StudioRuntimeIntent) => {
  sent.push(intent);
};
beforeEach(() => {
  sent.length = 0;
});

function Stage({
  model = project,
  session = 1,
  snapshot = initial,
  accepted = 0,
  paused = false,
  trusted = true,
  replay = false,
  mounted = true,
  editShortCutsEnabled,
}: {
  model?: typeof project;
  session?: number;
  snapshot?: StudioFieldSnapshot;
  accepted?: number;
  paused?: boolean;
  trusted?: boolean;
  replay?: boolean;
  mounted?: boolean;
  editShortCutsEnabled?: boolean;
}) {
  const state = trusted
    ? ({
        status: paused ? 'paused' : 'running',
        preview: replay ? {} : undefined,
        inputs: sent.slice(0, accepted).map((intent, sequence) => ({ intent, sequence, tick: 1 })),
        behaviors: {
          editShortCutsEnabled,
          fields: snapshot,
          keyTargets: snapshot.focus === 'disabled' ? [] : ['postal', 'city', 'notes'],
          pointerTargets: [''],
          inactivity: { activity: 'both' },
        },
      } as StudioRunState)
    : undefined;
  const fields = useStageFields(state, send, session);
  const keyboard = useStageKeyboard(state, send, session, fields?.editor);
  return (
    <>
      <input aria-label="Outside" />
      <div {...keyboard.events}>
        <div data-studio-stage-surface>
          {mounted && (
            <StudioStageSprites
              graph={graph}
              project={model}
              animation={animation}
              selection=""
              choose={vi.fn()}
              interactive={false}
              onActivateSprite={vi.fn()}
              spriteActivationIds={new Set(['postal'])}
              pointerTargets={new Set([''])}
              keyTargets={keyboard.targets}
              fields={fields}
            />
          )}
        </div>
      </div>
      {fields?.warning && <p role="status">{fields.warning}</p>}
    </>
  );
}

function field(name: string) {
  return screen.getByRole('textbox', { name }) as HTMLTextAreaElement;
}

function press(element: HTMLElement, key: string, code: string) {
  const native = fireEvent.keyDown(element, { key, code });
  fireEvent.keyUp(element, { key, code });
  return native;
}

function deliver(worker: StudioFields, intent: StudioRuntimeIntent, inserting = false) {
  if (intent.kind === 'stage-field') {
    if (intent.action === 'cut' || intent.action === 'insert') {
      const keys =
        intent.action === 'cut' ? studioFieldCutKeys(intent) : studioFieldInsertKeys(intent);
      for (const key of keys) deliver(worker, key, true);
    } else worker.select(intent);
  }
  if (intent.kind === 'stage-key' && intent.phase === 'down')
    worker.key(intent, intent.key !== 'x', inserting);
}

it('offers one accessible field per active placement, preserving visual layers and Score tab order', () => {
  const { rerender } = render(<Stage />);
  const first = field('postal');
  const second = field('city');
  expect(screen.getAllByRole('textbox').slice(1)).toEqual([first, second, field('notes')]);
  expect(first.closest('[data-sprite-id]')).toHaveStyle({ zIndex: '1' });
  expect(second.closest('[data-sprite-id]')).toHaveStyle({ zIndex: '0' });
  expect(screen.queryByRole('button', { name: 'Activate postal' })).toBeNull();
  const sprite = first.closest('[data-sprite-id]');
  expect(stagePointerHit(first)).toBe(sprite);
  expect(sprite).toHaveAttribute('data-stage-field-pointer');
  expect(sprite).not.toHaveAttribute('data-stage-pointer-sprite');
  expect(sprite).not.toHaveAttribute('data-stage-moveable');
  expect(fireEvent.pointerDown(first, { isPrimary: true, button: 0 })).toBe(true);
  expect(sent).toEqual([]);
  first.focus();
  expect(fireEvent.keyDown(first, { key: 'Tab', code: 'Tab', shiftKey: true })).toBe(true);
  expect(fireEvent.keyDown(first, { key: 'Tab', code: 'Tab' })).toBe(false);
  expect(second).toHaveFocus();
  expect(fireEvent.keyDown(second, { key: 'Tab', code: 'Tab', shiftKey: true })).toBe(false);
  expect(first).toHaveFocus();
  expect(
    sent.map((intent) => intent.kind === 'stage-field' && [intent.spriteId, intent.action]),
  ).toEqual([
    ['postal', 'focus'],
    ['postal', 'blur'],
    ['city', 'focus'],
    ['city', 'blur'],
    ['postal', 'focus'],
  ]);
  for (const stage of [<Stage paused />, <Stage replay />, <Stage trusted={false} />]) {
    rerender(stage);
    expect(screen.queryByRole('textbox', { name: 'postal' })).toBeNull();
  }
});

it('keeps separate viewport offsets for two placements of the same text through pause and clears both on reset', () => {
  const model = structuredClone(project);
  model.cast[0].content = { kind: 'text', text: 'Line\n'.repeat(20), editable: true };
  const snapshot = new StudioFields(model).state;
  const props = { model, snapshot };
  const { rerender, container } = render(<Stage {...props} />);
  for (const [id, y] of [
    ['postal', 132],
    ['city', 58],
  ] as const) {
    const element = field(id);
    element.scrollTop = y;
    fireEvent.scroll(element);
  }
  rerender(<Stage {...props} paused />);
  expect(container.querySelector('[data-stage-field-preview="postal"]')?.scrollTop).toBe(132);
  expect(container.querySelector('[data-stage-field-preview="city"]')?.scrollTop).toBe(58);
  rerender(<Stage {...props} />);
  expect(field('postal').scrollTop).toBe(132);
  expect(field('city').scrollTop).toBe(58);
  rerender(<Stage {...props} session={2} />);
  expect(field('postal').scrollTop).toBe(0);
  expect(field('city').scrollTop).toBe(0);
  expect(sent).toEqual([]);
});

it('marks a static text link without creating a navigation target or adding the name to the DOM', () => {
  const model = structuredClone(project);
  const link = 'https://example.invalid/internal';
  model.cast[2].content = {
    kind: 'text',
    text: 'Go now',
    runs: [{ start: 0, end: 6, link }],
  };
  const { container } = render(<Stage model={model} />);
  const title = screen.getByText('Go now');
  expect(title).toHaveStyle({ textDecoration: 'underline' });
  expect(title.closest('a, [href]')).toBeNull();
  expect(container.innerHTML).not.toContain(link);
});

it('projects script selection across formatted nodes, only moves the focused caret, and restores after IME', () => {
  const model = structuredClone(project);
  model.cast[0].content = {
    kind: 'text',
    text: 'ab😀de\nfg',
    editable: true,
    runs: [
      { start: 2, end: 6, fontWeight: 'bold', link: 'Open details' },
      { start: 7, end: 9, color: '#006633' },
    ],
  };
  const worker = new StudioFields(model);
  worker.setFocus('postal');
  worker.setSelection('postal', 1, 8);
  const view = () => <Stage model={model} snapshot={worker.state} accepted={sent.length} />;
  const { rerender } = render(view());
  const postal = screen.getByRole('textbox', { name: 'postal' });
  const city = screen.getByRole('textbox', { name: 'city' });
  expect(postal).toHaveFocus();
  expect(postal.querySelector('span')).toHaveStyle({
    fontWeight: 'bold',
    textDecoration: 'underline',
  });
  expect(postal.querySelector('a, [href]')).toBeNull();
  expect(stagePointerHit(postal.querySelector('span'))).toBe(postal.closest('[data-sprite-id]'));
  expect(document.getSelection()?.toString()).toBe('b😀de\nf');
  worker.setSelection('city', 0, 2);
  rerender(view());
  expect(postal).toHaveFocus();
  expect(document.getSelection()?.toString()).toBe('b😀de\nf');
  worker.setFocus('city');
  rerender(view());
  expect(city).toHaveFocus();
  expect(document.getSelection()?.toString()).toBe('ab');
  expect(sent).toEqual([]);
  worker.setSelection('city', 2, 6);
  rerender(view());
  fireEvent.compositionStart(city);
  expect(city).toHaveAttribute('data-stage-composing');
  city.textContent = 'partial';
  fireEvent.input(city);
  expect(sent).toEqual([]);
  fireEvent.compositionEnd(city, { data: '愛' });
  expect(city).not.toHaveAttribute('data-stage-composing');
  expect(sent).toMatchObject([{ action: 'insert', text: '愛', input: 'composition' }]);
  expect(city.textContent).toBe('ab😀de\nfg');
  deliver(worker, sent[0]);
  rerender(view());
  expect(city.textContent).toBe('ab愛\nfg');
  expect(city.querySelector('span')).toHaveTextContent('愛');
  expect(city.querySelector('span')).toHaveStyle({ textDecoration: 'underline' });
  expect(worker.get('city')?.runs?.[0]).toMatchObject({ start: 2, end: 3, link: 'Open details' });
  expect(postal.textContent).toBe('ab😀de\nfg');
  worker.setText('city', '<img src=x>');
  rerender(view());
  expect(city.textContent).toBe('<img src=x>');
  expect(city.querySelector('img,span')).toBeNull();
  expect(city).toHaveFocus();
  worker.setFocus('disabled');
  rerender(view());
  expect(city).not.toHaveFocus();
  expect(city).toHaveAttribute('contenteditable', 'false');
  expect(stagePointerHit(city)).toBeUndefined();
});

it('keeps script-rejected keys out of the DOM without losing the next queued edit', () => {
  const { rerender } = render(<Stage />);
  const postal = field('postal');
  postal.focus();
  expect(press(postal, 'x', 'KeyX')).toBe(false);
  expect(postal).toHaveValue('');
  expect(press(postal, '2', 'Digit2')).toBe(false);
  expect(press(postal, '5', 'Digit5')).toBe(false);
  expect(postal).toHaveValue('');
  expect(field('city')).toHaveValue('');
  expect(postal.selectionStart).toBe(0);
  const worker = new StudioFields(project);
  for (const [i, intent] of sent.entries()) {
    deliver(worker, intent);
    rerender(<Stage snapshot={worker.state} accepted={i + 1} />);
    expect(postal).toHaveValue(i < 3 ? '' : i < 5 ? '2' : '25');
    expect(postal).toHaveFocus();
  }
  expect(postal.selectionStart).toBe(2);
  expect(sent).toHaveLength(7);
  postal.setSelectionRange(0, 1);
  fireEvent.select(postal);
  expect(sent.at(-1)).toMatchObject({ action: 'select', start: 0, end: 1 });
  press(postal, '6', 'Digit6');
  expect(postal).toHaveValue('25');
  sent.slice(-3).forEach((intent) => deliver(worker, intent));
  rerender(<Stage snapshot={worker.state} accepted={sent.length} />);
  expect(postal).toHaveValue('65');
  expect(postal.selectionStart).toBe(1);
  expect(sent.slice(-3)).toMatchObject([
    { action: 'select', start: 0, end: 1 },
    { phase: 'down', key: '6' },
    { phase: 'up', key: '6' },
  ]);
  expect(project.cast[0].content).toMatchObject({ text: '' });
});

it('preserves a native Shift+Arrow selection across the preceding key acknowledgement', () => {
  const worker = new StudioFields(project);
  worker.setText('postal', '123');
  worker.setFocus('postal');
  const { rerender } = render(<Stage snapshot={worker.state} />);
  const postal = field('postal');
  const shift = { key: 'Shift', code: 'ShiftLeft', shiftKey: true };
  const left = { key: 'ArrowLeft', code: 'ArrowLeft', shiftKey: true };
  fireEvent.keyDown(postal, shift);
  expect(fireEvent.keyDown(postal, left)).toBe(true);
  postal.setSelectionRange(2, 3, 'backward');
  // Firefox can deliver a snapshot between default movement and select/keyup.
  deliver(worker, sent[0]);
  rerender(<Stage snapshot={worker.state} accepted={1} />);
  expect(postal.selectionStart).toBe(2);
  expect(postal.selectionDirection).toBe('backward');
  fireEvent.keyUp(postal, left);
  fireEvent.keyUp(postal, { ...shift, shiftKey: false });
  press(postal, '9', 'Digit9');
  expect(sent.filter((intent) => intent.kind === 'stage-field')).toMatchObject([
    { action: 'select', start: 2, end: 3 },
  ]);
  sent.slice(1).forEach((intent) => deliver(worker, intent));
  rerender(<Stage snapshot={worker.state} accepted={sent.length} />);
  expect(postal).toHaveValue('129');
});

it('honors script focus without echoing commands or redirecting an unrelated form', () => {
  const worker = new StudioFields(project);
  worker.setText('city', 'Malmö');
  worker.setFocus('city');
  const { rerender } = render(<Stage snapshot={worker.state} />);
  expect(field('city')).toHaveFocus();
  expect(field('city').selectionStart).toBe(5);
  worker.setFocus('postal');
  rerender(<Stage snapshot={worker.state} />);
  expect(field('postal')).toHaveFocus();
  expect(sent).toEqual([]);
  worker.setFocus('score');
  rerender(<Stage snapshot={worker.state} />);
  expect(field('postal')).not.toHaveFocus();
  field('Outside').focus();
  worker.setFocus('city');
  rerender(<Stage snapshot={worker.state} />);
  expect(field('Outside')).toHaveFocus();
  press(field('Outside'), 'a', 'KeyA');
  expect(sent).toEqual([]);
  worker.setFocus('disabled');
  rerender(<Stage snapshot={worker.state} />);
  expect(field('city')).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Activate postal' })).toBeNull();
});

it('honors startup focus when the Stage portal mounts after the first snapshot', () => {
  const worker = new StudioFields(project);
  worker.setText('city', 'Malmö');
  worker.setFocus('city');
  const { rerender } = render(<Stage snapshot={worker.state} mounted={false} />);
  rerender(<Stage snapshot={worker.state} />);
  expect(field('city')).toHaveFocus();
  expect(field('city').selectionStart).toBe(5);
  expect(sent).toEqual([]);
  field('Outside').focus();
  rerender(<Stage snapshot={worker.state} />);
  expect(field('Outside')).toHaveFocus();
});

it('normalizes bounded paste and commits composition once without sending partial IME values', () => {
  const { rerender } = render(<Stage />);
  const worker = new StudioFields(project);
  const city = field('city');
  city.focus();
  const paste = (text: string) => fireEvent.paste(city, { clipboardData: { getData: () => text } });
  expect(paste('Åx\r\n🌍')).toBe(false);
  expect(city).toHaveValue('');
  sent.forEach((intent) => deliver(worker, intent));
  rerender(<Stage snapshot={worker.state} accepted={sent.length} />);
  expect(city).toHaveValue('Å\n🌍');
  expect(city.selectionStart).toBe(4);
  fireEvent.compositionStart(city);
  fireEvent.keyDown(city, { key: 'Process', code: 'KeyA', isComposing: true });
  fireEvent.input(city, { target: { value: 'Å\n🌍a' } });
  fireEvent.compositionEnd(city, { data: '愛' });
  fireEvent.input(city, { target: { value: 'Å\n🌍愛愛' } });
  expect(city).toHaveValue('Å\n🌍');
  deliver(worker, sent.at(-1)!);
  rerender(<Stage snapshot={worker.state} accepted={sent.length} />);
  expect(city).toHaveValue('Å\n🌍愛');
  expect(city.selectionStart).toBe(5);
  for (const invalid of ['', 'a'.repeat(65), 'a\u0000b']) {
    paste(invalid);
    expect(screen.getByRole('status')).toHaveTextContent('1–64');
  }
  expect(sent).toMatchObject([
    { action: 'focus' },
    { action: 'insert', text: 'Åx\n🌍', input: 'paste' },
    { action: 'insert', text: '愛', input: 'composition' },
  ]);
});

it.each([false, true])(
  'toggles clipboard commands across fields without changing the selection or reading the clipboard (styled: %s)',
  (styled) => {
    const model = structuredClone(project);
    model.cast[0].content = {
      kind: 'text',
      editable: true,
      text: 'Malmö',
      ...(styled && { runs: [{ start: 1, end: 4, fontWeight: 'bold' }] }),
    };
    const worker = new StudioFields(model);
    worker.setFocus('city');
    worker.setSelection('city', 1, 4);
    const view = (enabled?: boolean) => (
      <Stage model={model} snapshot={worker.state} editShortCutsEnabled={enabled} />
    );
    const { rerender } = render(view());
    const city = field('city');
    const selected = () =>
      styled
        ? document.getSelection()?.toString()
        : city.value.slice(city.selectionStart, city.selectionEnd);
    const clipboardData = { getData: vi.fn(() => '123'), setData: vi.fn() };
    const attempt = (element: HTMLElement) => {
      const target = element.querySelector('span') ?? element;
      expect(fireEvent.copy(target, { clipboardData })).toBe(false);
      expect(fireEvent.cut(target, { clipboardData })).toBe(false);
      expect(fireEvent.paste(target, { clipboardData })).toBe(false);
      for (const inputType of ['insertFromPaste', 'insertFromPasteAsQuotation', 'deleteByCut']) {
        expect(
          fireEvent(
            target,
            new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType }),
          ),
        ).toBe(false);
      }
    };
    expect(fireEvent.copy(city)).toBe(true);
    rerender(view(false));
    attempt(city);
    expect(city).toHaveFocus();
    expect(selected()).toBe('alm');
    expect(fireEvent.copy(field('Outside'))).toBe(true);
    expect(fireEvent.paste(field('Outside'), { clipboardData })).toBe(true);
    worker.setFocus('postal');
    worker.setSelection('postal', 1, 4);
    rerender(view(false));
    const postal = field('postal');
    attempt(postal);
    expect(clipboardData.getData).not.toHaveBeenCalled();
    expect(clipboardData.setData).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    rerender(view(true));
    expect(postal).toHaveFocus();
    expect(fireEvent.copy(postal)).toBe(true);
    expect(fireEvent.cut(postal, { clipboardData })).toBe(false);
    expect(clipboardData.setData).toHaveBeenCalledTimes(styled ? 3 : 1);
    expect(clipboardData.setData).toHaveBeenCalledWith('text/plain', 'alm');
    if (styled) {
      expect(clipboardData.setData).toHaveBeenCalledWith(
        'text/html',
        expect.stringContaining('font-weight:bold'),
      );
      expect(clipboardData.setData).toHaveBeenCalledWith(
        'text/rtf',
        expect.stringContaining('alm'),
      );
    }
    expect(fireEvent.paste(postal, { clipboardData })).toBe(false);
    expect(clipboardData.getData).toHaveBeenCalledExactlyOnceWith('text/plain');
    expect(sent).toMatchObject([
      { action: 'cut', start: 1, end: 4 },
      { action: 'insert', text: '123', input: 'paste' },
    ]);
  },
);

it('keeps script keys, ordinary typing, selection and IME active with clipboard shortcuts off', () => {
  const worker = new StudioFields(project);
  worker.setText('city', 'AB');
  worker.setFocus('city');
  worker.setSelection('city', 0, 1);
  const view = () => (
    <Stage snapshot={worker.state} accepted={sent.length} editShortCutsEnabled={false} />
  );
  const { rerender } = render(view());
  const city = field('city');
  const shortcuts = [
    ...['x', 'c', 'v', 'V'].flatMap((key) =>
      [{ ctrlKey: true }, { metaKey: true }].map((modifiers) => ({
        key,
        code: 'Key' + key.toUpperCase(),
        shiftKey: key === 'V',
        ...modifiers,
      })),
    ),
    { key: 'Insert', code: 'Insert', ctrlKey: true },
    { key: 'Insert', code: 'Insert', shiftKey: true },
    { key: 'Delete', code: 'Delete', shiftKey: true },
    ...['Copy', 'Paste', 'Cut'].map((key) => ({ key, code: key })),
  ];
  for (const shortcut of shortcuts) {
    expect(fireEvent.keyDown(city, shortcut)).toBe(false);
    fireEvent.keyUp(city, shortcut);
    expect(sent.slice(-2)).toMatchObject([
      { kind: 'stage-key', phase: 'down', key: shortcut.key },
      { kind: 'stage-key', phase: 'up', key: shortcut.key },
    ]);
  }
  sent.forEach((intent) => deliver(worker, intent));
  rerender(view());
  expect(city).toHaveValue('AB');
  expect(city.selectionStart).toBe(0);
  expect(city.selectionEnd).toBe(1);
  for (const command of [
    { key: 'a', code: 'KeyA', ctrlKey: true },
    { key: 'ArrowRight', code: 'ArrowRight', shiftKey: true },
    { key: 'v', code: 'KeyV', altKey: true, ctrlKey: true },
  ]) {
    expect(fireEvent.keyDown(city, command)).toBe(true);
    fireEvent.keyUp(city, command);
  }
  expect(press(city, 'v', 'KeyV')).toBe(false);
  sent.slice(-2).forEach((intent) => deliver(worker, intent));
  rerender(view());
  expect(city).toHaveValue('vB');
  fireEvent.compositionStart(city);
  fireEvent.compositionEnd(city, { data: '愛' });
  deliver(worker, sent.at(-1)!);
  rerender(view());
  expect(city).toHaveValue('v愛B');
});

it('reserves the Cut and Paste codes for the corresponding native field commands', () => {
  const worker = new StudioFields(project);
  worker.setText('city', 'ABC');
  worker.setFocus('city');
  worker.setSelection('city', 0, 1);
  const view = () => <Stage snapshot={worker.state} accepted={sent.length} />;
  const { rerender } = render(view());
  const city = field('city');
  const clipboardData = { setData: vi.fn(), getData: () => 'Z' };
  for (const code of ['Cut', 'Paste']) {
    const key = { code, key: code };
    const before = sent.length;
    expect(fireEvent.keyDown(city, key)).toBe(true);
    if (code === 'Cut') fireEvent.cut(city, { clipboardData });
    else fireEvent.paste(city, { clipboardData });
    fireEvent.keyUp(city, key);
    expect(sent.slice(before)).toMatchObject([
      { kind: 'stage-field', action: code === 'Cut' ? 'cut' : 'insert' },
    ]);
    deliver(worker, sent.at(-1)!);
    rerender(view());
  }
  expect(clipboardData.setData).toHaveBeenCalledExactlyOnceWith('text/plain', 'A');
  expect(city).toHaveValue('ZBC');
});

it('allows native clipboard shortcuts by default and applies Shift+Delete only once via cut', () => {
  const worker = new StudioFields(project);
  worker.setText('city', 'ABC');
  worker.setFocus('city');
  worker.setSelection('city', 0, 1);
  const view = () => <Stage snapshot={worker.state} accepted={sent.length} />;
  const { rerender } = render(view());
  const city = field('city');
  for (const command of [
    { key: 'c', code: 'KeyC', ctrlKey: true },
    { key: 'v', code: 'KeyV', metaKey: true },
    { key: 'Insert', code: 'Insert', shiftKey: true },
    { key: 'Delete', code: 'Delete', shiftKey: true },
  ]) {
    expect(fireEvent.keyDown(city, command)).toBe(true);
    fireEvent.keyUp(city, command);
  }
  sent.forEach((intent) => deliver(worker, intent));
  rerender(view());
  expect(city).toHaveValue('ABC');
  const setData = vi.fn();
  fireEvent.cut(city, { clipboardData: { setData } });
  expect(setData).toHaveBeenCalledExactlyOnceWith('text/plain', 'A');
  deliver(worker, sent.at(-1)!);
  rerender(view());
  expect(city).toHaveValue('BC');
  const backspace = { key: 'Backspace', code: 'Backspace', shiftKey: true };
  city.setSelectionRange(1, 1);
  expect(fireEvent.keyDown(city, backspace)).toBe(false);
  fireEvent.keyUp(city, backspace);
  sent.slice(-3).forEach((intent) => deliver(worker, intent));
  rerender(view());
  expect(city).toHaveValue('C');
});

it.each([true, false])(
  'copies the exact selection before committing a cut (Delete allowed: %s)',
  (allowed) => {
    const worker = new StudioFields(project);
    worker.setText('city', 'A🌍\nB');
    worker.setFocus('city');
    const { rerender } = render(<Stage snapshot={worker.state} />);
    const city = field('city');
    const setData = vi.fn();
    city.setSelectionRange(1, 4, 'backward');
    expect(fireEvent.cut(city, { clipboardData: { setData } })).toBe(false);
    expect(setData).toHaveBeenCalledExactlyOnceWith('text/plain', '🌍\n');
    expect(sent).toEqual([
      { kind: 'stage-field', spriteId: 'city', action: 'select', start: 1, end: 4 },
      {
        kind: 'stage-field',
        spriteId: 'city',
        action: 'cut',
        start: 1,
        end: 4,
        observedRevision: worker.state.revision,
      },
    ]);
    expect(city).toHaveValue('A🌍\nB');
    deliver(worker, sent[0]);
    const cut = sent[1];
    if (cut.kind !== 'stage-field' || cut.action !== 'cut') throw new Error('Expected cut');
    worker.key(studioFieldCutKeys(cut)[0], allowed, true);
    rerender(<Stage snapshot={worker.state} accepted={2} />);
    expect(city).toHaveValue(allowed ? 'AB' : 'A🌍\nB');
    expect(city.selectionStart).toBe(1);
    expect(city.selectionEnd).toBe(allowed ? 1 : 4);
    expect(setData).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(2);
  },
);

it('keeps the run intact for unavailable clipboards, invalid ranges, composition and disabled fields', () => {
  const worker = new StudioFields(project);
  worker.setText('city', 'A🌍B');
  worker.setFocus('city');
  const { rerender } = render(<Stage snapshot={worker.state} />);
  const city = field('city');
  const setData = vi.fn();
  const cut = () => fireEvent.cut(city, { clipboardData: { setData } });
  expect(cut()).toBe(false);
  city.setSelectionRange(1, 2);
  expect(cut()).toBe(false);
  city.setSelectionRange(1, 3);
  expect(fireEvent.cut(city)).toBe(false);
  expect(screen.getByRole('status')).toHaveTextContent('Could not write to the clipboard');
  const blocked = () => {
    throw new Error('Clipboard blocked');
  };
  expect(fireEvent.cut(city, { clipboardData: { setData: blocked } })).toBe(false);
  expect(sent).toEqual([]);
  expect(city).toHaveValue('A🌍B');
  fireEvent.compositionStart(city);
  const count = sent.length;
  expect(cut()).toBe(false);
  fireEvent.compositionEnd(city, { data: '' });
  worker.setFocus('disabled');
  rerender(<Stage snapshot={worker.state} />);
  expect(city).toBeDisabled();
  cut();
  expect(setData).not.toHaveBeenCalled();
  expect(sent).toHaveLength(count);
  expect(city).toHaveValue('A🌍B');
});

it('inserts Tab when requested, keeps native movement, and cancels held keys before blur on Escape', () => {
  const { rerender } = render(<Stage />);
  const worker = new StudioFields(project);
  const notes = field('notes');
  notes.focus();
  expect(press(notes, 'ArrowRight', 'ArrowRight')).toBe(true);
  notes.setSelectionRange(1, 1);
  expect(press(notes, 'Tab', 'Tab')).toBe(false);
  expect(notes).toHaveValue('✉');
  sent.forEach((intent) => deliver(worker, intent));
  rerender(<Stage snapshot={worker.state} accepted={sent.length} />);
  expect(notes).toHaveValue('✉\t');
  expect(notes).toHaveFocus();
  fireEvent.keyDown(notes, { key: 'a', code: 'KeyA' });
  fireEvent.keyDown(notes, { key: 'Escape', code: 'Escape' });
  expect(notes).not.toHaveFocus();
  expect(sent.slice(-2)).toMatchObject([
    { kind: 'stage-key', phase: 'cancel' },
    { kind: 'stage-field', action: 'blur', start: 2, end: 2 },
  ]);
});
