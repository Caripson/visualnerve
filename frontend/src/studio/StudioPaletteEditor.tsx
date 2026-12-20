import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Modal } from '../components/Modal';
import { isHexColor, type CastMember, type StudioProjectV1 } from './document';
import { studioPaletteLimit } from './score-palettes';
import { useStudioDraftSave } from './useStudioDraftSave';
import './palette-editor.css';

function artworkColors(project?: StudioProjectV1) {
  const colors = new Set<string>();
  const include = (color: unknown) => {
    if (colors.size < studioPaletteLimit && isHexColor(color)) colors.add(color.toLowerCase());
  };
  for (const { content } of project?.cast ?? []) {
    if (content.kind === 'shape') {
      include(content.style?.fill);
      include(content.style?.stroke);
    } else if (content.kind === 'text') {
      include(content.style?.color);
      include(content.style?.background);
      for (const run of content.runs ?? []) include(run.color);
    } else if (content.kind === 'vector') {
      if (content.fill.kind === 'solid') include(content.fill.color);
      else if (content.fill.kind !== 'none') {
        include(content.fill.start);
        include(content.fill.end);
      }
      include(content.stroke);
    }
  }
  for (const sprite of project?.sprites ?? []) include(sprite.color);
  include(project?.stageFrame?.background);
  for (const track of project?.tracks ?? [])
    if (track.property === 'color') for (const key of track.keyframes) include(key.value);
  if (colors.size < 2) include('#000000');
  if (colors.size < 2) include('#ffffff');
  return [...colors];
}

function nextColor(colors: string[]) {
  const taken = new Set(colors);
  for (const color of ['#ffffff', '#ff0000', '#00ff00', '#0000ff'])
    if (!taken.has(color)) return color;
  let index = 0;
  const gray = () => '#' + index.toString(16).padStart(2, '0').repeat(3);
  while (taken.has(gray())) index++;
  return gray();
}

export default function StudioPaletteEditor({
  project,
  member,
  duplicate,
  onSave,
  onSaved,
  close,
}: {
  project?: StudioProjectV1;
  member?: CastMember;
  duplicate?: boolean;
  onSave: (member: CastMember, expected?: CastMember) => Promise<void>;
  onSaved: (id: string) => void;
  close: () => void;
}) {
  const expected = duplicate ? undefined : member;
  const [name, setName] = useState(() => {
    if (expected) return expected.name;
    const names = new Set(project?.cast.map((item) => item.name));
    const base = member ? member.name + ' copy' : 'Palette';
    let candidate = base;
    for (let n = 2; names.has(candidate); n++) candidate = base + ' ' + n;
    return candidate;
  });
  const [colors, setColors] = useState(() =>
    member?.content.kind === 'palette' ? member.content.colors : artworkColors(project),
  );
  const list = useRef<HTMLOListElement>(null);
  const { save, error, alert, clearError, saving } = useStudioDraftSave(
    'Could not save the palette.',
  );
  const normalized = colors.map((color) => color.toLowerCase());
  const valid = normalized.every(isHexColor) && new Set(normalized).size === colors.length;
  const points = expected
    ? project?.palettePoints?.filter((point) => point.castId === expected.id)
    : undefined;
  const used = expected && (project?.paletteCastId === expected.id || points?.length);
  const cycleIndex = points?.reduce((max, point) => Math.max(max, point.cycle?.last ?? 0), 0) ?? 0;
  const minColors = Math.max(2, cycleIndex + 1);

  function update(next: string[], focus?: number) {
    clearError();
    setColors(next);
    if (focus !== undefined)
      requestAnimationFrame(() =>
        list.current?.children[focus]
          ?.querySelector<HTMLInputElement>('input[type=text]')
          ?.select(),
      );
  }
  function move(index: number, to: number) {
    const next = [...colors];
    [next[index], next[to]] = [next[to], next[index]];
    update(next, to);
  }

  return (
    <Modal
      title={expected ? 'Edit color palette' : 'New color palette'}
      close={close}
      dismissible={!saving}
    >
      <form
        className="studio-palette-editor"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim() || !valid || saving) return;
          const id = expected?.id ?? crypto.randomUUID();
          void save(
            () =>
              onSave(
                { id, name: name.trim(), content: { kind: 'palette', colors: normalized } },
                expected,
              ),
            () => onSaved(id),
          );
        }}
      >
        <label>
          Palette name
          <input
            required
            data-modal-initial-focus
            value={name}
            disabled={saving}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </label>
        <p>
          {!!used && 'Changes affect every use in Score. '}
          The Palette channel matches colors to the base palette by index.
          {!member &&
            ' Starting colors come from your artwork, with black or white added when needed.'}
        </p>
        <ol ref={list} start={0} aria-label="Palette colors">
          {colors.map((color, index) => {
            const changeColor = (value: string) =>
              update(colors.map((old, i) => (index === i ? value : old)));
            return (
              <li key={index}>
                <span>{index}</span>
                <input
                  type="color"
                  aria-label={`Color ${index}`}
                  value={isHexColor(color) ? color : '#000000'}
                  disabled={saving}
                  onChange={(event) => changeColor(event.currentTarget.value)}
                />
                <input
                  type="text"
                  aria-label={`Hex ${index}`}
                  value={color}
                  aria-invalid={
                    !isHexColor(color) || normalized.indexOf(normalized[index]) !== index
                  }
                  disabled={saving}
                  spellCheck={false}
                  onChange={(event) => changeColor(event.currentTarget.value)}
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move color ${index} up`}
                  title="Move up"
                  disabled={saving || !index}
                  onClick={() => move(index, index - 1)}
                >
                  <ArrowUp size={15} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move color ${index} down`}
                  title="Move down"
                  disabled={saving || index === colors.length - 1}
                  onClick={() => move(index, index + 1)}
                >
                  <ArrowDown size={15} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove color ${index}`}
                  title="Remove color"
                  disabled={saving || colors.length <= minColors}
                  onClick={() =>
                    update(
                      colors.filter((_, i) => i !== index),
                      Math.min(index, colors.length - 2),
                    )
                  }
                >
                  <Trash2 size={15} />
                </button>
              </li>
            );
          })}
        </ol>
        <div className="studio-palette-count">
          <button
            type="button"
            disabled={saving || colors.length >= studioPaletteLimit}
            onClick={() => update([...colors, nextColor(normalized)], colors.length)}
          >
            <Plus size={15} aria-hidden="true" /> Add color
          </button>
          <small>
            {colors.length} / {studioPaletteLimit}
          </small>
        </div>
        {minColors > 2 && (
          <p>
            A cycle in Score uses index {cycleIndex}. Keep at least {minColors} colors or shorten
            the cycle first.
          </p>
        )}
        {!valid && (
          <p role="alert">Use a different six-digit hex value for each color, such as #227755.</p>
        )}
        {error && (
          <p role="alert" ref={alert} tabIndex={-1}>
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={saving || !valid || !name.trim()}>
            Save palette
          </button>
        </div>
      </form>
    </Modal>
  );
}
