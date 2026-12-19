import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { emptyStudioProject, getStudioProject, type SpriteInstance } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { projectStudioStage } from '../src/studio/stage-projection';
import {
  applyReviewedStageSpriteGeometry,
  type StageSpriteGeometryChange,
} from '../src/studio/stage-sprite-geometry';
import { StudioStageSprites } from '../src/studio/StudioStageSprites';

vi.mock('@xyflow/react', () => ({
  ViewportPortal: ({ children }: { children: ReactNode }) => children,
  useStore: () => 1,
  useReactFlow: () => ({ screenToFlowPosition: (p: { x: number; y: number }) => p }),
}));

const id = () => crypto.randomUUID();
const down = { pointerId: 1, button: 0, isPrimary: true, clientX: 0, clientY: 0 };
const delta = { ...down, clientX: 20, clientY: 10 };
function stage(driven = false) {
  const graph = blankGraph('Sequence geometry');
  const studio = emptyStudioProject();
  graph.diagram.settings.studio = studio;
  const sceneId = id(),
    channelId = id(),
    spriteId = id(),
    spanId = id();
  studio.scenes = [{ id: sceneId, name: 'Opening', frameCount: 10 }];
  studio.channels = [{ id: channelId, name: 'Shapes', sceneId }];
  studio.cast = [
    { id: id(), name: 'Box', content: { kind: 'shape', shape: 'rectangle' } },
    { id: id(), name: 'Oval', content: { kind: 'shape', shape: 'ellipse' } },
  ];
  const transform = { xPx: 20, yPx: 20, widthPx: 40, heightPx: 20, rotationRad: 0 };
  studio.sprites = [
    { id: spriteId, name: 'Signal', castId: studio.cast[0].id, transform, opacity: 1 },
  ];
  const frame = { frame: 2, castId: studio.cast[1].id, widthScale: 2, heightScale: 0.5 };
  studio.spans = [
    { id: spanId, channelId, spriteId, firstFrame: 0, endFrame: 10, castFrames: [frame] },
  ];
  if (driven)
    studio.tracks = [
      {
        id: id(),
        spanId,
        property: 'position',
        keyframes: [{ id: id(), frame: 1, value: { xPx: 0, yPx: 12 } }],
      },
    ];
  const position = { sceneId, frame: 2 };
  const editGeometry =
    vi.fn<(source: SpriteInstance, change: StageSpriteGeometryChange, keyboard: boolean) => void>();
  function props(project = studio, editorPosition = position) {
    const animation = projectStudioKeyframes(project, editorPosition);
    return {
      graph,
      project: projectStudioStage(project, animation),
      animation,
      editorPosition,
      selection: spriteId,
      choose: vi.fn(),
      interactive: true,
      allowResize: true,
      editGeometry,
    };
  }
  const { container, rerender } = render(<StudioStageSprites {...props()} />);
  const submit = () => {
    const [source, change] = editGeometry.mock.calls[0];
    const saved = applyReviewedStageSpriteGeometry(graph, {
      spriteId,
      source,
      position,
      spanId,
      animationsEnabled: true,
      change,
    });
    rerender(<StudioStageSprites {...props(getStudioProject(saved.graph)!)} />);
    return saved.result;
  };
  return {
    element: container.querySelector('[data-sprite-id]'),
    editGeometry,
    frame,
    submit,
    scrub: () => rerender(<StudioStageSprites {...props(studio, { sceneId, frame: 0 })} />),
  };
}

it.each([
  [
    'Select sprite Signal',
    { left: '20px', top: '35px', width: '80px', height: '10px' },
    { xPx: 40, yPx: 30, widthPx: 40, heightPx: 20 },
  ],
  [
    'Resize width of Signal',
    { left: '0px', top: '25px', width: '100px', height: '10px' },
    { xPx: 25, yPx: 20, widthPx: 50, heightPx: 20 },
  ],
  [
    'Resize height of Signal',
    { left: '0px', top: '25px', width: '80px', height: '20px' },
    { xPx: 20, yPx: 15, widthPx: 40, heightPx: 40 },
  ],
] as const)(
  'previews and saves the same frame-relative geometry for %s',
  (name, visible, saved) => {
    const { element, submit } = stage();
    expect(element).toHaveStyle({ left: '0px', top: '25px', width: '80px', height: '10px' });
    const handle = screen.getByRole('button', { name });
    fireEvent.pointerDown(handle, down);
    fireEvent.pointerMove(handle, delta);
    expect(element).toHaveStyle(visible);
    fireEvent.pointerUp(handle, delta);
    expect(submit()).toMatchObject(saved);
    expect(element).toHaveStyle(visible);
  },
);

it('edits the sampled width with the keyboard and rejects stale exposure dimensions', () => {
  const { element, frame, submit } = stage();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Resize width of Signal' }), {
    key: 'ArrowRight',
  });
  expect(submit()).toMatchObject({ widthPx: 40.5 });
  expect(element).toHaveStyle({ left: '0px', width: '81px' });
  frame.widthScale = 3;
  expect(submit).toThrow('displayed geometry');
});

it('cancels a resize when the displayed frame changes', () => {
  const { element, scrub, editGeometry } = stage();
  const handle = screen.getByRole('button', { name: 'Resize width of Signal' });
  fireEvent.pointerDown(handle, down);
  fireEvent.pointerMove(handle, delta);
  scrub();
  fireEvent.pointerUp(handle, delta);
  expect(element).toHaveStyle({ left: '20px', top: '20px', width: '40px', height: '20px' });
  expect(editGeometry).not.toHaveBeenCalled();
});

it('keeps keyed positions locked on a resized exposure', () => {
  const { element, editGeometry } = stage(true);
  expect(element).toHaveStyle({ left: '-20px', top: '17px', width: '80px', height: '10px' });
  expect(screen.queryByRole('button', { name: 'Resize width of Signal' })).toBeNull();
  const control = screen.getByRole('button', { name: 'Select sprite Signal' });
  fireEvent.pointerDown(control, down);
  fireEvent.pointerMove(control, delta);
  fireEvent.pointerUp(control, delta);
  expect(editGeometry).not.toHaveBeenCalled();
});
