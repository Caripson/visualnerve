import { useMemo, useState } from 'react';
import { Field } from '../components/Field';
import { useI18n, type Translate } from '../i18n';
import { particleShapeLabel, runStatusLabel } from '../simulation/display';
import { resolveScenario } from '../simulation/schema';
import type {
  Improvement,
  ParticleType,
  SimulationModel,
  SimulationNode,
} from '../simulation/types';
import {
  StudioPlayerReviewPagePicker,
  studioPlayerReviewPageSize,
} from './StudioPlayerReviewPagePicker';

type Rule =
  | { kind: 'particle'; item: ParticleType }
  | { kind: 'outcome'; item: Extract<SimulationNode, { type: 'outcome' }> }
  | { kind: 'improvement'; item: Improvement };
type RuleField = readonly [label: string, value: string | number | undefined];
type ReviewModel = ReturnType<typeof reviewModel>;

const ruleLabels = { particle: 'Item type', outcome: 'Outcome', improvement: 'Improvement' };
const probability = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 12 });

function reviewModel(model: SimulationModel) {
  const { nodes, particleTypes, resources, improvements, currency } = model;
  const rules: Rule[] = [
    ...particleTypes.map((item) => ({ kind: 'particle' as const, item })),
    ...nodes
      .filter((node) => node.type === 'outcome')
      .map((item) => ({ kind: 'outcome' as const, item })),
    ...improvements.map((item) => ({ kind: 'improvement' as const, item })),
  ];
  const sources = new Map<string, string[]>();
  for (const node of nodes) {
    if (node.type !== 'source') continue;
    const id = node.source.particleTypeId;
    const names = sources.get(id);
    if (names) names.push(node.name);
    else sources.set(id, [node.name]);
  }
  return {
    rules,
    sources,
    currency,
    nodes: new Map(nodes.map(({ id, name }) => [id, name])),
    resources: new Map(resources.map(({ id, name }) => [id, name])),
  };
}

function ruleFields(rule: Rule, model: ReviewModel, t: Translate): RuleField[] {
  const money = (value: number | undefined) =>
    value === undefined ? undefined : `${value} ${model.currency}`;
  if (rule.kind === 'particle') {
    const { id, color, shape, complexity, priority, patienceSeconds, revenue } = rule.item;
    return [
      ['Source nodes', model.sources.get(id)?.join(', ') ?? 'None'],
      ['Shape', particleShapeLabel(t, shape ?? 'circle')],
      ['Color', color],
      [
        'Complexity',
        complexity.min === complexity.max ? complexity.min : `${complexity.min}–${complexity.max}`,
      ],
      ['Priority', priority],
      ['Queue patience', patienceSeconds === undefined ? 'Unlimited' : `${patienceSeconds} s`],
      ['Revenue per item', money(revenue)],
    ];
  }
  if (rule.kind === 'outcome') {
    const { status, revenue, revenueOverride } = rule.item.outcome;
    return [
      ['Status', runStatusLabel(t, status)],
      [
        'Revenue on completion',
        revenue ? (money(revenueOverride) ?? 'Uses expected revenue') : 'Disabled',
      ],
      ['Saved revenue override', revenue ? undefined : money(revenueOverride)],
    ];
  }
  const {
    enabled,
    nodeId,
    resourceId,
    investmentCost,
    operatingCostPerHour,
    processingTimeMultiplier,
    resourceUnitsMultiplier,
    capacityIncrease,
    costMultiplier,
    revenueMultiplier,
    failureProbability,
    failureNodeId,
  } = rule.item;
  const multiplier = (value: number | undefined) => (value === undefined ? undefined : `${value}×`);
  const targetNode = (id: string) => model.nodes.get(id) ?? id;
  const failureDestination =
    failureNodeId === undefined
      ? (failureProbability ?? 0) > 0
        ? 'Fails the item'
        : undefined
      : targetNode(failureNodeId);
  return [
    ['Activation', enabled ? 'Enabled' : 'Disabled'],
    ['Target node', nodeId === undefined ? undefined : targetNode(nodeId)],
    [
      'Target resource',
      resourceId === undefined ? undefined : (model.resources.get(resourceId) ?? resourceId),
    ],
    ['Capacity increase', capacityIncrease],
    ['Processing time multiplier', multiplier(processingTimeMultiplier)],
    ['Required resource units multiplier', multiplier(resourceUnitsMultiplier)],
    ['Cost multiplier', multiplier(costMultiplier)],
    ['Revenue multiplier', multiplier(revenueMultiplier)],
    ['Investment cost', money(investmentCost)],
    ['Operating cost per hour', money(operatingCostPerHour)],
    [
      'Failure probability',
      failureProbability === undefined ? undefined : probability.format(failureProbability),
    ],
    ['Failure destination', failureDestination],
  ];
}

function ModelRule({ rule, model }: { rule: Rule; model: ReviewModel }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {ruleLabels[rule.kind]} · {rule.item.name}
      </summary>
      {open && (
        <dl className="studio-player-review-values">
          {ruleFields(rule, model, t).map(([label, value]) =>
            value === undefined ? null : (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ),
          )}
        </dl>
      )}
    </details>
  );
}

export function StudioPlayerModelRulesReview({ model }: { model: SimulationModel }) {
  const [open, setOpen] = useState(false);
  const [scenarioId, setScenarioId] = useState('');
  const [page, setPage] = useState(0);
  const settings = useMemo(() => {
    if (!open) return;
    return reviewModel(scenarioId ? resolveScenario(model, scenarioId) : model);
  }, [open, model, scenarioId]);
  if (
    !model.particleTypes.length &&
    !model.improvements.length &&
    !model.nodes.some((node) => node.type === 'outcome')
  )
    return null;

  const first = page * studioPlayerReviewPageSize;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included item types, outcomes and improvements</summary>
      {settings && (
        <>
          {model.scenarios.length > 0 && (
            <Field title="Rules scenario">
              <select
                value={scenarioId}
                onChange={(event) => setScenarioId(event.currentTarget.value)}
              >
                <option value="">Base scenario</option>
                {model.scenarios.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <StudioPlayerReviewPagePicker
            label="Model rule page"
            count={settings.rules.length}
            page={page}
            onChange={setPage}
          />
          {settings.rules.slice(first, first + studioPlayerReviewPageSize).map((rule) => (
            <ModelRule key={`${rule.kind}:${rule.item.id}`} rule={rule} model={settings} />
          ))}
        </>
      )}
    </details>
  );
}
