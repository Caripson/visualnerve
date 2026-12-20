import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import type { Graph } from '../model/types';
import { BehaviorParameter } from './BehaviorBindings';
import type { BehaviorDefinition, BehaviorParameters } from './document';
import type { BehaviorProgram } from './language';
import {
  applyWorkflowReview,
  cancelWorkflow,
  dismissWorkflowReview,
  runApprovedWorkflow,
  workflowRuns,
} from './workflow-runner';

const busyStatuses = ['preparing', 'review', 'saving', 'exporting'];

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
  const review = report?.review;
  const download = review?.download;
  const diagramId = graph.diagram.id;
  const definitionId = definition.id;
  useEffect(() => () => dismissWorkflowReview(diagramId, definitionId), [diagramId, definitionId]);
  return (
    <details
      onToggle={(event) => {
        if (!event.currentTarget.open) dismissWorkflowReview(diagramId, definitionId);
      }}
    >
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
            dismissWorkflowReview(diagramId, definitionId);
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
        {busy && report && !review && (
          <button type="button" onClick={cancelWorkflow}>
            Cancel workflow
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {report && (
        <div aria-label="Workflow result" className="behavior-trace" role="region">
          <p role={report.status === 'error' ? 'alert' : 'status'}>
            {review
              ? review.changes
                ? 'Review changes · one Undo'
                : 'Review video export'
              : report.status === 'complete'
                ? 'Workflow complete'
                : (report.message ?? report.status)}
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
          {download && (
            <div className="workflow-download">
              <strong>
                {download.source === 'nodes' ? 'Numbered nodes' : 'Storyboard'} ·{' '}
                {download.steps.length} {download.steps.length === 1 ? 'step' : 'steps'}
              </strong>
              <p>{download.steps.join(' → ')}</p>
              <p>Browser download · {download.name} (MP4 or WebM) · No audio or subtitles</p>
              {review?.changes && (
                <p>Changes are saved before recording. Cancelling during export keeps them.</p>
              )}
            </div>
          )}
          <ol className={review ? 'workflow-review' : undefined}>
            {report.trace.map(({ line, column, action, outcome, message }, index) => (
              <li key={`${report.id}:${index}`}>
                {review ? (
                  <>
                    <span>Line {line}</span> {message}
                  </>
                ) : (
                  <>
                    Line {line}, column {column} · {action} · {outcome} · {message}
                  </>
                )}
              </li>
            ))}
          </ol>
          {review && (
            <div className="behavior-actions">
              <button
                type="button"
                className="primary"
                onClick={() => applyWorkflowReview(report.id)}
              >
                {download
                  ? review.changes
                    ? 'Apply and export video'
                    : 'Export video'
                  : 'Apply changes'}
              </button>
              <button type="button" onClick={cancelWorkflow}>
                Cancel workflow
              </button>
            </div>
          )}
        </div>
      )}
    </details>
  );
}
