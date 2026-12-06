import { useMemo, useState } from 'react';
import { resolveScenario } from '../simulation/schema';
import type { ParticleType, SimulationModel } from '../simulation/types';
import {
  StudioPlayerReviewPagePicker,
  studioPlayerReviewPageSize,
} from './StudioPlayerReviewPagePicker';

type AttributeValue = NonNullable<ParticleType['attributes']>[string];
type Attributes = Record<string, AttributeValue | null | undefined>;
type ParticleAttributes = { typeId: string; values: Attributes | null };
type AttributesGroup = {
  label: string;
  scenarioId?: string;
  particles: ParticleAttributes[];
};
type SourceIdentity = { id: string; name: string };

function attributeGroups(model: SimulationModel) {
  const groups: AttributesGroup[] = [];
  const base = model.particleTypes.flatMap(({ id, attributes }) =>
    attributes && Object.keys(attributes).length ? [{ typeId: id, values: attributes }] : [],
  );
  if (base.length) groups.push({ label: 'Base scenario', particles: base });

  for (const { id, name, overrides } of model.scenarios) {
    const particles: ParticleAttributes[] = [];
    for (const [typeId, patch] of Object.entries(overrides.particleTypes ?? {})) {
      const values = patch?.attributes;
      if (values === null || (values && Object.keys(values).length))
        particles.push({ typeId, values });
    }
    if (particles.length)
      groups.push({ label: `Scenario override · ${name}`, scenarioId: id, particles });
  }
  return groups;
}

function particleSources(model: SimulationModel) {
  const sources = new Map<string, SourceIdentity[]>();
  for (const node of model.nodes) {
    if (node.type !== 'source') continue;
    const id = node.source.particleTypeId;
    const identity = { id: node.id, name: node.name };
    const group = sources.get(id);
    if (group) group.push(identity);
    else sources.set(id, [identity]);
  }
  return sources;
}

function ParticleAttributesReview({
  group,
  typeId,
  name,
  sources,
  values,
}: {
  group: string;
  typeId: string;
  name: string;
  sources: readonly SourceIdentity[];
  values: Attributes | null;
}) {
  const [page, setPage] = useState(0);
  const entries = useMemo(
    () => Object.entries(values ?? {}).filter(([, value]) => value !== undefined),
    [values],
  );
  const start = page * studioPlayerReviewPageSize;
  return (
    <div>
      <p>
        <strong>{name}</strong> · <code>{typeId}</code>
      </p>
      {sources.length > 0 && (
        <p>Source nodes · {sources.map(({ id, name }) => `${name} (${id})`).join(', ')}</p>
      )}
      {values === null ? (
        <p>Clears all attributes</p>
      ) : (
        <>
          <StudioPlayerReviewPagePicker
            label={`${name} attribute page`}
            count={entries.length}
            page={page}
            onChange={setPage}
          />
          <dl aria-label={`${group} · ${name} attributes`} style={{ whiteSpace: 'pre-wrap' }}>
            {entries.slice(start, start + studioPlayerReviewPageSize).map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>
                  {value === null ? 'Clears the attribute' : <code>{JSON.stringify(value)}</code>}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  );
}

function ParticleAttributeGroup({
  group,
  model,
}: {
  group: AttributesGroup;
  model: SimulationModel;
}) {
  const [open, setOpen] = useState(false);
  const { label, scenarioId, particles } = group;
  const entities = useMemo(() => {
    if (!open) return;
    const resolved = scenarioId === undefined ? model : resolveScenario(model, scenarioId);
    return {
      names: new Map(resolved.particleTypes.map(({ id, name }) => [id, name])),
      sources: particleSources(resolved),
    };
  }, [open, model, scenarioId]);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{label}</summary>
      {open &&
        entities &&
        particles.map(({ typeId, values }) => (
          <ParticleAttributesReview
            key={typeId}
            group={label}
            typeId={typeId}
            name={entities.names.get(typeId) ?? typeId}
            sources={entities.sources.get(typeId) ?? []}
            values={values}
          />
        ))}
    </details>
  );
}

export function StudioPlayerParticleAttributesReview({ model }: { model: SimulationModel }) {
  const [open, setOpen] = useState(false);
  const groups = useMemo(() => attributeGroups(model), [model]);
  if (!groups.length) return null;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included particle attributes</summary>
      {open &&
        groups.map((group) => (
          <ParticleAttributeGroup
            key={group.scenarioId === undefined ? 'base' : `scenario:${group.scenarioId}`}
            group={group}
            model={model}
          />
        ))}
    </details>
  );
}
