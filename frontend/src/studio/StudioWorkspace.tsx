import { useReactFlow } from '@xyflow/react';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Canvas } from '../canvas/Canvas';
import { collaborationPermissions } from '../collaboration/access';
import type { Graph } from '../model/types';
import { useEditor } from '../state/editor';
import type { WorkspaceOperation } from '../storage/contracts';
import { workspace } from '../storage/workspace';
import { getBehaviorLibrary } from '../behaviors/document';
import { emptyStudioProject, getStudioProject, type SpriteInstance } from './document';
import { importStudioImage, prepareStudioImage, replaceStudioCastImage } from './images';
import { StudioCastPanel, studioCastDragType } from './StudioCastPanel';
import { StudioScore } from './StudioScore';
import { StudioStageSprites } from './StudioStageSprites';
import { StudioSpriteInspector } from './StudioSpriteInspector';
import {
  addStudioChannel,
  addStudioSpan,
  ensureStudioScene,
  placeStudioMember,
  updateStudioSpan,
  updateStudioSprite,
  withStudioProject,
} from './authoring';
import './workspace.css';

type StagePosition = { xPx: number; yPx: number };
type StudioEdit = { graph: Graph; castId?: string; spriteId?: string; spanId?: string };
type StudioSelection = { spriteId: string; spanId?: string };
type SpriteChanges = Partial<Pick<SpriteInstance, 'name' | 'transform' | 'locked' | 'opacity'>>;

