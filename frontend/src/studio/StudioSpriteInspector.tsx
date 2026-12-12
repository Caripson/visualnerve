import { LocateFixed, Plus, Trash2 } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import type { BehaviorDefinition } from '../behaviors/document';
import { Field } from '../components/Field';
import { useI18n } from '../i18n';
import type { GraphNode } from '../model/types';
import { statusLabel } from '../ui/editor-labels';
import type { StudioSpriteChanges, StudioSpriteGroupChanges } from './authoring';
import type {
  CastMember,
  SpriteInstance,
  StudioBehaviorInstance,
  StudioTrackProperty,
} from './document';
import { isHexColor, isStudioSpriteColorEditable } from './document';
import type { StudioRenderedSpriteProperties } from './sprite-properties';
import './sprite-inspector.css';

export interface StudioSpriteInspectorProps {
  sprite: SpriteInstance;
  member: CastMember;
  alternateCastMembers?: readonly CastMember[];
  node?: GraphNode;
  onUpdate: (changes: StudioSpriteChanges) => void;
  onRevealNode: (id: string) => void;
  onAddToScore?: () => void;
  scorePlacementPending?: boolean;
  onRemove?: () => void;
  instances?: readonly StudioBehaviorInstance[];
  definitions?: readonly BehaviorDefinition[];
  stageLayers?: ReactNode;
  behaviorEditor?: ReactNode;
  propertyBindings?: ReactNode;
  renderedProperties?: StudioRenderedSpriteProperties | null;
  colorDisabled?: boolean;
}

const renderedPropertyLabels: readonly [StudioTrackProperty, string][] = [
  ['position', 'Position'],
  ['rotation', 'Rotation'],
  ['scale', 'Scale'],
  ['color', 'Fill or tint'],
  ['opacity', 'Opacity'],
];

const sourceLabels: Record<
  StudioRenderedSpriteProperties['sources'][StudioTrackProperty]['kind'],
  string
> = {
  static: 'Static',
  animation: 'Animation',
  behavior: 'Behavior',
  physics: 'Physics',
  binding: 'Binding',
};

