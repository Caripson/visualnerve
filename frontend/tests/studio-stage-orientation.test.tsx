import { fireEvent, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { emptyStudioProject, type SpriteInstance } from '../src/studio/document';
import { type StudioSpriteKeyframeProjection } from '../src/studio/keyframes';
import { studioStageFrameSVG } from '../src/studio/stage-frame-export';
import { stagePointerHit, stagePointerTextHit } from '../src/studio/stage-pointer-hit';
import { captureStudioStageTheme } from '../src/studio/stage-projection';
import { stageSpriteIntersectsFrame } from '../src/studio/stage-sprite-rendering';
import { StudioStageSprites } from '../src/studio/StudioStageSprites';

vi.mock('@xyflow/react', () => ({
  ViewportPortal: ({ children }: { children: ReactNode }) => children,
  useStore: () => 1,
  useReactFlow: () => ({ screenToFlowPosition: (p: { x: number; y: number }) => p }),
}));

const frame = { widthPx: 100, heightPx: 100, background: 'transparent' as const };
const box = { xPx: 40, yPx: 70, widthPx: 40, heightPx: 20, rotationRad: 0 };

function stage(transform: SpriteInstance['transform']) {
  const project = emptyStudioProject();
  project.cast = [{ id: 'cast', name: 'Disc', content: { kind: 'shape', shape: 'ellipse' } }];
  project.sprites = [
    { id: 'disc', castId: 'cast', name: 'Disc', transform, matte: true, opacity: 1 },
  ];
  return {
    project,
    graph: blankGraph('Projection'),
    interactive: false,
    selection: 'disc',
    choose: vi.fn(),
  };
}

it('checks the actual parallelogram, not its bounding box, against each Stage edge', () => {
  const corner = { xPx: 102, yPx: 90, widthPx: 10, heightPx: 40, rotationRad: 0 };
  expect(stageSpriteIntersectsFrame(frame, corner, 1)).toBe(false);
  expect(stageSpriteIntersectsFrame(frame, { ...corner, skewDeg: -45 }, 1)).toBe(true);
  expect(stageSpriteIntersectsFrame(frame, { ...corner, skewDeg: 45 }, 1)).toBe(false);
  expect(
    stageSpriteIntersectsFrame(frame, { ...corner, skewDeg: -45, flipH: true, flipV: true }, 1),
  ).toBe(true);
  expect(stageSpriteIntersectsFrame(frame, { ...corner, skewDeg: -45 }, 0.25)).toBe(false);
  expect(stageSpriteIntersectsFrame(frame, { ...box, skewDeg: 89.99 }, 1)).toBe(true);
  expect(stageSpriteIntersectsFrame(frame, { ...box, skewDeg: -270 }, 1)).toBe(false);
  expect(stageSpriteIntersectsFrame(frame, { ...box, skewDeg: 450 }, 1)).toBe(false);
});

it('matches keyframed rotation and scale, skew, reflection, Matte and the focus outline in Stage and SVG', () => {
  const props = stage({ ...box, flipH: true, skewDeg: 30 });
  const animation = new Map<string, StudioSpriteKeyframeProjection>([
    [
      'disc',
      {
        spriteId: 'disc',
        spanId: 'first',
        position: { xPx: 40, yPx: 70 },
        scale: 2,
        rotationRad: Math.PI / 2,
        opacity: 1,
        drivers: {},
      },
    ],
  ]);
  const targets = new Set(['disc']);
  const { container } = render(
    <StudioStageSprites
      {...props}
      animation={animation}
      audienceFrame={frame}
      pointerTargets={targets}
      keyTargets={targets}
      showActionFocus
    />,
  );
  const sprite = container.querySelector<HTMLElement>('[data-sprite-id]')!;
  expect(stagePointerHit(sprite.firstElementChild)).toBe(sprite);
  expect(sprite.style.clipPath).toBe('ellipse(50% 50% at 50% 50%)');
  const matrix = sprite.style.transform;
  expect(
    matrix
      .match(/matrix\((.+)\)/)?.[1]
      .split(',')
      .map(Number),
  ).toEqual([0, -2, expect.closeTo(-Math.sqrt(3)), expect.closeTo(-1), 0, 0]);
  fireEvent.focus(sprite);
  expect(container.querySelector('.studio-stage-action-outline')).toHaveStyle({
    transform: matrix,
  });
  const svg = studioStageFrameSVG({
    frame,
    project: props.project,
    animation,
    theme: captureStudioStageTheme(),
    chart: { diagramName: 'Projection', nodeTitles: new Map() },
  });
  expect(svg).toContain(`translate(60 80) ${matrix} translate(-20 -10)`);
  expect(svg).toContain('<ellipse');
});

it('keeps edge-on artwork out of pointer, focus and activation routes and exported frames', () => {
  const props = stage({ ...box, skewDeg: 90, flipV: true });
  const targets = new Set(['disc']);
  const { container } = render(
    <StudioStageSprites
      {...props}
      pointerTargets={targets}
      keyTargets={targets}
      onActivateSprite={vi.fn()}
      spriteActivationIds={targets}
    />,
  );
  const sprite = container.querySelector<HTMLElement>('[data-sprite-id]')!;
  expect(sprite).toHaveAttribute('inert');
  expect(sprite).not.toBeVisible();
  expect(sprite).not.toHaveAttribute('data-stage-key-target');
  expect(stagePointerHit(sprite)).toBeUndefined();
  expect(sprite.querySelector('button')).toBeNull();
  const svg = studioStageFrameSVG({
    frame,
    project: props.project,
    theme: captureStudioStageTheme(),
    chart: { diagramName: 'Projection', nodeTitles: new Map() },
  });
  expect(svg).not.toContain('<ellipse');
});

it('passes the projected axes into resize and keeps the Build handles outside Matte', () => {
  const props = stage({ ...box, flipH: true, flipV: true, skewDeg: -45 });
  const editGeometry = vi.fn();
  const { container, getByRole } = render(
    <StudioStageSprites {...props} interactive allowResize editGeometry={editGeometry} />,
  );
  const sprite = container.querySelector<HTMLElement>('[data-sprite-id]')!;
  expect(sprite.style.getPropertyValue('--studio-matte-clip')).toBe('ellipse(50% 50% at 50% 50%)');
  expect(sprite.style.clipPath).toBe('');
  const bottom = getByRole('button', { name: 'Resize height of Disc' });
  expect(bottom).toHaveStyle({ cursor: 'nwse-resize' });
  fireEvent.keyDown(bottom, { key: 'ArrowDown' });
  expect(editGeometry).toHaveBeenCalledWith(
    props.project.sprites[0],
    expect.objectContaining({
      kind: 'resize',
      edge: 'bottom',
      amount: 1,
      flipH: true,
      flipV: true,
      skewDeg: -45,
    }),
    true,
  );
});

it.each([true, false])(
  'inverts projected text ranges at zoom, including overlapping bounds and reversed glyph order (caret %s)',
  (caret) => {
    const props = stage({ ...box, flipH: true, skewDeg: 60 });
    props.project.cast[0].content = { kind: 'text', text: 'ab' };
    delete props.project.sprites[0].matte;
    const { container } = render(
      <StudioStageSprites {...props} pointerTargets={new Set(['disc'])} />,
    );
    const sprite = container.querySelector<HTMLElement>('[data-sprite-id]')!;
    expect(sprite).toHaveAttribute('data-stage-pointer-skew', '60');
    const createRange = vi.spyOn(document, 'createRange').mockImplementation(() => {
      let start = 0,
        end = 0;
      return {
        setStart(_: Text, offset: number) {
          start = offset;
        },
        setEnd(_: Text, offset: number) {
          end = offset;
        },
        getClientRects() {
          if (!caret && start === end) return [];
          // Horizontal reads right to left in steps of 20. A height of 40
          // projects (-20√3,20), so adjacent glyph boxes overlap substantially.
          return [
            new DOMRect(
              100 - 20 * end - 20 * Math.sqrt(3),
              50,
              20 * (end - start) + 20 * Math.sqrt(3),
              20,
            ),
          ];
        },
      } as unknown as Range;
    });
    try {
      expect(stagePointerTextHit(sprite, 72, 60)?.charIndex).toBe(1);
      expect(stagePointerTextHit(sprite, 58, 60)?.charIndex).toBe(2);
      expect(stagePointerTextHit(sprite, 98, 68)).toBeUndefined();
      expect(stagePointerTextHit(sprite, 26, 52)).toBeUndefined();
      sprite.dataset.stagePointerSkew = '90';
      expect(stagePointerTextHit(sprite, 72, 60)).toBeUndefined();
    } finally {
      createRange.mockRestore();
    }
  },
);
