import { DiamondPlus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { StudioKeyframeTarget } from './keyframe-authoring';
import {
  isHexColor,
  isStudioKeyframeEasing,
  isStudioSpriteColorEditable,
  studioKeyframeEasings,
  studioTrackProperties,
  type CastContent,
  type SpriteInstance,
  type StudioKeyframe,
  type StudioKeyframeEasing,
  type StudioProjectV1,
  type StudioTrack,
} from './document';
import { canAnimateStudioProperty, type StudioKeyframeInput } from './keyframes';
import type { StudioScorePosition } from './score-runtime';
import { useScoreDraftSave } from './StudioScoreEventForms';
import './keyframes.css';

export const studioKeyframePropertyLabels = {
  position: 'Position',
  scale: 'Scale',
  rotation: 'Rotation',
  color: 'Color',
  opacity: 'Opacity',
} satisfies Record<StudioTrack['property'], string>;

export const studioKeyframeEasingLabels: Record<StudioKeyframeEasing, string> = {
  linear: 'Linear',
  'ease-in': 'Ease in',
  'ease-out': 'Ease out',
  'ease-in-out': 'Ease in and out',
};

interface StudioKeyframesPanelProps {
  project: StudioProjectV1;
  spanId: string;
  position?: StudioScorePosition;
  onEditKeyframe: (target: StudioKeyframeTarget, input?: StudioKeyframeInput) => Promise<void>;
}

export function studioStaticKeyframeValue(
  property: StudioTrack['property'],
  sprite: SpriteInstance,
  content?: CastContent,
): StudioKeyframe['value'] {
  switch (property) {
    case 'position':
      return { xPx: sprite.transform.xPx, yPx: sprite.transform.yPx };
    case 'opacity':
      return sprite.opacity;
    case 'scale':
      return 1;
    case 'rotation':
      return sprite.transform.rotationRad;
    case 'color':
      if (content && isStudioSpriteColorEditable(content) && sprite.color) return sprite.color;
      return content?.kind === 'shape' && isHexColor(content.style?.fill)
        ? content.style.fill
        : '#ffffff';
  }
}

function finiteField(values: FormData, name: string) {
  const raw = values.get(name);
  if (typeof raw !== 'string' || raw.trim() === '') return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function readValue(
  values: FormData,
  property: StudioTrack['property'],
): StudioKeyframe['value'] | undefined {
  if (property === 'position') {
    const xPx = finiteField(values, 'xPx');
    const yPx = finiteField(values, 'yPx');
    if (xPx !== undefined && yPx !== undefined) return { xPx, yPx };
    return undefined;
  }
  if (property === 'color') {
    const color = values.get('value');
    return typeof color === 'string' && /^#[\da-f]{6}$/i.test(color) ? color : undefined;
  }
  const numeric = finiteField(values, 'value');
  if (numeric === undefined) return undefined;
  if (property === 'rotation') return numeric;
  if (property === 'scale') return numeric > 0 ? numeric : undefined;
  return numeric >= 0 && numeric <= 1 ? numeric : undefined;
}

export function StudioKeyframeEditor({
  property,
  frame,
  value,
  easing,
  maxFrame,
  disabled,
  onSave,
  onRemove,
}: {
  property: StudioTrack['property'];
  frame: number;
  value: StudioKeyframe['value'];
  easing?: StudioKeyframeEasing;
  maxFrame: number;
  disabled?: boolean;
  onSave: (input: StudioKeyframeInput) => void;
  onRemove?: () => void;
}) {
  const [error, setError] = useState('');
  return (
    <form
      aria-label={onRemove ? 'Edit keyframe' : 'Add keyframe'}
      aria-busy={disabled || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const frame = finiteField(values, 'frame');
        if (frame === undefined || !Number.isSafeInteger(frame) || frame < 0 || frame > maxFrame) {
          setError(`Enter a whole frame offset from 0 to ${maxFrame}.`);
          return;
        }
        const value = readValue(values, property);
        if (value === undefined) {
          setError(
            property === 'scale'
              ? 'Enter a scale greater than zero.'
              : `Enter a valid ${studioKeyframePropertyLabels[property].toLowerCase()} value.`,
          );
          return;
        }
        const nextEasing = values.get('easing');
        if (!isStudioKeyframeEasing(nextEasing)) {
          setError('Choose an easing for the transition to the next keyframe.');
          return;
        }
        setError('');
        onSave({
          frame,
          value,
          ...(nextEasing === 'linear' && easing === undefined ? {} : { easing: nextEasing }),
        });
      }}
    >
      <fieldset className="studio-keyframe-fields" disabled={disabled}>
        <label>
          Frame offset
          <input name="frame" type="number" min={0} max={maxFrame} defaultValue={frame} required />
        </label>
        {typeof value === 'object' ? (
          <div className="studio-keyframe-coordinates">
            <label>
              X position (px)
              <input name="xPx" type="number" step="any" defaultValue={value.xPx} required />
            </label>
            <label>
              Y position (px)
              <input name="yPx" type="number" step="any" defaultValue={value.yPx} required />
            </label>
          </div>
        ) : typeof value === 'string' ? (
          <label>
            Color
            <input name="value" type="color" defaultValue={value} required />
          </label>
        ) : (
          <label>
            {property === 'rotation'
              ? 'Rotation (rad)'
              : property === 'scale'
                ? 'Scale factor'
                : 'Opacity'}
            <input
              name="value"
              type="number"
              min={property === 'rotation' ? undefined : 0}
              max={property === 'opacity' ? 1 : undefined}
              step="any"
              defaultValue={value}
              required
            />
          </label>
        )}
        <label>
          Easing to next keyframe
          <select name="easing" defaultValue={easing ?? 'linear'}>
            {studioKeyframeEasings.map((value) => (
              <option key={value} value={value}>
                {studioKeyframeEasingLabels[value]}
              </option>
            ))}
          </select>
        </label>
        {error && (
          <p className="studio-keyframe-error" role="alert">
            {error}
          </p>
        )}
        <div className="studio-keyframe-actions">
          {onRemove ? (
            <button type="submit">Save keyframe</button>
          ) : (
            <button
              type="submit"
              className="studio-action-icon"
              aria-label="Add keyframe"
              title="Add keyframe"
            >
              <DiamondPlus size={16} aria-hidden="true" />
            </button>
          )}
          {onRemove && (
            <button
              type="button"
              className="studio-action-icon danger"
              aria-label="Remove keyframe"
              title="Remove keyframe"
              onClick={onRemove}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}

function InspectorKeyframeEditor({
  target,
  frame,
  value,
  maxFrame,
  onEditKeyframe,
  onCommitted,
}: {
  target: StudioKeyframeTarget;
  frame: number;
  value: StudioKeyframe['value'];
  maxFrame: number;
  onEditKeyframe: StudioKeyframesPanelProps['onEditKeyframe'];
  onCommitted: (input?: StudioKeyframeInput) => void;
}) {
  const [opened] = useState(target);
  const { alert, error, save, saving } = useScoreDraftSave();
  function commit(input?: StudioKeyframeInput) {
    void save(
      () => onEditKeyframe(opened, input),
      () => onCommitted(input),
    );
  }
  return (
    <>
      <StudioKeyframeEditor
        property={opened.property}
        frame={frame}
        value={value}
        easing={opened.original?.easing}
        maxFrame={maxFrame}
        disabled={saving}
        onSave={commit}
        onRemove={opened.original ? () => commit() : undefined}
      />
      {error && (
        <p className="studio-keyframe-error" role="alert" tabIndex={-1} ref={alert}>
          {error}
        </p>
      )}
    </>
  );
}

export function StudioKeyframesPanel({
  project,
  spanId,
  position,
  onEditKeyframe,
}: StudioKeyframesPanelProps) {
  const heading = useId();
  const [requestedProperty, setProperty] = useState<StudioTrack['property']>('position');
  const [selection, setSelection] = useState<StudioKeyframeTarget>();
  const span = project.spans.find(({ id }) => id === spanId);
  const channel = span && project.channels.find(({ id }) => id === span.channelId);
  const sprite = span && project.sprites.find(({ id }) => id === span.spriteId);
  if (!span || !channel || !sprite) return null;
  const physical = sprite.bodyId !== undefined;
  const allowed = studioTrackProperties.filter((value) =>
    canAnimateStudioProperty(project, sprite, value),
  );
  const property = allowed.includes(requestedProperty)
    ? requestedProperty
    : allowed.includes('opacity')
      ? 'opacity'
      : allowed[0];

  const track = project.tracks?.find(
    (item) => item.spanId === spanId && item.property === property,
  );
  const keyframes = [...(track?.keyframes ?? [])].sort((a, b) => a.frame - b.frame);
  const selectedTarget =
    selection?.span.id === spanId && selection.property === property ? selection : undefined;
  const selected = selectedTarget?.original;
  const offset =
    position?.sceneId === channel.sceneId &&
    span.firstFrame <= position.frame &&
    position.frame < span.endFrame
      ? position.frame - span.firstFrame
      : undefined;
  const key = selected
    ? `${selected.id}/${selected.frame}/${selected.easing ?? 'linear'}/${JSON.stringify(selected.value)}`
    : 'new';

  return (
    <section className="studio-keyframes" aria-labelledby={heading}>
      <header className="studio-keyframe-heading">
        <h3 id={heading}>Keyframes</h3>
        <span>
          Frames {span.firstFrame}–{span.endFrame - 1}
        </span>
      </header>
      {property ? (
        <>
          <label>
            Animated property
            <select
              value={property}
              onChange={(event) => {
                setProperty(event.target.value as StudioTrack['property']);
                setSelection(undefined);
              }}
            >
              {studioTrackProperties.map((value) => (
                <option key={value} value={value} disabled={!allowed.includes(value)}>
                  {studioKeyframePropertyLabels[value]}
                </option>
              ))}
            </select>
          </label>
          {physical && (
            <p className="studio-keyframe-note">
              {allowed.length === 1
                ? `This sprite is linked to a physics body. Only ${studioKeyframePropertyLabels[property].toLowerCase()} can be animated.`
                : 'Sprites linked to a physics body can animate color and opacity.'}
            </p>
          )}
          {(keyframes.length > 0 || selected) && (
            <label>
              Keyframe
              <select
                value={selected?.id ?? ''}
                onChange={(event) => {
                  const original = keyframes.find(({ id }) => id === event.target.value);
                  setSelection(
                    original && property
                      ? { span, sceneId: channel.sceneId, property, trackId: track?.id, original }
                      : undefined,
                  );
                }}
              >
                <option value="">New keyframe</option>
                {selected && !keyframes.some(({ id }) => id === selected.id) && (
                  <option value={selected.id}>Offset {selected.frame} (removed)</option>
                )}
                {keyframes.map((keyframe) => (
                  <option key={keyframe.id} value={keyframe.id}>
                    Offset {keyframe.frame}
                  </option>
                ))}
              </select>
            </label>
          )}
          <InspectorKeyframeEditor
            key={`${spanId}/${property}/${key}`}
            target={selectedTarget ?? { span, sceneId: channel.sceneId, property }}
            frame={selected?.frame ?? offset ?? 0}
            value={selected?.value ?? studioStaticKeyframeValue(property, sprite)}
            maxFrame={span.endFrame - span.firstFrame - 1}
            onEditKeyframe={onEditKeyframe}
            onCommitted={(input) => {
              if (!selectedTarget || !selected) return;
              setSelection((current) =>
                current === selectedTarget
                  ? input
                    ? { ...selectedTarget, original: { ...selected, ...input } }
                    : undefined
                  : current,
              );
            }}
          />
        </>
      ) : (
        <p className="studio-keyframe-note">
          Property bindings or physics control all animatable properties.
        </p>
      )}
    </section>
  );
}
