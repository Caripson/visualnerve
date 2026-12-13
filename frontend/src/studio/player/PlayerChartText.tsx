import { useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { Field } from '../../components/Field';
import type { Graph, GraphNode } from '../../model/types';
import {
  StudioPlayerReviewPagePicker,
  studioPlayerReviewPageSize as pageSize,
} from '../StudioPlayerReviewPagePicker';

type ChartTextEntry = { id: string; title: string; description?: string };

export type ChartTextNavigation = {
  focusAction(id: string): boolean;
};

export function findAvailableChartAction(root: ParentNode | null, id: string) {
  return root?.querySelector<HTMLButtonElement>(
    `button[data-chart-activation-id="${CSS.escape(id)}"]:not([aria-disabled="true"])`,
  );
}

function ChartTextList({
  title,
  pageLabel,
  entries,
  renderEntry,
  navigation,
}: {
  title: string;
  pageLabel: string;
  entries: readonly ChartTextEntry[];
  renderEntry: (entry: ChartTextEntry) => ReactNode;
  navigation?: Ref<ChartTextNavigation>;
}) {
  const heading = useId();
  const list = useRef<HTMLUListElement>(null);
  const pendingFocus = useRef<string>(undefined);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const normalized = query.trim().toLocaleLowerCase();
  const matches = useMemo(
    () =>
      normalized
        ? entries.filter(({ title, description, id }) =>
            [title, description, id].some((value) =>
              value?.toLocaleLowerCase().includes(normalized),
            ),
          )
        : entries,
    [entries, normalized],
  );
  const hasSearch = entries.length > pageSize;
  const first = page * pageSize;

  useImperativeHandle(
    navigation,
    () => ({
      focusAction(id) {
        const index = matches.findIndex((entry) => entry.id === id);
        const allIndex = index < 0 ? entries.findIndex((entry) => entry.id === id) : index;
        if (allIndex < 0) return false;
        const targetPage = Math.floor(allIndex / pageSize);
        if (index >= 0 && targetPage === page) {
          const button = findAvailableChartAction(list.current, id);
          button?.focus();
          return !!button;
        }
        pendingFocus.current = id;
        if (index < 0) setQuery('');
        setPage(targetPage);
        return true;
      },
    }),
    [entries, matches, page],
  );

  useLayoutEffect(() => {
    const id = pendingFocus.current;
    pendingFocus.current = undefined;
    const element = list.current;
    if (!id || !element || element.ownerDocument.activeElement !== element.ownerDocument.body)
      return;
    (
      findAvailableChartAction(element, id) ?? element.closest('details')?.querySelector('summary')
    )?.focus();
  }, [normalized, page]);

  return (
    <section className="standalone-chart-text-list" data-searchable={hasSearch || undefined}>
      <h3 id={heading}>{title}</h3>
      {hasSearch && (
        <>
          <Field title={`Search ${title}`}>
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.currentTarget.value);
                setPage(0);
              }}
            />
          </Field>
          <p role="status">
            {normalized &&
              (matches.length
                ? `${matches.length} of ${entries.length} ${title}.`
                : `No matching ${title}.`)}
          </p>
        </>
      )}
      <StudioPlayerReviewPagePicker
        label={pageLabel}
        count={matches.length}
        page={page}
        onChange={setPage}
      />
      {matches.length > 0 && (
        <ul
          key={`${normalized}:${page}`}
          ref={list}
          aria-labelledby={heading}
          tabIndex={hasSearch ? 0 : undefined}
        >
          {matches.slice(first, first + pageSize).map((entry) => (
            <li key={entry.id}>{renderEntry(entry)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function PlayerChartText({
  id,
  graph,
  nodes,
  focusedNodes,
  focusedEdges,
  edgeEnabled,
  workValues,
  actionIds,
  enabled,
  onActivate,
  ref,
}: {
  id: string;
  graph: Graph;
  nodes: ReadonlyMap<string, GraphNode>;
  focusedNodes: ReadonlySet<string>;
  focusedEdges: ReadonlySet<string>;
  edgeEnabled?: Readonly<Record<string, boolean>>;
  workValues: (id: string) => string | undefined;
  actionIds?: ReadonlySet<string>;
  enabled: boolean;
  onActivate?: (id: string) => void;
  ref: Ref<ChartTextNavigation>;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const nodeNavigation = useRef<ChartTextNavigation>(null);
  const [open, setOpen] = useState(false);
  const connections = useMemo(() => {
    if (!open) return [];
    return graph.edges.flatMap((edge) => {
      const source = nodes.get(edge.sourceNodeId);
      const target = nodes.get(edge.targetNodeId);
      if (!source || !target) return [];
      const [from, to] = edge.direction === 'backward' ? [target, source] : [source, target];
      const directed = edge.direction === 'forward' || edge.direction === 'backward';
      const connection = directed
        ? `From ${from.title} to ${to.title}`
        : `Between ${from.title} and ${to.title}`;
      return [
        {
          id: edge.id,
          title: [connection, edge.direction === 'both' && 'Both directions', edge.label]
            .filter(Boolean)
            .join(' · '),
          description: edge.description,
        },
      ];
    });
  }, [open, graph.edges, nodes]);

  useImperativeHandle(
    ref,
    () => ({
      focusAction(nodeId) {
        if (details.current?.open && enabled && nodeNavigation.current?.focusAction(nodeId))
          return true;
        summary.current?.focus();
        return !!summary.current;
      },
    }),
    [enabled],
  );

  return (
    <details
      id={id}
      className="standalone-chart-text"
      ref={details}
      onToggle={({ currentTarget }) => setOpen(currentTarget.open)}
    >
      <summary ref={summary}>Chart as text</summary>
      {open && (
        <div className="standalone-chart-text-content">
          {graph.diagram.description?.trim() && <p>{graph.diagram.description}</p>}
          <ChartTextList
            title="Chart nodes"
            pageLabel="Chart node page"
            entries={graph.nodes}
            navigation={nodeNavigation}
            renderEntry={(node) => {
              const values = workValues(node.id);
              return (
                <>
                  <strong>{node.title}</strong>
                  {focusedNodes.has(node.id) && ' · Highlighted'}
                  {node.description?.trim() && <p>{node.description}</p>}
                  {values && <p>{values}</p>}
                  {onActivate && actionIds?.has(node.id) && (
                    <button
                      type="button"
                      className="standalone-chart-text-action"
                      data-chart-activation-id={node.id}
                      aria-label={`Activate Chart node ${node.title}`}
                      aria-disabled={!enabled}
                      tabIndex={enabled ? undefined : -1}
                      onPointerDown={(event) => {
                        if (!enabled) event.preventDefault();
                      }}
                      onClick={() => {
                        if (enabled) onActivate(node.id);
                      }}
                    >
                      Activate
                    </button>
                  )}
                </>
              );
            }}
          />
          {connections.length > 0 && (
            <ChartTextList
              title="Chart connections"
              pageLabel="Chart connection page"
              entries={connections}
              renderEntry={({ id, title, description }) => {
                const available = edgeEnabled?.[id];
                return (
                  <>
                    <p>
                      {title}
                      {available !== undefined && (available ? ' · Open' : ' · Closed')}
                      {focusedEdges.has(id) && ' · Highlighted'}
                    </p>
                    {description?.trim() && <p>{description}</p>}
                  </>
                );
              }}
            />
          )}
        </div>
      )}
    </details>
  );
}
