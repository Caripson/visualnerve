import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { getBehaviorLibrary, type BehaviorDefinition } from '../behaviors/document';
import { compileBehavior } from '../behaviors/language';
import { behaviorTrust, canRunBehavior, revokeBehaviorSource } from '../behaviors/trust';
import type { Graph } from '../model/types';
import type { SimulationState } from '../simulation/types';
import { reviewSavedStudioSource } from './StudioBehaviorEditor';

export function StudioModelBehaviors({
  graph,
  enabled,
  reserveNode,
  state,
  locked,
  selectionRequest,
  onEnable,
  onReserveNode,
}: {
  graph: Graph;
  enabled: boolean;
  reserveNode: string;
  state?: SimulationState;
  locked: boolean;
  selectionRequest?: { definitionId: string };
  onEnable: (enabled: boolean) => void;
  onReserveNode: (id: string) => void;
}) {
  const { definitions, bindings } = getBehaviorLibrary(graph);
  const sources = useMemo(() => {
    const enabledIds = new Set(
      bindings.filter(({ enabled }) => enabled).map(({ definitionId }) => definitionId),
    );
    return definitions.filter((definition) => {
      if (!enabledIds.has(definition.id)) return false;
      const compiled = compileBehavior(definition.source, definition.version);
      return compiled.ok && compiled.program.contexts.includes('simulation');
    });
  }, [bindings, definitions]);
  const [review, setReview] = useState<BehaviorDefinition>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const details = useRef<HTMLDetailsElement>(null);
  const reviewSource = useRef<HTMLPreElement>(null);
  const handledSelection = useRef<typeof selectionRequest>(undefined);
  const wantsReviewFocus = useRef(false);
  const diagramId = graph.diagram.id;
  useStore(behaviorTrust, ({ grants }) => grants);
  const reserveRows = state?.behaviorTrace?.filter(({ kind }) => kind === 'reserve') ?? [];

  useLayoutEffect(() => {
    if (!selectionRequest || selectionRequest === handledSelection.current || busy) return;
    const definition = sources.find(({ id }) => id === selectionRequest.definitionId);
    if (!definition || !details.current) return;
    handledSelection.current = selectionRequest;
    wantsReviewFocus.current = true;
    details.current.open = true;
    setReview(definition);
    setError('');
  }, [busy, selectionRequest, sources]);

  useLayoutEffect(() => {
    const source = reviewSource.current;
    if (!wantsReviewFocus.current || !source || review?.id !== selectionRequest?.definitionId)
      return;
    wantsReviewFocus.current = false;
    if (!source.closest('[hidden], [inert], details:not([open])')) source.focus();
  }, [review, selectionRequest]);

  if (!sources.length && !reserveRows.length) return null;
  return (
    <details ref={details} className="studio-frame-code">
      <summary>Model Behaviors</summary>
      <div className="studio-behavior-editor">
        <label className="studio-behavior-checkbox">
          <input
            type="checkbox"
            checked={enabled}
            disabled={locked}
            onChange={(event) => onEnable(event.currentTarget.checked)}
          />
          Run saved model Behaviors
        </label>
        {sources.map((definition) => (
          <div className="studio-behavior-source" key={definition.id}>
            <div className="studio-behavior-actions">
              <button type="button" onClick={() => setReview(definition)}>
                Review {definition.name}
              </button>
              {canRunBehavior(diagramId, definition) && (
                <button
                  type="button"
                  onClick={() => revokeBehaviorSource(diagramId, definition.id)}
                >
                  Revoke {definition.name}
                </button>
              )}
            </div>
            {review?.id === definition.id && (
              <>
                <pre
                  ref={reviewSource}
                  tabIndex={-1}
                  data-studio-request-focus={
                    review.id === selectionRequest?.definitionId ? '' : undefined
                  }
                  aria-label={`Saved source for ${definition.name}`}
                >
                  {review.source}
                </pre>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setBusy(true);
                    setError('');
                    void reviewSavedStudioSource(diagramId, review, 'simulation')
                      .then(() => setReview(undefined))
                      .catch((cause) =>
                        setError(cause instanceof Error ? cause.message : String(cause)),
                      )
                      .finally(() => setBusy(false));
                  }}
                >
                  Allow {definition.name}
                </button>
              </>
            )}
          </div>
        ))}
        <label>
          Close reserve below the return threshold
          <select
            value={reserveNode}
            disabled={!enabled || locked}
            onChange={(event) => onReserveNode(event.currentTarget.value)}
          >
            <option value="">Keep reserve under model control</option>
            {graph.simulation?.nodes
              .filter(({ type }) => type === 'work')
              .map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </select>
        </label>
        {error && <p role="alert">{error}</p>}
        {reserveRows.length > 0 && (
          <ol aria-label="Model reserve trace">
            {reserveRows.slice(-20).map(({ decision, timeSeconds, eventSequence }, index) => (
              <li key={`${eventSequence}:${index}`}>
                {decision} at {timeSeconds} s
              </li>
            ))}
          </ol>
        )}
      </div>
    </details>
  );
}
