import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import type {
  StudioRunState,
  StudioStageActivityIntent,
  StudioStageKeyIntent,
} from '../src/simulation/protocol';
import { emptyStudioProject } from '../src/studio/document';
import { useStageKeyboard } from '../src/studio/stage-keyboard';
import { StudioStageSprites } from '../src/studio/StudioStageSprites';

vi.mock('@xyflow/react', () => ({
  ViewportPortal: ({ children }: { children: ReactNode }) => children,
  useStore: () => 1,
  useReactFlow: () => ({ screenToFlowPosition: vi.fn() }),
}));

const graph = blankGraph('Keyboard focus');
const project = emptyStudioProject();
project.cast = [
  { id: 'rail', name: 'Rail', content: { kind: 'shape', shape: 'rectangle' } },
  { id: 'button', name: 'Next', content: { kind: 'button', text: 'Next' } },
];
project.sprites = ['rail', 'handle', 'button', 'silent', 'invisible', 'outside'].map(
  (id, index) => ({
    id,
    name: id,
    castId: id === 'button' ? 'button' : 'rail',
    opacity: id === 'invisible' ? 0 : 1,
    transform: { xPx: 20 * index, yPx: 0, widthPx: 18, heightPx: 18, rotationRad: 0 },
  }),
);
const send = vi.fn<(intent: StudioStageKeyIntent | StudioStageActivityIntent) => void>();
const activate = vi.fn();
const arrow = { key: 'ArrowRight', code: 'ArrowRight' };
const mouse = { button: 0, isPrimary: true, pointerType: 'mouse' };
const cancelled = {
  kind: 'stage-key',
  phase: 'cancel',
  spriteId: '',
  key: '',
  code: '',
  shift: false,
  alt: false,
  ctrl: false,
  meta: false,
  repeat: false,
};
beforeEach(() => vi.clearAllMocks());

function Stage({
  status = 'running',
  preview = false,
  fault = false,
  session = 'run/0',
  visible = true,
  keys = ['', 'rail', 'handle', 'button', 'invisible', 'outside'],
  count = 0,
  idle = true,
  pointers = false,
}: {
  status?: StudioRunState['status'];
  preview?: boolean;
  fault?: boolean;
  session?: string;
  visible?: boolean;
  keys?: string[];
  count?: number;
  idle?: boolean;
  pointers?: boolean;
}) {
  const state = {
    status,
    preview: preview ? {} : undefined,
    behaviorFault: fault ? {} : undefined,
    inputs: Array(count),
    behaviors: { keyTargets: keys, inactivity: idle ? { activity: 'both' } : undefined },
  } as StudioRunState;
  const route = useStageKeyboard(state, send, session);
  return (
    <>
      <button>Outside</button>
      <section aria-label="Stage" tabIndex={route.focusStage ? 0 : -1} {...route.events}>
        <button>Pause</button>
        <div data-studio-stage-surface>
          <div>Background</div>
          <input aria-label="Notes" />
          <div role="textbox" contentEditable="plaintext-only" aria-label="Comment" />
          <div className="react-flow__controls">
            <button>Zoom</button>
          </div>
          <StudioStageSprites
            graph={graph}
            project={project}
            interactive={false}
            selection=""
            choose={vi.fn()}
            transitionOpacity={visible ? 1 : 0}
            onActivateSprite={activate}
            spriteActivationIds={new Set(['handle', 'button', 'silent'])}
            pointerTargets={pointers ? new Set(['']) : undefined}
            keyTargets={route.targets}
            audienceFrame={{ widthPx: 95, heightPx: 20 }}
          />
        </div>
      </section>
    </>
  );
}

it('gives visible key targets a single tab stop and reuses both kinds of activation button', () => {
  const { container } = render(<Stage />);
  const rail = screen.getByRole('group', { name: 'Keyboard input for rail' });
  expect(rail).toHaveAttribute('tabindex', '0');
  for (const [id, name] of [
    ['handle', 'Activate handle'],
    ['button', 'Next'],
  ]) {
    const action = screen.getByRole('button', { name });
    expect(action).toHaveAttribute('data-stage-key-target', id);
    expect(action.closest('[data-sprite-id]')).not.toHaveAttribute('tabindex');
    fireEvent.pointerDown(action, mouse);
    expect(action).toHaveFocus();
    expect(fireEvent.keyDown(action, arrow)).toBe(false);
    fireEvent.keyUp(action, arrow);
    const enter = { key: 'Enter', code: 'Enter' };
    expect(fireEvent.keyDown(action, enter)).toBe(true);
    fireEvent.click(action, { detail: 0 });
    fireEvent.keyUp(action, enter);
    expect(activate).toHaveBeenLastCalledWith(id, 'keyboard');
    expect(send.mock.calls.map(([intent]) => intent)).toMatchObject([
      { kind: 'stage-key', phase: 'down', spriteId: id, ...arrow },
      { kind: 'stage-key', phase: 'up', spriteId: id, ...arrow },
      { kind: 'stage-key', phase: 'down', spriteId: id, ...enter },
      { kind: 'stage-key', phase: 'up', spriteId: id, ...enter },
    ]);
    send.mockClear();
  }
  expect(container.querySelectorAll('[data-stage-key-target]')).toHaveLength(4);
});

