import {
  InfrastructureTemplatePreview,
  infrastructureTemplateHints,
} from '../simulation/infrastructure/InfrastructureTemplatePreview';
import { presentationMessage } from '../presentation/display-messages';
import { diagramModeLabel, templateLabel } from '../ui/editor-labels';
import { ownerKindKeys } from './ui-labels';
import { APP_LOCALES, useI18n, type AppLocale } from '../i18n';
import { VoiceSettings } from './VoiceSettings';
import { useEffect, useState } from 'react';
import {
  Download,
  FileText,
  GitBranch,
  Plus,
  Search as SearchIcon,
  Trash2,
  Users,
} from 'lucide-react';
import { Modal } from './Modal';
import { Field } from './Field';
import { useEditor } from '../state/editor';
import { workspace } from '../storage/workspace';
import { templates } from '../templates/catalog';
import { createTemplateDiagram } from '../templates/create';
import { type Owner, type Graph } from '../model/types';
import { DataPrivacy, StorageNotice } from './DataPrivacy';
import { McpSettings } from './McpSettings';
import { ImportSettings } from './ImportSettings';
import { ProjectFileLimitSettings } from './ProjectFileLimitSettings';
import type { WorkspaceBackup } from '../storage/database';
import { BackupSecurityNotice } from '../security/BackupSecurityNotice';
import { VaultSettings } from '../security/VaultSettings';
import { vaultSession } from '../storage/runtime';
import { isEncryptedWorkspaceSurface } from '../security/surface';
import { getIbmSymbol } from '../flowchart/ibm-symbols';
import { studioDevEnabled } from '../studio/feature';
import { studioTemplateInfo, studioTemplates } from '../studio/template-catalog';
import { StudioTemplateCard } from '../studio/StudioTemplateCard';
import { StudioTemplateInstructions } from '../studio/StudioTemplateGuide';
import {
  TemplatePreview,
  notationTemplate,
  templateCollections,
  templateGroups,
  templateGroup,
  templateMatches,
  type TemplateCollectionFilter,
} from '../notation/TemplatePreview';
export function NewDiagram({ close }: { close: () => void }) {
  const { t: translate } = useI18n();
  const [name, setName] = useState('Untitled diagram');
  const [template, setTemplate] = useState('blank');
  const [query, setQuery] = useState('');
  const [collection, setCollection] = useState<TemplateCollectionFilter>('all');
  const [analyticsMode, setAnalyticsMode] = useState<'example' | 'import'>('example');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const showStudio = studioDevEnabled;
  const catalog = showStudio ? [...templates, ...studioTemplates] : templates;
  const visibleTemplates = catalog.filter((value) =>
    templateMatches(value, query, collection, templateLabel(translate, value.key, value.name)),
  );
  const selectedTemplate = catalog.find((value) => value.key === template)!;
  const selectedStudio = showStudio ? studioTemplateInfo(template) : undefined;
  return (
    <Modal title={translate('workspace.newDiagram')} close={close} wide>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setBusy(true);
          try {
            await createTemplateDiagram(template, name, analyticsMode);
            close();
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}
      >
        <Field title={translate('dialogs.nameField')}>
          <input
            aria-label={translate('dialogs.newDiagramName')}
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.target.select()}
            required
          />
        </Field>
        <div className="eyebrow template-label">{translate('dialogs.templateHeading')}</div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))',
            gap: 12,
          }}
        >
          <Field title="Find a template">
            <input
              type="search"
              aria-label="Find a template"
              placeholder="Name, notation or diagram family"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.preventDefault();
              }}
            />
          </Field>
          <Field title="Template collection">
            <select
              aria-label="Template collection"
              value={collection}
              onChange={(event) => setCollection(event.target.value as TemplateCollectionFilter)}
            >
              {templateCollections
                .filter(([value]) => value !== 'studio' || showStudio)
                .map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
            </select>
          </Field>
        </div>
        <p role="status" style={{ fontSize: 12, color: 'var(--muted)' }}>
          {visibleTemplates.length} of {catalog.length} templates · Selected:{' '}
          {templateLabel(translate, selectedTemplate.key, selectedTemplate.name)}
        </p>
        {!visibleTemplates.length && (
          <p>No templates match. Try a shorter search or choose All templates.</p>
        )}
        {templateGroups.map((group) => {
          const members = visibleTemplates.filter((value) => templateGroup(value.key) === group.id);
          if (!members.length) return null;
          return (
            <section
              key={group.id}
              aria-labelledby={`template-group-${group.id}`}
              style={{ marginTop: 18 }}
            >
              <h3 id={`template-group-${group.id}`} style={{ fontSize: 13, margin: '0 0 10px' }}>
                {group.label}
              </h3>
              <div
                className={
                  group.id === 'studio' ? 'template-grid studio-template-gallery' : 'template-grid'
                }
              >
                {members.map((t) => {
                  const studio = showStudio && studioTemplateInfo(t.key);
                  if (studio)
                    return (
                      <StudioTemplateCard
                        key={t.key}
                        template={studio}
                        selected={template === t.key}
                        select={() => {
                          if (name === 'Untitled diagram' || name === selectedStudio?.name)
                            setName(studio.name);
                          setTemplate(t.key);
                        }}
                      />
                    );
                  return (
                    <button
                      type="button"
                      key={t.key}
                      className={`template-option ${template === t.key ? 'selected' : ''}`}
                      aria-pressed={template === t.key}
                      onClick={() => setTemplate(t.key)}
                    >
                      <div
                        className={`template-preview ${notationTemplate(t.key) ? 'preview-notation' : t.key === 'ibm-flowcharting' ? 'preview-ibm' : t.key === 'time-series-analysis' ? 'preview-analytics' : `preview-${t.type}`}`}
                        style={
                          notationTemplate(t.key)
                            ? { height: 84, color: 'var(--accent)', padding: 4 }
                            : infrastructureTemplateHints[t.key]
                              ? { display: 'grid', placeItems: 'center', color: 'var(--accent)' }
                              : t.key === 'ibm-flowcharting'
                                ? { display: 'grid', placeItems: 'center', color: 'var(--accent)' }
                                : undefined
                        }
                        aria-hidden="true"
                      >
                        {notationTemplate(t.key) ? (
                          <TemplatePreview templateKey={t.key} />
                        ) : infrastructureTemplateHints[t.key] ? (
                          <InfrastructureTemplatePreview templateKey={t.key} />
                        ) : t.key === 'ibm-flowcharting' ? (
                          <svg viewBox="0 0 140 64" style={{ width: '90%', height: '90%' }}>
                            <path
                              d="M34 32H51M83 32H104"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.5"
                            />
                            <path
                              d="M47 29L51 32L47 35M100 29L104 32L100 35"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.5"
                            />
                            {(
                              [
                                ['ibm-process', 'translate(4 18) scale(.3 .28)'],
                                ['ibm-decision', 'translate(51 13) scale(.32 .38)'],
                                ['ibm-document', 'translate(104 18) scale(.3 .3)'],
                              ] as const
                            ).map(([id, transform]) => (
                              <path
                                key={id}
                                data-ibm-preview={id}
                                d={getIbmSymbol(id)!.outlinePath}
                                transform={transform}
                                fill="var(--surface)"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                vectorEffect="non-scaling-stroke"
                                strokeLinejoin="round"
                              />
                            ))}
                          </svg>
                        ) : t.key === 'time-series-analysis' ? (
                          <svg viewBox="0 0 140 64">
                            <path
                              d="M8 52H132M8 8V52"
                              fill="none"
                              stroke="currentColor"
                              opacity=".3"
                            />
                            <path
                              d="M10 45L26 38L42 40L58 27L74 31L90 14L106 19L130 8"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="3"
                            />
                            <path
                              d="M8 25H132"
                              fill="none"
                              stroke="currentColor"
                              strokeDasharray="4 4"
                              opacity=".5"
                            />
                            <circle cx="90" cy="14" r="4" fill="currentColor" />
                          </svg>
                        ) : (
                          <>
                            <span />
                            <i />
                            <i />
                            <i />
                          </>
                        )}
                      </div>
                      <b>{templateLabel(translate, t.key, t.name)}</b>
                      <small>
                        {notationTemplate(t.key)
                          ? `${t.nodes} editable example objects · ${notationTemplate(t.key)!.diagramKind.replaceAll('-', ' ')}`
                          : infrastructureTemplateHints[t.key]
                            ? infrastructureTemplateHints[t.key]
                            : t.key === 'ibm-flowcharting'
                              ? 'Based on the IBM GX20-8020 stencil'
                              : t.key === 'time-series-analysis'
                                ? 'Import → Explore → Measure → Detect → Validate → Simulate'
                                : t.key === 'process-simulator-blank'
                                  ? translate('dialogs.templateGuidedProcessHint')
                                  : t.key === 'process-simulator'
                                    ? translate('dialogs.templateKioskHint')
                                    : t.key === 'delivery-network-simulator'
                                      ? translate('dialogs.templateNestedProcessHint')
                                      : t.nodes
                                        ? translate('dialogs.templateCounts', {
                                            count: t.nodes,
                                            type: diagramModeLabel(translate, t.type),
                                          })
                                        : translate('dialogs.blankTemplateHint')}
                      </small>
                    </button>
                  );
                })}
              </div>
              {group.id === 'studio' &&
                selectedStudio &&
                members.some(({ key }) => key === selectedStudio.key) && (
                  <StudioTemplateInstructions template={selectedStudio} />
                )}
            </section>
          );
        })}
        {template === 'time-series-analysis' && (
          <fieldset className="analytics-template-choice">
            <legend>Start your analysis</legend>
            <label>
              <input
                type="radio"
                name="analytics-start"
                checked={analyticsMode === 'example'}
                onChange={() => setAnalyticsMode('example')}
              />{' '}
              Use example data
            </label>
            <label>
              <input
                type="radio"
                name="analytics-start"
                checked={analyticsMode === 'import'}
                onChange={() => setAnalyticsMode('import')}
              />{' '}
              Import your data
            </label>
            <p>
              Growth & Churn includes illustrative example data. Your analysis is saved in the
              encrypted local workspace.
            </p>
          </fieldset>
        )}
        {error && <p className="form-error">{presentationMessage(error, translate)}</p>}
        <div className="modal-actions">
          <button type="button" onClick={close}>
            {translate('dialogs.cancel')}
          </button>
          <button className="primary" disabled={busy || !name.trim()}>
            {busy ? translate('dialogs.creating') : translate('dialogs.createDiagram')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export { ExportDialog } from './ExportDialog';
export function OwnersDialog({ close }: { close: () => void }) {
  const { t } = useI18n();
  const owners = useEditor((s) => s.owners);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Owner | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [team, setTeam] = useState('');
  const [role, setRole] = useState('');
  const [kind, setKind] = useState<Owner['kind']>('person');
  const [color, setColor] = useState('#31766c');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const choose = (o: Owner | null) => {
    setSelected(o);
    setName(o?.name ?? '');
    setEmail(o?.email ?? '');
    setTeam(o?.team ?? '');
    setRole(o?.role ?? '');
    setKind(o?.kind ?? 'person');
    setColor(o?.color ?? '#31766c');
    setError('');
  };
  return (
    <Modal title={t('workspace.owners')} close={close} wide>
      <div className="owner-dialog">
        <div className="owner-list">
          <input
            aria-label={t('dialogs.searchOwners')}
            placeholder={t('dialogs.searchOwnersPlaceholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="full" onClick={() => choose(null)}>
            <Plus size={14} />
            {t('dialogs.newOwner')}
          </button>
          {owners
            .filter((o) =>
              `${o.name} ${o.email} ${o.team} ${o.role} ${JSON.stringify(o.metadata)}`
                .toLowerCase()
                .includes(query.toLowerCase()),
            )
            .map((o) => (
              <button
                key={o.id}
                className={`owner-row ${selected?.id === o.id ? 'active' : ''}`}
                onClick={() => choose(o)}
              >
                <span className="avatar" style={{ background: `${o.color}20`, color: o.color }}>
                  {o.name.slice(0, 2).toUpperCase()}
                </span>
                <span>
                  <b>{o.name}</b>
                  <small>{o.team || t(ownerKindKeys[o.kind])}</small>
                </span>
              </button>
            ))}
          {!owners.length && <p className="muted">{t('dialogs.ownersHint')}</p>}
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            try {
              const data = {
                name,
                email,
                team,
                role,
                kind,
                color,
                metadata: selected?.metadata ?? {},
                ...(selected ? { version: selected.version } : {}),
              };
              const o = await workspace.execute<Owner>(
                selected ? `/owners/${selected.id}` : '/owners',
                selected ? 'PATCH' : 'POST',
                data,
              );
              await workspace.refresh();
              choose(o);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <h3>{selected ? t('dialogs.editOwner') : t('dialogs.newOwner')}</h3>
          <Field title={t('dialogs.nameField')}>
            <input
              aria-label={t('dialogs.ownerNameAria')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </Field>
          <Field title={t('dialogs.ownerKindField')}>
            <select
              aria-label={t('dialogs.ownerKindAria')}
              value={kind}
              onChange={(e) => setKind(e.target.value as typeof kind)}
            >
              {(
                ['person', 'team', 'department', 'system', 'organization', 'external'] as const
              ).map((v) => (
                <option key={v} value={v}>
                  {t(ownerKindKeys[v])}
                </option>
              ))}
            </select>
          </Field>
          <Field title={t('dialogs.ownerTeamField')}>
            <input
              aria-label={t('dialogs.ownerTeamAria')}
              value={team}
              onChange={(e) => setTeam(e.target.value)}
            />
          </Field>
          <Field title={t('dialogs.ownerRoleField')}>
            <input
              aria-label={t('dialogs.ownerRoleAria')}
              value={role}
              onChange={(e) => setRole(e.target.value)}
            />
          </Field>
          <Field title={t('dialogs.ownerEmailField')}>
            <input
              aria-label={t('dialogs.ownerEmailAria')}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field title={t('dialogs.ownerColorField')}>
            <input
              aria-label={t('dialogs.ownerColorAria')}
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
            />
          </Field>
          {error && <p className="form-error">{presentationMessage(error, t)}</p>}
          <button className="primary full" disabled={busy || !name.trim()}>
            <Users size={14} />
            {busy
              ? t('workspace.saving')
              : selected
                ? t('dialogs.saveOwner')
                : t('dialogs.createOwner')}
          </button>
        </form>
      </div>
    </Modal>
  );
}
export function SearchDialog({ close }: { close: () => void }) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<
    { diagramId: string; nodeId?: string; title: string; kind: string }[]
  >([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      if (!query.trim()) {
        setResults([]);
        return;
      }
      try {
        const data = await workspace.execute<typeof results>(
          `/search?q=${encodeURIComponent(query)}`,
        );
        if (active) {
          setResults(data);
          setError('');
        }
      } catch (error) {
        if (active) setError((error as Error).message);
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);
  return (
    <Modal title={t('dialogs.searchWorkspaceTitle')} close={close}>
      <div className="search-input">
        <SearchIcon size={17} />
        <input
          aria-label={t('dialogs.globalSearchAria')}
          autoFocus
          placeholder={t('dialogs.globalSearchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {error && <p className="muted">{presentationMessage(error, t)}</p>}
      <div className="search-results">
        {results.map((r, i) => (
          <button
            key={`${r.nodeId ?? r.diagramId}-${i}`}
            onClick={async () => {
              await workspace.open(r.diagramId, r.nodeId);
              close();
            }}
          >
            {r.kind === 'node' ? <GitBranch size={16} /> : <FileText size={16} />}
            <span>
              <b>{r.title}</b>
              <small>
                {useEditor.getState().diagrams.find((d) => d.id === r.diagramId)?.name ?? r.kind}
              </small>
            </span>
            <span className="muted">↵</span>
          </button>
        ))}
        {query && !results.length && (
          <p className="muted">{t('dialogs.globalNoResults', { query })}</p>
        )}
      </div>
    </Modal>
  );
}
export function SettingsDialog({
  close,
  theme,
  setTheme,
  restore,
  onReadBackup,
}: {
  close: () => void;
  theme: string;
  setTheme: (value: string) => void;
  restore: (backup: WorkspaceBackup, destination: string) => void;
  onReadBackup?: (file: File, destination?: string) => Promise<WorkspaceBackup>;
}) {
  const {
    t,
    requestedLocale,
    selectLocale,
    loading,
    error: languageError,
    persistenceError,
    retry,
  } = useI18n();
  return (
    <Modal title={t('app.settings')} close={close} className="settings-dialog">
      <section className="app-language-settings" aria-label={t('settings.appLanguage')}>
        <Field title={t('settings.appLanguage')}>
          <select
            aria-label={t('settings.appLanguage')}
            data-testid="app-language"
            value={requestedLocale}
            onChange={(event) => selectLocale(event.target.value as AppLocale)}
          >
            {APP_LOCALES.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <p className="muted">{t('settings.languageHelp')}</p>
        {loading && <p role="status">{t('settings.languageLoading')}</p>}
        {languageError && (
          <div role="alert">
            <p>{t('settings.languageLoadFailed')}</p>
            <button type="button" onClick={retry}>
              {t('settings.retryLanguage')}
            </button>
          </div>
        )}
        {persistenceError && <p role="status">{t('settings.languageSaveFailed')}</p>}
      </section>
      <Field title={t('settings.appearanceField')}>
        <select
          aria-label={t('settings.themeField')}
          value={theme}
          onChange={(e) => setTheme(e.target.value)}
        >
          <option value="light">{t('settings.themeLight')}</option>
          <option value="dark">{t('settings.themeDark')}</option>
          <option value="system">{t('settings.themeSystem')}</option>
        </select>
      </Field>
      <DataPrivacy restore={restore} deleted={close} onReadBackup={onReadBackup} />
      {vaultSession && <VaultSettings session={vaultSession} />}
      <ImportSettings />
      <ProjectFileLimitSettings />
      <VoiceSettings />
      <McpSettings />
      <div className="property-section">{t('settings.shortcutsTitle')}</div>
      <div className="shortcuts">
        {[
          [t('toolbar.undo'), '⌘ / Ctrl Z'],
          [t('toolbar.redo'), '⌘ / Ctrl Shift Z'],
          [t('settings.shortcutCopyPaste'), '⌘ / Ctrl C / V'],
          [t('settings.shortcutDuplicate'), '⌘ / Ctrl D'],
          [t('settings.shortcutGroup'), '⌘ / Ctrl G'],
          [t('settings.shortcutFind'), '⌘ / Ctrl F'],
          [t('toolbar.fitDiagram'), 'F'],
          [t('settings.shortcutRename'), 'F2'],
          [t('settings.shortcutAddRelative'), 'Tab / Enter'],
          [t('settings.shortcutDelete'), 'Delete / Shift Delete'],
          [t('settings.shortcutPan'), t('settings.keySpaceDrag')],
          [t('settings.shortcutNudge'), t('settings.keyArrowKeys')],
        ].map(([label, key]) => (
          <div key={label}>
            <span>{label}</span>
            <kbd>{key}</kbd>
          </div>
        ))}
      </div>
      <div className="modal-actions">
        <a href="/help/" target="_blank" rel="noopener noreferrer">
          {t('settings.helpDocumentation')}
        </a>
        <a
          href="https://github.com/Caripson/visualnerve/issues/new/choose"
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('settings.reportIssue')}
        </a>
        <button onClick={close}>{t('dialogs.done')}</button>
      </div>
      <p className="author-credit">
        {t('settings.createdBy', { author: 'Johan Caripson' })} ·{' '}
        <a href="/license/" target="_blank" rel="noopener noreferrer">
          MPL-2.0
        </a>{' '}
        ·{' '}
        <a href="https://github.com/Caripson/visualnerve" target="_blank" rel="noopener noreferrer">
          GitHub
        </a>
      </p>
    </Modal>
  );
}
export function DeleteDialog({ close }: { close: () => void }) {
  const { t } = useI18n();
  const g = useEditor((s) => s.graph);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={t('dialogs.deleteDiagramTitle')} close={close}>
      <p>{t('dialogs.deleteDiagramQuestion', { name: g?.diagram.name ?? '' })}</p>
      <p className="muted">{t('dialogs.deleteDiagramHint')}</p>
      {error && <p className="form-error">{presentationMessage(error, t)}</p>}
      <div className="modal-actions">
        <button onClick={close}>{t('dialogs.cancel')}</button>
        <button
          className="danger"
          disabled={busy}
          onClick={async () => {
            if (!g) return;
            setBusy(true);
            try {
              await workspace.remove(g.diagram.id);
              close();
            } catch (e) {
              setError((e as Error).message);
              setBusy(false);
            }
          }}
        >
          <Trash2 size={14} />
          {t('dialogs.deletePermanently')}
        </button>
      </div>
    </Modal>
  );
}
export function ConnectDialog({ close }: { close: () => void }) {
  const { t } = useI18n();
  const g = useEditor((s) => s.graph);
  const selected = useEditor((s) => s.selectedNodes);
  const [source, setSource] = useState(selected[0] ?? g?.nodes[0]?.id ?? '');
  const [target, setTarget] = useState(
    () => selected[1] ?? g?.nodes.find((node) => node.id !== source)?.id ?? '',
  );
  return (
    <Modal title={t('toolbar.connectNodes')} close={close}>
      <p className="muted">{t('dialogs.connectCanvasHint')}</p>
      <Field title={t('dialogs.connectFromField')}>
        <select
          aria-label={t('dialogs.connectFromAria')}
          value={source}
          onChange={(e) => setSource(e.target.value)}
        >
          {g?.nodes.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title}
            </option>
          ))}
        </select>
      </Field>
      <Field title={t('dialogs.connectToField')}>
        <select
          aria-label={t('dialogs.connectToAria')}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          {!target && (
            <option value="" disabled>
              {t('dialogs.connectChooseTarget')}
            </option>
          )}
          {g?.nodes.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title}
            </option>
          ))}
        </select>
      </Field>
      <div className="modal-actions">
        <button onClick={close}>{t('dialogs.cancel')}</button>
        <button
          className="primary"
          disabled={!source || !target}
          onClick={() => {
            useEditor.getState().connect(source, target);
            close();
          }}
        >
          {t('dialogs.connectAction')}
        </button>
      </div>
    </Modal>
  );
}
