import { Trash2 } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Field } from '../components/Field';
import { stableJson } from '../history/codec';
import type { Graph } from '../model/types';
import { validateStudioExploreControl, type StudioExploreControl } from './document';
import {
  getStudioExploreControlRemovalIssue,
  getStudioExploreTargetIssue,
  type StudioExploreControlEdit,
} from './explore-controls';
import { useStudioDraftSave } from './useStudioDraftSave';
import './explore.css';

type Target = StudioExploreControl['target'];
type Input = StudioExploreControl['input'];
type NumberDraft = {
  kind: 'number';
  initial: string;
  min: string;
  max: string;
  step: string;
};
type ChoiceDraft = {
  kind: 'choice';
  initialId: string;
  options: { id: string; label: string; value: string }[];
};
type InputDraft = Extract<Input, { kind: 'boolean' }> | NumberDraft | ChoiceDraft;
type ControlDraft = Omit<StudioExploreControl, 'target' | 'input'> & {
  targetKey: string;
  input: InputDraft;
};
type TargetOption = { target: Target; key: string; label: string; baseline: boolean | number };

interface StudioExploreEditorProps {
  graph: Graph;
  controls: readonly StudioExploreControl[];
  onEdit: (change: StudioExploreControlEdit) => void | Promise<void>;
  disabled?: boolean;
}

const targetGroups = [
  ['edge-enabled', 'Connections'],
  ['source-rate', 'Source rates'],
  ['work-capacity', 'Work capacity'],
] as const;

function targetKey(target: Target) {
  return `${target.kind}:${target.kind === 'edge-enabled' ? target.edgeId : target.nodeId}`;
}

