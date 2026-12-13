import { ArrowDown, ArrowUp, Plus, Settings2, Trash2, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Scene, StudioProjectV1 } from './document';
import {
  reviewStudioSceneRemoval,
  type StudioScoreSceneChange,
  type StudioScoreSceneMove,
} from './score-authoring';
import { useScoreDraftSave } from './StudioScoreEventForms';

type EditScene = (change: StudioScoreSceneChange) => Promise<void>;
type SceneFields = { original: Scene; name: string; frames: string };

export function StudioScoreCreation({ onEdit }: { onEdit: EditScene }) {
  const { alert, error, save, saving } = useScoreDraftSave();
  const id = useRef<string>(undefined);
  return (
    <div className="studio-empty-panel" aria-busy={saving || undefined}>
      <button
        type="button"
        disabled={saving}
        onClick={() => {
          const sceneId = (id.current ??= crypto.randomUUID());
          void save(
            () => onEdit({ kind: 'add', id: sceneId, first: true }),
            () => {
              id.current = undefined;
            },
          );
        }}
      >
        Create Score
      </button>
      {error && (
        <p className="notice" role="alert" tabIndex={-1} ref={alert}>
          {error}
        </p>
      )}
    </div>
  );
}

interface StudioScenePickerProps {
  project: StudioProjectV1;
  scene: Scene;
  editingSceneId?: string;
  onSelect: (id?: string) => void;
  onEdit: EditScene;
  getRemovalBlocker: (id: string) => string;
}

