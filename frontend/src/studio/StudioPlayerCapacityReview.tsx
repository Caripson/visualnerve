import { useMemo, useState, type ReactNode } from 'react';
import { Field } from '../components/Field';
import { resolveScenario } from '../simulation/schema';
import type {
  GenerationWindow,
  InfrastructureWork,
  Resource,
  ScalingRule,
  ScheduleWindow,
  SimulationModel,
  SimulationNode,
} from '../simulation/types';
import type { StudioExploreControl } from './document';
import { formatStudioExploreValue } from './explore-controls';
import {
  StudioPlayerReviewPagePicker,
  studioPlayerReviewPageSize,
} from './StudioPlayerReviewPagePicker';

type CapacityItem =
  | Extract<SimulationNode, { type: 'source' | 'work' }>
  | { type: 'resource'; id: string; name: string; resource: Resource };
type Detail = readonly [label: string, value: ReactNode];

const capacityLabel = { source: 'Arrivals', work: 'Work', resource: 'Resource' } as const;
const resourceTypes = { cpu: 'CPU', memory: 'Memory', bandwidth: 'Bandwidth', energy: 'Energy' };
const utilization = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 12 });

function openingHours(schedule: readonly ScheduleWindow[] | undefined) {
  if (!schedule?.length) return 'Always open';
  return (
    <ul>
      {schedule.map(({ startSeconds, endSeconds, repeatSeconds }, index) => (
        <li key={index}>
          {startSeconds}–{endSeconds} s
          {repeatSeconds !== undefined && ` · Repeats every ${repeatSeconds} s`}
        </li>
      ))}
    </ul>
  );
}

function scalingSettings(scaling: ScalingRule | undefined) {
  if (!scaling) return;
  const {
    minCapacity,
    maxCapacity,
    increment,
    queueAbove,
    utilizationAbove,
    utilizationBelow,
    scaleDownAfterSeconds,
    cooldownSeconds,
    startupSeconds,
    shutdownSeconds,
  } = scaling;
  const details = [
    `Maximum capacity · ${maxCapacity}`,
    minCapacity !== undefined && `Minimum capacity · ${minCapacity}`,
    increment !== undefined && `Increment · ${increment}`,
    queueAbove !== undefined && `Scale up when queue exceeds ${queueAbove}`,
    utilizationAbove !== undefined &&
      `Scale up above ${utilization.format(utilizationAbove)} utilization`,
    utilizationBelow !== undefined &&
      `Scale down below ${utilization.format(utilizationBelow)} utilization`,
    scaleDownAfterSeconds !== undefined && `Scale-down delay · ${scaleDownAfterSeconds} s`,
    cooldownSeconds !== undefined && `Cooldown · ${cooldownSeconds} s`,
    startupSeconds !== undefined && `Startup delay · ${startupSeconds} s`,
    shutdownSeconds !== undefined && `Shutdown delay · ${shutdownSeconds} s`,
  ];
  return <ul>{details.map((detail) => detail && <li key={detail}>{detail}</li>)}</ul>;
}

function workInfrastructureDetails(
  infrastructure: InfrastructureWork | undefined,
  resources: ReadonlyMap<string, Resource>,
): Detail[] {
  if (!infrastructure) return [];
  const { cpu, memory, releaseMemoryResourceIds, energy } = infrastructure;
  const resourceName = (id: string) => resources.get(id)?.name ?? id;
  return [
    ['CPU pool', cpu && resourceName(cpu.resourceId)],
    ['CPU work', cpu && `${cpu.coreSeconds} core-seconds`],
    ['Reserved cores', cpu?.cores],
    [
      'Memory reservations',
      memory?.length ? (
        <ul>
          {memory.map(({ resourceId, amountMiB, scope }) => (
            <li key={`${resourceId}:${scope}`}>
              {resourceName(resourceId)} · {amountMiB} MiB ·{' '}
              {scope === 'case' ? 'For the case' : 'During this Work step'}
            </li>
          ))}
        </ul>
      ) : undefined,
    ],
    [
      'Release case memory on completion',
      releaseMemoryResourceIds?.length ? (
        <ul>
          {releaseMemoryResourceIds.map((id) => (
            <li key={id}>{resourceName(id)}</li>
          ))}
        </ul>
      ) : undefined,
    ],
    ['Energy pool', energy && resourceName(energy.resourceId)],
    ['Base energy per item', energy && `${energy.energyKWh} kWh`],
    ['Requested power', energy && `${energy.powerKW} kW`],
  ];
}

