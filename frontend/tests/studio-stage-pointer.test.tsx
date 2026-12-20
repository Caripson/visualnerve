import { fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StudioRunState, StudioStagePointerIntent } from '../src/simulation/protocol';
import type { StudioFieldSnapshot } from '../src/studio/field-runtime';
import { studioStageActivityEvents } from '../src/studio/stage-activity';
import { studioStagePointers, useStagePointers } from '../src/studio/stage-pointer';
import { stagePointerHit, stagePointerTextHit } from '../src/studio/stage-pointer-hit';

type Phase = StudioStagePointerIntent['phase'];
const pointer = {
  isPrimary: true,
  pointerId: 7,
  pointerType: 'mouse',
  button: 0,
  clientX: 48,
  clientY: 28,
};
const send = vi.fn<(intent: StudioStagePointerIntent) => void>();
const activity = vi.fn();
const activate = vi.fn();
const fieldText = 'A\nB😀 ';
const fields: StudioFieldSnapshot = {
  focus: 'field',
  revision: 3,
  values: [{ spriteId: 'field', text: fieldText, start: 2, end: 3 }],
};
const phases = () => send.mock.calls.map(([intent]) => intent.phase);
let underPointer: Element | null;
let capture: number | undefined;
const originalHit = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: () => underPointer,
  });
});

afterEach(() => {
  vi.useRealTimers();
  if (originalHit) Object.defineProperty(document, 'elementFromPoint', originalHit);
  else Reflect.deleteProperty(document, 'elementFromPoint');
  underPointer = null;
  capture = undefined;
});

function enableCapture(element: Element) {
  element.setPointerCapture = vi.fn((id) => {
    capture = id;
  });
  element.hasPointerCapture = (id) => capture === id;
  element.releasePointerCapture = vi.fn(() => {
    capture = undefined;
  });
}

