import { useRef, useState } from 'react';
import { BehaviorSourceCode, BehaviorSourceLocationButton } from '../behaviors/BehaviorSource';
import type { BehaviorLocation } from '../behaviors/language';
import type { SimulationView } from './service';
import type { SimulationBehaviorTrace } from './types';

const decisions: Record<string, string> = {
  'already-open': 'Reserve slot is already open',
  'not-a-work-node': 'Receiver is not a Work node',
  'unsupported-staffing-configuration': 'Staffing configuration is unsupported',
  'schedule-closed': 'Work or staff schedule is closed',
  'queue-empty': 'No customer is waiting in the queue',
  'staff-busy': 'Staff busy',
  'capacity-limit': 'Work capacity limit reached',
  'opened-and-allocated': 'Reserve slot opened and staff allocated',
  'closing-after-current': 'Closing after the current item',
  closed: 'Reserve slot closed',
  'already-closing': 'Reserve slot is already closing',
  'already-closed': 'Reserve slot is already closed',
  'no-active-handler': 'No active handler received this message',
  'due-time-limit': 'Delivery limit reached at this time',
  'pending-limit': 'Pending message limit reached',
  'run-limit': 'Run message limit reached',
  'beyond-horizon': 'Discarded beyond run horizon',
  cancelled: 'Cancelled at run stop',
  queued: 'Queued for delivery',
  handled: 'Delivered to active handler',
};

export function BehaviorRunTrace({
  view,
  archiveReplay,
}: {
  view: SimulationView;
  archiveReplay?: { approved: boolean; busy: boolean; allow(): void; revoke(): void };
}) {
  const capture = useRef<HTMLDetailsElement>(null);
  const [selectedSource, setSelectedSource] = useState<{
    runId: string;
    definitionId: string;
    location: BehaviorLocation;
  }>();
  const snapshot = view.run.options.behaviors;
  if (!snapshot) return null;
  const rows = view.state?.behaviorTrace ?? view.run.result?.behaviorTrace ?? [];
  const definitions = new Map(
    snapshot.definitions.map((definition) => [definition.id, definition]),
  );
  const nodes = new Map(view.run.model.nodes.map((node) => [node.id, node.name]));
  const resources = new Map(
    view.run.model.resources.map((resource) => [resource.id, resource.name]),
  );
  const node = (id: string) => nodes.get(id) ?? id;
  const describe = (entry: SimulationBehaviorTrace) => {
    switch (entry.kind) {
      case 'queueChanged':
        return `queueChanged ${entry.previousLength} → ${entry.length}`;
      case 'send':
        return `Send “${entry.message}” to ${node(entry.targetNodeId!)}`;
      case 'message':
      case 'discard':
        return `Message “${entry.message}” from ${node(entry.sourceNodeId!)}`;
      case 'reserve':
        return entry.resourceId
          ? `Reserve slot using ${resources.get(entry.resourceId) ?? entry.resourceId}`
          : 'Reserve slot';
      case 'error':
        return 'Behavior stopped';
    }
  };
  return (
    <details className="simulation-behavior-trace" open>
      <summary>Behavior trace</summary>
      {!rows.length && <p>No Behavior events at this time.</p>}
      <ol aria-label="Simulated Behavior events">
        {rows.map((entry) => {
          const definitionId = entry.definitionId ?? entry.sourceDefinitionId;
          const bindingId = entry.bindingId ?? entry.sourceBindingId;
          // A receiver location and the message's originating call site may refer to different definitions.
          const own =
            entry.definitionId && entry.line && entry.column
              ? {
                  definition: definitions.get(entry.definitionId),
                  line: entry.line,
                  column: entry.column,
                }
              : undefined;
          const origin =
            entry.sourceDefinitionId && entry.sourceLine && entry.sourceColumn
              ? {
                  definition: definitions.get(entry.sourceDefinitionId),
                  line: entry.sourceLine,
                  column: entry.sourceColumn,
                }
              : undefined;
          const site = own?.definition ? own : origin;
          const definition = site?.definition;
          return (
            <li key={entry.sequence}>
              <time>{entry.timeSeconds} s</time> · phase {entry.phase} · event {entry.eventSequence}{' '}
              · {node(entry.nodeId)}
              {definitionId && ` · ${definitions.get(definitionId)?.name}`}
              {bindingId && (
                <>
                  {' '}
                  · <span title={bindingId}>instance {bindingId.slice(0, 8)}</span>
                </>
              )}
              {site && definition && (
                <>
                  {' · '}
                  <BehaviorSourceLocationButton
                    location={site}
                    sourceName={`${definition.name} captured run source`}
                    onClick={() => {
                      if (capture.current) capture.current.open = true;
                      setSelectedSource({
                        runId: view.run.id,
                        definitionId: definition.id,
                        location: { line: site.line, column: site.column },
                      });
                    }}
                  />
                </>
              )}
              {' · '}
              {describe(entry)}
              {entry.messageId && ` · message #${entry.messageId}`}
              {entry.dueAtSeconds !== undefined &&
                ` · sent ${entry.sentAtSeconds} s · scheduled delivery ${entry.dueAtSeconds} s`}
              {entry.parentMessageId !== undefined && ` · in reply to #${entry.parentMessageId}`}
              {entry.decision &&
                ` · ${Object.hasOwn(decisions, entry.decision) ? decisions[entry.decision] : entry.decision}`}
              {entry.particleId !== undefined && ` · customer #${entry.particleId}`}
            </li>
          );
        })}
      </ol>
      <details ref={capture}>
        <summary>Captured Behavior source</summary>
        {snapshot.definitions.map((definition) => (
          <section key={definition.id} aria-label={definition.name}>
            <strong>{definition.name}</strong>
            <p>Language version {definition.version}</p>
            <BehaviorSourceCode
              source={definition}
              location={
                selectedSource?.runId === view.run.id &&
                selectedSource.definitionId === definition.id
                  ? selectedSource.location
                  : undefined
              }
            />
          </section>
        ))}
        {archiveReplay && (
          <div className="simulation-row">
            {archiveReplay.approved ? (
              <>
                <p role="status">Replay approved for this saved run in this tab.</p>
                <button type="button" onClick={archiveReplay.revoke}>
                  Revoke captured replay approval
                </button>
              </>
            ) : (
              <button type="button" disabled={archiveReplay.busy} onClick={archiveReplay.allow}>
                Allow replay of captured source
              </button>
            )}
          </div>
        )}
      </details>
    </details>
  );
}
