// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createQueueDemoData } from '../build/queue-demo-data';

it('publishes the current deterministic kiosk captures on a shared minute scale', () => {
  const generated = createQueueDemoData();
  const published = readFileSync(
    new URL('../../hugo/static/site/queue-demo-data.json', import.meta.url),
    'utf8',
  );
  expect(published).toBe(`${JSON.stringify(generated)}\n`);
  expect(generated.durationMinutes).toBe(60);
  expect(generated.seed).toBe(42);
  expect(Object.keys(generated.series)).toEqual([
    '10-shared',
    '1000-shared',
    '10-dedicated',
    '1000-dedicated',
  ]);
  for (const frames of Object.values(generated.series)) {
    expect(frames).toHaveLength(61);
    expect(frames[0]).toEqual([
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ]);
  }
});

it('measures waiting, service, completion and abandonment under both capacity choices', () => {
  const { series } = createQueueDemoData();
  expect(series['10-shared'].at(-1)).toEqual([
    [0, 0, 25, 0],
    [0, 0, 1, 0],
  ]);
  expect(series['1000-shared'].at(-1)).toEqual([
    [1, 0, 1, 23],
    [11, 1, 14, 58],
  ]);
  expect(series['1000-dedicated'].at(-1)).toEqual([
    [0, 0, 25, 0],
    [11, 2, 28, 43],
  ]);
  expect(series['10-dedicated'].at(-1)).toEqual(series['10-shared'].at(-1));
});
