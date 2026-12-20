import { studioEnabled } from '../studio/feature';
import { useEffect, useMemo, useState } from 'react';
import { StorageError } from '../model/errors';
import { useEditor } from '../state/editor';
import { workspace } from '../storage/workspace';
import { BehaviorDiagnosticMessage } from './BehaviorDiagnosticMessage';
import { BehaviorSourceCode } from './BehaviorSource';
import { type BehaviorDefinition } from './document';
import { behaviorEditAllowed } from './interaction';
import { compileBehavior, type BehaviorLocation, type BehaviorProgram } from './language';
import {
  behaviorTemplateCategories,
  builtInBehaviorTemplates,
  type BehaviorTemplate,
  type BehaviorTemplateRevision,
  listUserBehaviorTemplates,
  removeUserBehaviorTemplate,
  saveUserBehaviorTemplate,
} from './templates';
import { behaviorTrust } from './trust';

export function BehaviorProgramDetails({
  program,
  category,
}: {
  program: BehaviorProgram;
  category?: string;
}) {
  const editor = program.contexts.includes('editor');
  const simulation = program.contexts.includes('simulation');
  return (
    <dl className="behavior-program-details">
      {category && (
        <>
          <dt>Category</dt>
          <dd>{category}</dd>
        </>
      )}
      <dt>Context</dt>
      <dd>
        {[editor && 'Diagram editing', simulation && 'Simulation'].filter(Boolean).join(' and ') ||
          'No handlers'}
      </dd>
      <dt>Compatible nodes</dt>
      <dd>
        {[editor && 'Cards in editing diagrams', simulation && 'Work nodes in simulators']
          .filter(Boolean)
          .join(' and ') || 'None'}
      </dd>
      <dt>Parameters</dt>
      <dd>
        {program.parameters.length ? (
          <ul>
            {program.parameters.map(({ name, type, defaultValue }) => (
              <li key={name}>
                {name} ({type}
                {defaultValue === undefined
                  ? ', required'
                  : `, default ${JSON.stringify(defaultValue)}`}
                )
              </li>
            ))}
          </ul>
        ) : (
          'None'
        )}
      </dd>
    </dl>
  );
}

type TemplateAction =
  | {
      copy: (template: BehaviorTemplate, revision: BehaviorTemplateRevision) => void;
      copyDisabled: boolean;
    }
  | { editing: BehaviorDefinition; canSave: boolean; draft: (source: string) => void };