it('keeps Stage focus when pressing passive artwork without overriding a sprite or button target', () => {
  const { container, rerender } = render(<Stage keys={['']} pointers idle={false} />);
  const stage = screen.getByLabelText('Stage');
  const rail = container.querySelector('[data-sprite-id="rail"] span')!;
  const button = screen.getByRole('button', { name: 'Next' });
  button.focus();
  expect(fireEvent.pointerDown(rail, { ...mouse, button: 2 })).toBe(true);
  expect(button).toHaveFocus();
  expect(fireEvent.pointerDown(rail, mouse)).toBe(false);
  expect(stage).toHaveFocus();
  expect(fireEvent.pointerDown(button, mouse)).toBe(true);
  expect(button).toHaveFocus();
  rerender(<Stage keys={['', 'rail']} pointers idle={false} />);
  expect(fireEvent.pointerDown(rail, mouse)).toBe(true);
  expect(screen.getByLabelText('Keyboard input for rail')).toHaveFocus();
});

it('routes focused keys, repeats and releases by physical code without duplicate inactivity events', () => {
  render(<Stage />);
  const target = screen.getByLabelText('Keyboard input for rail');
  fireEvent.keyDown(target, arrow);
  expect(send).not.toHaveBeenCalled();
  fireEvent.pointerDown(target.querySelector('span')!, mouse);
  expect(target).toHaveFocus();
  expect(send).toHaveBeenCalledExactlyOnceWith({ kind: 'stage-activity', input: 'pointer' });
  send.mockClear();
  const held = { key: 'Å', code: 'BracketLeft', shiftKey: true };
  fireEvent.keyDown(target, { ...held, repeat: true });
  fireEvent.keyDown(target, held);
  fireEvent.keyDown(target, held);
  fireEvent.keyDown(target, { ...held, repeat: true });
  fireEvent.keyUp(target, { key: 'å', code: held.code });
  fireEvent.keyUp(target, { key: 'å', code: held.code });
  expect(send.mock.calls.map(([intent]) => intent)).toMatchObject([
    {
      kind: 'stage-key',
      phase: 'down',
      spriteId: 'rail',
      key: 'Å',
      code: held.code,
      shift: true,
      repeat: false,
    },
    { kind: 'stage-key', phase: 'down', spriteId: 'rail', key: 'Å', repeat: true },
    { kind: 'stage-key', phase: 'up', spriteId: 'rail', key: 'å', shift: false, repeat: false },
  ]);
});

it('focuses the Stage background and keeps form input, shortcuts and native activation private', () => {
  const { rerender } = render(<Stage />);
  const stage = screen.getByLabelText('Stage');
  fireEvent.pointerDown(screen.getByText('Background'), mouse);
  expect(stage).toHaveFocus();
  expect(stage).toHaveAttribute('tabindex', '0');
  send.mockClear();
  for (const input of [
    { key: 'Tab', code: 'Tab' },
    { key: 'Escape', code: 'Escape' },
    { key: 'é', code: 'KeyE', isComposing: true },
    { key: 'hidden text', code: 'KeyA' },
    { key: 'x', code: 'Unidentified' },
  ])
    expect(fireEvent.keyDown(stage, input)).toBe(true);
  const consumed = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    key: 'v',
    code: 'KeyV',
    metaKey: true,
  });
  consumed.preventDefault();
  fireEvent(stage, consumed);
  for (const element of [
    screen.getByText('Outside'),
    screen.getByText('Pause'),
    screen.getByText('Zoom'),
    screen.getByLabelText('Notes'),
    screen.getByLabelText('Comment'),
  ]) {
    element.focus();
    fireEvent.pointerDown(element, mouse);
    fireEvent.keyDown(element, { key: 'v', code: 'KeyV' });
  }
  expect(send).not.toHaveBeenCalled();
  const silent = screen.getByRole('button', { name: 'Activate silent' });
  silent.focus();
  expect(fireEvent.keyDown(silent, { key: ' ', code: 'Space' })).toBe(true);
  fireEvent.keyUp(silent, { key: ' ', code: 'Space' });
  expect(send).not.toHaveBeenCalled();
  fireEvent.keyDown(silent, arrow);
  fireEvent.keyUp(silent, arrow);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'up', spriteId: '' }));
  stage.focus();
  fireEvent.keyDown(stage, arrow);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'down', spriteId: '' }));
  fireEvent.keyUp(stage, arrow);
  rerender(<Stage keys={['rail']} idle={false} />);
  expect(stage).not.toHaveAttribute('data-stage-key-target');
  expect(stage).toHaveAttribute('tabindex', '-1');
});

