import { LocateFixed, Plus, Trash2 } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import type { BehaviorDefinition } from '../behaviors/document';
import { Field } from '../components/Field';
import { useI18n } from '../i18n';
import type { GraphNode } from '../model/types';
import { statusLabel } from '../ui/editor-labels';
import type { CastMember, SpriteInstance, StudioBehaviorInstance } from './document';
import './sprite-inspector.css';

type SpriteChanges = Partial<Pick<SpriteInstance, 'name' | 'transform' | 'locked' | 'opacity'>>;

export interface StudioSpriteInspectorProps {
  sprite: SpriteInstance;
  member: CastMember;
  node?: GraphNode;
  onUpdate: (changes: SpriteChanges) => void;
  onRevealNode: (id: string) => void;
  onAddToScore?: () => void;
  onRemove?: () => void;
  instances?: readonly StudioBehaviorInstance[];
  definitions?: readonly BehaviorDefinition[];
  stageLayers?: ReactNode;
  behaviorEditor?: ReactNode;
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
  invalid,
  parse,
  onCommit,
  disabled,
  min,
  max,
  step,
}: {
  label: string;
  value: T;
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
          type={typeof value === 'number' ? 'number' : 'text'}
          value={draft ?? value}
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

export function StudioSpriteInspector({
  sprite,
  member,
  node,
  onUpdate,
  onRevealNode,
  onAddToScore,
  onRemove,
  instances,
  definitions,
  stageLayers,
  behaviorEditor,
}: StudioSpriteInspectorProps) {
  const { t } = useI18n();
  const heading = useId();
  const locked = sprite.locked === true;
  const linkedId = sprite.nodeId;
  const linked = node?.id === linkedId ? node : undefined;
  const attachments = instances?.filter(({ spriteId }) => spriteId === sprite.id) ?? [];

  return (
    <aside key={sprite.id} className="studio-sprite-inspector" aria-labelledby={heading}>
      <header className="studio-inspector-heading">
        <h2 id={heading}>Sprite Inspector</h2>
        {onRemove && (
          <button type="button" onClick={onRemove}>
            <Trash2 size={15} aria-hidden="true" />
            Remove sprite
          </button>
        )}
      </header>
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
          <button type="button" onClick={() => onRevealNode(linkedId)}>
            <LocateFixed size={15} aria-hidden="true" />
            Locate node
          </button>
        )}
      </section>
      <section>
        <h3>Sprite appearance</h3>
        <dl className="studio-inspector-facts">
          <dt>Cast member</dt>
          <dd>{member.name}</dd>
        </dl>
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
        <button type="button" onClick={onAddToScore}>
          <Plus size={15} aria-hidden="true" />
          Add to Score
        </button>
      )}
    </aside>
  );
}
