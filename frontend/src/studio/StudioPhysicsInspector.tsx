import { RotateCcw, RotateCw } from 'lucide-react';
import { useCallback, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { SpriteInstance } from './document';
import type {
  StudioPhysicsBodyChange,
  StudioPhysicsSettingsChange,
  StudioShape,
  StudioSpritePhysicsEdit,
} from './physics-authoring';
import {
  studioPhysicsDefaultCollision,
  studioPhysicsDefaultImpactThresholdNs,
  studioPhysicsLimits,
  studioPhysicsPixelsPerMetre,
  validateStudioPhysicsCommand,
  type StudioPhysicsBody,
  type StudioPhysicsCommand,
  type StudioPhysicsSettings,
} from './physics-definition';
import type { StudioPhysicsBodyState } from './physics-runtime';
import { useStudioDraftSave } from './useStudioDraftSave';
import './physics-inspector.css';

type PhysicsSender = (command: StudioPhysicsCommand) => void;

interface StudioPhysicsInspectorProps {
  sprite?: SpriteInstance;
  shape?: StudioShape | 'image';
  body?: StudioPhysicsBody;
  settings?: StudioPhysicsSettings;
  liveBody?: StudioPhysicsBody;
  live?: StudioPhysicsBodyState;
  running?: boolean;
  disabled?: boolean;
  onSaveSpritePhysics?: (edit: StudioSpritePhysicsEdit) => Promise<void>;
  bodyChoices?: readonly { id: string; label: string }[];
  onBodyLinkCommit?: (previousBodyId: string | null, bodyId: string | null) => void;
  onUpdateBody: (body: StudioPhysicsBody, changes: StudioPhysicsBodyChange) => Promise<void>;
  onUpdateSettings: (
    world: StudioPhysicsSettings,
    changes: StudioPhysicsSettingsChange,
  ) => Promise<void>;
  onPhysicsCommand?: PhysicsSender;
  showCollider?: boolean;
  onToggleCollider?: () => void;
  onRemoveSavedBody?: () => void;
}

function PhysicsRecovery({
  label,
  disabled,
  retry,
  discard,
}: {
  label: string;
  disabled: boolean;
  retry: () => void;
  discard: () => void;
}) {
  return (
    <div className="studio-physics-recovery">
      <button
        type="button"
        aria-label={`Retry ${label}`}
        title={`Retry ${label}`}
        disabled={disabled}
        onClick={retry}
      >
        <RotateCw size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={`Discard ${label} draft`}
        title={`Discard ${label} draft`}
        disabled={disabled}
        onClick={discard}
      >
        <RotateCcw size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

function PhysicsNumber({
  label,
  value,
  limits,
  disabled,
  integer = false,
  describedBy,
  onChange,
}: {
  label: string;
  value: number;
  limits: readonly [number, number];
  disabled: boolean;
  integer?: boolean;
  describedBy?: string;
  onChange: (value: number) => Promise<void>;
}) {
  const errorId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<{ value: string; submit: typeof onChange }>();
  const [invalid, setInvalid] = useState(false);
  const { clearError, error, save, saving } = useStudioDraftSave(
    'The physics value could not be saved.',
  );
  const [min, max] = limits;

  const discard = () => {
    setDraft(undefined);
    setInvalid(false);
    clearError();
  };
  const commit = (input: HTMLInputElement) => {
    if (!draft || disabled || saving) return;
    const number = input.valueAsNumber;
    if (
      !Number.isFinite(number) ||
      number < min ||
      number > max ||
      (integer && !Number.isInteger(number))
    ) {
      setInvalid(true);
      return;
    }
    if (number === value) {
      discard();
      return;
    }
    setInvalid(false);
    void save(
      () => draft.submit(number),
      () => setDraft(undefined),
    );
  };
  return (
    <div className="studio-physics-field">
      <label>
        {label}
        <input
          ref={field}
          type="number"
          min={min}
          max={max}
          step={integer ? 1 : 'any'}
          value={draft?.value ?? value}
          disabled={disabled}
          readOnly={saving}
          aria-busy={saving || undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={
            [describedBy, (invalid || error) && errorId].filter(Boolean).join(' ') || undefined
          }
          onChange={(event) => {
            // A remote save can update the displayed body while this field is still being edited.
            setDraft({ value: event.currentTarget.value, submit: draft?.submit ?? onChange });
            setInvalid(false);
            clearError();
          }}
          onBlur={(event) => {
            if (!error) commit(event.currentTarget);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              event.stopPropagation();
              commit(event.currentTarget);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              if (!saving) discard();
            }
          }}
        />
      </label>
      {invalid && (
        <small className="studio-physics-error" role="alert" id={errorId}>
          Enter {integer ? 'a whole number' : 'a value'} from {min} to {max}.
        </small>
      )}
      {error && (
        <>
          <small className="studio-physics-error" role="alert" id={errorId}>
            {error}
          </small>
          <PhysicsRecovery
            label={label}
            disabled={disabled}
            retry={() => {
              if (field.current) {
                field.current.focus();
                commit(field.current);
              }
            }}
            discard={() => {
              field.current?.focus();
              discard();
            }}
          />
        </>
      )}
    </div>
  );
}

const decimal = new Intl.NumberFormat('en', { maximumFractionDigits: 3, useGrouping: false });
const quantity = (value: number) => decimal.format(Math.abs(value) < 0.0005 ? 0 : value);

const zeroVelocity = { xMps: 0, yMps: 0, angularRadps: 0 };
const presets = {
  Ball: {
    type: 'dynamic',
    collider: { kind: 'circle' },
    collision: { sensor: false },
    restitution: 0.7,
    friction: 0.3,
    massKg: 1,
    linearDamping: 0,
    angularDamping: 0,
    velocity: zeroVelocity,
  },
  'Fixed floor': {
    type: 'static',
    collider: { kind: 'rectangle' },
    collision: { sensor: false },
    restitution: 0,
    friction: 0.3,
  },
  'Moving platform': {
    type: 'kinematic',
    collider: { kind: 'rectangle' },
    collision: { sensor: false },
    restitution: 0,
    friction: 0.3,
    velocity: { ...zeroVelocity, xMps: 1 },
  },
} satisfies Record<string, StudioPhysicsBodyChange>;

const bodyTypeNames = {
  dynamic: 'Dynamic',
  static: 'Static',
  kinematic: 'Kinematic',
} as const;

const commandFields = {
  impulse: { name: 'Impulse', unit: 'N·s', limits: studioPhysicsLimits.impulseNs },
  force: { name: 'Force', unit: 'N', limits: studioPhysicsLimits.forceN },
  velocity: { name: 'Velocity', unit: 'm/s', limits: studioPhysicsLimits.linearVelocityMps },
} as const;

type ForceTrigger =
  | { kind: 'pointer'; pointerId: number; button: HTMLButtonElement }
  | { kind: 'key'; key: ' ' | 'Enter' };

function HeldForce({ body, onCommand }: { body: StudioPhysicsBody; onCommand: PhysicsSender }) {
  const [x, setX] = useState('0');
  const [y, setY] = useState('0');
  const [error, setError] = useState('');
  const [pressed, setPressed] = useState(false);
  const active = useRef<{
    forceId: string;
    bodyId: string;
    send: PhysicsSender;
    trigger: ForceTrigger;
  }>(undefined);
  const help = useId();
  const [min, max] = studioPhysicsLimits.forceN;

  const release = useCallback((mounted = true) => {
    const hold = active.current;
    if (!hold) return;
    active.current = undefined;
    if (mounted) setPressed(false);
    try {
      hold.send({ kind: 'force-stop', bodyId: hold.bodyId, forceId: hold.forceId });
    } catch (issue) {
      if (mounted)
        setError(issue instanceof Error ? issue.message : 'The held force could not be released.');
    }
    if (hold.trigger.kind === 'pointer') {
      const { button, pointerId } = hold.trigger;
      try {
        if (button.hasPointerCapture?.(pointerId)) button.releasePointerCapture(pointerId);
      } catch {
        // The pointer can be gone before the DOM subtree is unmounted.
      }
    }
  }, []);

  useLayoutEffect(() => {
    const pointerRelease = (event: PointerEvent) => {
      const trigger = active.current?.trigger;
      if (trigger?.kind === 'pointer' && trigger.pointerId === event.pointerId) release();
    };
    const cancel = () => release();
    window.addEventListener('pointerup', pointerRelease, true);
    window.addEventListener('pointercancel', pointerRelease, true);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('pointerup', pointerRelease, true);
      window.removeEventListener('pointercancel', pointerRelease, true);
      window.removeEventListener('blur', cancel);
      release(false);
    };
  }, [release]);

  function start(trigger: ForceTrigger) {
    if (active.current) return;
    const forceId = crypto.randomUUID();
    const command: StudioPhysicsCommand = {
      kind: 'force-start',
      bodyId: body.id,
      forceId,
      x: parsePhysicsNumber(x),
      y: parsePhysicsNumber(y),
    };
    try {
      validateStudioPhysicsCommand(command, [body]);
      if (trigger.kind === 'pointer') trigger.button.setPointerCapture?.(trigger.pointerId);
      active.current = { forceId, bodyId: body.id, send: onCommand, trigger };
      onCommand(command);
      if (active.current?.forceId === forceId) {
        setPressed(true);
        setError('');
      }
    } catch (issue) {
      release();
      setError(issue instanceof Error ? issue.message : 'Enter a valid held force.');
    }
  }

  return (
    <div
      className="studio-physics-command studio-physics-hold"
      role="group"
      aria-label="Held force"
    >
      <div className="studio-physics-fields">
        <label className="studio-physics-choice">
          Held force X (N)
          <input
            type="number"
            min={min}
            max={max}
            step="any"
            value={x}
            onChange={(event) => {
              setX(event.currentTarget.value);
              setError('');
            }}
          />
        </label>
        <label className="studio-physics-choice">
          Held force Y (N)
          <input
            type="number"
            min={min}
            max={max}
            step="any"
            value={y}
            onChange={(event) => {
              setY(event.currentTarget.value);
              setError('');
            }}
          />
        </label>
      </div>
      <button
        type="button"
        aria-pressed={pressed}
        aria-describedby={help}
        onPointerDown={(event) => {
          if (event.button !== 0 || event.isPrimary === false) return;
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          start({ kind: 'pointer', pointerId: event.pointerId, button: event.currentTarget });
        }}
        onLostPointerCapture={(event) => {
          const trigger = active.current?.trigger;
          if (trigger?.kind === 'pointer' && trigger.pointerId === event.pointerId) release();
        }}
        onBlur={() => release()}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' && active.current) {
            event.preventDefault();
            event.stopPropagation();
            release();
          } else if (event.key === ' ' || event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) start({ kind: 'key', key: event.key });
          }
        }}
        onKeyUp={(event) => {
          const trigger = active.current?.trigger;
          if (trigger?.kind !== 'key' || trigger.key !== event.key) return;
          event.preventDefault();
          event.stopPropagation();
          release();
        }}
      >
        Hold force
      </button>
      <p className="studio-physics-help" id={help}>
        Keep the button pressed, or hold Space or Enter. Release to stop the force.
      </p>
      {error && (
        <p className="studio-physics-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function parsePhysicsNumber(text: string) {
  return text.trim() ? Number(text) : Number.NaN;
}

function PhysicsCommandForm({
  body,
  live,
  onCommand,
}: {
  body: Exclude<StudioPhysicsBody, { type: 'static' }>;
  live: StudioPhysicsBodyState;
  onCommand: PhysicsSender;
}) {
  const [kind, setKind] = useState<keyof typeof commandFields>(
    body.type === 'kinematic' ? 'velocity' : 'impulse',
  );
  const [xDraft, setX] = useState<string>();
  const [yDraft, setY] = useState<string>();
  const [angular, setAngular] = useState('');
  const [error, setError] = useState('');
  const help = useId();
  const { name, unit, limits } = commandFields[kind];
  const x = xDraft ?? String(kind === 'velocity' ? live.velocity.xMps : 0);
  const y = yDraft ?? String(kind === 'velocity' ? live.velocity.yMps : 0);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const components = { bodyId: body.id, x: parsePhysicsNumber(x), y: parsePhysicsNumber(y) };
    const command: StudioPhysicsCommand =
      kind === 'velocity'
        ? { ...components, kind, ...(angular.trim() && { angularRadps: Number(angular) }) }
        : { ...components, kind };
    try {
      validateStudioPhysicsCommand(command, [body]);
      setError('');
      onCommand(command);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Enter a valid physics command.');
    }
  }

  return (
    <form
      className="studio-physics-command"
      aria-label="Live physics command"
      onSubmit={apply}
      noValidate
    >
      {body.type === 'dynamic' && (
        <label className="studio-physics-choice">
          Live command
          <select
            value={kind}
            onChange={(event) => {
              setKind(event.currentTarget.value === 'force' ? 'force' : 'impulse');
              setX(undefined);
              setY(undefined);
              setError('');
            }}
          >
            <option value="impulse">Impulse</option>
            <option value="force">Force</option>
          </select>
        </label>
      )}
      <div className="studio-physics-fields">
        <label className="studio-physics-choice">
          {name} X ({unit})
          <input
            type="number"
            min={limits[0]}
            max={limits[1]}
            step="any"
            required
            value={x}
            aria-describedby={help}
            onChange={(event) => {
              setX(event.currentTarget.value);
              setError('');
            }}
          />
        </label>
        <label className="studio-physics-choice">
          {name} Y ({unit})
          <input
            type="number"
            min={limits[0]}
            max={limits[1]}
            step="any"
            required
            value={y}
            aria-describedby={help}
            onChange={(event) => {
              setY(event.currentTarget.value);
              setError('');
            }}
          />
        </label>
        {kind === 'velocity' && (
          <label className="studio-physics-choice">
            Angular velocity (rad/s)
            <input
              type="number"
              min={studioPhysicsLimits.angularVelocityRadps[0]}
              max={studioPhysicsLimits.angularVelocityRadps[1]}
              step="any"
              value={angular}
              aria-describedby={help}
              onChange={(event) => {
                setAngular(event.currentTarget.value);
                setError('');
              }}
            />
          </label>
        )}
      </div>
      <p className="studio-physics-help" id={help}>
        {kind === 'force' && 'Force applies for one physics step.'}
        {kind === 'impulse' && 'Each application adds one impulse.'}
        {kind === 'velocity' && 'Leave angular velocity empty to keep its current value.'}
      </p>
      {error && (
        <p className="studio-physics-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit">{kind === 'velocity' ? 'Set velocity' : `Apply ${kind}`}</button>
    </form>
  );
}

export function StudioPhysicsInspector({
  sprite,
  shape,
  body,
  settings,
  liveBody,
  live,
  running = false,
  disabled = false,
  onSaveSpritePhysics,
  bodyChoices,
  onBodyLinkCommit,
  onUpdateBody,
  onUpdateSettings,
  onPhysicsCommand,
  showCollider,
  onToggleCollider,
  onRemoveSavedBody,
}: StudioPhysicsInspectorProps) {
  const heading = useId();
  const dampingHelp = useId();
  const linkPicker = useRef<HTMLSelectElement>(null);
  const enableButton = useRef<HTMLButtonElement>(null);
  const [bodyAction, setBodyAction] = useState<{
    label: string;
    description?: string;
    submit: () => Promise<void>;
    onCommit?: () => void;
    focus?: () => void;
  }>();
  const actionSave = useStudioDraftSave('The physics change could not be saved.');
  const linked = !sprite || body?.id === sprite.bodyId ? body : undefined;
  const runtime = liveBody ?? linked;
  const canEnable = !!sprite && !!shape && !!onSaveSpritePhysics;
  const canLink = !!sprite && !!bodyChoices?.length && !!onSaveSpritePhysics;
  if (!runtime && (sprite ? !canEnable && !canLink : !settings)) return null;
  const active = live?.id === runtime?.id ? live : undefined;
  const definition = linked ?? runtime;
  const name = definition
    ? `${bodyTypeNames[definition.type]} ${definition.collider.kind}`
    : shape === 'circle'
      ? 'Dynamic circle'
      : shape
        ? 'Static rectangle'
        : undefined;
  const collision = linked?.collision ?? studioPhysicsDefaultCollision;

  function submitBodyAction(draft: NonNullable<typeof bodyAction>) {
    if (disabled || actionSave.saving) return;
    setBodyAction(draft);
    void actionSave.save(draft.submit, () => {
      draft.onCommit?.();
      setBodyAction(undefined);
    });
  }

  function changeBody(label: string, changes: StudioPhysicsBodyChange) {
    if (linked) submitBodyAction({ label, submit: () => onUpdateBody(linked, changes) });
  }

  const gravityField = settings && (
    <PhysicsNumber
      key={settings.id}
      label="Gravity (m/s²)"
      value={settings.gravityMps2}
      limits={studioPhysicsLimits.gravityMps2}
      disabled={disabled}
      onChange={(gravityMps2) => onUpdateSettings(settings, { gravityMps2 })}
    />
  );
  const impactField = settings && (
    <PhysicsNumber
      key={settings.id}
      label="Impact threshold (N·s)"
      value={settings.impactThresholdNs ?? studioPhysicsDefaultImpactThresholdNs}
      limits={studioPhysicsLimits.impactThresholdNs}
      disabled={disabled}
      onChange={(impactThresholdNs) => onUpdateSettings(settings, { impactThresholdNs })}
    />
  );
  const colliderToggle = onToggleCollider && (
    <label className="studio-physics-check">
      <input type="checkbox" checked={!!showCollider} onChange={onToggleCollider} />
      Show collider
    </label>
  );

  return (
    <section className="studio-physics-inspector" aria-labelledby={heading}>
      <h3 id={heading}>{sprite || definition ? 'Physics' : 'World settings'}</h3>
      <a href="/help/studio-recipes/#physics-for-drawn-objects" target="_blank" rel="noreferrer">
        Physics help
      </a>
      <p className="studio-physics-kind">
        {name && (sprite || definition) && <strong>{name}</strong>}
        {settings && <span>{quantity(settings.pixelsPerMetre)} px/m</span>}
      </p>
      {bodyAction && actionSave.error && (
        <div>
          <p ref={actionSave.alert} tabIndex={-1} role="alert" className="studio-physics-error">
            {bodyAction.description ?? bodyAction.label}. {actionSave.error}
          </p>
          <PhysicsRecovery
            label={bodyAction.label}
            disabled={disabled}
            retry={() => {
              bodyAction.focus?.();
              submitBodyAction(bodyAction);
            }}
            discard={() => {
              bodyAction.focus?.();
              setBodyAction(undefined);
              actionSave.clearError();
            }}
          />
        </div>
      )}
      {actionSave.saving && (
        <p className="studio-physics-help" role="status">
          Saving physics change…
        </p>
      )}
      {canLink && (
        <label className="studio-physics-choice">
          Linked physics body
          <select
            ref={linkPicker}
            value={sprite.bodyId ?? ''}
            disabled={disabled}
            aria-disabled={actionSave.saving || undefined}
            onChange={(event) => {
              const { value, selectedOptions } = event.currentTarget;
              const bodyId = value || null;
              const previousBodyId = sprite.bodyId ?? null;
              submitBodyAction({
                label: 'physics body link',
                description: bodyId
                  ? `Link to ${selectedOptions[0].label}`
                  : 'Release the body link',
                submit: () =>
                  onSaveSpritePhysics({
                    kind: 'link',
                    spriteId: sprite.id,
                    previousBodyId,
                    bodyId,
                  }),
                onCommit: () => onBodyLinkCommit?.(previousBodyId, bodyId),
                focus: () => linkPicker.current?.focus({ preventScroll: true }),
              });
            }}
          >
            <option value="">No body</option>
            {bodyChoices.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      {!linked ? (
        runtime ? (
          <>
            <p className="studio-physics-help">This body is available only in the current run.</p>
            {colliderToggle}
          </>
        ) : canEnable ? (
          <button
            ref={enableButton}
            type="button"
            disabled={disabled || actionSave.saving}
            onClick={() => {
              const request: StudioSpritePhysicsEdit = {
                kind: 'enable',
                expected: sprite,
                shape,
                pixelsPerMetre: settings?.pixelsPerMetre ?? studioPhysicsPixelsPerMetre,
                bodyId: crypto.randomUUID(),
              };
              submitBodyAction({
                label: 'enabling physics',
                description: 'Enable physics',
                submit: () => onSaveSpritePhysics(request),
                focus: () => enableButton.current?.focus({ preventScroll: true }),
              });
            }}
          >
            Enable physics
          </button>
        ) : sprite ? null : (
          <fieldset className="studio-physics-fields" disabled={disabled}>
            {gravityField}
            {impactField}
          </fieldset>
        )
      ) : (
        <>
          {!sprite && (
            <fieldset className="studio-physics-pose" disabled={disabled} key={`${linked.id}:pose`}>
              <legend>Initial body pose</legend>
              <p className="studio-physics-help">
                Positive Y points up. Positive rotation is counterclockwise.
              </p>
              <div className="studio-physics-fields">
                <PhysicsNumber
                  label="Start X (m)"
                  value={linked.pose.xM}
                  limits={studioPhysicsLimits.positionM}
                  disabled={disabled}
                  onChange={(xM) => onUpdateBody(linked, { pose: { xM } })}
                />
                <PhysicsNumber
                  label="Start Y (m)"
                  value={linked.pose.yM}
                  limits={studioPhysicsLimits.positionM}
                  disabled={disabled}
                  onChange={(yM) => onUpdateBody(linked, { pose: { yM } })}
                />
                <PhysicsNumber
                  label="Start rotation (rad)"
                  value={linked.pose.rotationRad}
                  limits={studioPhysicsLimits.rotationRad}
                  disabled={disabled}
                  onChange={(rotationRad) => onUpdateBody(linked, { pose: { rotationRad } })}
                />
              </div>
            </fieldset>
          )}
          <fieldset className="studio-physics-fields" disabled={disabled} key={`${linked.id}:body`}>
            <label className="studio-physics-choice">
              Body type
              <select
                value={linked.type}
                disabled={actionSave.saving}
                onChange={(event) => {
                  const type = event.currentTarget.value as StudioPhysicsBody['type'];
                  changeBody(`${bodyTypeNames[type]} body type`, { type });
                }}
              >
                <option value="dynamic">Dynamic</option>
                <option value="static">Static</option>
                <option value="kinematic">Kinematic</option>
              </select>
            </label>
            <label className="studio-physics-choice">
              Collider shape
              <select
                value={linked.collider.kind}
                disabled={actionSave.saving}
                onChange={(event) => {
                  const kind = event.currentTarget.value === 'circle' ? 'circle' : 'rectangle';
                  changeBody(`Collider shape (${kind})`, { collider: { kind } });
                }}
              >
                <option value="circle">Circle</option>
                <option value="rectangle">Rectangle</option>
              </select>
            </label>
            <label className="studio-physics-choice">
              Physics preset
              <select
                value=""
                disabled={actionSave.saving}
                onChange={(event) => {
                  const preset = event.currentTarget.value as keyof typeof presets;
                  if (Object.hasOwn(presets, preset))
                    changeBody(`${preset} preset`, presets[preset]);
                }}
              >
                <option value="" disabled>
                  Choose preset
                </option>
                {Object.keys(presets).map((preset) => (
                  <option key={preset}>{preset}</option>
                ))}
              </select>
            </label>
            {linked.type === 'dynamic' && (
              <PhysicsNumber
                label="Mass (kg)"
                value={linked.massKg}
                limits={studioPhysicsLimits.massKg}
                disabled={disabled}
                onChange={(massKg) => onUpdateBody(linked, { massKg })}
              />
            )}
            {gravityField}
            <PhysicsNumber
              label="Restitution (bounce)"
              value={linked.restitution}
              limits={studioPhysicsLimits.restitution}
              disabled={disabled}
              onChange={(restitution) => onUpdateBody(linked, { restitution })}
            />
            <PhysicsNumber
              label="Friction"
              value={linked.friction}
              limits={studioPhysicsLimits.friction}
              disabled={disabled}
              onChange={(friction) => onUpdateBody(linked, { friction })}
            />
            {linked.collider.kind === 'circle' ? (
              <PhysicsNumber
                label="Collider radius (m)"
                value={linked.collider.radiusM}
                limits={studioPhysicsLimits.colliderM}
                disabled={disabled}
                onChange={(radiusM) =>
                  onUpdateBody(linked, { collider: { kind: 'circle', radiusM } })
                }
              />
            ) : (
              <>
                <PhysicsNumber
                  label="Collider width (m)"
                  value={linked.collider.widthM}
                  limits={studioPhysicsLimits.colliderM}
                  disabled={disabled}
                  onChange={(widthM) =>
                    onUpdateBody(linked, { collider: { kind: 'rectangle', widthM } })
                  }
                />
                <PhysicsNumber
                  label="Collider height (m)"
                  value={linked.collider.heightM}
                  limits={studioPhysicsLimits.colliderM}
                  disabled={disabled}
                  onChange={(heightM) =>
                    onUpdateBody(linked, { collider: { kind: 'rectangle', heightM } })
                  }
                />
              </>
            )}
          </fieldset>
          {colliderToggle}
          {shape === 'image' && (
            <p className="studio-physics-help">
              The collider spans the selected circle or rectangle, including transparent pixels.
            </p>
          )}
          {linked.type !== 'static' && (
            <details
              className="studio-physics-details"
              open={linked.type === 'kinematic' || undefined}
            >
              <summary>{linked.type === 'kinematic' ? 'Initial velocity' : 'Motion'}</summary>
              <p className="studio-physics-help">
                {linked.type === 'kinematic'
                  ? 'This body follows its set velocity. Positive Y points up.'
                  : 'Positive Y points up. Switching from Static starts at rest.'}
              </p>
              <div className="studio-physics-fields" key={`${linked.id}:${linked.type}`}>
                <PhysicsNumber
                  label="Initial X velocity (m/s)"
                  value={linked.velocity.xMps}
                  limits={studioPhysicsLimits.linearVelocityMps}
                  disabled={disabled}
                  onChange={(xMps) => onUpdateBody(linked, { velocity: { xMps } })}
                />
                <PhysicsNumber
                  label="Initial Y velocity (m/s)"
                  value={linked.velocity.yMps}
                  limits={studioPhysicsLimits.linearVelocityMps}
                  disabled={disabled}
                  onChange={(yMps) => onUpdateBody(linked, { velocity: { yMps } })}
                />
                <PhysicsNumber
                  label="Initial angular velocity (rad/s)"
                  value={linked.velocity.angularRadps}
                  limits={studioPhysicsLimits.angularVelocityRadps}
                  disabled={disabled}
                  onChange={(angularRadps) => onUpdateBody(linked, { velocity: { angularRadps } })}
                />
                {linked.type === 'dynamic' && (
                  <>
                    <PhysicsNumber
                      label="Linear damping (1/s)"
                      value={linked.linearDamping}
                      limits={studioPhysicsLimits.damping}
                      disabled={disabled}
                      describedBy={dampingHelp}
                      onChange={(linearDamping) => onUpdateBody(linked, { linearDamping })}
                    />
                    <PhysicsNumber
                      label="Angular damping (1/s)"
                      value={linked.angularDamping}
                      limits={studioPhysicsLimits.damping}
                      disabled={disabled}
                      describedBy={dampingHelp}
                      onChange={(angularDamping) => onUpdateBody(linked, { angularDamping })}
                    />
                  </>
                )}
              </div>
              {linked.type === 'dynamic' && (
                <p className="studio-physics-help" id={dampingHelp}>
                  Damping slows motion and spin over time. Larger values slow them faster.
                </p>
              )}
            </details>
          )}
          <details className="studio-physics-details" key={`${linked.id}:collision`}>
            <summary>Collision settings</summary>
            <div className="studio-physics-fields">
              <PhysicsNumber
                label="Category bits"
                value={collision.categoryBits}
                limits={studioPhysicsLimits.collisionBits}
                integer
                disabled={disabled}
                onChange={(categoryBits) => onUpdateBody(linked, { collision: { categoryBits } })}
              />
              <PhysicsNumber
                label="Mask bits"
                value={collision.maskBits}
                limits={studioPhysicsLimits.collisionBits}
                integer
                disabled={disabled}
                onChange={(maskBits) => onUpdateBody(linked, { collision: { maskBits } })}
              />
              {impactField}
            </div>
            <label className="studio-physics-check">
              <input
                type="checkbox"
                checked={!!collision.sensor}
                disabled={disabled || actionSave.saving}
                onChange={(event) =>
                  changeBody('Sensor', { collision: { sensor: event.currentTarget.checked } })
                }
              />
              Sensor
            </label>
            <p className="studio-physics-help">
              Bodies collide when each category shares a bit with the other body’s mask. Sensors let
              bodies pass through and report overlaps. The impact threshold applies to the whole
              project.
            </p>
          </details>
        </>
      )}
      {active && (
        <dl className="studio-live-body" aria-label="Live physics values">
          <dt>Position (m)</dt>
          <dd>
            <span aria-label="Body X (m)">{quantity(active.pose.xM)}</span>,{' '}
            <span aria-label="Body Y (m)">{quantity(active.pose.yM)}</span>
          </dd>
          <dt>Rotation (rad)</dt>
          <dd>
            <span aria-label="Body rotation (rad)">{quantity(active.pose.rotationRad)}</span>
          </dd>
          <dt>Velocity (m/s)</dt>
          <dd>
            <span aria-label="Body X velocity (m/s)">{quantity(active.velocity.xMps)}</span>,{' '}
            <span aria-label="Body Y velocity (m/s)">{quantity(active.velocity.yMps)}</span>
          </dd>
        </dl>
      )}
      {runtime && onPhysicsCommand && (
        <button
          type="button"
          onClick={() => onPhysicsCommand({ kind: active ? 'remove' : 'add', bodyId: runtime.id })}
        >
          {active ? 'Remove body' : 'Add body'}
        </button>
      )}
      {active && runtime && runtime.type !== 'static' && onPhysicsCommand && (
        <PhysicsCommandForm
          key={`${runtime.id}:${runtime.type}`}
          body={runtime}
          live={active}
          onCommand={onPhysicsCommand}
        />
      )}
      {active && running && runtime?.type === 'dynamic' && onPhysicsCommand && (
        <HeldForce key={runtime.id} body={runtime} onCommand={onPhysicsCommand} />
      )}
      {onRemoveSavedBody && (
        <button type="button" disabled={disabled} onClick={onRemoveSavedBody}>
          Remove saved body
        </button>
      )}
    </section>
  );
}