export default function StudioWorkspace({ graph }: { graph: Graph }) {
  const flow = useReactFlow();
  const diagramId = graph.diagram.id;
  const project = useMemo(() => getStudioProject(graph), [graph]);
  const [castOpen, setCastOpen] = useState(project !== undefined);
  const [scoreOpen, setScoreOpen] = useState(!!project?.scenes.length);
  const [castId, setCastId] = useState<string>();
  const [selection, setSelection] = useState<StudioSelection>({ spriteId: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const surface = useRef<HTMLDivElement>(null);
  const pending = useRef<AbortController | undefined>(undefined);
  const userSelected = useRef(false);
  const selectionKey = `studio-selection:${diagramId}`;
  const selectedNodeId = useEditor((state) => state.selectedNodes[0]);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    let active = true;
    void workspace.repo.db.settings
      .get(selectionKey)
      .then((entry) => {
        const value = entry?.value as Partial<StudioSelection> | undefined;
        if (active && !userSelected.current && typeof value?.spriteId === 'string')
          setSelection({
            spriteId: value.spriteId,
            ...(typeof value.spanId === 'string' ? { spanId: value.spanId } : {}),
          });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [selectionKey]);

  const selected = project?.sprites.find((sprite) => sprite.id === selection.spriteId);
  const selectedMember = project?.cast.find((member) => member.id === selected?.castId);
  const linkedSprite = selectedNodeId
    ? project?.sprites.find((sprite) => sprite.nodeId === selectedNodeId)
    : undefined;
  const scene = project?.scenes[0];
  const firstChannel = scene && project?.channels.find(({ sceneId }) => sceneId === scene.id);
  const unsupported = graph.diagram.settings.studio !== undefined && !project;
  const shared = collaborationPermissions.role(diagramId) !== undefined;
  const editable = !unsupported && !shared;
  const panelOpen = castOpen && editable;
  const scoreVisible = scoreOpen && editable;
  const studioToolsOpen = panelOpen || scoreVisible;
  const behaviorDefinitions = getBehaviorLibrary(graph).definitions;
  const stagePosition = (clientX?: number, clientY?: number): StagePosition => {
    const bounds = surface.current?.getBoundingClientRect();
    const { x, y } = flow.screenToFlowPosition({
      x: clientX ?? (bounds ? bounds.left + bounds.width / 2 : 120),
      y: clientY ?? (bounds ? bounds.top + bounds.height / 2 : 120),
    });
    return { xPx: Math.round(x), yPx: Math.round(y) };
  };

  function chooseSprite(spriteId: string, spanId?: string) {
    userSelected.current = true;
    const next = { spriteId, ...(spanId ? { spanId } : {}) };
    setSelection(next);
    const active = useEditor.getState().graph;
    const sprite = active && getStudioProject(active)?.sprites.find(({ id }) => id === spriteId);
    if (sprite) setCastId(sprite.castId);
    void workspace.setPreference(selectionKey, next).catch(() => undefined);
  }

  function edit(label: string, change: (current: Graph) => StudioEdit) {
    const state = useEditor.getState();
    if (state.graph?.diagram.id !== diagramId || collaborationPermissions.role(diagramId))
      throw new Error('Open an editable Studio diagram first.');
    const current = state.graph;
    const result = change(
      current.diagram.settings.studio === undefined
        ? withStudioProject(current, emptyStudioProject())
        : current,
    );
    state.command(label, () => result.graph);
    const next = useEditor.getState();
    if (result.graph !== current && next.editRevision === state.editRevision)
      throw new Error(next.commandError || 'The Studio edit was rejected.');
    if (result.castId) setCastId(result.castId);
    if (result.spriteId) chooseSprite(result.spriteId, result.spanId);
  }

  function editAndReport(label: string, change: (current: Graph) => StudioEdit) {
    setError('');
    try {
      edit(label, change);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function importImage(
    file: File,
    action: { position?: StagePosition; replaceCastId?: string } = {},
  ) {
    if (pending.current) return;
    const cancel = new AbortController();
    pending.current = cancel;
    let operation: WorkspaceOperation | undefined;
    setBusy(true);
    setError('');
    try {
      operation = await workspace.repo.db.captureOperation();
      const signal = AbortSignal.any([operation.signal, cancel.signal]);
      const image = await prepareStudioImage(file, signal);
      signal.throwIfAborted();
      await operation.check();
      const replaceCastId = action.replaceCastId;
      if (replaceCastId)
        edit('Replace Cast image', (current) =>
          replaceStudioCastImage(current, replaceCastId, image),
        );
      else
        edit(action.position ? 'Import image to Stage' : 'Import image to Cast', (current) =>
          importStudioImage(current, image, { position: action.position }),
        );
      await workspace.settled();
      await operation.check();
    } catch (cause) {
      if (!cancel.signal.aborted && !operation?.signal.aborted)
        setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      operation?.dispose();
      if (pending.current === cancel) pending.current = undefined;
      if (!cancel.signal.aborted) setBusy(false);
    }
  }

  function place(id: string, position = stagePosition()) {
    editAndReport('Place Cast member', (current) => placeStudioMember(current, id, position));
  }

  function changeSprite(id: string, changes: SpriteChanges) {
    editAndReport('Edit sprite', (current) => ({
      graph: updateStudioSprite(current, id, changes),
    }));
  }

  function moveSprite(id: string, position: StagePosition) {
    editAndReport('Move sprite', (current) => {
      const sprite = getStudioProject(current)?.sprites.find((item) => item.id === id);
      if (!sprite || sprite.locked) return { graph: current };
      return {
        graph: updateStudioSprite(current, id, { transform: { ...sprite.transform, ...position } }),
      };
    });
  }

  function toggleScore() {
    if (scoreOpen) {
      setScoreOpen(false);
      return;
    }
    if (!scene) editAndReport('Create Score', (current) => ({ graph: ensureStudioScene(current) }));
    setScoreOpen(true);
  }

  function revealChartNode(id: string) {
    useEditor.getState().select([id]);
    useEditor.setState({ focusNode: id });
  }

  function stageDrop(event: DragEvent<HTMLDivElement>) {
    if (!panelOpen) return;
    const { dataTransfer } = event;
    const isCast = dataTransfer.types.includes(studioCastDragType);
    const isFile = dataTransfer.types.includes('Files');
    if (!isCast && !isFile) return;
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    const position = stagePosition(event.clientX, event.clientY);
    if (isCast) place(dataTransfer.getData(studioCastDragType), position);
    else if (dataTransfer.files.length === 1) void importImage(dataTransfer.files[0], { position });
    else setError('Drop one image at a time.');
  }

  return (
    <section className="studio-workspace" aria-label="Studio">
      {editable && (
        <div className="studio-workspace-controls">
          <button type="button" aria-expanded={panelOpen} onClick={() => setCastOpen(!castOpen)}>
            {panelOpen ? 'Close Cast' : 'Open Cast'}
          </button>
          <button type="button" aria-expanded={scoreVisible} onClick={toggleScore}>
            {scoreVisible ? 'Close Score' : 'Open Score'}
          </button>
          {studioToolsOpen && !!project?.sprites.length && (
            <select
              aria-label="Stage sprite"
              value={selected?.id ?? ''}
              onChange={(event) => chooseSprite(event.currentTarget.value)}
            >
              <option value="">Select a Stage sprite</option>
              {project.sprites.map((sprite) => (
                <option key={sprite.id} value={sprite.id}>
                  {sprite.name}
                </option>
              ))}
            </select>
          )}
          {studioToolsOpen && linkedSprite && (
            <button type="button" onClick={() => chooseSprite(linkedSprite.id)}>
              Find sprite for node
            </button>
          )}
        </div>
      )}
      {unsupported && (
        <p className="notice" role="status">
          Update Visual Nerve to edit this Studio project version.
        </p>
      )}
      {!panelOpen && error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="studio-stage-layout">
        {panelOpen && (
          <StudioCastPanel
            project={project}
            selectedCastId={castId}
            onSelect={setCastId}
            onImport={(file) => void importImage(file)}
            onReplace={(id, file) => void importImage(file, { replaceCastId: id })}
            onPlace={place}
            busy={busy}
            error={error}
          />
        )}
        <div
          ref={surface}
          className="studio-stage"
          onDragOver={(event) => {
            if (
              panelOpen &&
              (event.dataTransfer.types.includes('Files') ||
                event.dataTransfer.types.includes(studioCastDragType))
            ) {
              event.preventDefault();
              event.stopPropagation();
              event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
            }
          }}
          onDrop={stageDrop}
        >
          <Canvas
            studioLayer={
              project && (
                <StudioStageSprites
                  graph={graph}
                  project={project}
                  selection={selection.spriteId}
                  choose={chooseSprite}
                  interactive={studioToolsOpen}
                  move={moveSprite}
                />
              )
            }
          />
        </div>
        {studioToolsOpen && selected && selectedMember && (
          <StudioSpriteInspector
            sprite={selected}
            member={selectedMember}
            node={graph.nodes.find(({ id }) => id === selected.nodeId)}
            instances={project?.behaviorInstances}
            definitions={behaviorDefinitions}
            onUpdate={(changes) => changeSprite(selected.id, changes)}
            onRevealNode={revealChartNode}
            onAddToScore={
              scoreVisible && firstChannel
                ? () =>
                    editAndReport('Add sprite to Score', (current) => ({
                      ...addStudioSpan(current, selected.id, firstChannel.id),
                      spriteId: selected.id,
                    }))
                : undefined
            }
          />
        )}
      </div>
      {scoreVisible && project && scene && (
        <StudioScore
          project={project}
          sceneId={scene.id}
          selectedSpriteId={selection.spriteId}
          selectedSpanId={selection.spanId}
          onSelect={chooseSprite}
          onAddChannel={() =>
            editAndReport('Add Score channel', (current) => ({
              graph: addStudioChannel(current, scene.id),
            }))
          }
          onUpdateSpan={(spanId, range) =>
            editAndReport('Edit Score span', (current) => ({
              graph: updateStudioSpan(current, spanId, range),
            }))
          }
          onDropCast={(id, target) =>
            editAndReport('Place Cast member in Score', (current) => {
              const { graph: placed, spriteId } = placeStudioMember(current, id, stagePosition());
              return {
                ...addStudioSpan(placed, spriteId, target.channelId, target.firstFrame),
                spriteId,
              };
            })
          }
        />
      )}
    </section>
  );
}
