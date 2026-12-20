import { act, fireEvent, render, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { emptyStudioProject } from '../src/studio/document';
import { createScoreWindowDrag } from '../src/studio/score-window-drag';
import { StudioDockPanelVisibility } from '../src/studio/StudioDock';
import { StudioScore } from '../src/studio/StudioScore';

const originalHitTest = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
afterEach(() => {
  if (originalHitTest) Object.defineProperty(document, 'elementFromPoint', originalHitTest);
  else Reflect.deleteProperty(document, 'elementFromPoint');
});

function views(options: { group?: boolean; otherDocument?: boolean; readOnly?: boolean } = {}) {
  const project = emptyStudioProject();
  const sceneId = 'opening';
  project.scenes = [{ id: sceneId, name: 'Opening', frameCount: 80 }];
  project.channels = ['a', 'b', 'c'].map((id) => ({ id, sceneId, name: id }));
  project.cast = [{ id: 'disc', name: 'Disc', content: { kind: 'shape', shape: 'ellipse' } }];
  project.sprites = ['sun', 'moon'].map((id) => ({
    id,
    name: id,
    castId: 'disc',
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 40, rotationRad: 0 },
  }));
  project.spans = [
    { id: 'sun', channelId: 'a', spriteId: 'sun', firstFrame: 8, endFrame: 14 },
    { id: 'moon', channelId: 'b', spriteId: 'moon', firstFrame: 12, endFrame: 18 },
  ];
  const save = vi.fn().mockResolvedValue(undefined);
  const otherSave = vi.fn().mockResolvedValue(undefined);
  const props = {
    project,
    sceneId,
    diagramId: 'animated',
    windowDrag: createScoreWindowDrag(),
    onSelect: vi.fn(),
    onDropCast: vi.fn(),
    onSpanSelectionChange: vi.fn(),
    spanSelection: options.group ? { sceneId, primaryId: 'sun', ids: ['sun', 'moon'] } : undefined,
  };
  const pair = (visible = true) => (
    <>
      <StudioScore {...props} onEditSpans={save} />
      <StudioDockPanelVisibility value={visible}>
        <StudioScore
          {...props}
          windowId="score2"
          documentSession={options.otherDocument ? 1 : 0}
          onEditSpans={options.readOnly ? undefined : otherSave}
        />
      </StudioDockPanelVisibility>
    </>
  );
  const { container, rerender } = render(pair());
  const [source, target] = container.querySelectorAll<HTMLElement>('.studio-score');
  const zoom = within(target).getByRole('combobox', { name: 'Score zoom' });
  fireEvent.change(zoom, { target: { value: '200' } });
  const first = source.querySelector<HTMLElement>('[data-channel-id="a"]')!;
  const second = target.querySelector<HTMLElement>('[data-channel-id="b"]')!;
  const block = first.querySelector('button')!;
  vi.spyOn(first, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: -100, y: 120, width: 1440, height: 30 }),
  );
  const bounds = vi
    .spyOn(second, 'getBoundingClientRect')
    .mockReturnValue(DOMRect.fromRect({ x: -540, y: 320, width: 2880, height: 30 }));
  const hit = vi.fn().mockReturnValue(second);
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: hit });
  // Grab the third frame of the sprite and hover over frame 26 in the other window.
  const start = { pointerId: 2, button: 0, clientX: -100 + 18 * 10.4, clientY: 130 };
  const end = { pointerId: 2, clientX: -540 + 36 * 26.4, clientY: 330 };
  const move = () => {
    fireEvent.pointerDown(block, start);
    fireEvent.pointerMove(block, end);
  };
  const release = async () => {
    await act(async () => {
      fireEvent.pointerUp(block, end);
    });
  };
  return {
    container,
    source,
    target,
    zoom,
    first,
    second,
    block,
    bounds,
    save,
    otherSave,
    hit,
    move,
    release,
    end,
    hide: () => rerender(pair(false)),
    project,
  };
}

const ghost = '.studio-score-span-preview';