function GenerationSchedule({ windows }: { windows: readonly GenerationWindow[] }) {
  const [requestedPage, setPage] = useState(0);
  if (!windows.length) return 'None scheduled';
  const page = Math.min(requestedPage, Math.ceil(windows.length / studioPlayerReviewPageSize) - 1);
  const first = page * studioPlayerReviewPageSize;
  return (
    <>
      <StudioPlayerReviewPagePicker
        label="Generation window page"
        count={windows.length}
        page={page}
        onChange={setPage}
      />
      <ul>
        {windows
          .slice(first, first + studioPlayerReviewPageSize)
          .map(({ startSeconds, endSeconds, powerKW }) => (
            <li key={startSeconds}>
              {startSeconds}–{endSeconds} s · {powerKW} kW
            </li>
          ))}
      </ul>
    </>
  );
}

function resourceInfrastructureDetails(resource: Resource): Detail[] {
  const { infrastructure } = resource;
  if (!infrastructure) return [];
  const type: Detail = ['Resource type', resourceTypes[infrastructure.kind]];
  if (infrastructure.kind !== 'energy') return [type];
  const { gridImportLimitKW, generation, battery } = infrastructure;
  const batteryDetails: Detail[] = battery
    ? [
        ['Battery capacity', `${battery.capacityKWh} kWh`],
        ['Initially stored energy', `${battery.initialKWh} kWh`],
        ['Maximum charge rate', `${battery.maxChargeKW} kW`],
        ['Maximum discharge rate', `${battery.maxDischargeKW} kW`],
        ['Charge efficiency', utilization.format(battery.chargeEfficiency)],
        ['Discharge efficiency', utilization.format(battery.dischargeEfficiency)],
      ]
    : [['Battery', 'No battery']];
  return [
    type,
    ['Grid import limit', `${gridImportLimitKW ?? 0} kW`],
    ...batteryDetails,
    ['Generation schedule', <GenerationSchedule windows={generation} />],
  ];
}

function capacityDetails(
  item: CapacityItem,
  particles: ReadonlyMap<string, string>,
  resources: ReadonlyMap<string, Resource>,
  control: StudioExploreControl | undefined,
): Detail[] {
  const initial =
    control && `${control.label} · ${formatStudioExploreValue(control, control.input.initial)}`;
  if (item.type === 'source') {
    const { particleTypeId, ratePerHour, burst, maxCount, distribution, startSeconds, schedule } =
      item.source;
    return [
      ['Particle type', particles.get(particleTypeId) ?? particleTypeId],
      ['Arrival rate', `${ratePerHour ?? 0} items/hour`],
      ['Explore starting rate', initial],
      ['Initial burst', burst ?? 0],
      ['Maximum arrivals', maxCount ?? 'Unlimited'],
      ['Arrival distribution', distribution === 'poisson' ? 'Poisson' : 'Regular'],
      ['Arrival start', `${startSeconds ?? 0} s`],
      ['Opening hours', openingHours(schedule)],
    ];
  }
  if (item.type === 'work') {
    const {
      capacity,
      processingSeconds,
      complexityMultiplier,
      queueDiscipline,
      queueLimit,
      resourceRequirements,
      infrastructure,
      schedule,
      scaling,
    } = item.work;
    return [
      ['Work capacity', capacity],
      ['Explore starting capacity', initial],
      ['Base processing time', `${processingSeconds} s`],
      ...workInfrastructureDetails(infrastructure, resources),
      ['Complexity multiplier', complexityMultiplier],
      ['Queue order', queueDiscipline === 'priority' ? 'Priority' : 'First in, first out'],
      ['Queue limit', queueLimit ?? 'Unlimited'],
      [
        'Required resources',
        resourceRequirements?.length ? (
          <ul>
            {resourceRequirements.map(({ resourceId, units }) => {
              const resource = resources.get(resourceId);
              return (
                <li key={resourceId}>
                  {resource?.name ?? resourceId} · {units} {resource?.unit ?? 'units'}
                </li>
              );
            })}
          </ul>
        ) : (
          'None'
        ),
      ],
      ['Opening hours', openingHours(schedule)],
      ['Automatic scaling', scalingSettings(scaling)],
    ];
  }
  const { capacity, minCapacity, maxCapacity, unit, schedule, scaling } = item.resource;
  return [
    ['Resource capacity', `${capacity} ${unit}`],
    ['Minimum resource capacity', minCapacity !== undefined ? `${minCapacity} ${unit}` : undefined],
    ['Maximum resource capacity', maxCapacity !== undefined ? `${maxCapacity} ${unit}` : undefined],
    ['Opening hours', openingHours(schedule)],
    ['Automatic scaling', scalingSettings(scaling)],
    ...resourceInfrastructureDetails(item.resource),
  ];
}

