import { Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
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
  onAddKeyframe: (
    spanId: string,
    property: StudioTrack['property'],
    keyframe: StudioKeyframeInput,
  ) => void;
  onUpdateKeyframe: (trackId: string, keyframeId: string, keyframe: StudioKeyframeInput) => void;
  onRemoveKeyframe: (trackId: string, keyframeId: string) => void;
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
  onSave,
  onRemove,
}: {
  property: StudioTrack['property'];
  frame: number;
  value: StudioKeyframe['value'];
  easing?: StudioKeyframeEasing;
  maxFrame: number;
  onSave: (input: StudioKeyframeInput) => void;
  onRemove?: () => void;
}) {
  const [error, setError] = useState('');
  return (
    <form
      aria-label={onRemove ? 'Edit keyframe' : 'Add keyframe'}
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
        <button type="submit">
          {onRemove ? (
            'Save keyframe'
          ) : (
            <>
              <Plus size={14} aria-hidden="true" />
              Add keyframe
            </>
          )}
        </button>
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
    </form>
  );
}

export function StudioKeyframesPanel({
  project,
  spanId,
  position,
  onAddKeyframe,
  onUpdateKeyframe,
  onRemoveKeyframe,
}: StudioKeyframesPanelProps) {
  const heading = useId();
  const [requestedProperty, setProperty] = useState<StudioTrack['property']>('position');
  const [selection, setSelection] = useState<{ spanId: string; keyframeId: string }>();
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
  const selected =
    selection?.spanId === spanId
      ? keyframes.find(({ id }) => id === selection.keyframeId)
      : undefined;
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
              Sprites linked to a physics body can animate color and opacity.
            </p>
          )}
          {keyframes.length > 0 && (
            <label>
              Keyframe
              <select
                value={selected?.id ?? ''}
                onChange={(event) => setSelection({ spanId, keyframeId: event.target.value })}
              >
                <option value="">New keyframe</option>
                {keyframes.map((keyframe) => (
                  <option key={keyframe.id} value={keyframe.id}>
                    Offset {keyframe.frame}
                  </option>
                ))}
              </select>
            </label>
          )}
          <StudioKeyframeEditor
            key={`${spanId}/${property}/${key}`}
            property={property}
            frame={selected?.frame ?? offset ?? 0}
            value={selected?.value ?? studioStaticKeyframeValue(property, sprite)}
            easing={selected?.easing}
            maxFrame={span.endFrame - span.firstFrame - 1}
            onSave={(input) => {
              if (selected && track) onUpdateKeyframe(track.id, selected.id, input);
              else onAddKeyframe(spanId, property, input);
            }}
            onRemove={selected && track ? () => onRemoveKeyframe(track.id, selected.id) : undefined}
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
