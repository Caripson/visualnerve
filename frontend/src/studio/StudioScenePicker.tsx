import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Scene } from './document';

interface StudioScenePickerProps {
  scenes: readonly Scene[];
  scene: Scene;
  editingSceneId?: string;
  onSelect: (id?: string) => void;
  onAdd: () => void;
  onEdit: (scene: Scene) => void;
  onMove: (id: string, index: number) => void;
  getRemovalBlocker: (id: string) => string;
  onRemove: (id: string) => boolean;
}

export function StudioScenePicker({
  scenes,
  scene,
  editingSceneId,
  onSelect,
  onAdd,
  onEdit,
  onMove,
  getRemovalBlocker,
  onRemove,
}: StudioScenePickerProps) {
  const [confirmId, setConfirmId] = useState<string>();
  const form = useRef<HTMLFormElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const index = scenes.findIndex(({ id }) => id === scene.id);
  const removalBlocker = useMemo(
    () => (confirmId === scene.id ? getRemovalBlocker(scene.id) : ''),
    [confirmId, getRemovalBlocker, scene.id],
  );
  useEffect(() => form.current?.reset(), [scene.id, scene.name, scene.frameCount]);
  useEffect(() => {
    if (confirmId === scene.id) cancel.current?.focus();
  }, [confirmId, scene.id]);
  return (
    <div className="studio-scene-picker">
      <label>
        Scene to edit
        <select
          value={editingSceneId ?? ''}
          onChange={(event) => onSelect(event.target.value || undefined)}
        >
          <option value="">Follow playhead</option>
          {scenes.map(({ id, name }) => (
            <option value={id} key={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <button type="button" onClick={onAdd}>
        Add scene
      </button>
      <details
        onToggle={(event) => {
          if (event.currentTarget.open && !editingSceneId) onSelect(scene.id);
          if (!event.currentTarget.open) setConfirmId(undefined);
        }}
      >
        <summary>Scene settings</summary>
        <form
          ref={form}
          onFocus={() => {
            if (!editingSceneId) onSelect(scene.id);
          }}
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const name = String(fields.get('name') ?? '').trim();
            const frameCount = Number(fields.get('frames'));
            if (name && Number.isSafeInteger(frameCount) && frameCount > 0)
              onEdit({ ...scene, name, frameCount });
          }}
        >
          <label>
            Scene name
            <input name="name" defaultValue={scene.name} required />
          </label>
          <label>
            Scene length in frames
            <input
              name="frames"
              type="number"
              min="1"
              step="1"
              defaultValue={scene.frameCount}
              required
            />
          </label>
          <button type="submit">Save scene</button>
        </form>
        <div className="studio-scene-order" role="group" aria-label="Scene order">
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Move scene earlier"
            title="Move scene earlier"
            disabled={index <= 0}
            onClick={() => onMove(scene.id, index - 1)}
          >
            <ArrowUp size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Move scene later"
            title="Move scene later"
            disabled={index >= scenes.length - 1}
            onClick={() => onMove(scene.id, index + 1)}
          >
            <ArrowDown size={16} aria-hidden="true" />
          </button>
          {confirmId !== scene.id && (
            <button
              type="button"
              className="studio-action-icon danger"
              aria-label="Remove scene"
              title="Remove scene"
              onClick={() => setConfirmId(scene.id)}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        {confirmId === scene.id && (
          <div className="studio-scene-remove" role="group" aria-label={`Remove ${scene.name}`}>
            <p>
              This removes the scene, its timeline and its frame Behaviors. Its Cast members and
              sprites stay in the project.
            </p>
            {removalBlocker && (
              <p className="notice" role="alert">
                {removalBlocker}
              </p>
            )}
            <button
              type="button"
              disabled={!!removalBlocker}
              onClick={() => {
                if (onRemove(scene.id)) setConfirmId(undefined);
              }}
            >
              Confirm scene removal
            </button>
            <button ref={cancel} type="button" onClick={() => setConfirmId(undefined)}>
              Cancel
            </button>
          </div>
        )}
      </details>
    </div>
  );
}
