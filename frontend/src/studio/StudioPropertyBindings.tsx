import { Pencil, RotateCcw, Trash2, X } from 'lucide-react';
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type RefObject,
} from 'react';
import { Field } from '../components/Field';
import { stableJson } from '../history/codec';
import {
  studioTrackProperties,
  type StudioKeyframeValue,
  type StudioTrackProperty,
} from './document';
import type { StudioPropertyBindingEdit } from './property-binding-authoring';
import type {
  StudioPropertyBinding,
  StudioPropertyBindingSource,
} from './property-binding-definition';
import { useStudioDraftSave } from './useStudioDraftSave';
import './property-bindings.css';

type SourceOption = { source: StudioPropertyBindingSource; label: string };
type BindingReadback = { input: number; output: StudioKeyframeValue };

export interface StudioPropertyBindingsProps {
  spriteId: string;
  bindings: readonly StudioPropertyBinding[];
  sources: readonly SourceOption[];
  readbacks?: ReadonlyMap<string, BindingReadback>;
  snapshotAvailable?: boolean;
  allowedTargets?: readonly StudioTrackProperty[];
  disabled?: boolean;
  onEdit: (edit: StudioPropertyBindingEdit) => void | Promise<void>;
}

const properties = {
  position: 'Position',
  scale: 'Scale',
  rotation: 'Rotation',
  color: 'Color',
  opacity: 'Opacity',
} satisfies Record<StudioTrackProperty, string>;

const sourceGroups = [
  { kind: 'work', label: 'Chart work metrics' },
  { kind: 'body', label: 'Physics body values' },
] as const;

const defaults = {
  position: { kind: 'position', from: { xPx: 0, yPx: 0 }, to: { xPx: 100, yPx: 100 } },
  scale: { kind: 'scale', from: 1, to: 2 },
  rotation: { kind: 'rotation', from: 0, to: 1 },
  color: { kind: 'color', from: '#000000', to: '#ffffff' },
  opacity: { kind: 'opacity', from: 0, to: 1 },
} satisfies Record<StudioTrackProperty, StudioPropertyBinding['target']>;

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 3, useGrouping: false });

function sourceKey(source: StudioPropertyBindingSource) {
  const id = source.kind === 'work' ? source.nodeId : source.bodyId;
  return `${source.kind}:${id}:${source.metric}`;
}

function outputLabel(kind: StudioTrackProperty, value: StudioKeyframeValue) {
  if (typeof value === 'string') return value;
  if (typeof value === 'object')
    return `X ${number.format(value.xPx)} px, Y ${number.format(value.yPx)} px`;
  switch (kind) {
    case 'scale':
      return `${number.format(value)}×`;
    case 'rotation':
      return `${number.format(value)} rad`;
    case 'opacity':
      return `${number.format(value * 100)}%`;
    default:
      return number.format(value);
  }
}

function NumericField({ name, label, initial }: { name: string; label: string; initial: number }) {
  return (
    <Field title={label}>
      <input name={name} type="number" step="any" defaultValue={initial} required />
    </Field>
  );
}

function TargetFields({ target }: { target: StudioPropertyBinding['target'] }) {
  return (
    <div className="studio-property-binding-fields">
      {(['from', 'to'] as const).map((endpoint) => {
        const label = `Output ${endpoint}`;
        if (target.kind === 'position') {
          return (
            <div className="studio-property-binding-fields" key={endpoint}>
              <NumericField
                name={`${endpoint}X`}
                label={`${label} X (px)`}
                initial={target[endpoint].xPx}
              />
              <NumericField
                name={`${endpoint}Y`}
                label={`${label} Y (px)`}
                initial={target[endpoint].yPx}
              />
            </div>
          );
        }
        return target.kind === 'color' ? (
          <Field key={endpoint} title={label}>
            <input name={endpoint} type="color" defaultValue={target[endpoint]} required />
          </Field>
        ) : (
          <NumericField key={endpoint} name={endpoint} label={label} initial={target[endpoint]} />
        );
      })}
    </div>
  );
}