export function StudioScenePicker({
  project,
  scene,
  editingSceneId,
  onSelect,
  onEdit,
  getRemovalBlocker,
}: StudioScenePickerProps) {
  const { scenes } = project;
  const [fields, setFields] = useState<SceneFields>();
  const [confirmation, setConfirmation] =
    useState<Extract<StudioScoreSceneChange, { kind: 'remove' }>>();
  const [move, setMove] = useState<StudioScoreSceneMove>();
  const addId = useRef<string>(undefined);
  const cancel = useRef<HTMLButtonElement>(null);
  const trash = useRef<HTMLButtonElement>(null);
  const summary = useRef<HTMLElement>(null);
  const { alert, error, clearError, save, saving } = useScoreDraftSave();
  const index = scenes.findIndex(({ id }) => id === scene.id);
  const activeConfirmation = confirmation?.id === scene.id ? confirmation : undefined;
  const activeMove =
    move?.id === scene.id && scenes[index + move.direction]?.id === move.neighborId
      ? move
      : undefined;
  const savedFields = { original: scene, name: scene.name, frames: String(scene.frameCount) };
  const draft = fields?.original.id === scene.id ? fields : savedFields;
  const removalBlocker = useMemo(
    () => (activeConfirmation ? getRemovalBlocker(activeConfirmation.id) : ''),
    [activeConfirmation, getRemovalBlocker],
  );

  useLayoutEffect(() => {
    if (activeConfirmation) cancel.current?.focus({ preventScroll: true });
  }, [activeConfirmation]);

  function clearSettingsDraft() {
    setFields(undefined);
    setConfirmation(undefined);
    setMove(undefined);
    clearError();
  }

  function addScene() {
    const id = (addId.current ??= crypto.randomUUID());
    setMove(undefined);
    void save(
      () => onEdit({ kind: 'add', id }),
      () => {
        addId.current = undefined;
        clearSettingsDraft();
        onSelect(id);
      },
    );
  }

  function applyMove(change: StudioScoreSceneMove) {
    setMove(change);
    void save(
      () => onEdit(change),
      () => setMove(undefined),
    );
  }

  function moveScene(direction: -1 | 1) {
    const neighbor = scenes[index + direction];
    if (neighbor) applyMove({ kind: 'move', id: scene.id, neighborId: neighbor.id, direction });
  }

  return (
    <div className="studio-scene-picker" aria-busy={saving || undefined}>
      <label>
        Scene to edit
        <select
          value={editingSceneId ?? ''}
          disabled={saving}
          onChange={(event) => {
            clearSettingsDraft();
            onSelect(event.target.value || undefined);
          }}
        >
          <option value="">Follow playhead</option>
          {scenes.map(({ id, name }) => (
            <option value={id} key={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="studio-action-icon"
        aria-label="Add scene"
        title="Add scene"
        disabled={saving}
        onClick={addScene}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
      <details
        onToggle={(event) => {
          if (event.currentTarget.open && !editingSceneId) onSelect(scene.id);
          if (!event.currentTarget.open) clearSettingsDraft();
        }}
      >
        <summary
          ref={summary}
          className="studio-action-icon"
          aria-label="Scene settings"
          title="Scene settings"
          onKeyDown={(event) => {
            if (event.key !== ' ') return;
            // Handle Space directly when switching from touch to keyboard.
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) event.currentTarget.click();
          }}
          onClick={(event) => {
            if (saving) event.preventDefault();
          }}
        >
          <Settings2 size={16} aria-hidden="true" />
        </summary>
        <form
          onFocus={() => {
            if (!editingSceneId) onSelect(scene.id);
          }}
          onSubmit={(event) => {
            event.preventDefault();
            const name = draft.name.trim();
            const frameCount = Number(draft.frames);
            if (!name || !Number.isSafeInteger(frameCount) || frameCount < 1) return;
            setMove(undefined);
            void save(
              () => onEdit({ kind: 'save', original: draft.original, name, frameCount }),
              () => setFields(undefined),
            );
          }}
        >
          <label>
            Scene name
            <input
              name="name"
              value={draft.name}
              disabled={saving}
              required
              onChange={(event) => setFields({ ...draft, name: event.currentTarget.value })}
            />
          </label>
          <label>
            Scene length in frames
            <input
              name="frames"
              type="number"
              min="1"
              step="1"
              value={draft.frames}
              disabled={saving}
              required
              onChange={(event) => setFields({ ...draft, frames: event.currentTarget.value })}
            />
          </label>
          <button type="submit" disabled={saving}>
            Save scene
          </button>
        </form>
        <div className="studio-scene-order" role="group" aria-label="Scene order">
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Move scene earlier"
            title="Move scene earlier"
            disabled={saving || index <= 0}
            onClick={() => moveScene(-1)}
          >
            <ArrowUp size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Move scene later"
            title="Move scene later"
            disabled={saving || index >= scenes.length - 1}
            onClick={() => moveScene(1)}
          >
            <ArrowDown size={16} aria-hidden="true" />
          </button>
          <button
            ref={trash}
            type="button"
            className="studio-action-icon danger"
            aria-label="Remove scene"
            title="Remove scene"
            aria-expanded={!!activeConfirmation}
            disabled={saving}
            onClick={() => {
              clearError();
              setMove(undefined);
              setConfirmation({
                kind: 'remove',
                id: scene.id,
                review: reviewStudioSceneRemoval(project, scene.id),
              });
            }}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </div>
        {activeConfirmation && (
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
              disabled={saving || !!removalBlocker}
              onClick={() =>
                void save(
                  () => onEdit(activeConfirmation),
                  () => {
                    clearSettingsDraft();
                    if (editingSceneId === activeConfirmation.id) onSelect();
                    summary.current?.focus({ preventScroll: true });
                  },
                )
              }
            >
              Confirm scene removal
            </button>
            <button
              ref={cancel}
              type="button"
              disabled={saving}
              onClick={() => {
                setConfirmation(undefined);
                clearError();
                trash.current?.focus({ preventScroll: true });
              }}
            >
              Cancel
            </button>
          </div>
        )}
      </details>
      {error && (
        <div className="studio-scene-save-error">
          <p className="notice" role="alert" tabIndex={-1} ref={alert}>
            {error}
          </p>
          {activeMove && (
            <>
              <button type="button" onClick={() => applyMove(activeMove)}>
                Retry scene move
              </button>
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Dismiss scene move"
                title="Dismiss scene move"
                onClick={() => {
                  setMove(undefined);
                  clearError();
                  summary.current?.focus({ preventScroll: true });
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
