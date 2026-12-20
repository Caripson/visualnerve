import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { StudioTextPointProbe } from '../src/studio/StudioTextPointProbe';

it('inspects a captured text hit and a margin without changing the saved trial', () => {
  const field = {
    spriteId: 'route',
    text: 'A|B',
    start: 0,
    end: 0,
    runs: [{ start: 2, end: 3, link: 'Guide' }],
    layout: {
      height: 20,
      lineTops: [0],
      maxTop: 0,
      box: [80, 20, 0, 0, 80, 20],
      glyphs: [0, 0, 0, 10, 20, 1, 10, 0, 20, 20, 2, 20, 0, 30, 20],
    },
    stageQuad: [60, 30, 140, 30, 140, 50, 60, 50],
  };
  const before = structuredClone(field);
  render(<StudioTextPointProbe field={field} delimiter="|" />);
  fireEvent.click(screen.getByText(/Probe text/));
  const change = (name: string, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  change('X (px)', '85');
  change('Y (px)', '40');
  const result = screen.getByRole('status');
  expect(result).toHaveTextContent('Character 3 · "B" · Word 1 · Line 1 · Item 2 · Link Guide');
  expect(result).toHaveTextContent('Unscrolled position (20, 20) px');
  change('X (px)', '126');
  expect(result).toHaveTextContent('No character');
  change('Coordinates', 'local');
  change('X (px)', '66');
  change('Y (px)', '10');
  expect(result).toHaveTextContent('Character 3 · "B"');
  expect(result).not.toHaveTextContent('Link');
  expect(field).toEqual(before);
});
