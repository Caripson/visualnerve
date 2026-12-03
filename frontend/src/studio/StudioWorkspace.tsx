import { ViewportPortal, useReactFlow } from '@xyflow/react';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Canvas } from '../canvas/Canvas';
import { collaborationPermissions } from '../collaboration/access';
import type { Graph } from '../model/types';
import { useEditor } from '../state/editor';
import type { WorkspaceOperation } from '../storage/contracts';
import { workspace } from '../storage/workspace';
import { emptyStudioProject, getStudioProject, type StudioProjectV1 } from './document';
import {
  importStudioImage,
  placeStudioImage,
  prepareStudioImage,
  replaceStudioCastImage,
} from './images';
import { StudioCastPanel, studioCastDragType } from './StudioCastPanel';
import './workspace.css';

type StagePosition = { xPx: number; yPx: number };
type StudioEdit = { graph: Graph; castId?: string; spriteId?: string };

function withStudioProject(graph: Graph, studio: StudioProjectV1): Graph {
  return {
    ...graph,
    diagram: { ...graph.diagram, settings: { ...graph.diagram.settings, studio } },
  };
}

function StageSprites({
  graph,
  project,
  selection,
  choose,
  interactive,
}: {
  graph: Graph;
  project: StudioProjectV1;
  selection: string;
  choose: (id: string) => void;
  interactive: boolean;
}) {
  const cast = new Map(project.cast.map((member) => [member.id, member]));
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]));
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  return (
    <ViewportPortal>
      <div className="studio-stage-layer">
        {project.sprites.map((sprite) => {
          const member = cast.get(sprite.castId);
          if (!member) return null;
          const { content } = member;
          const asset = content.kind === 'asset' ? assets.get(content.assetId) : undefined;
          const node = sprite.nodeId ? nodes.get(sprite.nodeId) : undefined;
          const { xPx, yPx, widthPx, heightPx, rotationRad } = sprite.transform;
          return (
            <div
              key={sprite.id}
              className="studio-stage-sprite"
              data-sprite-id={sprite.id}
              data-locked={sprite.locked === true}
              data-selected={interactive && selection === sprite.id}
              style={{
                left: xPx,
                top: yPx,
                width: widthPx,
                height: heightPx,
                opacity: sprite.opacity,
                transform: `rotate(${rotationRad}rad)`,
              }}
            >
              {asset ? (
                <img
                  src={`data:${asset.mime};base64,${asset.data}`}
                  alt={member.name}
                  draggable={false}
                />
              ) : (
                <span
                  className={
                    content.kind === 'shape'
                      ? `studio-stage-shape studio-stage-${content.shape}`
                      : 'studio-stage-shape'
                  }
                >
                  {content.kind === 'text' ? content.text : node?.title}
                </span>
              )}
              {interactive && !sprite.locked && (
                <button
                  className="nodrag nopan"
                  type="button"
                  aria-label={`Select sprite ${sprite.name}`}
                  onClick={() => choose(sprite.id)}
                />
              )}
            </div>
          );
        })}
      </div>
    </ViewportPortal>
  );
}

export default function StudioWorkspace({ graph }: { graph: Graph }) {
  const flow = useReactFlow();
  const diagramId = graph.diagram.id;
  const project = useMemo(() => getStudioProject(graph), [graph]);
  const [castOpen, setCastOpen] = useState(project !== undefined);
  const [castId, setCastId] = useState<string>();
  const [spriteId, setSpriteId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const surface = useRef<HTMLDivElement>(null);
  const pending = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => pending.current?.abort(), []);

  const selected = project?.sprites.find((sprite) => sprite.id === spriteId);
  const unsupported = graph.diagram.settings.studio !== undefined && !project;
  const shared = collaborationPermissions.role(diagramId) !== undefined;
  const editable = !unsupported && !shared;
  const panelOpen = castOpen && editable;
  const stagePosition = (clientX?: number, clientY?: number): StagePosition => {
    const bounds = surface.current?.getBoundingClientRect();
    const { x, y } = flow.screenToFlowPosition({
      x: clientX ?? (bounds ? bounds.left + bounds.width / 2 : 120),
      y: clientY ?? (bounds ? bounds.top + bounds.height / 2 : 120),
    });
    return { xPx: Math.round(x), yPx: Math.round(y) };
  };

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
    if (result.spriteId) setSpriteId(result.spriteId);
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
    setError('');
    try {
      edit('Place Cast image', (current) => placeStudioImage(current, id, position));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function toggleLock() {
    if (!selected) return;
    const locked = !selected.locked;
    setError('');
    try {
      edit(locked ? 'Lock sprite' : 'Unlock sprite', (current) => {
        const studio = getStudioProject(current);
        if (!studio) throw new Error('Open the Studio sprite first.');
        return {
          graph: withStudioProject(current, {
            ...studio,
            sprites: studio.sprites.map((sprite) =>
              sprite.id === selected.id ? { ...sprite, locked } : sprite,
            ),
          }),
        };
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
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
          {panelOpen && !!project?.sprites.length && (
            <>
              <select
                aria-label="Stage sprite"
                value={selected?.id ?? ''}
                onChange={(event) => setSpriteId(event.currentTarget.value)}
              >
                <option value="">Select a Stage sprite</option>
                {project.sprites.map((sprite) => (
                  <option key={sprite.id} value={sprite.id}>
                    {sprite.name}
                  </option>
                ))}
              </select>
              <button type="button" disabled={!selected || busy} onClick={toggleLock}>
                {selected?.locked ? 'Unlock sprite' : 'Lock sprite'}
              </button>
            </>
          )}
        </div>
      )}
      {unsupported && (
        <p className="notice" role="status">
          Update Visual Nerve to edit this Studio project version.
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
                <StageSprites
                  graph={graph}
                  project={project}
                  selection={spriteId}
                  choose={setSpriteId}
                  interactive={panelOpen}
                />
              )
            }
          />
        </div>
      </div>
    </section>
  );
}