function readNumber(fields: FormData, name: string) {
  const raw = fields.get(name);
  if (typeof raw !== 'string' || raw.trim() === '') return;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function readTarget(kind: StudioTrackProperty, fields: FormData): StudioPropertyBinding['target'] {
  if (kind === 'position') {
    const fromX = readNumber(fields, 'fromX');
    const fromY = readNumber(fields, 'fromY');
    const toX = readNumber(fields, 'toX');
    const toY = readNumber(fields, 'toY');
    if (fromX === undefined || fromY === undefined || toX === undefined || toY === undefined)
      throw new Error('Enter both coordinates for each output.');
    return { kind, from: { xPx: fromX, yPx: fromY }, to: { xPx: toX, yPx: toY } };
  }
  if (kind === 'color') {
    const from = fields.get('from');
    const to = fields.get('to');
    if (
      typeof from !== 'string' ||
      typeof to !== 'string' ||
      !/^#[\da-f]{6}$/i.test(from) ||
      !/^#[\da-f]{6}$/i.test(to)
    )
      throw new Error('Choose a color for each output.');
    return { kind, from, to };
  }
  const from = readNumber(fields, 'from');
  const to = readNumber(fields, 'to');
  if (from === undefined || to === undefined) throw new Error('Enter two finite output values.');
  if (kind === 'scale' && (from <= 0 || to <= 0))
    throw new Error('Enter two positive scale factors.');
  if (kind === 'opacity' && (from < 0 || from > 1 || to < 0 || to > 1))
    throw new Error('Enter opacity values from 0 to 1.');
  return { kind, from, to };
}

function BindingEditor({
  editing,
  sources,
  targets,
  disabled,
  busy,
  outdated,
  saveError,
  alert,
  onClearError,
  onSave,
  onCancel,
}: {
  editing: { id: string; base?: StudioPropertyBinding };
  sources: readonly SourceOption[];
  targets: readonly StudioTrackProperty[];
  disabled?: boolean;
  busy: boolean;
  outdated: boolean;
  saveError: string;
  alert?: RefObject<HTMLParagraphElement | null>;
  onClearError: () => void;
  onSave: (binding: Omit<StudioPropertyBinding, 'spriteId'>) => void;
  onCancel: () => void;
}) {
  const { id, base } = editing;
  const picker = useRef<HTMLSelectElement>(null);
  const [pickedSource, setPickedSource] = useState(base ? sourceKey(base.source) : '');
  const [targetKind, setTargetKind] = useState<StudioTrackProperty>(
    base?.target.kind ?? (targets.includes('opacity') ? 'opacity' : (targets[0] ?? 'opacity')),
  );
  const [error, setError] = useState('');
  const selectedSource = sources.find(({ source }) => sourceKey(source) === pickedSource);
  const message = outdated
    ? 'This binding changed. Cancel and reopen it to edit the saved values.'
    : error || saveError;

  useLayoutEffect(() => {
    picker.current?.focus();
  }, []);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || busy || outdated) return;
    setError('');
    onClearError();
    if (!selectedSource || !targets.includes(targetKind)) {
      setError('Choose an available source and target property.');
      return;
    }
    const fields = new FormData(event.currentTarget);
    const min = readNumber(fields, 'min');
    const max = readNumber(fields, 'max');
    if (min === undefined || max === undefined || min >= max) {
      setError('Enter a source minimum smaller than the source maximum.');
      return;
    }
    try {
      const target = readTarget(targetKind, fields);
      onSave({ id, source: selectedSource.source, min, max, target });
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Could not save this binding.');
    }
  }

  return (
    <form
      aria-label={base ? 'Edit property binding' : 'New property binding'}
      className="studio-property-binding-editor"
      noValidate
      onSubmit={save}
      onChange={() => {
        setError('');
        onClearError();
      }}
    >
      <fieldset disabled={disabled || busy || outdated}>
        <Field title="Source value">
          <select
            ref={picker}
            value={pickedSource}
            onChange={(event) => setPickedSource(event.target.value)}
          >
            <option value="">Choose a source</option>
            {pickedSource && !selectedSource && (
              <option value={pickedSource} disabled>
                Unavailable source
              </option>
            )}
            {sourceGroups.map(({ kind, label }) => {
              const choices = sources.filter(({ source }) => source.kind === kind);
              return (
                choices.length > 0 && (
                  <optgroup key={kind} label={label}>
                    {choices.map(({ source, label: name }) => (
                      <option key={sourceKey(source)} value={sourceKey(source)}>
                        {name}
                      </option>
                    ))}
                  </optgroup>
                )
              );
            })}
          </select>
        </Field>
        <Field title="Target property">
          <select
            value={targetKind}
            onChange={(event) => setTargetKind(event.target.value as StudioTrackProperty)}
          >
            {studioTrackProperties.map((property) => (
              <option key={property} value={property} disabled={!targets.includes(property)}>
                {properties[property]}
              </option>
            ))}
          </select>
        </Field>
        <div className="studio-property-binding-fields">
          <NumericField name="min" label="Source minimum" initial={base?.min ?? 0} />
          <NumericField name="max" label="Source maximum" initial={base?.max ?? 1} />
        </div>
        <TargetFields
          key={targetKind}
          target={base?.target.kind === targetKind ? base.target : defaults[targetKind]}
        />
      </fieldset>
      {message && (
        <p ref={alert} role="alert" tabIndex={-1} className="studio-property-binding-error">
          {message}
        </p>
      )}
      <div className="studio-property-binding-actions">
        <button type="submit" disabled={disabled || busy || outdated}>
          Save binding
        </button>
        <button type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function StudioPropertyBindings({
  spriteId,
  bindings,
  sources,
  readbacks,
  snapshotAvailable,
  allowedTargets = studioTrackProperties,
  disabled,
  onEdit,
}: StudioPropertyBindingsProps) {
  const title = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const removeTrigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef<'edit' | 'remove' | 'heading'>(undefined);
  const [editing, setEditing] = useState<{
    id: string;
    spriteId: string;
    base?: StudioPropertyBinding;
  }>();
  const [removal, setRemoval] = useState<StudioPropertyBinding>();
  const { alert, clearError, error, save, saving } = useStudioDraftSave(
    'The property binding could not be saved.',
  );
  const busy = saving || !!removal;
  const active = editing?.spriteId === spriteId ? editing : undefined;
  const openTargets = allowedTargets.filter(
    (kind) =>
      !bindings.some((binding) => binding.target.kind === kind && binding.id !== active?.id),
  );
  const freeTarget = allowedTargets.some(
    (kind) => !bindings.some((item) => item.target.kind === kind),
  );
  const outdated =
    !saving &&
    !!active?.base &&
    stableJson(active.base) !== stableJson(bindings.find(({ id }) => id === active.id) ?? null);
  const savedRemoval = removal && bindings.find(({ id }) => id === removal.id);
  const removalChanged = !!savedRemoval && stableJson(savedRemoval) !== stableJson(removal);

  useLayoutEffect(() => {
    if (busy || !restoreFocus.current) return;
    const button =
      restoreFocus.current === 'edit'
        ? trigger.current
        : restoreFocus.current === 'remove'
          ? removeTrigger.current
          : undefined;
    restoreFocus.current = undefined;
    (button?.isConnected && !button.disabled ? button : heading.current)?.focus();
  }, [active, busy]);

  function begin(event: MouseEvent<HTMLButtonElement>, base?: StudioPropertyBinding) {
    trigger.current = event.currentTarget;
    clearError();
    setEditing({ id: base?.id ?? crypto.randomUUID(), spriteId, base });
  }

  function close() {
    restoreFocus.current = 'edit';
    setEditing(undefined);
    clearError();
  }

  function remove(binding: StudioPropertyBinding) {
    void save(
      async () => {
        setRemoval(binding);
        await onEdit({ kind: 'remove', binding });
      },
      () => {
        restoreFocus.current = 'heading';
        setRemoval(undefined);
        setEditing((current) => (current?.id === binding.id ? undefined : current));
      },
    );
  }

  return (
    <section
      className="studio-property-bindings"
      aria-labelledby={title}
      aria-busy={saving || undefined}
    >
      <header className="studio-property-binding-header">
        <h3 ref={heading} id={title} tabIndex={-1}>
          Property bindings
        </h3>
        <button
          type="button"
          disabled={disabled || busy || !freeTarget || !sources.length}
          onClick={(event) => begin(event)}
        >
          Add binding
        </button>
      </header>
      <a
        href="/help/studio-recipes/#bind-a-sprite-to-a-model-value"
        target="_blank"
        rel="noreferrer"
      >
        Binding help
      </a>
      {!sources.length && !bindings.length && !disabled && (
        <p>No Chart work metrics or physics body values are available.</p>
      )}
      {bindings.length > 0 && (
        <ul className="studio-property-binding-list">
          {bindings.map((binding) => {
            const { id, min, max, source, target } = binding;
            const name = properties[target.kind];
            const label = sources.find(
              (choice) => sourceKey(choice.source) === sourceKey(source),
            )?.label;
            const readback = readbacks?.get(id);
            return (
              <li key={id}>
                <header className="studio-property-binding-header">
                  <h4>{name}</h4>
                  <div className="studio-property-binding-actions">
                    <button
                      type="button"
                      className="studio-action-icon"
                      aria-label={`Edit ${name} binding`}
                      title={`Edit ${name} binding`}
                      disabled={disabled || busy || active?.id === id}
                      onClick={(event) => begin(event, binding)}
                    >
                      <Pencil size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="studio-action-icon danger"
                      aria-label={`Remove ${name} binding`}
                      title={`Remove ${name} binding`}
                      disabled={disabled || busy}
                      onClick={(event) => {
                        removeTrigger.current = event.currentTarget;
                        remove(binding);
                      }}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                </header>
                <p title={sourceKey(source)}>{label ?? 'Unavailable source'}</p>
                <dl>
                  <dt>Source range</dt>
                  <dd>
                    {number.format(min)} → {number.format(max)}
                  </dd>
                  <dt>Output range</dt>
                  <dd>
                    {outputLabel(target.kind, target.from)} → {outputLabel(target.kind, target.to)}
                  </dd>
                  {readback && (
                    <>
                      <dt>Current source value</dt>
                      <dd>{number.format(readback.input)}</dd>
                      <dt>Current output</dt>
                      <dd>{outputLabel(target.kind, readback.output)}</dd>
                    </>
                  )}
                </dl>
                {!readback && label && (
                  <p>{snapshotAvailable ? 'Unavailable' : 'Waiting for a run'}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {removal && error && (
        <div className="studio-property-binding-actions">
          <p ref={alert} role="alert" tabIndex={-1} className="studio-property-binding-error">
            {removalChanged
              ? 'This binding changed. Discard the removal and review it again.'
              : error}
          </p>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Retry binding removal"
            title="Retry binding removal"
            disabled={disabled || saving || removalChanged}
            onClick={() => remove(removal)}
          >
            <RotateCcw size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Discard binding removal"
            title="Discard binding removal"
            disabled={saving}
            onClick={() => {
              restoreFocus.current = 'remove';
              setRemoval(undefined);
              clearError();
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      {active && (
        <BindingEditor
          key={active.id}
          editing={active}
          sources={sources}
          targets={openTargets}
          disabled={disabled}
          busy={busy}
          outdated={outdated}
          alert={removal ? undefined : alert}
          saveError={removal ? '' : error}
          onClearError={clearError}
          onSave={(binding) =>
            void save(
              async () =>
                onEdit({ kind: 'save', binding: { ...binding, spriteId }, original: active.base }),
              close,
            )
          }
          onCancel={close}
        />
      )}
    </section>
  );
}
