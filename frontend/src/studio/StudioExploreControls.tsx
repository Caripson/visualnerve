import {
  useId,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { Field } from '../components/Field';
import { validateStudioExploreValue, type StudioExploreControl } from './document';
import { formatStudioExploreValue } from './explore-controls';
import './explore.css';

type ExploreValue = boolean | number;
type ExploreChange = void | boolean | Promise<void | boolean>;

interface StudioExploreControlsProps {
  controls: readonly StudioExploreControl[];
  values?: Readonly<Record<string, ExploreValue | undefined>>;
  onChange: (id: string, value: ExploreValue) => ExploreChange;
  status?: string;
  error?: string;
  disabled?: boolean;
  resetRevision?: number;
}

function preventInput(event: SyntheticEvent) {
  event.preventDefault();
}

function unavailableControl(disabled: boolean) {
  if (!disabled) return undefined;
  // An Explore command can temporarily disable the entire panel. Keep its active control focused.
  return {
    'aria-disabled': true,
    tabIndex: -1,
    onPointerDown: preventInput,
    onClick: preventInput,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'Tab' && event.key !== 'Escape' && !event.ctrlKey && !event.metaKey)
        preventInput(event);
    },
  };
}

function NumericControl({
  control,
  value,
  helpId,
  disabled,
  resetRevision,
  onCommit,
  onError,
}: {
  control: StudioExploreControl & {
    input: Extract<StudioExploreControl['input'], { kind: 'number' }>;
  };
  value: number;
  helpId?: string;
  disabled: boolean;
  resetRevision: number;
  onCommit: (value: number) => Promise<boolean>;
  onError: (message: string) => void;
}) {
  const [draft, setDraft] = useState<{ resetRevision: number; text: string }>();
  const proposal = draft?.resetRevision === resetRevision ? draft : undefined;
  const { input, label } = control;
  const text = proposal?.text ?? String(value);
  const numeric = text.trim() ? Number(text) : Number.NaN;
  const slider = Number.isFinite(numeric) ? numeric : value;
  const min = input.min;
  const max = input.max;

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || proposal === undefined || numeric === value) return;
    try {
      validateStudioExploreValue(control, numeric);
    } catch (issue) {
      onError(issue instanceof Error ? issue.message : 'Enter an available value.');
      return;
    }
    if (await onCommit(numeric))
      setDraft((current) => (current === proposal ? undefined : current));
  }

  function update(text: string) {
    if (disabled) return;
    onError('');
    setDraft({ resetRevision, text });
  }

  return (
    <form
      className="studio-explore-form"
      onSubmit={apply}
      noValidate
      aria-label={`${label} proposal`}
    >
      <input
        aria-label={`${label} slider`}
        aria-describedby={helpId}
        type="range"
        min={min}
        max={max}
        step={input.step}
        value={Math.min(max, Math.max(min, slider))}
        onChange={(event) => update(event.currentTarget.value)}
        {...unavailableControl(disabled || min === max)}
      />
      <div className="studio-explore-actions">
        <Field title={`${label} value`}>
          <input
            aria-describedby={helpId}
            type="number"
            min={min}
            max={max}
            step={input.step}
            value={text}
            onChange={(event) => update(event.currentTarget.value)}
            readOnly={disabled}
            {...unavailableControl(disabled)}
          />
        </Field>
        <button
          type="submit"
          {...unavailableControl(disabled || proposal === undefined || numeric === value)}
        >
          Apply {label}
        </button>
      </div>
    </form>
  );
}

function PublishedControl({
  control,
  value,
  disabled,
  resetRevision,
  onCommit,
  onError,
}: {
  control: StudioExploreControl;
  value: ExploreValue | undefined;
  disabled: boolean;
  resetRevision: number;
  onCommit: (id: string, value: ExploreValue) => Promise<boolean>;
  onError: (message: string) => void;
}) {
  const heading = useId();
  const help = useId();
  const { id, label, input } = control;
  const helpId = control.help ? help : undefined;
  const baseline = value ?? input.initial;
  let editor: ReactNode;
  if (input.kind === 'boolean') {
    editor = (
      <label className="studio-explore-check">
        <input
          aria-label={label}
          aria-describedby={helpId}
          type="checkbox"
          checked={baseline === true}
          onChange={(event) => {
            if (!disabled) void onCommit(id, event.currentTarget.checked);
          }}
          {...unavailableControl(disabled)}
        />
        <span>{baseline === true ? 'On' : 'Off'}</span>
      </label>
    );
  } else if (input.kind === 'choice') {
    const listed = input.options.some(({ value }) => value === baseline);
    editor = (
      <select
        aria-label={label}
        aria-describedby={helpId}
        value={listed ? String(baseline) : ''}
        onChange={(event) => {
          if (!disabled) void onCommit(id, Number(event.currentTarget.value));
        }}
        {...unavailableControl(disabled)}
      >
        {!listed && (
          <option value="" disabled>
            Choose an option
          </option>
        )}
        {input.options.map(({ label, value }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    );
  } else {
    const { target } = control;
    const targetId = target.kind === 'edge-enabled' ? target.edgeId : target.nodeId;
    editor = (
      <NumericControl
        key={`${target.kind}:${targetId}:${input.initial}:${input.min}:${input.max}:${input.step}`}
        control={{ ...control, input }}
        value={typeof baseline === 'number' ? baseline : input.initial}
        helpId={helpId}
        disabled={disabled}
        resetRevision={resetRevision}
        onCommit={(next) => onCommit(id, next)}
        onError={onError}
      />
    );
  }
  return (
    <article className="studio-explore-control" aria-labelledby={heading}>
      <h3 id={heading}>{label}</h3>
      {control.help && (
        <p id={help} className="studio-explore-help">
          {control.help}
        </p>
      )}
      {editor}
      <p className="studio-explore-value">
        {value === undefined ? 'Initial value' : 'Live value'}{' '}
        <output>{formatStudioExploreValue(control, baseline)}</output>
      </p>
    </article>
  );
}

export function StudioExploreControls({
  controls,
  values,
  onChange,
  status,
  error,
  disabled,
  resetRevision = 0,
}: StudioExploreControlsProps) {
  const titleId = useId();
  const [input, setInput] = useState<{
    resetRevision: number;
    pending?: boolean;
    error?: string;
  }>();
  const currentInput = input?.resetRevision === resetRevision ? input : undefined;
  const pending = input?.pending === true;

  async function commit(id: string, value: ExploreValue) {
    if (disabled || pending) return false;
    const request = { resetRevision, pending: true };
    setInput(request);
    let message: string | undefined;
    try {
      if ((await onChange(id, value)) === false) {
        message = 'The Explore value could not be applied.';
        return false;
      }
      return true;
    } catch (issue) {
      message = issue instanceof Error ? issue.message : 'The Explore value could not be applied.';
      return false;
    } finally {
      setInput((current) => (current === request ? { resetRevision, error: message } : current));
    }
  }

  const message = error || currentInput?.error;
  return (
    <section className="studio-explore studio-explore-audience" aria-labelledby={titleId}>
      <h2 id={titleId}>Explore controls</h2>
      {status && <p role="status">{status}</p>}
      {message && (
        <p role="alert" className="studio-explore-error">
          {message}
        </p>
      )}
      {controls.map((control) => (
        <PublishedControl
          key={control.id}
          control={control}
          value={values?.[control.id]}
          disabled={!!disabled || pending}
          resetRevision={resetRevision}
          onCommit={commit}
          onError={(error) => setInput({ resetRevision, error })}
        />
      ))}
    </section>
  );
}