function targetOptions(graph: Graph): TargetOption[] {
  const model = graph.simulation;
  if (!model) return [];
  const nodeNames = new Map(model.nodes.map(({ id, name }) => [id, name || id]));
  const edgeLabels = new Map(graph.edges.map(({ id, label }) => [id, label?.trim()]));
  const options: TargetOption[] = model.edges.map(({ id, sourceNodeId, targetNodeId }) => {
    const target = { kind: 'edge-enabled', edgeId: id } as const;
    const endpoints = `${nodeNames.get(sourceNodeId) ?? sourceNodeId} → ${nodeNames.get(targetNodeId) ?? targetNodeId}`;
    const label = edgeLabels.get(id);
    return {
      target,
      key: targetKey(target),
      label: label ? `${label} · ${endpoints}` : endpoints,
      baseline: true,
    };
  });
  for (const node of model.nodes) {
    if (node.type !== 'source' && node.type !== 'work') continue;
    const target = {
      kind: node.type === 'source' ? 'source-rate' : 'work-capacity',
      nodeId: node.id,
    } as const;
    options.push({
      target,
      key: targetKey(target),
      label: nodeNames.get(node.id) ?? node.id,
      baseline: node.type === 'source' ? (node.source.ratePerHour ?? 0) : node.work.capacity,
    });
  }
  const counts = new Map<string, number>();
  for (const { target, label } of options) {
    const key = `${target.kind}:${label}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const option of options) {
    const { target, label } = option;
    if ((counts.get(`${target.kind}:${label}`) ?? 0) > 1) {
      const id = target.kind === 'edge-enabled' ? target.edgeId : target.nodeId;
      option.label = `${label} (${id})`;
    }
  }
  return options.sort((a, b) => a.label.localeCompare(b.label));
}

function inputDraft(input: Input): InputDraft {
  if (input.kind === 'boolean') return { ...input };
  if (input.kind === 'number') {
    return {
      kind: 'number',
      initial: String(input.initial),
      min: String(input.min),
      max: String(input.max),
      step: String(input.step),
    };
  }
  const options = input.options.map(({ label, value }) => ({
    id: String(value),
    label,
    value: String(value),
  }));
  return { kind: 'choice', initialId: String(input.initial), options };
}

function controlDraft(control: StudioExploreControl): ControlDraft {
  const { target, input, ...fields } = control;
  return { ...fields, targetKey: targetKey(target), input: inputDraft(input) };
}

function numberDefault(option: TargetOption, baseline = option.baseline): NumberDraft {
  const initial =
    typeof baseline === 'number' && Number.isFinite(baseline) && baseline >= 0 ? baseline : 0;
  const step = option.target.kind === 'work-capacity' || Number.isInteger(initial) ? 1 : 0.1;
  const upper = Math.max(initial, step) + step;
  const max =
    option.target.kind === 'work-capacity' ? Math.min(Number.MAX_SAFE_INTEGER, upper) : upper;
  return {
    kind: 'number',
    initial: String(initial),
    min: String(Number.isInteger(initial / step) ? 0 : initial),
    max: String(max),
    step: String(step),
  };
}

function defaultInput(option: TargetOption): InputDraft {
  return typeof option.baseline === 'boolean'
    ? { kind: 'boolean', initial: option.baseline }
    : numberDefault(option);
}

function numericValue(text: string) {
  return text.trim() ? Number(text) : Number.NaN;
}

function toInput(draft: InputDraft): Input {
  if (draft.kind === 'boolean') return draft;
  if (draft.kind === 'number') {
    return {
      kind: 'number',
      initial: numericValue(draft.initial),
      min: numericValue(draft.min),
      max: numericValue(draft.max),
      step: numericValue(draft.step),
    };
  }
  return {
    kind: 'choice',
    initial: numericValue(draft.options.find(({ id }) => id === draft.initialId)?.value ?? ''),
    options: draft.options.map(({ label, value }) => ({
      label: label.trim(),
      value: numericValue(value),
    })),
  };
}

function ExploreChoices({
  input,
  onChange,
}: {
  input: ChoiceDraft;
  onChange: (input: ChoiceDraft) => void;
}) {
  return (
    <div className="studio-explore-form">
      {input.options.map((option, index) => {
        const suffix = index + 1;
        const edit = (values: Partial<Pick<typeof option, 'label' | 'value'>>) => {
          onChange({
            ...input,
            options: input.options.map((entry) =>
              entry.id === option.id ? { ...entry, ...values } : entry,
            ),
          });
        };
        return (
          <div className="studio-explore-fields studio-explore-choice" key={option.id}>
            <Field title={`Choice ${suffix} label`}>
              <input
                value={option.label}
                onChange={(event) => edit({ label: event.currentTarget.value })}
              />
            </Field>
            <Field title={`Choice ${suffix} value`}>
              <input
                type="number"
                step="any"
                value={option.value}
                onChange={(event) => edit({ value: event.currentTarget.value })}
              />
            </Field>
            <button
              type="button"
              className="studio-action-icon"
              aria-label={`Remove choice ${suffix}`}
              title={`Remove choice ${suffix}`}
              onClick={() => {
                const options = input.options.filter(({ id }) => id !== option.id);
                onChange({
                  ...input,
                  options,
                  initialId:
                    option.id === input.initialId ? (options[0]?.id ?? '') : input.initialId,
                });
              }}
              disabled={input.options.length === 1}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <Field title="Initial value">
        <select
          value={input.initialId}
          onChange={(event) => onChange({ ...input, initialId: event.currentTarget.value })}
        >
          {input.options.map(({ id, label }, index) => (
            <option key={id} value={id}>
              {label.trim() || `Choice ${index + 1}`}
            </option>
          ))}
        </select>
      </Field>
      <div>
        <button
          type="button"
          onClick={() => {
            const id = crypto.randomUUID();
            onChange({ ...input, options: [...input.options, { id, label: '', value: '' }] });
          }}
        >
          Add choice
        </button>
      </div>
    </div>
  );
}

const numberFields = [
  ['initial', 'Initial value'],
  ['min', 'Minimum'],
  ['max', 'Maximum'],
  ['step', 'Step'],
] as const;

export function StudioExploreEditor({
  graph,
  controls,
  onEdit,
  disabled,
}: StudioExploreEditorProps) {
  const titleId = useId();
  const [selectedId, setSelectedId] = useState('');
  const [editing, setEditing] = useState<{ draft: ControlDraft; base?: StudioExploreControl }>();
  const [confirmRemoval, setConfirmRemoval] = useState<StudioExploreControl>();
  const {
    alert,
    clearError,
    error,
    save: commit,
    saving: busy,
  } = useStudioDraftSave('The Explore control could not be saved.');
  const addButton = useRef<HTMLButtonElement>(null);
  const labelField = useRef<HTMLInputElement>(null);
  const controlPicker = useRef<HTMLSelectElement>(null);
  const removeTrigger = useRef<HTMLButtonElement>(null);
  const dismissRemove = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef<'picker' | 'remove'>(undefined);
  const options = useMemo(() => targetOptions(graph), [graph.edges, graph.simulation]);
  const selected = controls.find(({ id }) => id === selectedId) ?? controls[0];
  const reviewedControl = confirmRemoval ?? selected;
  const draft = editing?.draft ?? (reviewedControl && controlDraft(reviewedControl));
  const saved = draft && controls.find(({ id }) => id === draft.id);
  const savedId = saved?.id;
  const removalIssue = useMemo(
    () =>
      confirmRemoval && savedId ? getStudioExploreControlRemovalIssue(graph, savedId) : undefined,
    [confirmRemoval, graph, savedId],
  );
  const removalChanged =
    !!confirmRemoval && !busy && stableJson(confirmRemoval) !== stableJson(saved);
  const baseChanged =
    !!editing?.base &&
    !busy &&
    editing.base !== saved &&
    stableJson(editing.base) !== (saved && stableJson(saved));
  const taken = new Map(controls.map(({ id, target }) => [targetKey(target), id]));
  const unavailable = (key: string) => taken.has(key) && taken.get(key) !== draft?.id;
  const option = options.find(({ key }) => key === draft?.targetKey);
  const newControlId = editing && !editing.base ? editing.draft.id : undefined;

  useLayoutEffect(() => {
    if (newControlId) labelField.current?.focus();
  }, [newControlId]);

  useLayoutEffect(() => {
    if (confirmRemoval) dismissRemove.current?.focus();
  }, [confirmRemoval]);

  useLayoutEffect(() => {
    if (busy || !restoreFocus.current) return;
    const target =
      restoreFocus.current === 'remove' ? removeTrigger.current : controlPicker.current;
    (target ?? addButton.current)?.focus();
    restoreFocus.current = undefined;
  }, [confirmRemoval, busy, editing]);

  const begin = () => {
    clearError();
    setConfirmRemoval(undefined);
    setEditing({
      draft: {
        id: crypto.randomUUID(),
        label: '',
        help: '',
        unit: '',
        targetKey: '',
        input: { kind: 'boolean', initial: true },
      },
    });
  };

  function update(patch: Partial<ControlDraft>) {
    if (!draft) return;
    clearError();
    setEditing({ draft: { ...draft, ...patch }, base: editing ? editing.base : selected });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !editing || disabled || busy || baseChanged || confirmRemoval) return;
    void commit(
      async () => {
        if (!option || unavailable(option.key))
          throw new Error('Choose an available model target.');
        const control: StudioExploreControl = {
          id: draft.id,
          label: draft.label.trim(),
          help: draft.help.trim(),
          unit: draft.unit.trim(),
          target: option.target,
          input: toInput(draft.input),
        };
        validateStudioExploreControl(control, 'exploreControl');
        const targetIssue = getStudioExploreTargetIssue(graph, control);
        if (targetIssue) throw new Error(targetIssue);
        await onEdit({ kind: 'save', control, original: editing.base });
      },
      () => {
        restoreFocus.current = 'picker';
        setSelectedId(draft.id);
        setEditing(undefined);
      },
    );
  }

  function remove() {
    if (!confirmRemoval || disabled || busy || removalChanged || removalIssue) return;
    void commit(
      async () => onEdit({ kind: 'remove', control: confirmRemoval }),
      () => {
        restoreFocus.current = 'picker';
        setSelectedId('');
        setEditing(undefined);
        setConfirmRemoval(undefined);
      },
    );
  }

  const availableTarget = options.some(({ key }) => !taken.has(key));
  const targetIssue =
    saved && draft?.targetKey === targetKey(saved.target)
      ? getStudioExploreTargetIssue(graph, saved)
      : undefined;
  const message = baseChanged
    ? 'This control changed. Cancel these edits to load the saved control.'
    : error || targetIssue;
  const input = draft?.input;

  return (
    <section className="studio-explore" aria-labelledby={titleId} aria-busy={busy || undefined}>
      <h2 id={titleId}>Explore authoring</h2>
      <div className="studio-explore-actions">
        {controls.length > 0 && (
          <Field title="Explore control">
            <select
              ref={controlPicker}
              disabled={disabled || busy}
              value={saved?.id ?? ''}
              onChange={(event) => {
                setSelectedId(event.currentTarget.value);
                setEditing(undefined);
                setConfirmRemoval(undefined);
                clearError();
              }}
            >
              {draft && !saved && (
                <option value="" disabled>
                  {editing?.base ? 'Unavailable control' : 'New control'}
                </option>
              )}
              {controls.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        )}
        <button
          ref={addButton}
          type="button"
          disabled={disabled || busy || (!!editing && !editing.base) || !availableTarget}
          onClick={begin}
        >
          Add control
        </button>
      </div>
      {!options.length && !draft && (
        <p>Add a simulation connection, Source, or Work card to author an Explore control.</p>
      )}
      {message && !removalChanged && !removalIssue && (
        <p ref={alert} role="alert" tabIndex={-1} className="studio-explore-error">
          {message}
        </p>
      )}
      {draft && input && (
        <form
          className="studio-explore-form"
          aria-label="Explore control settings"
          onSubmit={save}
          noValidate
        >
          <fieldset className="studio-explore-form" disabled={disabled || busy || !!confirmRemoval}>
            <Field title="Control label">
              <input
                ref={labelField}
                value={draft.label}
                required
                onChange={(event) => update({ label: event.currentTarget.value })}
              />
            </Field>
            <div className="studio-explore-fields">
              <Field title="Help">
                <input
                  value={draft.help}
                  onChange={(event) => update({ help: event.currentTarget.value })}
                />
              </Field>
              <Field title="Unit">
                <input
                  value={draft.unit}
                  onChange={(event) => update({ unit: event.currentTarget.value })}
                />
              </Field>
            </div>
            <Field title="Model target">
              <select
                value={draft.targetKey}
                required
                onChange={(event) => {
                  const next = options.find(({ key }) => key === event.currentTarget.value);
                  if (next) update({ targetKey: next.key, input: defaultInput(next) });
                }}
              >
                <option value="" disabled>
                  Choose a model target
                </option>
                {draft.targetKey && !option && (
                  <option value={draft.targetKey} disabled>
                    Unavailable model target
                  </option>
                )}
                {targetGroups.map(([kind, label]) => {
                  const group = options.filter(({ target }) => target.kind === kind);
                  return (
                    group.length > 0 && (
                      <optgroup key={kind} label={label}>
                        {group.map(({ key, label }) => (
                          <option key={key} value={key} disabled={unavailable(key)}>
                            {label}
                          </option>
                        ))}
                      </optgroup>
                    )
                  );
                })}
              </select>
            </Field>
            {option && input.kind === 'boolean' && (
              <Field title="Initial value">
                <select
                  value={input.initial ? 'on' : 'off'}
                  onChange={(event) =>
                    update({
                      input: { kind: 'boolean', initial: event.currentTarget.value === 'on' },
                    })
                  }
                >
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </select>
              </Field>
            )}
            {option && input.kind !== 'boolean' && (
              <>
                <Field title="Input type">
                  <select
                    value={input.kind}
                    onChange={(event) => {
                      if (event.currentTarget.value === 'choice' && input.kind === 'number') {
                        const id = crypto.randomUUID();
                        update({
                          input: {
                            kind: 'choice',
                            initialId: id,
                            options: [{ id, label: '', value: input.initial }],
                          },
                        });
                      } else if (input.kind === 'choice') {
                        const initial = input.options.find(
                          ({ id }) => id === input.initialId,
                        )?.value;
                        update({
                          input: numberDefault(
                            option,
                            initial && initial.trim() ? Number(initial) : option.baseline,
                          ),
                        });
                      }
                    }}
                  >
                    <option value="number">Number</option>
                    <option value="choice">Labelled choices</option>
                  </select>
                </Field>
                {input.kind === 'number' ? (
                  <div className="studio-explore-fields">
                    {numberFields.map(([key, title]) => (
                      <Field key={key} title={title}>
                        <input
                          type="number"
                          step="any"
                          required
                          value={input[key]}
                          onChange={(event) =>
                            update({ input: { ...input, [key]: event.currentTarget.value } })
                          }
                        />
                      </Field>
                    ))}
                  </div>
                ) : (
                  <ExploreChoices input={input} onChange={(next) => update({ input: next })} />
                )}
              </>
            )}
            <div className="studio-explore-actions">
              <button type="submit" disabled={!editing || baseChanged}>
                Save control
              </button>
              {editing && (
                <button
                  type="button"
                  onClick={() => {
                    restoreFocus.current = 'picker';
                    setEditing(undefined);
                    clearError();
                  }}
                >
                  Cancel edits
                </button>
              )}
              {saved && (
                <button
                  ref={removeTrigger}
                  type="button"
                  disabled={baseChanged}
                  onClick={() => {
                    setConfirmRemoval(saved);
                    clearError();
                  }}
                >
                  Remove control
                </button>
              )}
            </div>
          </fieldset>
          {confirmRemoval && (
            <div
              className="studio-explore-confirm"
              role="group"
              aria-label="Confirm control removal"
            >
              {removalChanged ? (
                <p ref={alert} role="alert" tabIndex={-1}>
                  The saved Explore control changed. Review it again before removing it.
                </p>
              ) : removalIssue ? (
                <p ref={alert} role="alert" tabIndex={-1}>
                  {removalIssue.message}
                </p>
              ) : (
                <p>Remove {confirmRemoval.label} from Explore?</p>
              )}
              <div className="studio-explore-actions">
                <button
                  type="button"
                  disabled={busy || disabled || removalChanged || !!removalIssue}
                  onClick={remove}
                >
                  Confirm control removal
                </button>
                <button
                  ref={dismissRemove}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    restoreFocus.current = 'remove';
                    setConfirmRemoval(undefined);
                    clearError();
                  }}
                >
                  Keep control
                </button>
              </div>
            </div>
          )}
        </form>
      )}
    </section>
  );
}