const renderedNumber = new Intl.NumberFormat('en', {
  maximumFractionDigits: 3,
  useGrouping: false,
});
const castNameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function RenderedProperties({ properties }: { properties: StudioRenderedSpriteProperties | null }) {
  const heading = useId();
  return (
    <section aria-labelledby={heading}>
      <h3 id={heading}>Rendered properties</h3>
      {properties ? (
        <table className="studio-inspector-rendered" aria-labelledby={heading}>
          <thead>
            <tr>
              <th scope="col">Property</th>
              <th scope="col">Value</th>
              <th scope="col">Source</th>
            </tr>
          </thead>
          <tbody>
            {renderedPropertyLabels.map(([property, label]) => {
              const { kind, id } = properties.sources[property];
              return (
                <tr key={property}>
                  <th scope="row">{label}</th>
                  <td>{renderedValue(property, properties)}</td>
                  <td title={id}>{sourceLabels[kind]}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p>Inactive on Stage</p>
      )}
    </section>
  );
}

function renderedValue(property: StudioTrackProperty, properties: StudioRenderedSpriteProperties) {
  const { transform, scale, color, colorFallback, opacity } = properties;
  switch (property) {
    case 'position':
      return (
        <>
          <span className="studio-inspector-coordinate">
            X {renderedNumber.format(transform.xPx)} px
          </span>{' '}
          <span className="studio-inspector-coordinate">
            Y {renderedNumber.format(transform.yPx)} px
          </span>
        </>
      );
    case 'rotation':
      return `${renderedNumber.format(transform.rotationRad)} rad`;
    case 'scale':
      return `${renderedNumber.format(scale)}×`;
    case 'color':
      return color ? (
        <>
          <span
            className="studio-inspector-color"
            style={{ backgroundColor: color }}
            aria-hidden="true"
          />{' '}
          {color}
        </>
      ) : colorFallback === 'original' ? (
        'Original'
      ) : (
        'Theme default'
      );
    case 'opacity':
      return `${renderedNumber.format(opacity * 100)}%`;
  }
}

const geometry: readonly {
  field: keyof SpriteInstance['transform'];
  label: string;
  step: number;
  positive?: boolean;
}[] = [
  { field: 'xPx', label: 'X (px)', step: 1 },
  { field: 'yPx', label: 'Y (px)', step: 1 },
  { field: 'widthPx', label: 'Width (px)', step: 1, positive: true },
  { field: 'heightPx', label: 'Height (px)', step: 1, positive: true },
  { field: 'rotationRad', label: 'Rotation (rad)', step: 0.01 },
];

function EditField<T extends string | number>({
  label,
  value,
  type = typeof value === 'number' ? 'number' : 'text',
  placeholder,
  invalid,
  parse,
  onCommit,
  disabled,
  min,
  max,
  step,
}: {
  label: string;
  value: T | undefined;
  type?: 'text' | 'number';
  placeholder?: string;
  invalid: string;
  parse: (input: HTMLInputElement) => T | undefined;
  onCommit: (value: T) => void;
  disabled?: boolean;
  min?: number;
  max?: number;
  step?: number;
}) {
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState(false);
  const errorId = useId();
  const commit = (input: HTMLInputElement) => {
    if (draft === undefined || disabled) return;
    const next = parse(input);
    if (next === undefined) {
      setError(true);
      return;
    }
    setDraft(undefined);
    setError(false);
    if (next !== value) onCommit(next);
  };

  return (
    <div className="studio-inspector-field">
      <Field title={label}>
        <input
          type={type}
          value={draft ?? value ?? ''}
          placeholder={placeholder}
          disabled={disabled}
          min={min}
          max={max}
          step={step}
          aria-invalid={error || undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            setDraft(event.currentTarget.value);
            setError(false);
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
              setError(false);
            }
          }}
        />
      </Field>
      {error && (
        <small id={errorId} role="alert" className="studio-inspector-error">
          {invalid}
        </small>
      )}
    </div>
  );
}

function SpriteColorField({
  content,
  color,
  disabled,
  onUpdate,
}: {
  content: CastMember['content'];
  color?: string;
  disabled: boolean;
  onUpdate: StudioSpriteInspectorProps['onUpdate'];
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [fieldRevision, setFieldRevision] = useState(0);
  const shape = content.kind === 'shape';
  const label = shape ? 'Sprite fill' : 'Sprite tint';
  const inherited = shape ? (content.style?.fill ?? 'Theme default') : 'Original colors';
  const swatch = (color ?? (isHexColor(inherited) ? inherited : '#ffffff')).toLowerCase();
  const canReset = color !== undefined && !disabled;

  useLayoutEffect(() => {
    if (picker.current) picker.current.value = swatch;
  }, [swatch]);

  useEffect(() => {
    const input = picker.current;
    if (!input) return;
    // Native color panels emit input events while sampling. Save only their final change.
    const commit = () => {
      const next = input.value;
      if (disabled || next === color?.toLowerCase() || !isHexColor(next)) return;
      setFieldRevision((revision) => revision + 1);
      onUpdate({ color: next });
    };
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, [color, disabled, onUpdate]);

  return (
    <div className="studio-inspector-sprite-color">
      <div className="studio-inspector-sprite-color-controls">
        <EditField
          key={fieldRevision}
          label={label}
          type="text"
          value={color}
          placeholder={inherited}
          disabled={disabled}
          invalid="Enter a six-digit hexadecimal color, for example #286a50."
          parse={(input) => {
            const value = input.value.trim().toLowerCase();
            return isHexColor(value) ? value : undefined;
          }}
          onCommit={(value) => onUpdate({ color: value })}
        />
        <input
          ref={picker}
          type="color"
          defaultValue={swatch}
          aria-label={shape ? 'Choose sprite fill' : 'Choose sprite tint'}
          disabled={disabled}
        />
      </div>
      <p>{color === undefined ? 'From Cast' : 'Sprite override'}</p>
      <button
        type="button"
        aria-disabled={!canReset}
        onClick={() => {
          if (!canReset) return;
          setFieldRevision((revision) => revision + 1);
          onUpdate({ color: null });
        }}
      >
        Use Cast color
      </button>
    </div>
  );
}

export function StudioSpriteGroupInspector({
  sprites,
  editable,
  captured,
  onUpdate,
}: {
  sprites: readonly SpriteInstance[];
  editable: boolean;
  captured: boolean;
  onUpdate: (
    changes: StudioSpriteGroupChanges,
    reportError: Dispatch<SetStateAction<string>>,
  ) => void;
}) {
  const heading = useId();
  const [error, setError] = useState('');
  const commonOpacity = sprites[0]?.opacity;
  const mixedOpacity = sprites.some(({ opacity }) => opacity !== commonOpacity);
  const allLocked = sprites.every(({ locked }) => locked === true);
  const mixedLock = !allLocked && sprites.some(({ locked }) => locked === true);

  return (
    <aside className="studio-sprite-inspector" aria-labelledby={heading}>
      <header className="studio-inspector-heading">
        <h2 id={heading}>Sprite group Inspector</h2>
        <p>{sprites.length} sprites selected</p>
      </header>
      <section>
        <EditField
          label="Opacity"
          type="number"
          value={mixedOpacity ? undefined : commonOpacity}
          placeholder={mixedOpacity ? 'Mixed' : undefined}
          disabled={!editable}
          min={0}
          max={1}
          step={0.01}
          invalid="Enter an opacity from 0 to 1."
          parse={(input) => {
            const value = input.valueAsNumber;
            return value >= 0 && value <= 1 ? value : undefined;
          }}
          onCommit={(opacity) => onUpdate({ opacity }, setError)}
        />
        <label className="check-field">
          <input
            type="checkbox"
            checked={allLocked}
            aria-checked={mixedLock ? 'mixed' : allLocked}
            ref={(control) => {
              if (control) control.indeterminate = mixedLock;
            }}
            disabled={!editable}
            onChange={(event) => onUpdate({ locked: event.currentTarget.checked }, setError)}
          />
          Lock geometry
        </label>
        {error && (
          <small className="studio-inspector-error" role="alert">
            {error}
          </small>
        )}
        {captured && <p role="status">Saved changes apply to the next run.</p>}
      </section>
    </aside>
  );
}

export function StudioSpriteInspector({
  sprite,
  member,
  alternateCastMembers,
  node,
  onUpdate,
  onRevealNode,
  onAddToScore,
  scorePlacementPending,
  onRemove,
  instances,
  definitions,
  stageLayers,
  behaviorEditor,
  propertyBindings,
  renderedProperties,
  colorDisabled = false,
}: StudioSpriteInspectorProps) {
  const { t } = useI18n();
  const heading = useId();
  const locked = sprite.locked === true;
  const linkedId = sprite.nodeId;
  const linked = node?.id === linkedId ? node : undefined;
  const attachments = instances?.filter(({ spriteId }) => spriteId === sprite.id) ?? [];
  const castChoices = useMemo(
    () =>
      alternateCastMembers?.length
        ? [member, ...alternateCastMembers].sort((a, b) => castNameOrder.compare(a.name, b.name))
        : undefined,
    [alternateCastMembers, member],
  );

  return (
    <aside key={sprite.id} className="studio-sprite-inspector" aria-labelledby={heading}>
      <header className="studio-inspector-heading">
        <h2 id={heading}>Sprite Inspector</h2>
        {onRemove && (
          <button
            type="button"
            className="studio-action-icon danger"
            aria-label="Remove sprite"
            title="Remove sprite"
            onClick={onRemove}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        )}
      </header>
      {renderedProperties !== undefined && <RenderedProperties properties={renderedProperties} />}
      {propertyBindings}
      <section>
        <h3>Shared Chart model</h3>
        {linked ? (
          <dl className="studio-inspector-facts">
            <dt>{t('editor.properties.nodeTitle')}</dt>
            <dd>{linked.title}</dd>
            <dt>{t('editor.properties.status')}</dt>
            <dd>{statusLabel(t, linked.status ?? '')}</dd>
          </dl>
        ) : (
          <p>{linkedId ? 'Linked node unavailable.' : 'No linked Chart node.'}</p>
        )}
        {linkedId && (
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Locate node"
            title="Locate node"
            onClick={() => onRevealNode(linkedId)}
          >
            <LocateFixed size={16} aria-hidden="true" />
          </button>
        )}
      </section>
      <section>
        <h3>Sprite appearance</h3>
        {castChoices ? (
          <Field title="Cast member">
            <select
              value={member.id}
              onChange={(event) => onUpdate({ castId: event.currentTarget.value })}
            >
              {castChoices.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <dl className="studio-inspector-facts">
            <dt>Cast member</dt>
            <dd>{member.name}</dd>
          </dl>
        )}
        {isStudioSpriteColorEditable(member.content) && (
          <SpriteColorField
            content={member.content}
            color={sprite.color}
            disabled={colorDisabled}
            onUpdate={onUpdate}
          />
        )}
        <EditField
          label="Sprite name"
          value={sprite.name}
          invalid="Enter a sprite name."
          parse={(input) => (input.value.trim() ? input.value : undefined)}
          onCommit={(name) => onUpdate({ name })}
        />
        <label className="check-field">
          <input
            type="checkbox"
            checked={locked}
            onChange={(event) => onUpdate({ locked: event.currentTarget.checked })}
          />
          Lock geometry
        </label>
        <div className="studio-inspector-geometry">
          {geometry.map(({ field, label, step, positive }) => (
            <EditField
              key={`${field}:${locked}`}
              label={label}
              value={sprite.transform[field]}
              disabled={locked}
              min={positive ? 0 : undefined}
              step={step}
              invalid={positive ? 'Enter a size greater than zero.' : 'Enter a finite number.'}
              parse={(input) => {
                const value = input.valueAsNumber;
                return Number.isFinite(value) && (!positive || value > 0) ? value : undefined;
              }}
              onCommit={(value) => onUpdate({ transform: { ...sprite.transform, [field]: value } })}
            />
          ))}
        </div>
        <EditField
          label="Opacity"
          value={sprite.opacity}
          min={0}
          max={1}
          step={0.01}
          invalid="Enter an opacity from 0 to 1."
          parse={(input) => {
            const value = input.valueAsNumber;
            return value >= 0 && value <= 1 ? value : undefined;
          }}
          onCommit={(opacity) => onUpdate({ opacity })}
        />
      </section>
      {stageLayers}
      {(!behaviorEditor || attachments.length > 0) && (
        <section>
          <h3>Saved Behaviors</h3>
          {attachments.length ? (
            <ul className="studio-inspector-behaviors">
              {attachments.map(({ id, definitionId, enabled, parameters }) => (
                <li key={id}>
                  <div className="studio-inspector-behavior-heading">
                    <strong>
                      {definitions?.find(({ id }) => id === definitionId)?.name ?? definitionId}
                    </strong>
                    <span>{enabled ? 'Enabled' : 'Disabled'}</span>
                  </div>
                  {Object.keys(parameters).length > 0 && (
                    <dl className="studio-inspector-facts">
                      {Object.entries(parameters).map(([name, value]) => (
                        <div key={name}>
                          <dt>{name}</dt>
                          <dd>{String(value)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p>No saved Behaviors.</p>
          )}
        </section>
      )}
      {behaviorEditor}
      {onAddToScore && (
        <button
          type="button"
          aria-disabled={scorePlacementPending || undefined}
          onClick={() => {
            if (!scorePlacementPending) onAddToScore();
          }}
        >
          <Plus size={15} aria-hidden="true" />
          Add to Score
        </button>
      )}
    </aside>
  );
}
