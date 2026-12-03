import { SimulationEngine } from '../src/simulation/engine';
import { createKioskModel } from '../src/simulation/examples';
import { resolveScenario } from '../src/simulation/schema';

const durationMinutes = 60;
const seed = 42;

const variants = [
  { key: '10-shared', scenario: 'baseline' },
  { key: '1000-shared', scenario: 'package-stress' },
  { key: '10-dedicated', scenario: 'dedicated-package-counter' },
  { key: '1000-dedicated', scenario: 'dedicated-package-counter' },
] as const;

/** Record each minute of the real kiosk example for the lightweight site replay. */
export function createQueueDemoData() {
  const model = createKioskModel();
  const series = Object.fromEntries(
    variants.map(({ key, scenario }) => {
      const selected = resolveScenario(model, scenario);
      if (key === '10-dedicated') {
        // Keep the dedicated pickup configuration and restore the baseline arrival rate.
        const source = selected.nodes.find((node) => node.id === 'package-source');
        const baseline = model.nodes.find((node) => node.id === 'package-source');
        if (source?.type !== 'source' || baseline?.type !== 'source') {
          throw new Error('The kiosk model has no package arrival source.');
        }
        source.source = structuredClone(baseline.source);
      }
      const engine = new SimulationEngine(selected, {
        durationSeconds: durationMinutes * 60,
        seed,
      });
      const frames = Array.from({ length: durationMinutes + 1 }, (_, minute) => {
        engine.advance(minute * 60);
        const { nodes, particleTypes } = engine.state();
        // Each stream has [waiting, serving, completed, left the queue].
        return [
          [
            nodes['core-sales'].queue.current,
            nodes['core-sales'].busy,
            particleTypes['core-customer'].completed,
            particleTypes['core-customer'].abandoned,
          ],
          [
            nodes['package-counter'].queue.current,
            nodes['package-counter'].busy,
            particleTypes['package-customer'].completed,
            particleTypes['package-customer'].abandoned,
          ],
        ];
      });
      return [key, frames];
    }),
  );
  return { schemaVersion: 1, durationMinutes, seed, series };
}