export function BehaviorTemplates({
  diagramId,
  scope,
  action,
}: {
  diagramId: string;
  scope: symbol;
  action: TemplateAction;
}) {
  const [user, setUser] = useState<{ scope: symbol; templates: readonly BehaviorTemplate[] }>();
  const [choice, setChoice] = useState({ id: builtInBehaviorTemplates[0].id, revision: 0 });
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [diagnosticSource, setDiagnosticSource] = useState<{
    revision: BehaviorTemplateRevision;
    location: BehaviorLocation;
  }>();
  const currentUser = user?.scope === scope ? user.templates : undefined;
  const template =
    [...builtInBehaviorTemplates, ...(currentUser ?? [])].find((item) => item.id === choice.id) ??
    builtInBehaviorTemplates[0];
  const revision =
    template.revisions.find((item) => item.revision === choice.revision) ??
    template.revisions.at(-1)!;
  const selectedIsUser = !template.id.startsWith('builtin:');
  const preview = useMemo(
    () => compileBehavior(revision.source, revision.languageVersion),
    [revision],
  );
  const editing = 'editing' in action ? action.editing : undefined;
  const editingSource = editing?.draftSource ?? editing?.source ?? '';
  const canSave = 'canSave' in action && action.canSave;

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    setError('');
    void listUserBehaviorTemplates(workspace.repo.db).then(
      ({ templates }) => {
        if (active && behaviorTrust.getState().scope === scope) setUser({ scope, templates });
      },
      (error: unknown) => {
        if (active && behaviorTrust.getState().scope === scope) setError((error as Error).message);
      },
    );
    return () => {
      active = false;
    };
  }, [expanded, scope]);

  const isCurrent = () =>
    behaviorTrust.getState().scope === scope &&
    useEditor.getState().graph?.diagram.id === diagramId &&
    behaviorEditAllowed(diagramId);
  const checkCurrent = () => {
    if (!isCurrent()) throw new StorageError(409, 'The diagram or workspace changed. Try again.');
  };
  const update = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      checkCurrent();
      await work();
    } catch (error) {
      if (isCurrent()) setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = (templateId?: string) => {
    if (!editing || !canSave) return;
    void update(async () => {
      const { catalog, templateId: id } = await saveUserBehaviorTemplate(
        workspace.repo.db,
        {
          templateId,
          name: editing.name,
          languageVersion: editing.version,
          source: editingSource,
        },
        checkCurrent,
      );
      checkCurrent();
      setUser({ scope, templates: catalog.templates });
      setChoice({ id, revision: 0 });
      setNotice(templateId ? 'Saved a new template version.' : 'Saved a new reusable template.');
    });
  };

  return (
    <details
      className="behavior-template-tools"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>Reusable templates</summary>
      <a
        href={`/help/behaviors/#${template.guideAnchor ?? 'recipes'}`}
        target="_blank"
        rel="noreferrer"
      >
        Template recipe help
      </a>
      <label className="behavior-field">
        Behavior template
        <select
          value={template.id}
          onChange={(event) => {
            setChoice({ id: event.target.value, revision: 0 });
            setRemoving(false);
            setNotice('');
          }}
        >
          <optgroup label="Built-in templates">
            {builtInBehaviorTemplates
              .filter((template) => !template.studioOnly || studioEnabled)
              .map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </optgroup>
          {!!currentUser?.length && (
            <optgroup label="My templates">
              {currentUser.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <label className="behavior-field">
        Template version
        <select
          value={revision.revision}
          onChange={(event) => setChoice({ id: template.id, revision: Number(event.target.value) })}
        >
          {template.revisions.map(({ revision, languageVersion }) => (
            <option key={revision} value={revision}>
              Version {revision} · Language version {languageVersion}
            </option>
          ))}
        </select>
      </label>
      <details>
        <summary>Preview template source</summary>
        {preview.ok ? (
          <BehaviorProgramDetails
            program={preview.program}
            category={behaviorTemplateCategories[template.category]}
          />
        ) : (
          <BehaviorDiagnosticMessage
            diagnostic={preview.error}
            sourceLink={{
              name: `${template.name} template source`,
              open: () =>
                setDiagnosticSource({
                  revision,
                  location: { line: preview.error.line, column: preview.error.column },
                }),
            }}
          />
        )}
        <BehaviorSourceCode
          source={{
            name: template.name,
            version: revision.languageVersion,
            source: revision.source,
          }}
          location={diagnosticSource?.revision === revision ? diagnosticSource.location : undefined}
        />
      </details>
      {'copy' in action ? (
        <button
          type="button"
          disabled={!preview.ok || action.copyDisabled}
          onClick={() => action.copy(template, revision)}
        >
          Copy as editable draft
        </button>
      ) : (
        <div className="behavior-actions">
          <button
            type="button"
            disabled={!preview.ok || action.editing.version !== revision.languageVersion}
            onClick={() => action.draft(revision.source)}
          >
            Load this version as draft
          </button>
          <button type="button" disabled={busy || !currentUser || !canSave} onClick={() => save()}>
            Save source as new template
          </button>
          {selectedIsUser && (
            <button type="button" disabled={busy || !canSave} onClick={() => save(template.id)}>
              Save source as next template version
            </button>
          )}
          {action.editing.version !== revision.languageVersion && (
            <p>Copy this template to use a different language version.</p>
          )}
        </div>
      )}
      {selectedIsUser &&
        (removing ? (
          <div>
            <p>Delete the saved template and all its versions?</p>
            <div className="behavior-actions">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void update(async () => {
                    const { templates } = await removeUserBehaviorTemplate(
                      workspace.repo.db,
                      template.id,
                      checkCurrent,
                    );
                    checkCurrent();
                    setUser({ scope, templates });
                    setRemoving(false);
                    setNotice('Deleted the saved template.');
                  })
                }
              >
                Delete saved template
              </button>
              <button type="button" disabled={busy} onClick={() => setRemoving(false)}>
                Keep saved template
              </button>
            </div>
          </div>
        ) : (
          <button type="button" disabled={busy} onClick={() => setRemoving(true)}>
            Remove saved template
          </button>
        ))}
      {error && (
        <p className="behavior-diagnostic" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </details>
  );
}