it.each(['ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight'])(
  'observes %s and arrow chords while keeping native shortcuts available',
  (code) => {
    render(<Stage />);
    const stage = screen.getByLabelText('Stage');
    stage.focus();
    const meta = code.startsWith('Meta');
    const key = meta ? 'Meta' : 'Control';
    const flags = { ctrlKey: !meta, metaKey: meta };
    expect(fireEvent.keyDown(stage, { key, code, ...flags })).toBe(true);
    expect(fireEvent.keyDown(stage, { ...arrow, ...flags })).toBe(true);
    expect(fireEvent.keyUp(stage, { ...arrow, ...flags })).toBe(true);
    expect(fireEvent.keyUp(stage, { key, code })).toBe(true);
    expect(send.mock.calls.map(([intent]) => intent)).toMatchObject([
      { kind: 'stage-key', phase: 'down', key, code, ctrl: !meta, meta },
      { phase: 'down', ...arrow, ctrl: !meta, meta },
      { phase: 'up', ...arrow, ctrl: !meta, meta },
      { phase: 'up', key, code, ctrl: false, meta: false },
    ]);
  },
);

it('clears a swallowed Command chord release once even if the late keyup eventually arrives', () => {
  render(<Stage />);
  const stage = screen.getByLabelText('Stage');
  stage.focus();
  const command = { key: 'Meta', code: 'MetaLeft' };
  fireEvent.keyDown(stage, { ...command, metaKey: true });
  fireEvent.keyDown(stage, { ...arrow, metaKey: true });
  fireEvent.keyUp(stage, command);
  fireEvent.keyUp(stage, arrow);
  expect(send.mock.calls.map(([intent]) => intent)).toMatchObject([
    { phase: 'down', ...command },
    { phase: 'down', ...arrow },
    { phase: 'up', ...command },
    cancelled,
  ]);
});

it.each(['blur', 'window', 'hide', 'removed', 'unmount'] as const)(
  'cancels multiple held codes once on %s and ignores orphaned releases',
  (reason) => {
    const { rerender, unmount } = render(<Stage keys={['rail']} />);
    const target = screen.getByLabelText('Keyboard input for rail');
    target.focus();
    fireEvent.keyDown(target, arrow);
    fireEvent.keyDown(target, { key: 'a', code: 'KeyA' });
    if (reason === 'blur') screen.getByText('Outside').focus();
    if (reason === 'window') fireEvent(window, new Event('blur'));
    if (reason === 'hide') rerender(<Stage visible={false} />);
    if (reason === 'removed') rerender(<Stage keys={['handle']} />);
    if (reason === 'unmount') unmount();
    fireEvent(window, new Event('pagehide'));
    fireEvent.keyUp(target, arrow);
    expect(send).toHaveBeenCalledTimes(3);
    expect(send).toHaveBeenLastCalledWith(cancelled);
  },
);

it('drops local holds on pause without trying to send input to the paused worker', () => {
  const { rerender } = render(<Stage />);
  const target = screen.getByLabelText('Keyboard input for rail');
  target.focus();
  fireEvent.keyDown(target, arrow);
  rerender(<Stage status="paused" />);
  rerender(<Stage />);
  target.focus();
  fireEvent.keyUp(target, arrow);
  fireEvent.keyDown(target, arrow);
  expect(send.mock.calls.map(([intent]) => intent)).toMatchObject([
    { phase: 'down', ...arrow },
    { phase: 'down', ...arrow },
  ]);
});

it('does not forward paused, preview, faulted or reset-session keys and respects the input reserve', () => {
  const { rerender } = render(<Stage status="paused" />);
  const stage = screen.getByLabelText('Stage');
  for (const mode of [
    <Stage status="paused" />,
    <Stage preview />,
    <Stage fault />,
    <Stage status="completed" />,
  ]) {
    rerender(mode);
    expect(stage).not.toHaveAttribute('data-stage-key-target');
    stage.focus();
    fireEvent.keyDown(stage, arrow);
  }
  expect(send).not.toHaveBeenCalled();
  rerender(<Stage count={3840} />);
  stage.focus();
  fireEvent.keyDown(stage, arrow);
  fireEvent.keyDown(stage, { ...arrow, repeat: true });
  expect(send).toHaveBeenCalledTimes(1);
  rerender(<Stage session="run/1" count={4032} />);
  fireEvent.keyUp(stage, arrow);
  fireEvent.keyDown(stage, arrow);
  expect(send).toHaveBeenCalledTimes(1);
});
