import {
  backdropInkLabels,
  isStudioBackdropInkKind,
  type StudioBackdropInkKind,
} from './ink-modes';
import {
  Brush,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  LocateFixed,
  Plus,
  RotateCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { BehaviorDefinition } from '../behaviors/document';
import { isStudioDirectToStage } from './direct-to-stage';
import { Field } from '../components/Field';
import { useI18n } from '../i18n';
import type { GraphNode } from '../model/types';
import { statusLabel } from '../ui/editor-labels';
import type { StudioSpriteGroupChanges, StudioSpritePropertyValues } from './authoring';
import type {
  CastMember,
  SpriteInstance,
  StudioAssetV1,
  StudioProjectV1,
  StudioSpriteInk,
  StudioBehaviorInstance,
  StudioTrackProperty,
} from './document';
import { isSpriteEdgeOn } from './sprite-registration';
import {
  studioSkewRange,
  isHexColor,
  isStudioSpriteColorEditable,
  supportsStudioMatte,
  supportsStudioInk,
} from './document';
import type { StudioRenderedSpriteProperties } from './sprite-properties';
import { StudioChartNodeOptions } from './StudioChartNodeOptions';
import { StudioGifPlaybackEditor } from './StudioGifPlaybackEditor';
import { StudioPointEditor } from './StudioPointEditor';
import './sprite-inspector.css';

export interface StudioSpriteInspectorProps {
  sprite: SpriteInstance;
  member: CastMember;
  imageAsset?: Pick<StudioAssetV1, 'mime'>;
  project?: StudioProjectV1;
  onPaintMask?: (castId: string) => void;
  alternateCastMembers?: readonly CastMember[];
  sequenceInfo?: { canMatte: boolean };
  node?: GraphNode;
  chartNodes?: readonly GraphNode[];
  onUpdate: <Property extends keyof StudioSpritePropertyValues>(
    property: Property,
    value: StudioSpritePropertyValues[Property],
    original: StudioSpritePropertyValues[Property],
  ) => void | Promise<void>;
  onRevealNode: (id: string) => void;
  onAddToScore?: () => void;
  scorePlacementPending?: boolean;
  onRemove?: () => void;
  instances?: readonly StudioBehaviorInstance[];
  definitions?: readonly BehaviorDefinition[];
  stageLayers?: ReactNode;
  spanPlayback?: ReactNode;
  behaviorEditor?: ReactNode;
  propertyBindings?: ReactNode;
  renderedProperties?: StudioRenderedSpriteProperties | null;
  disabled?: boolean;
}

type SpriteProperty = keyof StudioSpritePropertyValues;
type SpritePropertySave = {
  label: string;
  value: string;
  write: () => void | Promise<void>;
  error?: string;
};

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
  drag: 'Moveable',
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
  field: 'xPx' | 'yPx' | 'widthPx' | 'heightPx' | 'rotationRad';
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
  saving,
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
  onCommit: (value: T, original: T | undefined) => void;
  disabled?: boolean;
  saving?: boolean;
  min?: number;
  max?: number;
  step?: number;
}) {
  const [draft, setDraft] = useState<{
    text: string;
    original: T | undefined;
    // The callback retains the source values reviewed when typing began.
    onCommit: typeof onCommit;
  }>();
  const [error, setError] = useState(false);
  const errorId = useId();
  const commit = (input: HTMLInputElement) => {
    if (!draft || disabled || saving) return;
    const next = parse(input);
    if (next === undefined) {
      setError(true);
      return;
    }
    setDraft(undefined);
    setError(false);
    if (next !== draft.original) draft.onCommit(next, draft.original);
  };

  return (
    <div className="studio-inspector-field">
      <Field title={label}>
        <input
          type={type}
          value={draft?.text ?? value ?? ''}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={saving}
          min={min}
          max={max}
          step={step}
          aria-invalid={error || undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            const text = event.currentTarget.value;
            setDraft(draft ? { ...draft, text } : { text, original: value, onCommit });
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
  inkLabel,
  color,
  disabled,
  saving,
  onUpdate,
}: {
  content: CastMember['content'];
  inkLabel?: 'Transparent color' | 'Foreground' | 'Background';
  color?: string;
  disabled: boolean;
  saving: boolean;
  onUpdate: (value: string | null, original: string | null, label: string) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const pickerOriginal = useRef<{ color: string | undefined }>(undefined);
  const [fieldRevision, setFieldRevision] = useState(0);
  const shape = content.kind === 'shape';
  const label = inkLabel ?? (shape ? 'Sprite fill' : 'Sprite tint');
  const inherited = shape ? (content.style?.fill ?? 'Theme default') : 'Original colors';
  const swatch = (color ?? (isHexColor(inherited) ? inherited : '#ffffff')).toLowerCase();
  const canReset = color !== undefined && !disabled && !saving;

  useLayoutEffect(() => {
    if (picker.current) picker.current.value = swatch;
  }, [swatch]);

  useEffect(() => {
    const input = picker.current;
    if (!input) return;
    // Native color panels emit input events while sampling. Save only their final change.
    const commit = () => {
      const next = input.value;
      const original = pickerOriginal.current ? pickerOriginal.current.color : color;
      pickerOriginal.current = undefined;
      input.value = swatch;
      if (disabled || saving || next === original?.toLowerCase() || !isHexColor(next)) return;
      setFieldRevision((revision) => revision + 1);
      onUpdate(next, original ?? null, label);
    };
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, [color, disabled, label, onUpdate, saving, swatch]);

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
          saving={saving}
          invalid="Enter a six-digit hexadecimal color, for example #286a50."
          parse={(input) => {
            const value = input.value.trim().toLowerCase();
            return isHexColor(value) ? value : undefined;
          }}
          onCommit={(value, original) => onUpdate(value, original ?? null, label)}
        />
        <input
          ref={picker}
          type="color"
          defaultValue={swatch}
          aria-label={`Choose ${label.toLowerCase()}`}
          disabled={disabled || saving}
          onClick={() => {
            pickerOriginal.current = { color };
          }}
        />
      </div>
      {!inkLabel && (
        <>
          <p>{color === undefined ? 'From Cast' : 'Sprite override'}</p>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Use Cast color"
            title="Use Cast color"
            aria-disabled={!canReset}
            onClick={() => {
              if (!canReset) return;
              setFieldRevision((revision) => revision + 1);
              onUpdate(null, color ?? null, label);
            }}
          >
            <Eraser size={16} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}

function useSpritePropertySaves(disabled: boolean) {
  const [propertySaves, setPropertySaves] = useState(new Map<SpriteProperty, SpritePropertySave>());
  const saving = useRef(new Set<SpriteProperty>());

  function showSave(property: SpriteProperty, edit?: SpritePropertySave) {
    setPropertySaves((current) => {
      if (!edit && !current.has(property)) return current;
      const next = new Map(current);
      if (edit) next.set(property, edit);
      else next.delete(property);
      return next;
    });
  }

  function isSaving(property: SpriteProperty) {
    const edit = propertySaves.get(property);
    return !!edit && edit.error === undefined;
  }

  async function saveProperty(property: SpriteProperty, edit: SpritePropertySave) {
    if (disabled || saving.current.has(property)) return;
    saving.current.add(property);
    try {
      const write = edit.write();
      if (write) {
        showSave(property, { ...edit, error: undefined });
        await write;
      }
      showSave(property);
    } catch (issue) {
      showSave(property, {
        ...edit,
        error: issue instanceof Error ? issue.message : 'The sprite property could not be saved.',
      });
    } finally {
      saving.current.delete(property);
    }
  }

  function propertySaveError(property: SpriteProperty) {
    const edit = propertySaves.get(property);
    if (!edit?.error) return null;
    return (
      <div className="studio-inspector-save-error" key={property}>
        <p role="alert">
          <strong>
            {edit.label} ({edit.value}).
          </strong>{' '}
          {edit.error}
        </p>
        <button
          type="button"
          className="studio-action-icon"
          aria-label={`Retry ${edit.label} save`}
          title={`Retry ${edit.label} save`}
          disabled={disabled}
          onClick={() => void saveProperty(property, edit)}
        >
          <RotateCw size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="studio-action-icon"
          aria-label={`Discard ${edit.label} draft`}
          title={`Discard ${edit.label} draft`}
          onClick={() => showSave(property)}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return { isSaving, saveProperty, propertySaveError };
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
    reviewed: readonly SpriteInstance[],
    changes: StudioSpriteGroupChanges,
  ) => Promise<void>;
}) {
  const heading = useId();
  const { isSaving, saveProperty, propertySaveError } = useSpritePropertySaves(!editable);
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
          saving={isSaving('opacity')}
          min={0}
          max={1}
          step={0.01}
          invalid="Enter an opacity from 0 to 1."
          parse={(input) => {
            const value = input.valueAsNumber;
            return value >= 0 && value <= 1 ? value : undefined;
          }}
          onCommit={(opacity) =>
            void saveProperty('opacity', {
              label: 'Opacity',
              value: String(opacity),
              write: () => onUpdate(sprites, { opacity }),
            })
          }
        />
        {propertySaveError('opacity')}
        <label className="check-field">
          <input
            type="checkbox"
            checked={allLocked}
            aria-checked={mixedLock ? 'mixed' : allLocked}
            ref={(control) => {
              if (control) control.indeterminate = mixedLock;
            }}
            disabled={!editable || isSaving('locked')}
            onChange={(event) => {
              const { checked: locked } = event.currentTarget;
              void saveProperty('locked', {
                label: 'Lock geometry',
                value: locked ? 'On' : 'Off',
                write: () => onUpdate(sprites, { locked }),
              });
            }}
          />
          Lock geometry
        </label>
        {propertySaveError('locked')}
        {captured && <p role="status">Saved changes apply to the next run.</p>}
      </section>
    </aside>
  );
}

const logicalInks = [
  'transparent',
  'reverse',
  'ghost',
  'notTransparent',
  'notReverse',
  'notGhost',
] as const;
const arithmeticInks = ['add', 'addPin', 'subtract', 'subtractPin', 'lightest', 'darkest'] as const;
function inkOption(kind: StudioBackdropInkKind) {
  return (
    <option key={kind} value={kind}>
      {backdropInkLabels[kind]}
    </option>
  );
}

const backdropHints: Record<StudioBackdropInkKind, string> = {
  transparent:
    'Combine the image with the colors behind it. White leaves those colors unchanged. Black stays black.',
  reverse: 'Black inverts the colors behind the image. White leaves them unchanged.',
  ghost: 'Black turns the colors behind it white. White leaves them unchanged.',
  notTransparent:
    'Invert the image before applying Transparent. Black leaves the colors behind it unchanged.',
  notReverse: 'White inverts the colors behind the image. Black leaves them unchanged.',
  notGhost: 'White stays white. Black leaves the colors behind it unchanged.',
  add: 'Add each color channel to the one behind it. Values above 255 wrap to zero and continue.',
  addPin: 'Add each color channel to the one behind it. Stop at 255.',
  subtract:
    'Subtract each color channel from the one behind it. Values below zero wrap to 255 and continue.',
  subtractPin: 'Subtract each color channel from the one behind it. Stop at zero.',
  lightest: 'Keep the higher red, green and blue values from the image and the artwork behind it.',
  darkest: 'Keep the lower red, green and blue values from the image and the artwork behind it.',
};

const defaultInkColors = { foreground: '#000000', background: '#ffffff' };

const inkHints = {
  ...backdropHints,
  mask: 'Black reveals the image. White hides it. Gray lets the background show through.',
  backgroundTransparent:
    'Click through transparent pixels and exact matches in the original image, before tinting.',
  notCopy: 'Invert the original colors and keep their transparency.',
  lighten: 'A darker background color lightens this sprite. Add a foreground color to tint it.',
  darken: 'Map shadows to the foreground color and highlights to the background color.',
  blend: 'Adjust Opacity to blend the sprite with the artwork behind it.',
};

export function StudioSpriteInspector({
  sprite,
  member,
  imageAsset,
  project,
  onPaintMask,
  sequenceInfo,
  alternateCastMembers,
  node,
  chartNodes,
  onUpdate,
  onRevealNode,
  onAddToScore,
  scorePlacementPending,
  onRemove,
  instances,
  definitions,
  stageLayers,
  spanPlayback,
  behaviorEditor,
  propertyBindings,
  renderedProperties,
  disabled = false,
}: StudioSpriteInspectorProps) {
  const { t } = useI18n();
  const heading = useId();
  const playbackHint = useId();
  const inkHint = useId();
  const direct = isStudioDirectToStage(member.content, sprite);
  const trailsHint = useId();
  const canMatte =
    supportsStudioMatte(member.content, imageAsset) && sequenceInfo?.canMatte !== false;
  const ink = sprite.ink;
  const mode = sprite.matte ? 'matte' : (ink?.kind ?? 'copy');
  const pixelSources = useMemo(() => {
    if (!supportsStudioInk(member.content, imageAsset)) return;
    if (!project) return [];
    const originals = new Map(
      project.assets.filter((a) => a.mime === 'image/png').map((a) => [a.id, a]),
    );
    const png = project.cast.flatMap(({ id, name, content }, index) => {
      const asset = content.kind === 'asset' ? originals.get(content.assetId) : undefined;
      return asset ? [{ id, name, asset, index }] : [];
    });
    const inUse = new Set([member.id]);
    for (const span of project.spans)
      if (span.spriteId === sprite.id)
        for (const key of span.castFrames ?? []) inUse.add(key.castId);
    // Each exposure needs a PNG original distinct from the chosen mask.
    if (png.filter((m) => inUse.has(m.id)).length !== inUse.size) return;
    return png.filter((m) => !inUse.has(m.id));
  }, [project, sprite.id, member, imageAsset]);
  const mask = ink?.kind === 'mask' ? pixelSources?.find((m) => m.id === ink.castId) : undefined;
  const selectedIndex = project?.cast.findIndex((m) => m.id === member.id) ?? -1;
  const suggestedMask = pixelSources?.find((m) => m.index > selectedIndex) ?? pixelSources?.[0];
  const locked = sprite.locked === true;
  const { isSaving, saveProperty, propertySaveError } = useSpritePropertySaves(disabled);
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

  function changeProperty<Property extends SpriteProperty>(
    property: Property,
    label: string,
    value: StudioSpritePropertyValues[Property],
    original: StudioSpritePropertyValues[Property],
    displayValue: string = String(value),
  ) {
    void saveProperty(property, {
      label,
      value: displayValue,
      write: () => onUpdate(property, value, original),
    });
  }

  const inkSaving = isSaving('ink') || isSaving('matte') || isSaving('castId');
  function chooseInk(value: string, label: string) {
    if (value === 'matte' || (sprite.matte && value === 'copy')) {
      changeProperty(
        'matte',
        'Matte',
        value === 'matte',
        !!sprite.matte,
        value === 'matte' ? 'On' : 'Off',
      );
      return;
    }
    const next: StudioSpriteInk | null =
      value === 'lighten' || value === 'darken'
        ? { ...(ink && 'foreground' in ink ? ink : defaultInkColors), kind: value }
        : value === 'mask' && suggestedMask
          ? { kind: 'mask', castId: suggestedMask.id }
          : value === 'backgroundTransparent'
            ? { kind: 'backgroundTransparent', color: '#ffffff' }
            : value === 'notCopy' || value === 'blend' || isStudioBackdropInkKind(value)
              ? { kind: value }
              : null;
    changeProperty('ink', 'Ink', next, ink ?? null, value === 'mask' ? suggestedMask?.name : label);
  }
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
      {spanPlayback}
      {renderedProperties !== undefined && <RenderedProperties properties={renderedProperties} />}
      {propertyBindings}
      <section>
        <h3>Shared Chart model</h3>
        {chartNodes?.length ? (
          <Field title="Linked Chart node">
            <select
              value={linkedId ?? ''}
              disabled={disabled || isSaving('nodeId')}
              onChange={(event) => {
                const { value, selectedOptions } = event.currentTarget;
                changeProperty(
                  'nodeId',
                  'Linked Chart node',
                  value || null,
                  linkedId ?? null,
                  selectedOptions[0]?.text,
                );
              }}
            >
              {member.content.kind !== 'chartNode' && (
                <option value="">No linked Chart node</option>
              )}
              <StudioChartNodeOptions nodes={chartNodes} />
            </select>
          </Field>
        ) : null}
        {linked ? (
          <dl className="studio-inspector-facts">
            {!chartNodes?.length && (
              <>
                <dt>{t('editor.properties.nodeTitle')}</dt>
                <dd>{linked.title}</dd>
              </>
            )}
            <dt>{t('editor.properties.status')}</dt>
            <dd>{statusLabel(t, linked.status ?? '')}</dd>
          </dl>
        ) : !chartNodes?.length ? (
          <p>{linkedId ? 'Linked node unavailable.' : 'No linked Chart node.'}</p>
        ) : null}
        {propertySaveError('nodeId')}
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
      {member.content.kind === 'animatedGif' && (
        <StudioGifPlaybackEditor
          key={member.id}
          content={member.content}
          value={sprite.gif}
          disabled={disabled || isSaving('castId')}
          onSave={(value) => onUpdate('gif', value, sprite.gif ?? null)}
        />
      )}
      <section>
        <h3>Sprite appearance</h3>
        {castChoices ? (
          <Field title={sequenceInfo ? 'Base Cast member' : 'Cast member'}>
            <select
              value={member.id}
              disabled={disabled || inkSaving}
              onChange={(event) => {
                const { value, selectedOptions } = event.currentTarget;
                changeProperty('castId', 'Cast member', value, member.id, selectedOptions[0]?.text);
              }}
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
            <dt>{sequenceInfo ? 'Base Cast member' : 'Cast member'}</dt>
            <dd>{member.name}</dd>
          </dl>
        )}
        {propertySaveError('castId')}
        {sequenceInfo && (
          <p>
            Score frames override the base Cast member. Use Exchange Cast Member to change a frame.
          </p>
        )}
        <Field title="Ink">
          <select
            aria-describedby={mode === 'copy' ? undefined : inkHint}
            value={mode}
            disabled={disabled || inkSaving}
            onChange={(event) =>
              chooseInk(event.currentTarget.value, event.currentTarget.selectedOptions[0].text)
            }
          >
            <option value="copy">Copy</option>
            <option value="blend">Blend</option>
            {canMatte && <option value="matte">Matte</option>}
            {pixelSources && (
              <>
                <option value="mask" disabled={!suggestedMask}>
                  {suggestedMask ? 'Mask' : 'Mask (add a second PNG)'}
                </option>
                <option value="backgroundTransparent">Background Transparent</option>
                <option value="notCopy">Not Copy</option>
                <optgroup label="Sprite colors">
                  <option value="lighten">Lighten</option>
                  <option value="darken">Darken</option>
                </optgroup>
                <optgroup label="Logical">{logicalInks.map(inkOption)}</optgroup>
                <optgroup label="Color arithmetic">{arithmeticInks.map(inkOption)}</optgroup>
              </>
            )}
          </select>
        </Field>
        {mask && ink?.kind === 'mask' && (
          <>
            <div className="studio-mask-source">
              <img width="34" height="34" alt="" src={'data:image/png;base64,' + mask.asset.data} />
              <Field title="Mask image">
                <select
                  value={mask.id}
                  disabled={disabled || inkSaving}
                  onChange={(event) => {
                    const castId = event.currentTarget.value;
                    changeProperty(
                      'ink',
                      'Mask image',
                      { ...ink, castId },
                      ink,
                      event.currentTarget.selectedOptions[0].text,
                    );
                  }}
                >
                  {pixelSources?.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.index + 1} · {m.name}
                    </option>
                  ))}
                </select>
              </Field>
              {onPaintMask && (
                <button
                  type="button"
                  className="studio-action-icon"
                  disabled={disabled || inkSaving}
                  title="Edit mask in Paint"
                  aria-label="Edit mask in Paint"
                  onClick={() => onPaintMask(mask.id)}
                >
                  <Brush size={16} aria-hidden="true" />
                </button>
              )}
            </div>
            <label className="studio-appearance-toggle">
              <input
                type="checkbox"
                checked={ink.colorMode === 'rgb'}
                disabled={disabled || inkSaving}
                onChange={(event) => {
                  const tint = event.currentTarget.checked;
                  changeProperty(
                    'ink',
                    'Tint with mask colors',
                    tint ? { ...ink, colorMode: 'rgb' } : { kind: 'mask', castId: ink.castId },
                    ink,
                    tint ? 'On' : 'Off',
                  );
                }}
              />
              Tint with mask colors
            </label>
          </>
        )}
        {ink && 'foreground' in ink && (
          <div className="studio-ink-colors">
            {(['foreground', 'background'] as const).map((field) => (
              <SpriteColorField
                key={ink.kind + field}
                inkLabel={field === 'foreground' ? 'Foreground' : 'Background'}
                content={member.content}
                color={ink[field]}
                disabled={disabled}
                saving={inkSaving}
                onUpdate={(color, original, label) => {
                  if (color && original)
                    changeProperty(
                      'ink',
                      label,
                      { ...ink, [field]: color },
                      { ...ink, [field]: original },
                      color,
                    );
                }}
              />
            ))}
            <button
              type="button"
              className="studio-action-icon"
              disabled={
                disabled ||
                inkSaving ||
                (ink.foreground === defaultInkColors.foreground &&
                  ink.background.toLowerCase() === defaultInkColors.background)
              }
              title="Reset ink colors"
              aria-label="Reset ink colors"
              onClick={() =>
                changeProperty(
                  'ink',
                  'Ink colors',
                  { kind: ink.kind, ...defaultInkColors },
                  ink,
                  'Black and white',
                )
              }
            >
              <RotateCcw size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {ink?.kind === 'backgroundTransparent' && (
          <SpriteColorField
            inkLabel="Transparent color"
            content={member.content}
            color={ink.color}
            disabled={disabled}
            saving={inkSaving}
            onUpdate={(color, original, label) => {
              if (color && original)
                changeProperty(
                  'ink',
                  label,
                  { kind: 'backgroundTransparent', color },
                  { kind: 'backgroundTransparent', color: original },
                  color,
                );
            }}
          />
        )}
        {member.content.kind === 'vector' && (
          <>
            <label className="studio-appearance-toggle">
              <input
                type="checkbox"
                checked={!!sprite.directToStage}
                aria-describedby={direct ? inkHint : undefined}
                disabled={disabled || isSaving('directToStage') || isSaving('castId')}
                onChange={(event) => {
                  const value = event.currentTarget.checked;
                  changeProperty(
                    'directToStage',
                    'Direct to Stage',
                    value,
                    !!sprite.directToStage,
                    value ? 'On' : 'Off',
                  );
                }}
              />
              Direct to Stage
            </label>
            {propertySaveError('directToStage')}
          </>
        )}
        {direct && (
          <p id={inkHint}>
            {member.content.kind === 'vector'
              ? 'Only this sprite appears in front. Turn off Direct to Stage to restore its layer, Ink, Opacity and Trails.'
              : 'Direct to Stage is on in Cast. Turn it off to see Ink and Opacity changes.'}
          </p>
        )}
        {mode !== 'copy' && !direct && (
          <p id={inkHint}>
            {mode === 'matte'
              ? member.content.kind === 'asset'
                ? 'Hide pure white and fully transparent pixels. Click through these areas to the artwork below.'
                : 'Use the shape outline for clicks and overlap tests.'
              : inkHints[mode]}
          </p>
        )}
        {propertySaveError('ink')}
        {propertySaveError('matte')}
        {member.content.kind !== 'media' &&
          member.content.kind !== 'animatedGif' &&
          member.content.kind !== 'panorama' && (
            <>
              <label className="studio-appearance-toggle">
                <input
                  type="checkbox"
                  checked={!!sprite.trails}
                  disabled={disabled || isSaving('trails') || isSaving('castId')}
                  aria-describedby={sprite.trails ? trailsHint : undefined}
                  onChange={(event) => {
                    const value = event.currentTarget.checked;
                    changeProperty(
                      'trails',
                      'Trails',
                      value,
                      !!sprite.trails,
                      value ? 'On' : 'Off',
                    );
                  }}
                />
                Trails
              </label>
              {sprite.trails && (
                <p id={trailsHint}>
                  Play to leave a trail. Pause to inspect it. Reset or stop the run to clear it.
                </p>
              )}
              {propertySaveError('trails')}
            </>
          )}
        {member.content.kind === 'text' && (
          <>
            <Field title="Playback editing">
              <select
                aria-describedby={playbackHint}
                value={
                  sprite.editable === undefined
                    ? 'inherit'
                    : sprite.editable
                      ? 'editable'
                      : 'readonly'
                }
                disabled={disabled || isSaving('editable') || isSaving('castId')}
                onChange={(event) => {
                  const { value, selectedOptions } = event.currentTarget;
                  changeProperty(
                    'editable',
                    'Playback editing',
                    value === 'inherit' ? null : value === 'editable',
                    sprite.editable ?? null,
                    selectedOptions[0]?.text,
                  );
                }}
              >
                <option value="inherit">
                  Use Cast ({member.content.editable ? 'editable' : 'read-only'})
                </option>
                <option value="editable">Editable</option>
                <option value="readonly">Read-only</option>
              </select>
            </Field>
            <p id={playbackHint}>Controls typing in this sprite, even when geometry is locked.</p>
          </>
        )}
        {propertySaveError('editable')}
        {isStudioSpriteColorEditable(member.content) && (
          <SpriteColorField
            key={member.id}
            content={member.content}
            color={sprite.color}
            disabled={disabled}
            saving={isSaving('color')}
            onUpdate={(value, original, label) =>
              changeProperty('color', label, value, original, value ?? 'Use Cast color')
            }
          />
        )}
        {propertySaveError('color')}
        <EditField
          label="Sprite name"
          value={sprite.name}
          disabled={disabled}
          saving={isSaving('name')}
          invalid="Enter a sprite name."
          parse={(input) => (input.value.trim() ? input.value : undefined)}
          onCommit={(name, original) =>
            changeProperty('name', 'Sprite name', name, original ?? sprite.name)
          }
        />
        {propertySaveError('name')}
        <label className="check-field">
          <input
            type="checkbox"
            checked={locked}
            disabled={disabled || isSaving('locked')}
            onChange={(event) => {
              const { checked } = event.currentTarget;
              changeProperty('locked', 'Lock geometry', checked, locked, checked ? 'On' : 'Off');
            }}
          />
          Lock geometry
        </label>
        {propertySaveError('locked')}
        <div className="studio-inspector-geometry">
          {geometry.map(({ field, label, step, positive }) => (
            <EditField
              key={`${field}:${locked}`}
              label={label}
              value={sprite.transform[field]}
              disabled={disabled || locked}
              saving={isSaving(field)}
              min={positive ? 0 : undefined}
              step={step}
              invalid={positive ? 'Enter a size greater than zero.' : 'Enter a finite number.'}
              parse={(input) => {
                const value = input.valueAsNumber;
                return Number.isFinite(value) && (!positive || value > 0) ? value : undefined;
              }}
              onCommit={(value, original) =>
                changeProperty(field, label, value, original ?? sprite.transform[field])
              }
            />
          ))}
          <EditField<number>
            key={`skewDeg:${locked}`}
            label="Skew (°)"
            value={sprite.transform.skewDeg ?? 0}
            disabled={disabled || locked}
            saving={isSaving('skewDeg')}
            step={1}
            {...studioSkewRange}
            invalid="Use an angle between −21474836.48° and 21474836.47°."
            parse={({ valueAsNumber: n }) =>
              n >= studioSkewRange.min && n <= studioSkewRange.max ? n : undefined
            }
            onCommit={(value, original) =>
              changeProperty('skewDeg', 'Skew (°)', value, original ?? 0)
            }
          />
        </div>
        {geometry.map(({ field }) => propertySaveError(field))}
        {propertySaveError('skewDeg')}
        <div className="studio-sprite-flips" role="group" aria-label="Flip sprite">
          {(
            [
              ['flipH', 'Flip horizontal', FlipHorizontal2],
              ['flipV', 'Flip vertical', FlipVertical2],
            ] as const
          ).map(([field, label, Icon]) => {
            const active = !!sprite.transform[field];
            return (
              <button
                type="button"
                className="studio-action-icon"
                key={field}
                aria-pressed={active}
                aria-label={label}
                title={label}
                disabled={disabled || locked || isSaving(field)}
                onClick={() => changeProperty(field, label, !active, active, active ? 'Off' : 'On')}
              >
                <Icon size={16} aria-hidden="true" />
              </button>
            );
          })}
          {sprite.transform.quad && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Reset corners"
              title="Reset corners"
              disabled={disabled || locked || isSaving('quad')}
              onClick={() =>
                changeProperty(
                  'quad',
                  'Reset corners',
                  null,
                  sprite.transform.quad ?? null,
                  'Original corners',
                )
              }
            >
              <RotateCcw size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        {propertySaveError('quad')}
        {propertySaveError('flipH')}
        {propertySaveError('flipV')}
        {isSpriteEdgeOn(sprite.transform) && (
          <p role="status">Edge-on. Change Skew to see this sprite on Stage.</p>
        )}
        <StudioPointEditor
          key={`${sprite.id}:${member.id}`}
          bitmapId={
            member.content.kind === 'asset'
              ? member.content.assetId
              : member.content.kind === 'vector' ||
                  member.content.kind === 'animatedGif' ||
                  member.content.kind === 'panorama'
                ? member.id
                : undefined
          }
          value={sprite.pivot}
          inherited={'regPoint' in member.content ? member.content.regPoint : undefined}
          disabled={disabled || locked || isSaving('castId') || isSaving('locked')}
          onSave={(point) => onUpdate('pivot', point, sprite.pivot ?? null)}
        />
        <EditField
          label="Opacity"
          value={sprite.opacity}
          disabled={disabled}
          saving={isSaving('opacity')}
          min={0}
          max={1}
          step={0.01}
          invalid="Enter an opacity from 0 to 1."
          parse={(input) => {
            const value = input.valueAsNumber;
            return value >= 0 && value <= 1 ? value : undefined;
          }}
          onCommit={(opacity, original) =>
            changeProperty('opacity', 'Opacity', opacity, original ?? sprite.opacity)
          }
        />
        {propertySaveError('opacity')}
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
