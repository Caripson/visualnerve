import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { blankGraph, newNode } from '../src/model/types';
import { PlayerCharts } from '../src/studio/player/PlayerStage';

it('exposes native activation only for bound nodes inside the saved camera', () => {
  const graph = blankGraph('A chart with links');
  const inside = newNode(graph.diagram.id, { title: 'Continue', x: 30, y: 40 });
  const partial = newNode(graph.diagram.id, { title: 'Compare', x: 590, y: 130 });
  const outside = newNode(graph.diagram.id, { title: 'Offscreen', x: 800, y: 25 });
  const ordinary = newNode(graph.diagram.id, { title: 'Ordinary', x: 30, y: 200 });
  graph.nodes.push(inside, partial, outside, ordinary);
  const onActivate = vi.fn();
  const props = {
    graph,
    focus: {
      nodeIds: [inside.id],
      edgeIds: [],
      view: { mode: '2d', viewport: { x: 0, y: 0, zoom: 1 } },
    },
    chartActivationIds: new Set([inside.id, partial.id, outside.id]),
    onActivate,
  } as const;
  const { rerender } = render(<PlayerCharts {...props} />);

  const chart = screen.getByRole('img', { name: 'Chart diagram' });
  expect(chart).toHaveTextContent('Ordinary');
  const primary = screen.getByRole('button', { name: 'Activate Chart node Continue' });
  const clipped = screen.getByRole('button', { name: 'Activate Chart node Compare' });
  expect(screen.getAllByRole('button')).toEqual([primary, clipped]);
  expect(chart).not.toContainElement(primary);
  expect(primary).toHaveStyle({ left: '30px', top: '40px', width: '200px', height: '86px' });
  expect(clipped).toHaveStyle({ left: '590px', width: '50px' });
  fireEvent.click(clipped);
  expect(onActivate).toHaveBeenCalledExactlyOnceWith(partial.id);

  primary.focus();
  rerender(<PlayerCharts {...props} enabled={false} />);
  for (const action of [primary, clipped]) {
    expect(action).toHaveAttribute('aria-disabled', 'true');
    expect(action).toHaveAttribute('tabindex', '-1');
    fireEvent.click(action);
  }
  expect(primary).toHaveFocus();
  expect(onActivate).toHaveBeenCalledOnce();
});

it('aligns Chart activation to the centered SVG fit on a narrow screen', () => {
  const measure = vi
    .spyOn(SVGSVGElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ width: 340, height: 280 } as DOMRect);
  try {
    const graph = blankGraph('Focused chart on a phone');
    const inside = newNode(graph.diagram.id, {
      title: 'Continue',
      x: 100,
      y: 100,
      width: 144,
      height: 44,
    });
    const outside = newNode(graph.diagram.id, { title: 'Offscreen', x: 800, y: 25 });
    graph.nodes.push(inside, outside);
    render(
      <PlayerCharts
        graph={graph}
        focus={{ nodeIds: [inside.id], edgeIds: [] }}
        chartActivationIds={new Set([inside.id, outside.id])}
        onActivate={vi.fn()}
      />,
    );

    const button = screen.getByRole('button', { name: 'Activate Chart node Continue' });
    expect(screen.getAllByRole('button')).toEqual([button]);
    expect(Number.parseFloat(button.style.left)).toBeCloseTo(47.6);
    expect(Number.parseFloat(button.style.top)).toBeCloseTo(102.6);
    expect(Number.parseFloat(button.style.width)).toBeCloseTo(244.8);
    expect(Number.parseFloat(button.style.height)).toBeCloseTo(74.8);
  } finally {
    measure.mockRestore();
  }
});

it('honors the topmost painted node for pointer activation and keeps keyboard access', () => {
  const graph = blankGraph('Overlapping chart nodes');
  const active = newNode(graph.diagram.id, { title: 'Continue', x: 10, y: 30 });
  const cover = newNode(graph.diagram.id, { title: 'Ordinary', x: 60, y: 30 });
  graph.nodes.push(active, cover);
  const onActivate = vi.fn();
  render(
    <PlayerCharts
      graph={graph}
      chartActivationIds={new Set([active.id])}
      onActivate={onActivate}
    />,
  );

  const chart = screen.getByRole('img', { name: 'Chart diagram' });
  const activeShape = chart.querySelector(`[data-node-id="${active.id}"] rect`)!;
  const coverShape = chart.querySelector(`[data-node-id="${cover.id}"] rect`)!;
  const button = screen.getByRole('button', { name: 'Activate Chart node Continue' });
  const hits = vi.fn().mockReturnValue([button, coverShape, activeShape]);
  const previous = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint');
  Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: hits });
  try {
    fireEvent.click(button, { detail: 1, clientX: 120, clientY: 75 });
    expect(hits).toHaveBeenCalledExactlyOnceWith(120, 75);
    expect(onActivate).not.toHaveBeenCalled();

    fireEvent.click(button, { detail: 0 });
    expect(onActivate).toHaveBeenCalledExactlyOnceWith(active.id);

    hits.mockReturnValue([button, activeShape]);
    fireEvent.click(button, { detail: 1, clientX: 40, clientY: 75 });
    expect(onActivate).toHaveBeenCalledTimes(2);
  } finally {
    if (previous) Object.defineProperty(document, 'elementsFromPoint', previous);
    else Reflect.deleteProperty(document, 'elementsFromPoint');
  }
});