function Stage({
  listen,
  observe = false,
  paused = false,
  preview = false,
  session = 'run/0',
  offset = 8,
}: {
  listen?: Phase[];
  observe?: boolean;
  paused?: boolean;
  preview?: boolean;
  session?: string | number;
  offset?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const state = {
    status: paused ? 'paused' : 'running',
    preview: preview ? {} : undefined,
    behaviors: {
      pointerTargets: [''],
      pointerPhases: listen,
      observePointer: observe,
      fields,
      inactivity: { activity: 'both' },
    },
  } as StudioRunState;
  const route = studioStagePointers(state, send, session);
  useStagePointers(ref, route, ({ x, y }) => ({ x: (x - offset) / 2, y: (y - 10) / 2 }));
  return (
    <section {...studioStageActivityEvents(state, activity)}>
      <div data-studio-stage-surface>
        <div
          ref={ref}
          aria-label="Viewport"
          data-stage-pointer-background={route ? true : undefined}
        >
          <div data-sprite-id="one" data-stage-pointer-sprite={route ? true : undefined}>
            <button data-stage-activation onClick={activate}>
              One
            </button>
          </div>
          <div data-sprite-id="two" data-stage-pointer-sprite={route ? true : undefined}>
            Two
          </div>
          <div className="react-flow__controls">
            <button>Zoom</button>
          </div>
          <div data-stage-frame>Background</div>
        </div>
      </div>
    </section>
  );
}

function mount(listen?: Phase[], observe = false) {
  const result = render(<Stage listen={listen} observe={observe} />);
  const canvas = screen.getByLabelText('Viewport');
  const one = screen.getByText('One');
  const two = screen.getByText('Two');
  const background = screen.getByText('Background');
  enableCapture(canvas);
  enableCapture(one);
  return { ...result, canvas, one, two, background };
}

function addField(canvas: HTMLElement, field: HTMLTextAreaElement | HTMLDivElement) {
  const sprite = document.createElement('div');
  sprite.dataset.spriteId = 'field';
  sprite.dataset.stageFieldPointer = sprite.dataset.stagePointerText = 'true';
  field.dataset.stageTextField = 'field';
  if (field instanceof HTMLTextAreaElement) {
    field.defaultValue = 'original';
    field.value = fieldText;
  } else {
    field.contentEditable = 'true';
    field.innerHTML = '<span>A\nB</span><span>😀 </span>';
  }
  enableCapture(field);
  sprite.append(field);
  canvas.append(sprite);
  underPointer = field.lastElementChild ?? field;
  return sprite;
}

function fieldRects(inspect?: (element: HTMLElement) => void) {
  const createRange = document.createRange.bind(document);
  return vi.spyOn(document, 'createRange').mockImplementation(() => {
    const range = createRange();
    range.getClientRects = () => {
      const { startContainer, startOffset, endOffset } = range;
      inspect?.(startContainer.parentElement!);
      const origin = startContainer.textContent === '😀 ' ? 30 : 0;
      return [
        new DOMRect(origin + startOffset * 10, 20, (endOffset - startOffset) * 10, 20),
      ] as unknown as DOMRectList;
    };
    return range;
  });
}

it('measures the current textarea value at its scroll offset without exposing text or changing selection', () => {
  const { canvas } = mount(['down', 'up', 'doubleClick']);
  const field = document.createElement('textarea');
  const sprite = addField(canvas, field);
  field.style.cssText =
    'width: 115.25px; box-sizing: border-box; font-size: 15px; padding: 3px; white-space: pre-wrap; text-align: center';
  Object.defineProperties(field, {
    offsetWidth: { value: 115 },
    clientWidth: { value: 97 },
    clientTop: { value: 2 },
  });
  field.scrollTop = 13;
  field.focus();
  field.setSelectionRange(2, 3);
  const rects = fieldRects((mirror) => {
    expect(mirror.textContent).toBe(fieldText);
    expect(mirror).toHaveAttribute('aria-hidden', 'true');
    expect(mirror.style).toMatchObject({
      visibility: 'hidden',
      pointerEvents: 'none',
      width: '97.25px',
      top: '-11px',
      padding: '3px',
      whiteSpace: 'pre-wrap',
      fontSize: '15px',
      textAlign: 'center',
    });
  });
  try {
    expect(fireEvent.pointerDown(field, pointer)).toBe(true);
    expect(fireEvent.pointerUp(field, pointer)).toBe(true);
    expect(fireEvent.dblClick(field, pointer)).toBe(true);
    expect(phases()).toEqual(['down', 'up', 'doubleClick']);
    for (const [intent] of send.mock.calls) {
      // The pointer is over the trailing code unit of the emoji.
      expect(intent).toMatchObject({
        spriteId: 'field',
        charIndex: 4,
        wordIndex: 2,
        lineIndex: 2,
        observedRevision: 3,
      });
      expect(JSON.stringify(intent)).not.toContain('😀');
    }
    expect(rects).toHaveBeenCalled();
    expect(sprite.childNodes).toHaveLength(1);
    expect(field).toHaveFocus();
    expect([field.selectionStart, field.selectionEnd, field.scrollTop]).toEqual([2, 3, 13]);
    fireEvent.dblClick(field, { ...pointer, clientX: 55 });
    expect(send.mock.lastCall?.[0]).not.toHaveProperty('charIndex');
    expect(send.mock.lastCall?.[0]).not.toHaveProperty('observedRevision');
  } finally {
    rects.mockRestore();
  }
});

it('reads rich ranges in place across runs, ignoring unconfirmed DOM and composition', () => {
  const { canvas } = mount(['down', 'up', 'doubleClick']);
  const field = document.createElement('div');
  addField(canvas, field);
  const span = field.lastElementChild!;
  const selection = document.getSelection()!;
  selection.selectAllChildren(span);
  const rects = fieldRects();
  try {
    fireEvent.pointerDown(span, pointer);
    expect(send.mock.lastCall?.[0]).toMatchObject({
      phase: 'down',
      spriteId: 'field',
      charIndex: 4,
      wordIndex: 2,
      lineIndex: 2,
      observedRevision: 3,
    });
    expect(selection.toString()).toBe('😀 ');
    rects.mockClear();
    field.dataset.stageComposing = 'true';
    fireEvent.pointerUp(span, pointer);
    delete field.dataset.stageComposing;
    span.textContent = 'pending';
    fireEvent.dblClick(span, pointer);
    expect(rects).not.toHaveBeenCalled();
    expect(phases()).toEqual(['down', 'up', 'doubleClick']);
    for (const [intent] of send.mock.calls.slice(1)) {
      expect(intent).not.toHaveProperty('charIndex');
      expect(intent).not.toHaveProperty('observedRevision');
    }
  } finally {
    selection.removeAllRanges();
    rects.mockRestore();
  }
});

it.each(['textarea', 'div'] as const)(
  'observes native %s drags across controls and outside the Stage without capture',
  (tag) => {
    const { canvas, two, unmount } = mount(['down', 'drag', 'upOutside', 'cancel'], true);
    const field = document.createElement(tag);
    addField(canvas, field);
    const target = underPointer!;
    expect(fireEvent.contextMenu(target, pointer)).toBe(true);
    expect(fireEvent.pointerDown(target, pointer)).toBe(true);
    expect(field.setPointerCapture).not.toHaveBeenCalled();
    expect(canvas.setPointerCapture).not.toHaveBeenCalled();
    underPointer = two;
    fireEvent.pointerMove(two, pointer);
    underPointer = document.body;
    fireEvent.pointerMove(document.body, pointer);
    expect(fireEvent.pointerUp(document.body, pointer)).toBe(true);
    expect(send.mock.calls.map(([i]) => [i.phase, i.spriteId, i.hitSpriteId])).toEqual([
      ['down', 'field', 'field'],
      ['drag', 'field', 'two'],
      ['drag', 'field', ''],
      ['upOutside', 'field', ''],
    ]);
    expect(fireEvent.click(target, { detail: 1 })).toBe(true);
    const touch = { ...pointer, pointerType: 'touch' };
    underPointer = target;
    fireEvent.pointerDown(target, touch);
    fireEvent.pointerCancel(document.body, touch);
    fireEvent.pointerUp(document.body, touch);
    fireEvent.pointerDown(target, touch);
    unmount();
    fireEvent.pointerUp(document.body, touch);
    expect(phases().slice(4)).toEqual(['down', 'cancel', 'down']);
  },
);

it('retains the pressed owner over other sprites and outside Stage, then releases without activating it', () => {
  const { one, two } = mount();
  underPointer = one;
  fireEvent.pointerDown(one, { ...pointer, shiftKey: true, ctrlKey: true });
  expect(one.setPointerCapture).toHaveBeenCalledWith(7);
  expect(send.mock.lastCall?.[0]).not.toHaveProperty('hitSpriteId');
  expect(send.mock.lastCall?.[0]).not.toHaveProperty('inside');
  expect(send.mock.lastCall?.[0]).toMatchObject({
    kind: 'stage-pointer',
    phase: 'down',
    spriteId: 'one',
    x: 20,
    y: 9,
    button: 'primary',
    pointerType: 'mouse',
    shift: true,
    ctrl: true,
    meta: false,
    alt: false,
  });
  underPointer = two;
  fireEvent.pointerMove(one, { ...pointer, clientX: 104 });
  expect(send.mock.lastCall?.[0]).toMatchObject({ phase: 'drag', spriteId: 'one', x: 48 });
  underPointer = document.body;
  fireEvent.pointerMove(one, { ...pointer, clientX: -50 });
  fireEvent.pointerUp(one, { ...pointer, clientX: -50 });
  expect(phases()).toEqual([
    'enter',
    'down',
    'leave',
    'enter',
    'drag',
    'leave',
    'drag',
    'upOutside',
  ]);
  expect(send.mock.lastCall?.[0]).toMatchObject({ spriteId: 'one', x: -29, y: 9 });
  expect(one.releasePointerCapture).toHaveBeenCalledWith(7);
  fireEvent.click(one, { detail: 1 });
  expect(activate).not.toHaveBeenCalled();
  expect(activity).not.toHaveBeenCalled();
  fireEvent.click(one, { detail: 0 });
  expect(activate).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(3000);
  expect(phases().at(-1)).toBe('upOutside');
});

it('records the actual hit separately from the captured sprite through drag, release and exit', () => {
  const { one, two, canvas, background } = mount(undefined, true);
  underPointer = one;
  fireEvent.pointerDown(one, pointer);
  underPointer = two;
  fireEvent.pointerMove(one, { ...pointer, clientX: 104 });
  fireEvent.pointerUp(one, { ...pointer, clientX: 108 });
  underPointer = background;
  fireEvent.pointerOver(background, pointer);
  underPointer = document.body;
  fireEvent.pointerLeave(canvas, { ...pointer, clientY: -10 });
  expect(
    send.mock.calls.map(([v]) => [v.phase, v.spriteId, v.hitSpriteId, v.inside, v.x, v.y]),
  ).toEqual([
    ['enter', 'one', 'one', true, 20, 9],
    ['down', 'one', 'one', true, 20, 9],
    ['leave', 'one', 'two', true, 48, 9],
    ['enter', 'two', 'two', true, 48, 9],
    ['drag', 'one', 'two', true, 48, 9],
    ['upOutside', 'one', 'two', true, 50, 9],
    ['leave', 'two', '', true, 20, 9],
    ['enter', '', '', true, 20, 9],
    ['leave', '', '', false, 20, -10],
  ]);
});

it('samples the presentation margins only for readers, with no press, controls or workspace movement', () => {
  const { canvas, rerender } = mount(['move', 'down']);
  canvas.dataset.stageFrameMode = 'presentation';
  underPointer = canvas;
  fireEvent.pointerMove(canvas, pointer);
  expect(send).not.toHaveBeenCalled();
  rerender(<Stage listen={['move', 'down']} observe />);
  fireEvent.pointerDown(canvas, pointer);
  for (let i = 0; i < 500; ++i) fireEvent.pointerMove(canvas, { ...pointer, clientX: -i });
  vi.advanceTimersByTime(125);
  expect(phases()).toEqual(['move']);
  expect(send.mock.lastCall?.[0]).toMatchObject({
    spriteId: '',
    hitSpriteId: '',
    inside: false,
    x: -253,
  });
  underPointer = screen.getByText('Zoom');
  fireEvent.pointerMove(underPointer, pointer);
  vi.advanceTimersByTime(125);
  underPointer = document.body;
  fireEvent.pointerMove(underPointer, pointer);
  vi.advanceTimersByTime(125);
  expect(send).toHaveBeenCalledOnce();
});

it('reports release of a removed script sprite without redirecting it to the new occupant', () => {
  const { one, two, canvas } = mount(['down', 'drag', 'upOutside'], true);
  two.dataset.runtimeChannel = '7';
  underPointer = two;
  fireEvent.pointerDown(two, pointer);
  two.remove();
  underPointer = one;
  fireEvent.pointerMove(canvas, { ...pointer, clientX: 66 });
  underPointer = document.body;
  fireEvent.pointerUp(canvas, { ...pointer, clientX: -64 });
  expect(send.mock.calls.map(([v]) => [v.phase, v.spriteId, v.hitSpriteId, v.inside])).toEqual([
    ['down', 'two', 'two', true],
    ['drag', 'two', 'one', true],
    ['upOutside', 'two', '', false],
  ]);
});

it('clears the observed hit when an active capture is cancelled or interrupted by Pause', () => {
  const listen: Phase[] = ['down', 'drag', 'cancel'];
  const { one, two, canvas, rerender } = mount(listen, true);
  underPointer = one;
  fireEvent.pointerDown(one, pointer);
  fireEvent.pointerCancel(one, pointer);
  expect(send.mock.lastCall?.[0]).toMatchObject({
    phase: 'cancel',
    spriteId: 'one',
    hitSpriteId: '',
    inside: false,
  });
  underPointer = two;
  fireEvent.pointerDown(two, pointer);
  rerender(<Stage listen={listen} paused observe />);
  fireEvent.pointerUp(canvas, pointer);
  rerender(<Stage listen={listen} observe />);
  expect(phases()).toEqual(['down', 'cancel', 'down', 'cancel']);
  expect(send.mock.lastCall?.[0]).toMatchObject({
    phase: 'cancel',
    spriteId: 'two',
    hitSpriteId: '',
    inside: false,
  });
});

it('limits fast moves and drags, flushes the latest sample before release and keeps the ordinary click', () => {
  const { one } = mount(['move', 'drag', 'up', 'doubleClick']);
  underPointer = one;
  for (let i = 0; i < 500; ++i) fireEvent.pointerMove(one, { ...pointer, clientX: i });
  expect(phases()).toEqual(['move']);
  vi.advanceTimersByTime(125);
  expect(phases()).toEqual(['move', 'move']);
  expect(send.mock.lastCall?.[0].x).toBe(246);
  fireEvent.pointerDown(one, pointer);
  for (let i = 0; i < 70; ++i) fireEvent.pointerMove(one, { ...pointer, clientX: i });
  expect(phases()).toEqual(['move', 'move', 'drag']);
  fireEvent.pointerUp(one, pointer);
  expect(send.mock.calls.at(-2)?.[0]).toMatchObject({ phase: 'drag', x: 31 });
  fireEvent.click(one, { detail: 1 });
  fireEvent.dblClick(one, pointer);
  expect(phases()).toEqual(['move', 'move', 'drag', 'drag', 'up', 'doubleClick']);
  expect(activate).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(3000);
  expect(send).toHaveBeenCalledTimes(6);
});

it('drops an older motion sample instead of re-entering the previous sprite after crossing', () => {
  const { one, two } = mount(['move', 'enter', 'leave', 'down']);
  underPointer = one;
  fireEvent.pointerMove(one, pointer);
  fireEvent.pointerMove(one, pointer);
  underPointer = two;
  fireEvent.pointerOver(two, pointer);
  fireEvent.pointerDown(two, pointer);
  vi.advanceTimersByTime(200);
  expect(send.mock.calls.map(([event]) => [event.spriteId, event.phase])).toEqual([
    ['one', 'enter'],
    ['one', 'move'],
    ['one', 'leave'],
    ['two', 'enter'],
    ['two', 'down'],
  ]);
});

it.each(['lostpointercapture', 'pointercancel', 'blur'])(
  'cleans up pen capture exactly once on %s',
  (end) => {
    const { canvas, two } = mount(['down', 'cancel', 'within']);
    underPointer = two;
    const pen = { ...pointer, pointerType: 'pen', button: 2, metaKey: true, altKey: true };
    fireEvent.pointerDown(two, pen);
    expect(fireEvent.contextMenu(two, pen)).toBe(false);
    expect(send.mock.lastCall?.[0]).toMatchObject({
      button: 'secondary',
      pointerType: 'pen',
      alt: true,
      meta: true,
    });
    vi.advanceTimersByTime(1000);
    if (end === 'blur') fireEvent(window, new Event('blur'));
    else fireEvent(canvas, new PointerEvent(end, pen));
    fireEvent.pointerUp(canvas, pen);
    fireEvent(window, new Event('blur'));
    vi.advanceTimersByTime(3000);
    expect(phases()).toEqual(['down', 'within', 'cancel']);
    expect(capture).toBeUndefined();
  },
);

it('journals only one down for background touch or a passive sprite, and keeps inactivity without a down handler', () => {
  const { canvas, background, two, rerender } = mount(['down', 'leave']);
  underPointer = background;
  const touch = { ...pointer, pointerType: 'touch' };
  fireEvent.pointerDown(background, { ...touch, isPrimary: false });
  activity.mockClear();
  fireEvent.pointerDown(background, touch);
  fireEvent.pointerUp(canvas, touch);
  expect(send.mock.calls[0][0]).toMatchObject({ spriteId: '', pointerType: 'touch' });
  underPointer = two;
  fireEvent.pointerDown(two, pointer);
  fireEvent.pointerUp(canvas, pointer);
  expect(phases()).toEqual(['down', 'leave', 'down']);
  expect(activity).not.toHaveBeenCalled();
  rerender(<Stage listen={['up']} />);
  fireEvent.pointerDown(two, pointer);
  fireEvent.pointerUp(canvas, pointer);
  expect(activity).toHaveBeenCalledExactlyOnceWith({ kind: 'stage-activity', input: 'pointer' });
  expect(phases().at(-1)).toBe('up');
});

it('disposes pending movement and capture on pause, leaving controls and clipped content alone', () => {
  const { canvas, one, background, rerender } = mount();
  const zoom = screen.getByText('Zoom');
  underPointer = zoom;
  fireEvent.pointerDown(zoom, pointer);
  expect(fireEvent.contextMenu(zoom, pointer)).toBe(true);
  expect(activity).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  canvas.dataset.stageFrameMode = 'presentation';
  expect(stagePointerHit(canvas)).toBeUndefined();
  expect(stagePointerHit(background)).toBe(canvas);
  underPointer = one;
  fireEvent.pointerDown(one, pointer);
  fireEvent.pointerMove(one, pointer);
  fireEvent.pointerMove(one, pointer);
  rerender(<Stage paused />);
  expect(capture).toBeUndefined();
  fireEvent.pointerUp(one, pointer);
  vi.advanceTimersByTime(5000);
  expect(phases()).toEqual(['enter', 'down', 'drag']);
});

it.each(['pause', 'preview'])(
  'resumes a drag interrupted by %s with one cancel at the original Stage position',
  (reason) => {
    const listen: Phase[] = ['down', 'drag', 'cancel', 'up'];
    const { one, two, rerender } = mount(listen);
    underPointer = one;
    fireEvent.pointerDown(one, { ...pointer, button: 2, shiftKey: true, pointerType: 'pen' });
    fireEvent.pointerMove(one, { ...pointer, clientX: 120, pointerType: 'pen' });
    rerender(<Stage listen={listen} paused={reason === 'pause'} preview={reason === 'preview'} />);
    expect(capture).toBeUndefined();
    fireEvent.pointerUp(one, { ...pointer, pointerType: 'pen' });
    rerender(<Stage listen={listen} paused preview />);
    expect(phases()).toEqual(['down', 'drag']);
    rerender(<Stage listen={listen} offset={40} />);
    expect(send.mock.lastCall?.[0]).toEqual({ ...send.mock.calls[0][0], phase: 'cancel' });
    rerender(<Stage listen={listen} paused />);
    rerender(<Stage listen={listen} offset={40} />);
    underPointer = two;
    fireEvent.pointerDown(two, pointer);
    fireEvent.pointerUp(two, pointer);
    expect(phases()).toEqual(['down', 'drag', 'cancel', 'down', 'up']);
    expect(send.mock.lastCall?.[0]).toMatchObject({ spriteId: 'two', x: 4 });
  },
);

it.each(['run/1', 'another/0', 2])(
  'discards an interrupted drag on a new run or reset revision %s',
  (session) => {
    const { one, rerender } = mount(['down', 'cancel']);
    underPointer = one;
    fireEvent.pointerDown(one, pointer);
    rerender(<Stage paused />);
    rerender(<Stage session={session} />);
    expect(phases()).toEqual(['down']);
    expect(capture).toBeUndefined();
  },
);

it('drops pending cancellation when a new package mounts with the same revision', () => {
  const { one, rerender } = mount(['down', 'cancel']);
  underPointer = one;
  fireEvent.pointerDown(one, pointer);
  rerender(<Stage paused />);
  rerender(<Stage key="other-package" />);
  expect(phases()).toEqual(['down']);
});

it('keeps character and word indices across adjacent rich text spans and hard line breaks', () => {
  const sprite = document.createElement('div');
  sprite.dataset.stagePointerText = 'true';
  sprite.innerHTML =
    '<div class="studio-stage-text-content">😀\nSt<span>yl</span>ed <span>text</span></div>';
  const createRange = vi.spyOn(document, 'createRange').mockImplementation(() => {
    let node: Text;
    let start = 0,
      end = 0;
    return {
      setStart(target: Text, index: number) {
        node = target;
        start = index;
      },
      setEnd(_: Text, index: number) {
        end = index;
      },
      getClientRects() {
        const x = ({ '😀\nSt': 0, yl: 20, 'ed ': 40, text: 70 } as Record<string, number>)[
          node.data
        ];
        const origin = node.data.endsWith('St') ? 3 : 0;
        if (end <= origin) return [];
        return [
          new DOMRect(
            x + Math.max(0, start - origin) * 10,
            20,
            (end - Math.max(origin, start)) * 10,
            20,
          ),
        ];
      },
    } as unknown as Range;
  });
  try {
    expect(stagePointerTextHit(sprite, 24, 28)).toEqual({
      charIndex: 6,
      wordIndex: 2,
      lineIndex: 2,
    });
    expect(stagePointerTextHit(sprite, 41, 28)).toEqual({
      charIndex: 8,
      wordIndex: 2,
      lineIndex: 2,
    });
    expect(stagePointerTextHit(sprite, 62, 28)).toBeUndefined();
    expect(stagePointerTextHit(sprite, 94, 28)).toEqual({
      charIndex: 13,
      wordIndex: 3,
      lineIndex: 2,
    });
  } finally {
    createRange.mockRestore();
  }
});

it('uses one-based UTF-16, word and explicit line positions independently of text wrapping', () => {
  const sprite = document.createElement('div');
  sprite.dataset.stagePointerText = 'true';
  sprite.innerHTML =
    '<span class="studio-stage-shape"><span class="studio-stage-text-content">😀 A B</span></span>';
  const createRange = vi.spyOn(document, 'createRange').mockImplementation(() => {
    let start = 0;
    let end = 0;
    return {
      setStart(_: Text, index: number) {
        start = index;
      },
      setEnd(_: Text, index: number) {
        end = index;
      },
      getClientRects() {
        const rects = [];
        if (start < 5) rects.push(new DOMRect(10 * start, 0, (Math.min(5, end) - start) * 10, 20));
        if (end > 5) rects.push(new DOMRect(0, 20, 10, 20));
        return rects;
      },
    } as unknown as Range;
  });
  try {
    expect(stagePointerTextHit(sprite, 35, 10)).toEqual({
      charIndex: 4,
      wordIndex: 2,
      lineIndex: 1,
    });
    expect(stagePointerTextHit(sprite, 4, 30)).toEqual({
      charIndex: 6,
      wordIndex: 3,
      lineIndex: 1,
    });
    const text = sprite.querySelector('.studio-stage-text-content')!;
    for (const prefix of ['😀 A\n', '😀 A\r', '😀 \r\n']) {
      text.textContent = prefix + 'B';
      expect(stagePointerTextHit(sprite, 4, 30)?.lineIndex).toBe(2);
    }
    text.textContent = '😀\n\n B';
    expect(stagePointerTextHit(sprite, 4, 30)).toEqual({
      charIndex: 6,
      wordIndex: 2,
      lineIndex: 3,
    });
    text.textContent = '😀 A B';
    expect(stagePointerTextHit(sprite, 24, 10)).toBeUndefined();
    expect(stagePointerTextHit(sprite, 60, 10)).toBeUndefined();
    delete sprite.dataset.stagePointerText;
    expect(stagePointerTextHit(sprite, 35, 10)).toBeUndefined();
  } finally {
    createRange.mockRestore();
  }
});