function CapacityDetails({
  item,
  particles,
  resources,
  control,
}: {
  item: CapacityItem;
  particles: ReadonlyMap<string, string>;
  resources: ReadonlyMap<string, Resource>;
  control?: StudioExploreControl;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {capacityLabel[item.type]} · {item.name}
      </summary>
      {open && (
        <dl className="studio-player-review-values">
          {capacityDetails(item, particles, resources, control).map(([label, value]) =>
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

export function StudioPlayerCapacityReview({
  model,
  controls,
}: {
  model: SimulationModel;
  controls?: readonly StudioExploreControl[];
}) {
  const [open, setOpen] = useState(false);
  const [scenarioId, setScenarioId] = useState('');
  const [page, setPage] = useState(0);
  const scenario = model.scenarios.find(({ id }) => id === scenarioId);
  const resolved = useMemo(() => {
    if (!open) return;
    const settings = scenarioId ? resolveScenario(model, scenarioId) : model;
    const items: CapacityItem[] = [
      ...settings.nodes.filter((node) => node.type === 'source' || node.type === 'work'),
      ...settings.resources.map((resource) => ({
        type: 'resource' as const,
        id: resource.id,
        name: resource.name,
        resource,
      })),
    ];
    return {
      items,
      particles: new Map(settings.particleTypes.map(({ id, name }) => [id, name])),
      resources: new Map(settings.resources.map((resource) => [resource.id, resource])),
      controls: new Map(
        (controls ?? []).flatMap((control) =>
          control.target.kind === 'edge-enabled' ? [] : [[control.target.nodeId, control] as const],
        ),
      ),
    };
  }, [open, model, scenarioId, controls]);
  if (
    !model.resources.length &&
    !model.nodes.some((node) => node.type === 'source' || node.type === 'work')
  )
    return null;

  const first = page * studioPlayerReviewPageSize;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included arrivals and capacity</summary>
      {resolved && (
        <>
          {model.scenarios.length > 0 && (
            <Field title="Capacity scenario">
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
          {scenario?.demandMultiplier !== undefined && (
            <p>Demand multiplier · {scenario.demandMultiplier}×</p>
          )}
          <StudioPlayerReviewPagePicker
            label="Capacity item page"
            count={resolved.items.length}
            page={page}
            onChange={setPage}
          />
          {resolved.items.slice(first, first + studioPlayerReviewPageSize).map((item) => (
            <CapacityDetails
              key={`${item.type}:${item.id}`}
              item={item}
              particles={resolved.particles}
              resources={resolved.resources}
              control={item.type === 'resource' ? undefined : resolved.controls.get(item.id)}
            />
          ))}
        </>
      )}
    </details>
  );
}
