import { afterEach, expect, it, vi } from 'vitest';
import type {
  StudioFieldLayout,
  StudioFieldScrollIntent,
  StudioRunState,
} from '../src/simulation/protocol';
import { StageFieldScroll } from '../src/studio/stage-field-scroll';
import { measureFieldLayout } from '../src/studio/stage-field-layout';

vi.mock('../src/studio/stage-field-layout', () => ({ measureFieldLayout: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  document.body.replaceChildren();
});

it('measures a late grid registration and reports only changed glyphs or field bounds', () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => frames.push(fn));
  const paint = () => frames.splice(0).forEach((fn) => fn(0));
  const field = document.createElement('span');
  field.textContent = 'A';
  document.body.append(field);
  const resize = () => {
    field.dispatchEvent(new Event('compositionend'));
    paint();
  };
  const rows = { lineTops: [0], height: 20, lastLineHeight: 20, maxTop: 0 };
  let box = [100, 22, 1, 1, 98, 20],
    glyphs = [0, 20, 1, 30, 19];
  vi.mocked(measureFieldLayout).mockImplementation((_, points) =>
    points ? { ...rows, box: [...box], glyphs: [...glyphs] } : rows,
  );
  const views = new StageFieldScroll();
  const inputs: StudioRunState['inputs'] = [];
  const send = (intent: StudioFieldScrollIntent) =>
    inputs.push({ tick: 1, sequence: inputs.length + 1, intent });
  const update = (observeTextPoints?: true) =>
    views.update(
      {
        revision: inputs.length,
        focus: 'score',
        observeTextPoints,
        scrollLayouts: [inputs.length],
        values: [
          {
            spriteId: 'title',
            text: 'A',
            start: 0,
            end: 0,
            scrollRevision: inputs.length,
            scrollTop: 0,
            scrollMeasured: !!inputs.length,
            editable: false,
          },
        ],
      },
      inputs,
      send,
    );
  update();
  const stop = views.register('title', field);
  paint();
  expect(inputs[0].intent).toMatchObject({ layout: rows });
  expect(measureFieldLayout).toHaveBeenLastCalledWith(field, false);
  update();
  update(true);
  paint();
  expect(measureFieldLayout).toHaveBeenLastCalledWith(field, true);
  expect(inputs[1].intent).toMatchObject({ layout: { box, glyphs } });
  update(true);
  resize();
  expect(inputs).toHaveLength(2);
  glyphs = [0, 21, 1, 31, 19];
  resize();
  expect(inputs[2].intent).toMatchObject({ layout: { box, glyphs } });
  update(true);
  box = [101, 22, 1, 1, 99, 20];
  resize();
  expect(inputs[3].intent).toMatchObject({ layout: { box, glyphs } });
  stop();
});

it('coalesces resize samples and retries the current layout when a script superseded the previous measurement', () => {
  let frame: (() => void) | undefined;
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => {
    frame = fn;
    return 12;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {
    frame = undefined;
  });
  const paint = () => {
    const render = frame;
    frame = undefined;
    render?.();
  };
  const field = document.createElement('textarea');
  field.value = 'One two three four five';
  document.body.append(field);
  const a = { lineTops: [0, 20, 40], height: 40, maxTop: 20 };
  const b = { lineTops: [0, 20, 40, 60], height: 40, maxTop: 40 };
  const c = { lineTops: [0, 20, 40, 60, 80], height: 40, maxTop: 60 };
  let layout: StudioFieldLayout = a;
  Object.defineProperties(field, {
    clientHeight: { value: 40 },
    scrollHeight: { get: () => layout.maxTop + 40 },
  });
  vi.mocked(measureFieldLayout).mockImplementation(() => layout);
  const views = new StageFieldScroll();
  const dispose = views.register('notes', field);
  const inputs: StudioRunState['inputs'] = [];
  const send = vi.fn((intent: StudioFieldScrollIntent) => {
    inputs.push({ tick: 1, sequence: inputs.length + 1, intent });
  });
  const update = (revision: number, sequence: number, scrollTop = 0) =>
    views.update(
      {
        revision,
        focus: 'score',
        scrollLayouts: [sequence],
        values: [
          {
            spriteId: 'notes',
            text: field.value,
            start: 0,
            end: 0,
            scrollRevision: revision,
            scrollMeasured: !!sequence,
            scrollTop,
          },
        ],
      },
      inputs,
      send,
    );
  const resize = () => {
    field.dispatchEvent(new Event('compositionend'));
    paint();
  };
  update(0, 0);
  paint();
  expect(inputs[0].intent).toMatchObject({ layout: a });
  update(1, 1);
  layout = b;
  resize();
  layout = c;
  resize();
  field.scrollTop = 59;
  field.dispatchEvent(new Event('scroll'));
  expect(inputs).toHaveLength(2);
  // A script moved the field before sample B was delivered. A is still authoritative.
  update(2, 1, 13);
  paint();
  expect(inputs[2].intent).toMatchObject({ layout: c, top: 13, scrollRevision: 2 });
  update(3, 3, 13);
  paint();
  expect(inputs).toHaveLength(3);
  field.scrollTop = 59;
  field.dispatchEvent(new Event('scroll'));
  expect(inputs[3].intent).toMatchObject({ top: 59, scrollRevision: 3 });
  expect(inputs[3].intent).not.toHaveProperty('layout');
  dispose();
  resize();
  expect(inputs).toHaveLength(4);
});
