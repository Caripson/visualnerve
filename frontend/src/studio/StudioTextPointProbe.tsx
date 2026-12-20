import { useState } from 'react';
import { textPointValue, characterLocation, type TextPointReader } from '../behaviors/text-points';
import { isStudioItemDelimiter } from '../behaviors/language-contract';
import type { StudioFieldValue } from '../behaviors/language';

/** Inspect a captured placement without moving the live pointer or changing the trial. */
export function StudioTextPointProbe({
  field,
  delimiter,
}: {
  field: StudioFieldValue;
  delimiter?: string;
}) {
  const { layout, stageQuad } = field;
  const [x, setX] = useState('');
  const [y, setY] = useState('');
  const [local, setLocal] = useState(!stageQuad);
  if (!layout?.box || !layout.glyphs) return null;
  const [width, height] = layout.box;
  const p = { x: Number(x), y: Number(y) };
  const ready = x !== '' && y !== '' && Number.isSafeInteger(p.x) && Number.isSafeInteger(p.y);
  const read = (name: TextPointReader) =>
    textPointValue(name, p, field, layout, stageQuad, () => delimiter ?? ',');
  const index = ready ? Number(read(local ? 'locToCharPos' : 'pointToChar')) : -1;
  const location = index > 0 ? characterLocation(field.text, layout, index) : undefined;
  const character = index > 0 ? String.fromCodePoint(field.text.codePointAt(index - 1)!) : '';
  const link = ready && !local ? read('pointToLink') : '';
  return (
    <details>
      <summary>Probe text · {layout.glyphs.length / 5} measured characters</summary>
      <small>
        {local
          ? `Find the nearest character inside the ${width} × ${height} px box.`
          : 'Check a Stage point against the recorded text. Blank areas have no character.'}
      </small>
      <div className="studio-diagnostics-fields">
        <label>
          Coordinates
          <select
            value={local ? 'local' : 'stage'}
            onChange={(event) => setLocal(event.currentTarget.value === 'local')}
          >
            <option value="stage" disabled={!stageQuad}>
              Stage
            </option>
            <option value="local">Local</option>
          </select>
        </label>
        <label>
          X (px)
          <input
            type="number"
            step={1}
            value={x}
            onChange={(event) => setX(event.currentTarget.value)}
          />
        </label>
        <label>
          Y (px)
          <input
            type="number"
            step={1}
            value={y}
            onChange={(event) => setY(event.currentTarget.value)}
          />
        </label>
      </div>
      <output>
        {!ready ? (
          'Enter whole pixel coordinates.'
        ) : (
          <>
            {index === -1 ? (
              'No character'
            ) : (
              <>
                Character {index} · <code>{JSON.stringify(character)}</code>
              </>
            )}
            {!local && index > 0 && (
              <>
                {' '}
                · Word {read('pointToWord')} · Line {read('pointToLine')}
                {(delimiter === undefined || isStudioItemDelimiter(delimiter)) && (
                  <> · Item {read('pointToItem')}</>
                )}
              </>
            )}
            {link && <> · Link {link}</>}
            {location && (
              <small>
                Unscrolled position ({location.x}, {location.y}) px
              </small>
            )}
          </>
        )}
      </output>
    </details>
  );
}
