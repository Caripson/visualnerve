import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { emptyStudioProject, type SpriteInstance } from '../src/studio/document';
import { StudioStageSprites } from '../src/studio/StudioStageSprites';

vi.mock('@xyflow/react', () => ({
  ViewportPortal: ({ children }: { children: ReactNode }) => children,
  useStore: () => 1,
  useReactFlow: () => ({ screenToFlowPosition: vi.fn() }),
}));

it('takes all projections of a removed body off Stage and restores them in the live pose', () => {
  const graph = blankGraph('Stage physics membership');
  const project = emptyStudioProject();
  project.cast = [{ id: 'cast', name: 'Ball', content: { kind: 'shape', shape: 'ellipse' } }];
  const sprite = (id: string, xPx: number, bodyId?: string): SpriteInstance => ({
    id,
    name: id,
    castId: 'cast',
    transform: { xPx, yPx: 0, widthPx: 20, heightPx: 20, rotationRad: 0 },
    opacity: 1,
    bodyId,
  });
  project.sprites = [
    sprite('front', 20, 'body'),
    sprite('detail', 60, 'body'),
    sprite('independent', 110),
  ];
  const pose = { xM: 0.3, yM: -0.1, rotationRad: 0 };
  const velocity = { xMps: 0, yMps: 0, angularRadps: 0 };
  project.physics = { id: 'world', pixelsPerMetre: 100, gravityMps2: 0 };
  project.bodies = [
    {
      id: 'body',
      type: 'dynamic',
      pose,
      velocity,
      collider: { id: 'sphere', kind: 'circle', radiusM: 0.1 },
      massKg: 1,
      friction: 0.3,
      restitution: 0.3,
      linearDamping: 0,
      angularDamping: 0,
    },
  ];
  const props = {
    graph,
    project,
    selection: '',
    choose: vi.fn(),
    interactive: false,
    move: vi.fn(),
  };
  const { container, rerender } = render(<StudioStageSprites {...props} />);
  const element = (id: string) => container.querySelector(`[data-sprite-id="${id}"]`);
  expect(element('front')).toHaveStyle({ left: '20px' });
  expect(element('detail')).toHaveStyle({ left: '60px' });
  expect(element('independent')).toHaveStyle({ left: '110px' });

  rerender(<StudioStageSprites {...props} physics={{ tick: 50, bodies: [] }} />);
  expect(element('front')).toBeNull();
  expect(element('detail')).toBeNull();
  expect(element('independent')).toBeInTheDocument();

  rerender(
    <StudioStageSprites
      {...props}
      physics={{ tick: 100, bodies: [{ id: 'body', pose: { ...pose, xM: 0.8 }, velocity }] }}
    />,
  );
  expect(element('front')).toHaveStyle({ left: '70px' });
  expect(element('detail')).toHaveStyle({ left: '110px' });

  rerender(<StudioStageSprites {...props} />);
  expect(element('front')).toHaveStyle({ left: '20px' });
  expect(element('detail')).toHaveStyle({ left: '60px' });
});
