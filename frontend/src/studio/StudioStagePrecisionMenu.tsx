import {
  Grid2X2,
  LockKeyhole,
  Magnet,
  Ruler,
  Trash2,
  UnlockKeyhole,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { ToolbarMenu } from '../components/ToolbarMenu';
import { canvasGuideLimit } from '../model/canvas-guides';
import { stageGridLimit, type StagePrecision } from './stage-precision';
import './stage-precision.css';

function Toggle({
  title,
  active,
  icon: Icon,
  action,
  hint,
}: {
  title: string;
  active: boolean;
  icon: LucideIcon;
  action: () => void;
  hint?: string;
}) {
  return (
    <button type="button" aria-label={title} aria-pressed={active} onClick={action}>
      <Icon size={15} aria-hidden="true" />
      {title}
      {hint && <kbd>{hint}</kbd>}
    </button>
  );
}

function Size({
  axis,
  value,
  set,
}: {
  axis: 'width' | 'height';
  value: number;
  set: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string>();
  return (
    <label>
      {' '}
      {axis === 'width' ? 'W' : 'H'}
      <input
        aria-label={'Grid ' + axis + ' (px)'}
        type="number"
        min={1}
        max={stageGridLimit}
        step={1}
        required
        value={draft ?? String(value)}
        onChange={(event) => {
          const input = event.currentTarget;
          setDraft(input.value);
          if (input.validity.valid) set(input.valueAsNumber);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
        onBlur={() => setDraft(undefined)}
      />
    </label>
  );
}

function Settings({
  value,
  change,
}: {
  value: StagePrecision;
  change: (patch: Partial<StagePrecision>) => void;
}) {
  const [clearing, setClearing] = useState(false);
  const count = value.guides.length;
  const locked = value.locked === true;
  return (
    <>
      <h3>Rulers &amp; guides</h3>
      <Toggle
        title="Stage rulers"
        hint="⌘/Ctrl R"
        icon={Ruler}
        active={value.rulers}
        action={() => change({ rulers: !value.rulers })}
      />
      <div className="studio-precision-row">
        <Toggle
          title="Show guides"
          icon={Ruler}
          active={value.guidesVisible}
          action={() => change({ guidesVisible: !value.guidesVisible })}
        />
        <Toggle
          title="Lock guides"
          icon={locked ? LockKeyhole : UnlockKeyhole}
          active={locked}
          action={() => {
            change({ locked: !locked });
            setClearing(false);
          }}
        />
      </div>
      <div className="studio-precision-row">
        <Toggle
          title="Snap to guides"
          icon={Magnet}
          active={value.snapGuides && value.guidesVisible}
          action={() =>
            change({ snapGuides: !value.snapGuides || !value.guidesVisible, guidesVisible: true })
          }
        />
        <input
          aria-label="Guide color"
          title="Guide color"
          type="color"
          value={value.guideColor ?? '#00859d'}
          onChange={(e) => change({ guideColor: e.currentTarget.value })}
        />
        <button
          type="button"
          title="Remove all guides"
          aria-label="Remove all guides"
          disabled={locked || !count}
          onClick={() => setClearing(!clearing)}
        >
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </div>
      {clearing && count > 0 && (
        <div className="studio-precision-row">
          <button
            type="button"
            onClick={() => {
              change({ guides: [] });
              setClearing(false);
            }}
          >
            Remove {count} {count === 1 ? 'guide' : 'guides'}
          </button>
          <button type="button" onClick={() => setClearing(false)}>
            Cancel
          </button>
        </div>
      )}
      <p>
        {locked
          ? 'Unlock guides to move, add or delete them.'
          : count >= canvasGuideLimit
            ? 'Guide limit reached. Remove a guide to add another.'
            : 'Drag a guide from either ruler. Drag it back to remove it.'}
      </p>
      <h3>Grid</h3>
      <div className="studio-precision-row">
        <Toggle
          title="Show grid"
          icon={Grid2X2}
          active={value.grid}
          action={() => change({ grid: !value.grid })}
        />
        <Toggle
          title="Snap to grid"
          icon={Magnet}
          active={value.snapGrid && value.grid}
          action={() => change({ snapGrid: !value.snapGrid || !value.grid, grid: true })}
        />
      </div>
      <div className="studio-precision-row">
        <Size
          axis="width"
          value={value.gridSize}
          set={(gridSize) => change({ gridSize, gridHeight: value.gridHeight ?? value.gridSize })}
        />
        <Size
          axis="height"
          value={value.gridHeight ?? value.gridSize}
          set={(gridHeight) => change({ gridHeight })}
        />
        <span>px</span>
      </div>
      <div className="studio-precision-row">
        <select
          aria-label="Grid pattern"
          value={value.gridStyle ?? 'lines'}
          onChange={(event) =>
            change({ gridStyle: event.currentTarget.value === 'dots' ? 'dots' : 'lines' })
          }
        >
          <option value="lines">Lines</option>
          <option value="dots">Dots</option>
        </select>
        <input
          aria-label="Grid color"
          title="Grid color"
          type="color"
          value={value.gridColor ?? '#526d62'}
          onChange={(e) => change({ gridColor: e.currentTarget.value })}
        />
      </div>
      <p>
        Drag with Alt or Option to ignore snapping. Hold G to switch grid snapping while dragging.
      </p>
    </>
  );
}

export function StudioStagePrecisionMenu({
  precision,
  change,
  failed,
  retry,
}: {
  precision?: StagePrecision;
  change: (patch: Partial<StagePrecision>) => void;
  failed?: boolean;
  retry: () => void;
}) {
  return (
    <ToolbarMenu
      label="Stage guides and grid"
      className="studio-stage-precision-menu"
      icon={<Ruler size={14} aria-hidden="true" />}
      text={false}
      closeOnAction={false}
    >
      <div className="studio-stage-precision" onPointerDown={(event) => event.stopPropagation()}>
        {precision ? (
          <Settings value={precision} change={change} />
        ) : failed ? (
          <>
            <p role="alert">Could not load Stage guides.</p>
            <button type="button" onClick={retry}>
              Retry
            </button>
          </>
        ) : (
          <p role="status">Loading Stage guides…</p>
        )}
      </div>
    </ToolbarMenu>
  );
}