it('preserves the grabbed frame across zoom levels and moves a group once in a shared transaction', async () => {
  const v = views({ group: true });
  v.move();
  expect(v.second.querySelector(ghost)).toHaveStyle({ left: '864px', width: '216px' });
  expect(v.target.querySelector('[data-channel-id="c"] ' + ghost)).toHaveStyle({
    left: '1008px',
    width: '216px',
  });
  expect(v.save).not.toHaveBeenCalled();
  await v.release();
  expect(v.save).toHaveBeenCalledExactlyOnceWith({
    kind: 'range',
    sceneId: 'opening',
    originals: v.project.spans,
    edits: [
      { spanId: 'sun', channelId: 'b', firstFrame: 24, endFrame: 30 },
      { spanId: 'moon', channelId: 'c', firstFrame: 28, endFrame: 34 },
    ],
  });
  expect(v.otherSave).not.toHaveBeenCalled();
  expect(v.container.querySelector(ghost)).toBeNull();
});

it('reads the destination scroll offset again on release under pointer capture', async () => {
  const v = views();
  v.move();
  v.bounds.mockReturnValue(DOMRect.fromRect({ x: -576, y: 320, width: 2880, height: 30 }));
  await v.release();
  expect(v.save).toHaveBeenCalledWith(
    expect.objectContaining({
      edits: [{ spanId: 'sun', channelId: 'b', firstFrame: 25, endFrame: 31 }],
    }),
  );
});

it('allows dragging from the second window to the first, clamping the group at the scene end', async () => {
  const v = views({ group: true });
  const moon = v.second.querySelector('button')!;
  const row = v.source.querySelector('[data-channel-id="c"]')!;
  vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: -800, y: 180, width: 1440, height: 30 }),
  );
  v.hit.mockReturnValue(row);
  fireEvent.pointerDown(moon, { pointerId: 5, button: 0, clientX: -540 + 36 * 16.5, clientY: 330 });
  const end = { pointerId: 5, clientX: -800 + 18 * 79.5, clientY: 195 };
  fireEvent.pointerMove(moon, end);
  expect(row.querySelector(ghost)).toHaveStyle({ left: '1332px', width: '108px' });
  await act(async () => {
    fireEvent.pointerUp(moon, end);
  });
  expect(v.otherSave).toHaveBeenCalledExactlyOnceWith({
    kind: 'range',
    sceneId: 'opening',
    originals: v.project.spans,
    edits: [
      { spanId: 'sun', channelId: 'b', firstFrame: 70, endFrame: 76 },
      { spanId: 'moon', channelId: 'c', firstFrame: 74, endFrame: 80 },
    ],
  });
  expect(v.save).not.toHaveBeenCalled();
});

it('clears the second preview on return and uses ordinary relative motion in the first Score', async () => {
  const v = views();
  v.move();
  v.hit.mockReturnValue(v.block);
  const here = { pointerId: 2, clientX: -100 + 18 * 13.4, clientY: 130 };
  fireEvent.pointerMove(v.block, here);
  expect(v.target.querySelector(ghost)).toBeNull();
  await act(async () => {
    fireEvent.pointerUp(v.block, here);
  });
  expect(v.save).toHaveBeenCalledWith(
    expect.objectContaining({
      edits: [{ spanId: 'sun', channelId: 'a', firstFrame: 11, endFrame: 17 }],
    }),
  );
});

it.each(['escape', 'pointer cancel', 'closure', 'zoom change', 'channel header', 'outside'])(
  'cancels the remote preview and does not commit after %s',
  async (reason) => {
    const v = views();
    v.move();
    expect(v.target.querySelector(ghost)).not.toBeNull();
    if (reason === 'escape') fireEvent.keyDown(document, { key: 'Escape' });
    else if (reason === 'pointer cancel') fireEvent.pointerCancel(v.block, v.end);
    else if (reason === 'closure') v.hide();
    else if (reason === 'zoom change') fireEvent.change(v.zoom, { target: { value: '100' } });
    else
      v.hit.mockReturnValue(
        reason === 'outside'
          ? document.body
          : v.target.querySelector('.studio-score-channel-header'),
      );
    await v.release();
    expect(v.save).not.toHaveBeenCalled();
    expect(v.container.querySelector(ghost)).toBeNull();
  },
);

it.each([{ otherDocument: true }, { readOnly: true }])(
  'blocks drops into incompatible windows %j',
  async (options) => {
    const v = views(options);
    v.move();
    expect(v.container.querySelector(ghost)).toBeNull();
    await v.release();
    expect(v.save).not.toHaveBeenCalled();
  },
);
