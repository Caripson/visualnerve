import { expect, type APIRequestContext } from '@playwright/test';
import type { SimulationState } from '../../src/simulation/types';

// The archive can list a running simulation before its worker publishes a snapshot.
// Only the initial progress check may wait for this specific 409. Later reads stay strict.
export async function expectSimulationProgress(
  request: APIRequestContext,
  statePath: string,
  measure: (state: SimulationState) => number,
  minimum = 0,
) {
  await expect
    .poll(async () => {
      const response = await request.get(statePath);
      if (response.status() === 409) {
        expect(await response.json()).toMatchObject({
          error: 'Simulation is initializing; retry this read.',
        });
        return 0;
      }
      expect(response.status()).toBe(200);
      const value = measure(await response.json());
      expect(value).toEqual(expect.any(Number));
      return value;
    })
    .toBeGreaterThan(minimum);
}
