import { useMemo, useState } from 'react';
import type {
  InfrastructureResource,
  ScalingRule,
  ScenarioOverrides,
  ScenarioPatch,
  SimulationModel,
} from '../simulation/types';
import {
  StudioPlayerReviewPagePicker,
  studioPlayerReviewPageSize,
} from './StudioPlayerReviewPagePicker';

type CostValue = number | null | undefined;
type CostUnit = 'currency' | 'per hour' | 'per item' | 'per kWh' | 'multiplier';
type CostField = readonly [label: string, value: CostValue, unit?: CostUnit];
type CostRow = {
  key: string;
  owner?: string;
  label: string;
  value: number | null;
  unit: CostUnit;
};
type OperatingCosts = {
  costPerHour?: CostValue;
  costPerParticle?: CostValue;
  scaling?: ScenarioPatch<ScalingRule> | null;
};

function costSources(model: SimulationModel) {
  return {
    nodes: new Map(model.nodes.map((node) => [node.id, node])),
    resources: new Map(model.resources.map((resource) => [resource.id, resource])),
    improvements: new Map(model.improvements.map((improvement) => [improvement.id, improvement])),
  };
}

function removedWhenPresent(value: CostValue) {
  return value == null ? undefined : null;
}

function operatingCosts(
  costs: OperatingCosts | null | undefined,
  saved: OperatingCosts,
): CostField[] {
  if (costs === undefined) return [];
  const { scaling } = costs ?? { scaling: null };
  return [
    [
      'Cost per hour',
      costs === null ? removedWhenPresent(saved.costPerHour) : costs.costPerHour,
      'per hour',
    ],
    [
      'Cost per item',
      costs === null ? removedWhenPresent(saved.costPerParticle) : costs.costPerParticle,
      'per item',
    ],
    [
      'Scale-up cost',
      scaling === null ? removedWhenPresent(saved.scaling?.scaleUpCost) : scaling?.scaleUpCost,
    ],
    [
      'Additional scaling cost per hour',
      scaling === null
        ? removedWhenPresent(saved.scaling?.additionalCostPerHour)
        : scaling?.additionalCostPerHour,
      'per hour',
    ],
  ];
}

function energyPrice(settings: ScenarioPatch<InfrastructureResource> | undefined) {
  return settings && 'pricePerKWh' in settings ? settings.pricePerKWh : undefined;
}

function costRows(
  model: SimulationModel,
  { nodes, resources, improvements }: ReturnType<typeof costSources>,
  overrides?: ScenarioOverrides,
) {
  const rows: CostRow[] = [];
  const add = (key: string, owner: string | undefined, fields: readonly CostField[]) => {
    for (const [label, value, unit = 'currency'] of fields) {
      if (value !== undefined) rows.push({ key: `${key}:${label}`, owner, label, value, unit });
    }
  };
  const economics = overrides ? overrides.economics : model.economics;
  add('model', undefined, [
    ['Maximum budget', economics === null ? null : economics?.maximumBudget],
  ]);
  for (const id of overrides ? Object.keys(overrides.nodes ?? {}) : nodes.keys()) {
    const node = nodes.get(id);
    if (node?.type !== 'work') continue;
    const patch = overrides?.nodes?.[id];
    const costs = overrides ? (patch && 'work' in patch ? patch.work : undefined) : node.work;
    add(`work:${id}`, `Work · ${patch?.name ?? node.name}`, operatingCosts(costs, node.work));
  }
  for (const id of overrides ? Object.keys(overrides.resources ?? {}) : resources.keys()) {
    const resource = resources.get(id);
    if (!resource) continue;
    const patch = overrides?.resources?.[id];
    const costs = overrides ? patch : resource;
    const price =
      costs?.infrastructure === null
        ? removedWhenPresent(energyPrice(resource.infrastructure))
        : energyPrice(costs?.infrastructure);
    add(`resource:${id}`, `Resource · ${patch?.name ?? resource.name}`, [
      ...operatingCosts(costs, resource),
      ['Grid energy price', price, 'per kWh'],
    ]);
  }
  for (const id of overrides ? Object.keys(overrides.improvements ?? {}) : improvements.keys()) {
    const improvement = improvements.get(id);
    if (!improvement) continue;
    const patch = overrides?.improvements?.[id];
    const costs = overrides ? patch : improvement;
    add(`improvement:${id}`, `Improvement · ${patch?.name ?? improvement.name}`, [
      ['Investment cost', costs?.investmentCost],
      ['Operating cost per hour', costs?.operatingCostPerHour, 'per hour'],
      ['Cost multiplier', costs?.costMultiplier, 'multiplier'],
    ]);
  }
  return rows;
}

function formatCost(value: CostRow['value'], unit: CostUnit, currency: string) {
  if (value === null) return 'Clears the saved value';
  if (unit === 'multiplier') return `${value}×`;
  return unit === 'currency' ? `${value} ${currency}` : `${value} ${currency} ${unit}`;
}

function CostGroup({
  label,
  rows,
  currency,
}: {
  label: string;
  rows: CostRow[];
  currency: string;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const first = page * studioPlayerReviewPageSize;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{label}</summary>
      {open && (
        <>
          <StudioPlayerReviewPagePicker
            label={`${label} cost page`}
            count={rows.length}
            page={page}
            onChange={setPage}
          />
          <dl aria-label={label}>
            {rows
              .slice(first, first + studioPlayerReviewPageSize)
              .map(({ key, owner, label, value, unit }) => (
                <div key={key}>
                  <dt>{owner ? `${owner} · ${label}` : label}</dt>
                  <dd>{formatCost(value, unit, currency)}</dd>
                </div>
              ))}
          </dl>
        </>
      )}
    </details>
  );
}

export function StudioPlayerEconomicsReview({ model }: { model: SimulationModel }) {
  const [open, setOpen] = useState(false);
  const groups = useMemo(() => {
    const sources = costSources(model);
    return [
      { key: 'base', label: 'Base scenario costs', rows: costRows(model, sources) },
      ...model.scenarios.map(({ id, name, overrides }) => ({
        key: `scenario:${id}`,
        label: `Scenario cost overrides · ${name}`,
        rows: costRows(model, sources, overrides),
      })),
    ].filter(({ rows }) => rows.length > 0);
  }, [model]);
  if (!groups.length) return null;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included model budget and costs</summary>
      {open &&
        groups.map(({ key, label, rows }) => (
          <CostGroup key={key} label={label} rows={rows} currency={model.currency} />
        ))}
    </details>
  );
}
