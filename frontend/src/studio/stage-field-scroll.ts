import type { StudioFieldValue } from '../behaviors/language';
import type {
  StudioFieldLayout,
  StudioFieldScrollIntent,
  StudioRunState,
} from '../simulation/protocol';
import { measureFieldLayout } from './stage-field-layout';
import type { StudioFieldSnapshot } from './field-runtime';

function sameNumbers(a?: number[], b?: number[]) {
  if (!a || !b || a === b) return a === b;
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

function sameLayout(a: StudioFieldLayout | undefined, b: StudioFieldLayout) {
  return (
    a &&
    a.height === b.height &&
    a.lastLineHeight === b.lastLineHeight &&
    a.maxTop === b.maxTop &&
    sameNumbers(a.lineTops, b.lineTops) &&
    sameNumbers(a.box, b.box) &&
    sameNumbers(a.glyphs, b.glyphs)
  );
}

type Send = (intent: StudioFieldScrollIntent) => void;
type View = {
  element: HTMLElement;
  value?: StudioFieldValue;
  layout?: StudioFieldLayout;
  pending?: StudioFieldLayout;
  remeasure?: boolean;
  sentTop?: number;
  scheduled?: number;
};

/** Send row offsets and optional glyph boxes only on a layout change.
 * Wheel and keyboard scrolling send the top alone. Programmatic updates
 * must not feed back as more observations. */
export class StageFieldScroll {
  private views = new Map<string, View>();
  private snapshot?: StudioFieldSnapshot;
  private send?: Send;
  private layouts = new Map<string, StudioFieldLayout>();

  register(id: string, element: HTMLElement) {
    const view: View = { element };
    this.views.set(id, view);
    const resize = () => this.measure(view);
    const scroll = () => this.report(view);
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(resize);
    observer?.observe(element);
    element.ownerDocument.fonts?.addEventListener('loadingdone', resize);
    element.addEventListener('scroll', scroll);
    element.addEventListener('compositionend', resize);
    if (this.snapshot)
      this.project(
        view,
        this.snapshot.values.find((value) => value.spriteId === id),
      );
    return () => {
      this.views.delete(id);
      observer?.disconnect();
      element.ownerDocument.fonts?.removeEventListener('loadingdone', resize);
      element.removeEventListener('scroll', scroll);
      element.removeEventListener('compositionend', resize);
      if (view.scheduled !== undefined) cancelAnimationFrame(view.scheduled);
    };
  }

  update(snapshot: StudioFieldSnapshot, inputs: StudioRunState['inputs'], send: Send) {
    this.send = send;
    const pointsChanged = this.snapshot?.observeTextPoints !== snapshot.observeTextPoints;
    if (this.snapshot?.revision === snapshot.revision && !pointsChanged) return;
    this.snapshot = snapshot;
    for (const [index, value] of snapshot.values.entries()) {
      // Only a delivered measurement is authoritative. An input may still be
      // journaled if an earlier command in the same tick invalidated it.
      const sequence = snapshot.scrollLayouts?.[index];
      const input = sequence ? inputs[sequence - 1]?.intent : undefined;
      if (input?.kind === 'stage-field-scroll' && input.spriteId === value.spriteId && input.layout)
        this.layouts.set(value.spriteId, input.layout);
      else this.layouts.delete(value.spriteId);
      const view = this.views.get(value.spriteId);
      if (view) {
        this.project(view, value);
        if (pointsChanged) this.measure(view);
      }
    }
  }

  private project(view: View, value?: StudioFieldValue) {
    const before = view.value;
    view.value = value;
    if (!value) return;
    const { element } = view;
    const changed = before?.scrollRevision !== value.scrollRevision;
    view.layout = this.layouts.get(value.spriteId);
    if (changed) {
      if (view.remeasure || (view.pending && !sameLayout(view.layout, view.pending)))
        this.measure(view);
      view.pending = undefined;
      view.remeasure = false;
      view.sentTop = undefined;
    }
    if (value.scrollMeasured) {
      // A newer manual wheel sample can still be in flight when an older
      // acknowledgement arrives. A script command supersedes both samples.
      if (view.sentTop === value.scrollTop) view.sentTop = undefined;
      if ((changed || value.scrollTop !== before?.scrollTop) && view.sentTop === undefined)
        element.scrollTop = value.scrollTop ?? 0;
    }
    if (!before || (!value.scrollMeasured && changed)) this.measure(view);
  }

  private measure(view: View) {
    if (view.scheduled !== undefined) return;
    view.scheduled = requestAnimationFrame(() => {
      view.scheduled = undefined;
      const { element, value } = view;
      if (!value || !element.isConnected) return;
      if (view.pending) {
        view.remeasure = true;
        return;
      }
      const layout = measureFieldLayout(element, !!this.snapshot?.observeTextPoints);
      if (!layout || (value.scrollMeasured && sameLayout(view.layout, layout))) return;
      this.report(view, layout);
    });
  }

  private report(view: View, layout?: StudioFieldLayout) {
    const { element, value } = view;
    if (!value || !this.snapshot || !this.send || element.hasAttribute('data-stage-composing'))
      return;
    if (
      (element instanceof HTMLTextAreaElement ? element.value : element.textContent) !== value.text
    )
      return;
    const maxTop = element.scrollHeight - element.clientHeight;
    const top = Math.max(0, Math.min(maxTop, Math.round(element.scrollTop)));
    if (!layout) {
      if (view.pending || !value.scrollMeasured || maxTop !== view.layout?.maxTop) {
        this.measure(view);
        return;
      }
      if (top === (view.sentTop ?? value.scrollTop)) return;
    }
    if (layout) view.pending = layout;
    view.sentTop = top;
    this.send({
      kind: 'stage-field-scroll',
      spriteId: value.spriteId,
      top,
      observedRevision: this.snapshot.revision,
      scrollRevision: value.scrollRevision ?? 0,
      ...(layout && { layout }),
    });
  }
}
