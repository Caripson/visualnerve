import { useId, useState } from 'react';
import type { SpriteInstance } from './document';
import type { StudioPhysicsMaterialChange, StudioShape } from './physics-authoring';
import {
  studioPhysicsLimits,
  type StudioPhysicsBody,
  type StudioPhysicsSettings,
} from './physics-definition';
import type { StudioPhysicsBodyState } from './physics-runtime';
import './physics-inspector.css';

interface StudioPhysicsInspectorProps {
  sprite: SpriteInstance;
  shape?: StudioShape;
  body?: StudioPhysicsBody;
  settings?: StudioPhysicsSettings;
  state?: StudioPhysicsBodyState;
  disabled?: boolean;
  onEnable: (spriteId: string) => void;
  onUpdateBody: (bodyId: string, changes: StudioPhysicsMaterialChange) => void;
  onUpdateGravity: (gravityMps2: number) => void;
}

function PhysicsNumber({
  label,
  value,
  limits,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  limits: readonly [number, number];
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const errorId = useId();
  const [draft, setDraft] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  const [min, max] = limits;

  const commit = (input: HTMLInputElement) => {
    if (draft === undefined || disabled) return;
    const number = input.valueAsNumber;
    if (!Number.isFinite(number) || number < min || number > max) {
      setInvalid(true);
      return;
    }
    setDraft(undefined);
    setInvalid(false);
    if (number !== value) onChange(number);
  };

  return (
    <div className="studio-physics-field">
      <label>
        {label}
        <input
          type="number"
          min={min}
          max={max}
          step="any"
          value={draft ?? value}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          onChange={(event) => {
            setDraft(event.currentTarget.value);
            setInvalid(false);
          }}
          onBlur={(event) => commit(event.currentTarget)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              event.stopPropagation();
              commit(event.currentTarget);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setDraft(undefined);
              setInvalid(false);
            }
          }}
        />
      </label>
      {invalid && (
        <small className="studio-physics-error" role="alert" id={errorId}>
          Enter a value from {min} to {max}.
        </small>
      )}
    </div>
  );
}

const decimal = new Intl.NumberFormat('en', { maximumFractionDigits: 3, useGrouping: false });
const quantity = (value: number) => decimal.format(Math.abs(value) < 0.0005 ? 0 : value);

export function StudioPhysicsInspector({
  sprite,
  shape,
  body,
  settings,
  state,
  disabled = false,
  onEnable,
  onUpdateBody,
  onUpdateGravity,
}: StudioPhysicsInspectorProps) {
  const heading = useId();
  const linked = body?.id === sprite.bodyId ? body : undefined;
  if (!linked && !shape) return null;
  const dynamic = linked ? linked.type === 'dynamic' : shape === 'circle';
  const live = state?.id === linked?.id ? state : undefined;

  return (
    <section className="studio-physics-inspector" aria-labelledby={heading}>
      <h3 id={heading}>Physics</h3>
      <p className="studio-physics-kind">
        <strong>{dynamic ? 'Dynamic circle' : 'Static rectangle'}</strong>
        {settings && <span>{quantity(settings.pixelsPerMetre)} px/m</span>}
      </p>
      {!linked ? (
        <button type="button" disabled={disabled} onClick={() => onEnable(sprite.id)}>
          Enable physics
        </button>
      ) : (
        <>
          <div className="studio-physics-fields" key={linked.id}>
            {linked.type === 'dynamic' && (
              <PhysicsNumber
                label="Mass (kg)"
                value={linked.massKg}
                limits={studioPhysicsLimits.massKg}
                disabled={disabled}
                onChange={(massKg) => onUpdateBody(linked.id, { massKg })}
              />
            )}
            {settings && (
              <PhysicsNumber
                label="Gravity (m/s²)"
                value={settings.gravityMps2}
                limits={studioPhysicsLimits.gravityMps2}
                disabled={disabled}
                onChange={onUpdateGravity}
              />
            )}
            <PhysicsNumber
              label="Restitution (bounce)"
              value={linked.restitution}
              limits={studioPhysicsLimits.restitution}
              disabled={disabled}
              onChange={(restitution) => onUpdateBody(linked.id, { restitution })}
            />
            <PhysicsNumber
              label="Friction"
              value={linked.friction}
              limits={studioPhysicsLimits.friction}
              disabled={disabled}
              onChange={(friction) => onUpdateBody(linked.id, { friction })}
            />
            {linked.type === 'dynamic' && (
              <PhysicsNumber
                label="Linear damping (1/s)"
                value={linked.linearDamping}
                limits={studioPhysicsLimits.damping}
                disabled={disabled}
                onChange={(linearDamping) => onUpdateBody(linked.id, { linearDamping })}
              />
            )}
          </div>
          {live && (
            <dl className="studio-live-body" aria-label="Live physics values">
              <dt>Position (m)</dt>
              <dd>
                <span aria-label="Body X (m)">{quantity(live.pose.xM)}</span>,{' '}
                <span aria-label="Body Y (m)">{quantity(live.pose.yM)}</span>
              </dd>
              <dt>Rotation (rad)</dt>
              <dd>
                <span aria-label="Body rotation (rad)">{quantity(live.pose.rotationRad)}</span>
              </dd>
              <dt>Velocity (m/s)</dt>
              <dd>
                <span aria-label="Body X velocity (m/s)">{quantity(live.velocity.xMps)}</span>,{' '}
                <span aria-label="Body Y velocity (m/s)">{quantity(live.velocity.yMps)}</span>
              </dd>
            </dl>
          )}
        </>
      )}
    </section>
  );
}
