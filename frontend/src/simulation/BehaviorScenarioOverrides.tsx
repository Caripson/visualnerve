import { useMemo } from 'react';
import { BehaviorParameter } from '../behaviors/BehaviorBindings';
import { getBehaviorLibrary, type BehaviorParameters } from '../behaviors/document';
import { compileBehavior } from '../behaviors/language';
import type { Graph } from '../model/types';
import type { ScenarioOverrides } from './types';

type Overrides = NonNullable<ScenarioOverrides['behaviors']>;

export function BehaviorScenarioOverrides({
  graph,
  overrides,
  change,
}: {
  graph: Graph;
  overrides: ScenarioOverrides;
  change: (overrides: ScenarioOverrides) => void;
}) {
  const library = getBehaviorLibrary(graph);
  const nodes = graph.simulation?.nodes;
  const choices = useMemo(() => {
    const workNodes = new Map(
      nodes?.filter(({ type }) => type === 'work').map((node) => [node.id, node]),
    );
    const programs = new Map(
      library.definitions.flatMap((definition) => {
        const compiled = compileBehavior(definition.source, definition.version);
        return compiled.ok && compiled.program.contexts.includes('simulation')
          ? [[definition.id, { definition, parameters: compiled.program.parameters }] as const]
          : [];
      }),
    );
    return library.bindings.flatMap((binding) => {
      const node = workNodes.get(binding.nodeId);
      const program = programs.get(binding.definitionId);
      return node && program ? [{ binding, node, ...program }] : [];
    });
  }, [library, nodes]);
  const current = overrides.behaviors ?? {};
  const available = new Set(choices.map(({ binding }) => binding.id));
  const unavailable = Object.keys(current).filter((id) => !available.has(id));
  if (!choices.length && !unavailable.length) return null;

  const update = (id: string, patch: Overrides[string]) => {
    const { behaviors: _before, ...otherOverrides } = overrides;
    const entries = Object.entries(current).filter(([bindingId]) => bindingId !== id);
    if (patch.enabled !== undefined || Object.keys(patch.parameters ?? {}).length)
      entries.push([id, patch]);
    change({
      ...otherOverrides,
      ...(entries.length ? { behaviors: Object.fromEntries(entries) } : {}),
    });
  };

  return (
    <section aria-label="Behavior scenario overrides">
      <h3>Behavior overrides</h3>
      <p>Changes apply to this scenario. Only reviewed sources can run.</p>
      {choices.map(({ binding, definition, node, parameters }) => {
        const patch = Object.hasOwn(current, binding.id) ? current[binding.id] : {};
        const setParameter = (name: string, value: BehaviorParameters[string] | undefined) => {
          const entries = Object.entries(patch.parameters ?? {}).filter(([key]) => key !== name);
          if (value !== undefined) entries.push([name, value]);
          const { parameters: _before, ...rest } = patch;
          update(binding.id, {
            ...rest,
            ...(entries.length ? { parameters: Object.fromEntries(entries) } : {}),
          });
        };
        return (
          <fieldset key={binding.id}>
            <legend>
              {definition.name} · {node.name}
            </legend>
            <label>
              Execution{' '}
              <select
                value={patch.enabled === undefined ? 'inherit' : String(patch.enabled)}
                onChange={(event) => {
                  const { enabled: _before, ...rest } = patch;
                  update(
                    binding.id,
                    event.target.value === 'inherit'
                      ? rest
                      : { ...rest, enabled: event.target.value === 'true' },
                  );
                }}
              >
                <option value="inherit">
                  Inherit ({binding.enabled ? 'enabled' : 'disabled'})
                </option>
                <option value="true">Enabled</option>
                <option value="false">Disabled</option>
              </select>
            </label>
            {parameters.map((parameter) => {
              const { name } = parameter;
              const hasOverride = Object.hasOwn(patch.parameters ?? {}, name);
              const inherited = Object.hasOwn(binding.parameters, name)
                ? binding.parameters[name]
                : parameter.defaultValue;
              return (
                <div key={name}>
                  <BehaviorParameter
                    graph={graph}
                    simulation
                    parameter={parameter}
                    value={hasOverride ? patch.parameters?.[name] : inherited}
                    onChange={(value) => setParameter(name, value)}
                  />
                  {hasOverride && (
                    <button type="button" onClick={() => setParameter(name, undefined)}>
                      Inherit {name}
                    </button>
                  )}
                </div>
              );
            })}
          </fieldset>
        );
      })}
      {unavailable.map((id) => (
        <p key={id}>
          Unavailable Behavior binding {id}.{' '}
          <button type="button" onClick={() => update(id, {})}>
            Remove override
          </button>
        </p>
      ))}
    </section>
  );
}
