import { useState } from 'react';
import { useStore } from 'zustand';
import type { Graph } from '../model/types';
import { BehaviorParameter } from './BehaviorBindings';
import type { BehaviorDefinition, BehaviorParameters } from './document';
import type { BehaviorProgram } from './language';
import { cancelWorkflow, runApprovedWorkflow, workflowRuns } from './workflow-runner';

const busyStatuses = ['preparing', 'saving', 'exporting'];

export function WorkflowRunPanel({
  graph,
  definition,
  program,
}: {
  graph: Graph;
  definition: BehaviorDefinition;
  program: BehaviorProgram;
}) {
  const [values, setValues] = useState<BehaviorParameters>({});
  const [error, setError] = useState('');
  const latest = useStore(workflowRuns, (state) => state.report);
  const report =
    latest?.diagramId === graph.diagram.id && latest.definitionId === definition.id
      ? latest
      : undefined;
  const busy = latest && busyStatuses.includes(latest.status);
  return (
    <details>
      <summary>Manual workflow</summary>
      {program.parameters.map((parameter) => (
        <BehaviorParameter
          key={parameter.name}
          graph={graph}
          simulation={false}
          parameter={parameter}
          value={
            Object.hasOwn(values, parameter.name) ? values[parameter.name] : parameter.defaultValue
          }
          onChange={(value) => {
            setValues((before) => {
              const entries = Object.entries(before).filter(([name]) => name !== parameter.name);
              if (value !== undefined) entries.push([parameter.name, value]);
              return Object.fromEntries(entries);
            });
          }}
        />
      ))}
      <div className="behavior-actions">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setError('');
            void runApprovedWorkflow(graph.diagram.id, definition.id, values).catch((failure) =>
              setError((failure as Error).message),
            );
          }}
        >
          Run workflow
        </button>
        {busy && report && (
          <button type="button" onClick={cancelWorkflow}>
            Cancel workflow
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {report && (
        <div aria-label="Workflow result" className="behavior-trace" role="region">
          <p role={report.status === 'error' ? 'alert' : 'status'}>
            {report.status === 'complete' ? 'Workflow complete' : (report.message ?? report.status)}
            {report.location &&
              report.status === 'error' &&
              ` · Line ${report.location.line}, column ${report.location.column}`}
          </p>
          {report.savedRevision !== undefined && (
            <p>Saved diagram revision {report.savedRevision}</p>
          )}
          {report.video && (
            <p>
              Video {report.video.source} · {report.video.status}
              {report.video.fileName && ` · ${report.video.fileName}`}
            </p>
          )}
          {report.video && report.status === 'exporting' && (
            <progress max={1} value={report.video.progress} aria-label="Workflow video progress" />
          )}
          <ol>
            {report.trace.map(({ line, column, action, outcome, message }, index) => (
              <li key={`${report.id}:${index}`}>
                Line {line}, column {column} · {action} · {outcome} · {message}
              </li>
            ))}
          </ol>
        </div>
      )}
    </details>
  );
}
