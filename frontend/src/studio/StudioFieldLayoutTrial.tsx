import { useState } from 'react';
import { fieldLayoutMetric, isStudioFieldLayout } from '../behaviors/field-layout';
import type { StudioFieldValue } from '../behaviors/language';
import { STUDIO_FIELD_SCROLL_LIMIT } from '../behaviors/language-contract';

type Draft = { page: string; rows: string };

// Keep a partial entry (including a trailing comma) editable. Derive the
// unscrolled row tops once, and use the same bounds as a Stage measurement.
function readLayout({ page, rows }: Draft, textLength: number) {
  const heights = rows.trim().split(/[\s,]+/);
  if (!/^\d+$/.test(page) || heights.length > textLength + 1) return;
  const lineTops: number[] = [];
  let sum = 0;
  let lastLineHeight = 0;
  for (const token of heights) {
    if (!/^\d+$/.test(token)) return;
    lastLineHeight = Number(token);
    if (!lastLineHeight || lastLineHeight > STUDIO_FIELD_SCROLL_LIMIT) return;
    lineTops.push(sum);
    sum += lastLineHeight;
  }
  const height = Number(page);
  const layout = { lineTops, height, maxTop: Math.max(0, sum - height), lastLineHeight };
  return isStudioFieldLayout(layout) ? layout : undefined;
}

export function StudioFieldLayoutTrial({
  name,
  field,
  update,
}: {
  name: string;
  field: StudioFieldValue;
  update: (patch: Partial<StudioFieldValue>) => void;
}) {
  const { layout } = field;
  const [draft, setDraft] = useState<Draft>(() => ({
    page: layout ? String(layout.height) : '',
    rows:
      layout?.lineTops
        .map((_, i) => fieldLayoutMetric('lineHeight', layout, i + 1) || '')
        .join(', ') ?? '',
  }));
  const [invalid, setInvalid] = useState(false);
  const change = (next: Draft) => {
    setDraft(next);
    const measured = readLayout(next, field.text.length);
    setInvalid(!measured && !!(next.page || next.rows.trim()));
    update({
      layout: measured,
      scrollMeasured: !!measured,
      scrollTop: Math.min(field.scrollTop ?? 0, measured?.maxTop ?? 0),
    });
  };
  const error =
    'Enter a positive page height and one positive pixel height for each visual line, or clear both inputs.';
  return (
    <details>
      <summary>Visual lines{layout && ' · ' + layout.lineTops.length}</summary>
      <small>
        Enter whole pixels from the first line to the last. Changing the text clears these
        measurements.{' '}
        {layout?.glyphs &&
          'Changing line heights or page size clears the recorded character positions.'}
      </small>
      <div className="studio-diagnostics-fields">
        <label>
          Page height in {name} (px)
          <input
            type="number"
            min={1}
            max={STUDIO_FIELD_SCROLL_LIMIT}
            value={draft.page}
            onChange={(event) => change({ ...draft, page: event.currentTarget.value })}
          />
        </label>
        <label>
          Line heights in {name} (px)
          <textarea
            rows={2}
            placeholder="28, 42, 28"
            value={draft.rows}
            ref={(element) => {
              element?.setCustomValidity(invalid ? error : '');
            }}
            onChange={(event) => change({ ...draft, rows: event.currentTarget.value })}
          />
        </label>
      </div>
      {invalid && <small role="alert">{error}</small>}
    </details>
  );
}
