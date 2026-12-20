import { ArrowRight, Crosshair, ImagePlus, MapPinPlus, Move, Play, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { workspace } from '../storage/workspace';
import {
  validateStudioCastContent,
  type CastMember,
  type StudioPanoramaHotspot,
  type StudioPanoramaNode,
  type StudioProjectV1,
} from './document';
import StudioPanoramaView from './StudioPanorama';
import { panoramaNode, panoramaView, type PanoramaView } from './panorama';
import type { PreparedStudioPanorama } from './panorama-authoring';
import { appendPanoramaViews, nextPanoramaId } from './panorama-images';
import './panorama-editor.css';

interface Props {
  diagramId: string;
  documentSession: number;
  version: number;
  project?: StudioProjectV1;
  member?: CastMember;
  file?: File;
  close: () => void;
  onSaved: (id: string) => void;
}

type Direction = Pick<StudioPanoramaNode, 'pan' | 'tilt'>;
type MapTool = 'add' | 'move' | 'camera';

const imageTypes = 'image/jpeg,image/png,.jpg,.jpeg,.png';

export default function StudioPanoramaEditor(props: Props) {
  return createPortal(<Editor {...props} />, document.fullscreenElement ?? document.body);
}

function Editor({
  diagramId,
  documentSession,
  version,
  member,
  file,
  project,
  close,
  onSaved,
}: Props) {
  const [draft, setDraft] = useState<PreparedStudioPanorama | undefined>(() =>
    member?.content.kind === 'panorama'
      ? { name: member.name, content: member.content, images: [] }
      : undefined,
  );
  const [view, setView] = useState<number>();
  const [testing, setTesting] = useState(false);
  const [capture, setCapture] = useState<
    Awaited<ReturnType<typeof workspace.captureStudioAssetAuthoringOperation>> & {
      signal: AbortSignal;
    }
  >();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  async function addViews(files: File[], signal: AbortSignal, previous?: PreparedStudioPanorama) {
    if (!files.length || pending.current || signal.aborted) return;
    pending.current = true;
    setLoading(true);
    setError('');
    try {
      const prepared = await appendPanoramaViews(files, previous, signal);
      signal.throwIfAborted();
      setDraft(prepared);
      setView(
        previous
          ? prepared.content.nodes[previous.content.nodes.length].id
          : prepared.content.startNodeId,
      );
    } catch (issue) {
      if (!signal.aborted)
        setError(issue instanceof Error ? issue.message : 'Cannot open these views.');
    } finally {
      pending.current = false;
      if (!signal.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const cancel = new AbortController();
    const captured = workspace.captureStudioAssetAuthoringOperation(diagramId);
    void captured.then(
      async (result) => {
        if (cancel.signal.aborted) return;
        const signal = AbortSignal.any([cancel.signal, result.operation.signal]);
        setCapture({ ...result, signal });
        if (file) await addViews([file], signal);
      },
      (issue: unknown) => {
        if (!cancel.signal.aborted)
          setError(
            issue instanceof Error ? issue.message : 'Open the original project and try again.',
          );
      },
    );
    return () => {
      cancel.abort();
      void captured.then(
        ({ operation }) => operation.dispose(),
        () => {},
      );
    };
  }, [diagramId, file]);

  async function save() {
    if (!draft || !capture || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      await capture.check();
      capture.signal.throwIfAborted();
      const id = await workspace.saveStudioPanorama(
        { diagramId, documentSession, workspaceIdentity: capture.workspaceIdentity },
        version,
        { ...draft, name: draft.name.trim() },
        member?.id,
      );
      if (!capture.signal.aborted) onSaved(id);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Cannot save this panorama.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const node = draft?.content.nodes.find(({ id }) => id === (view ?? draft.content.startNodeId));
  const image =
    node &&
    (draft?.images.find(({ assetId }) => assetId === node.assetId)?.original ??
      project?.assets.find(({ id }) => id === node.assetId));
  if (testing && node && draft) {
    return (
      <TestLinks
        draft={draft}
        project={project}
        from={node.id}
        back={() => setTesting(false)}
        applyCamera={(camera) => {
          const { nodeId, ...changes } = camera;
          const nodes = draft.content.nodes.map((n) =>
            n.id === nodeId ? { ...n, ...changes } : n,
          );
          setDraft({ ...draft, content: { ...draft.content, nodes } });
          setView(nodeId);
          setTesting(false);
        }}
      />
    );
  }
  return (
    <Modal
      title={member ? 'Edit panorama' : 'Add panorama'}
      close={close}
      dismissible={!saving}
      className={'panorama-editor' + (draft ? ' has-views' : '')}
    >
      <form
        aria-busy={loading || saving}
        onChange={() => setError('')}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (capture) void addViews(Array.from(event.dataTransfer.files), capture.signal, draft);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void save();
        }}
      >
        {capture && (
          <input
            ref={input}
            type="file"
            aria-label="Panorama files"
            multiple
            accept={draft ? imageTypes : imageTypes + ',.mov,video/quicktime'}
            hidden={!!draft}
            disabled={loading || saving}
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              void addViews(files, capture.signal, draft);
            }}
          />
        )}
        {draft && node && image ? (
          <ViewEditor
            key={node.id}
            draft={draft}
            node={node}
            src={`data:${image.mime};base64,${image.data}`}
            update={setDraft}
            select={setView}
            add={() => input.current?.click()}
            disabled={loading || saving || !capture}
          />
        ) : (
          <p>
            Choose one or more full 360° images (2:1 PNG or JPEG, up to 2 MiB each) or a single
            QuickTime VR movie (.mov, up to 8 MiB). Each image becomes a view in one Cast member.
          </p>
        )}
        {loading && <p role="status">Reading views…</p>}
        {error && <p role="alert">{error}</p>}
        <div className="modal-actions">
          {draft && (
            <button
              type="button"
              className="test-links"
              disabled={saving || loading || !capture}
              onClick={(event) => {
                if (!event.currentTarget.form?.reportValidity()) return;
                try {
                  validateStudioCastContent(draft.content, 'panorama');
                  setTesting(true);
                } catch (issue) {
                  setError(
                    issue instanceof Error ? issue.message : 'Check view and hotspot settings.',
                  );
                }
              }}
            >
              <Play size={16} />
              Test links
            </button>
          )}
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button
            type="submit"
            className="primary"
            disabled={!draft || !capture || loading || saving}
          >
            {saving ? 'Saving…' : 'Save panorama'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function TestLinks({
  draft,
  project,
  from,
  back,
  applyCamera,
}: {
  draft: PreparedStudioPanorama;
  project?: StudioProjectV1;
  from: number;
  back: () => void;
  applyCamera: (view: PanoramaView) => void;
}) {
  const content = useMemo(() => ({ ...draft.content, startNodeId: from }), [draft.content, from]);
  const assets = useMemo(() => {
    const result = new Map(project?.assets.map((asset) => [asset.id, asset]));
    for (const { assetId, original } of draft.images)
      result.set(assetId, { ...original, id: assetId });
    return result;
  }, [draft.images, project]);
  const [view, setView] = useState(() => panoramaView(panoramaNode(content)));
  const onView = useCallback((_id: string, camera?: PanoramaView) => {
    if (camera) setView(camera);
  }, []);
  const aspect = content.widthPx / content.heightPx;
  return (
    <Modal title="Test panorama links" close={back} className="panorama-editor has-views">
      <div
        className="panorama-preview"
        style={{ aspectRatio: aspect, width: `min(100%, ${58 * aspect}dvh)` }}
      >
        <StudioPanoramaView
          content={content}
          assets={assets}
          spriteId="preview"
          label={draft.name}
          width={content.widthPx}
          height={content.heightPx}
          enabled
          onView={onView}
        />
      </div>
      <p>
        <strong>{panoramaNode(content, view.nodeId).name}</strong> · Pan {view.pan.toFixed(1)}° ·
        Tilt {view.tilt.toFixed(1)}° · Field of view {view.fieldOfView.toFixed(1)}°
      </p>
      <p>
        Drag or use arrow keys to look around. Scroll to zoom. Select a hotspot to follow its link.
      </p>
      <div className="modal-actions">
        <button type="button" onClick={back}>
          Back to map
        </button>
        <button type="button" className="primary" onClick={() => applyCamera(view)}>
          Use this camera
        </button>
      </div>
    </Modal>
  );
}

interface ViewProps {
  draft: PreparedStudioPanorama;
  node: StudioPanoramaNode;
  src: string;
  update: (next: PreparedStudioPanorama) => void;
  select: (id: number) => void;
  add: () => void;
  disabled: boolean;
}

function ViewEditor({ draft, node, src, update, select, add, disabled }: ViewProps) {
  const [selected, setSelected] = useState<number>();
  const [tool, setTool] = useState<MapTool>('add');
  const [removing, setRemoving] = useState(false);
  const { content } = draft;
  const { nodes } = content;
  const hotspot = node.hotspots.find(({ id }) => id === selected) ?? node.hotspots[0];
  const inbound = nodes
    .filter((view) => view !== node)
    .flatMap((view) => view.hotspots.filter((spot) => spot.targetNodeId === node.id));
  const full = node.hotspots.length >= 64;

  function patch(changes: Partial<StudioPanoramaNode>) {
    update({
      ...draft,
      content: { ...content, nodes: nodes.map((n) => (n === node ? { ...node, ...changes } : n)) },
    });
  }
  function changeSpot(changes: Partial<StudioPanoramaHotspot>) {
    patch({
      hotspots: node.hotspots.map((spot) => (spot === hotspot ? { ...spot, ...changes } : spot)),
    });
  }
  function place(point: Direction) {
    if (tool === 'camera') return patch(point);
    if (tool === 'move' && hotspot) return changeSpot(point);
    if (full) return;
    const target = nodes[(nodes.indexOf(node) + 1) % nodes.length];
    const id = nextPanoramaId(node.hotspots);
    patch({
      hotspots: [
        ...node.hotspots,
        {
          ...point,
          id,
          width: 22,
          height: 16,
          name: target.name,
          targetNodeId: target.id,
        },
      ],
    });
    setSelected(id);
  }
  function removeView() {
    const remaining = nodes
      .filter((view) => view !== node)
      .map((view) => ({
        ...view,
        hotspots: view.hotspots.filter((spot) => spot.targetNodeId !== node.id),
      }));
    const startNodeId = content.startNodeId === node.id ? remaining[0].id : content.startNodeId;
    update({
      ...draft,
      content: { ...content, nodes: remaining, startNodeId },
      images: draft.images.filter(({ assetId }) => remaining.some((n) => n.assetId === assetId)),
    });
    select(startNodeId);
  }
  const choices = nodes.map((n) => (
    <option key={n.id} value={n.id}>
      {n.id} · {n.name}
    </option>
  ));
  return (
    <fieldset className="panorama-layout" disabled={disabled}>
      <div className="panorama-row panorama-title">
        <Field title="Cast name">
          <input
            required
            pattern=".*\S.*"
            value={draft.name}
            onChange={(e) => update({ ...draft, name: e.target.value })}
          />
        </Field>
        <Field title="Start view">
          <select
            aria-label="Start view"
            value={content.startNodeId}
            onChange={(e) =>
              update({ ...draft, content: { ...content, startNodeId: +e.target.value } })
            }
          >
            {choices}
          </select>
        </Field>
        <NumberField
          title="Width (px)"
          min={64}
          max={2048}
          whole
          value={content.widthPx}
          set={(widthPx) => update({ ...draft, content: { ...content, widthPx } })}
        />
        <NumberField
          title="Height (px)"
          min={64}
          max={2048}
          whole
          value={content.heightPx}
          set={(heightPx) => update({ ...draft, content: { ...content, heightPx } })}
        />
      </div>
      <div className="panorama-main">
        <div className="panorama-row">
          <Field title="View">
            <select aria-label="View" value={node.id} onChange={(e) => select(+e.target.value)}>
              {choices}
            </select>
          </Field>
          <Field title="View name">
            <input
              required
              pattern=".*\S.*"
              value={node.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </Field>
          <button
            type="button"
            aria-label="Add views"
            title="Add 2:1 PNG or JPEG views"
            disabled={nodes.length >= 32}
            onClick={add}
          >
            <ImagePlus size={16} />
          </button>
          <button
            type="button"
            aria-label="Remove view"
            title="Remove view"
            disabled={nodes.length === 1}
            onClick={() => setRemoving(true)}
          >
            <Trash2 size={16} />
          </button>
        </div>
        {removing && (
          <div className="panorama-row">
            <p>
              Remove this view and all its hotspots? This also removes {inbound.length} incoming
              links.
            </p>
            <button type="button" onClick={() => setRemoving(false)}>
              Keep
            </button>
            <button type="button" className="danger" onClick={removeView}>
              Remove
            </button>
          </div>
        )}
        <PanoramaMap
          node={node}
          src={src}
          active={hotspot?.id}
          tool={tool}
          select={setSelected}
          place={place}
          full={full}
        />
        <div className="panorama-tools" role="group" aria-label="Click the image to">
          <button
            type="button"
            aria-pressed={tool === 'add'}
            disabled={full}
            onClick={() => setTool('add')}
          >
            <MapPinPlus size={15} />
            Add hotspot
          </button>
          <button
            type="button"
            aria-pressed={tool === 'move'}
            disabled={!hotspot}
            onClick={() => setTool('move')}
          >
            <Move size={15} />
            Move hotspot
          </button>
          <button type="button" aria-pressed={tool === 'camera'} onClick={() => setTool('camera')}>
            <Crosshair size={15} />
            Set camera
          </button>
        </div>
        <p>
          {tool === 'camera'
            ? 'Click to set the opening camera direction.'
            : tool === 'move'
              ? 'Click to move the selected hotspot.'
              : full
                ? 'This view has 64 hotspots.'
                : 'Click the image to add a hotspot, then choose its destination.'}
        </p>
        <div className="panorama-row">
          <NumberField
            title="Pan (°)"
            min={-180}
            max={180}
            value={node.pan}
            set={(pan) => patch({ pan })}
          />
          <NumberField
            title="Tilt (°)"
            min={-90}
            max={90}
            value={node.tilt}
            set={(tilt) => patch({ tilt })}
          />
          <NumberField
            title="Field of view (°)"
            min={20}
            max={110}
            value={node.fieldOfView}
            set={(fieldOfView) => patch({ fieldOfView })}
          />
        </div>
      </div>
      <div className="panorama-links">
        <div className="panorama-row">
          <Field title="Hotspot">
            <select
              aria-label="Hotspot"
              disabled={!hotspot}
              value={hotspot?.id ?? ''}
              onChange={(e) => setSelected(+e.target.value)}
            >
              {!hotspot && <option value="">None</option>}
              {node.hotspots.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.id} · {h.name}
                </option>
              ))}
            </select>
          </Field>
          <button
            type="button"
            title="Remove hotspot"
            aria-label="Remove hotspot"
            disabled={!hotspot}
            onClick={() => {
              patch({ hotspots: node.hotspots.filter((h) => h !== hotspot) });
              setTool('add');
            }}
          >
            <Trash2 size={16} />
          </button>
        </div>
        {hotspot ? (
          <>
            <Field title="Hotspot name">
              <input
                required
                pattern=".*\S.*"
                value={hotspot.name}
                onChange={(e) => changeSpot({ name: e.target.value })}
              />
            </Field>
            <div className="panorama-row">
              <Field title="Destination">
                <select
                  aria-label="Destination"
                  value={hotspot.targetNodeId}
                  onChange={(e) => changeSpot({ targetNodeId: +e.target.value })}
                >
                  {choices}
                </select>
              </Field>
              <button
                type="button"
                title="Go to destination"
                aria-label="Go to destination"
                disabled={node.id === hotspot.targetNodeId}
                onClick={() => select(hotspot.targetNodeId)}
              >
                <ArrowRight size={16} />
              </button>
            </div>
            <div className="panorama-row">
              <NumberField
                title="Hotspot pan (°)"
                min={-180}
                max={180}
                value={hotspot.pan}
                set={(pan) => changeSpot({ pan })}
              />
              <NumberField
                title="Hotspot tilt (°)"
                min={-90}
                max={90}
                value={hotspot.tilt}
                set={(tilt) => changeSpot({ tilt })}
              />
            </div>
            <div className="panorama-row">
              <NumberField
                title="Width (°)"
                min={0.1}
                max={180}
                value={hotspot.width}
                set={(width) => changeSpot({ width })}
              />
              <NumberField
                title="Height (°)"
                min={0.1}
                max={180}
                value={hotspot.height}
                set={(height) => changeSpot({ height })}
              />
            </div>
            <label className="check-field">
              <input
                type="checkbox"
                checked={!hotspot.disabled}
                onChange={(e) => changeSpot({ disabled: !e.target.checked })}
              />
              Enabled during playback
            </label>
          </>
        ) : (
          <p>
            A hotspot links this view to another. Add a link in both views to go back and forth.
          </p>
        )}
        {nodes.length === 1 && <p>Add another view to link two locations.</p>}
      </div>
    </fieldset>
  );
}

function NumberField({
  title,
  min,
  max,
  whole,
  value,
  set,
}: {
  title: string;
  min: number;
  max: number;
  whole?: boolean;
  value: number;
  set: (value: number) => void;
}) {
  // Keep the exact imported angle until it is edited, even if the draft is saved again.
  const [editing, setEditing] = useState(false);
  const display = !editing && !whole && value >= min && value <= max ? +value.toFixed(2) : value;
  return (
    <Field title={title}>
      <input
        required
        type="number"
        min={min}
        max={max}
        step={whole ? 1 : 'any'}
        value={Number.isFinite(display) ? display : ''}
        onChange={(e) => {
          setEditing(true);
          set(e.target.valueAsNumber);
        }}
        onBlur={() => setEditing(false)}
      />
    </Field>
  );
}

function PanoramaMap({
  node,
  src,
  tool,
  active,
  select,
  place,
  full,
}: {
  node: StudioPanoramaNode;
  src: string;
  tool: MapTool;
  active?: number;
  select: (id: number) => void;
  place: (point: Direction) => void;
  full: boolean;
}) {
  const location = ({ pan, tilt }: Direction) => ({
    left: (pan + 180) / 3.6 + '%',
    top: (90 - tilt) / 1.8 + '%',
  });
  return (
    <div className="panorama-map" data-tool={tool}>
      <button
        type="button"
        className="panorama-surface"
        aria-label="Panorama map"
        disabled={full && tool === 'add'}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (event.detail === 0 || !rect.width || !rect.height) return place({ pan: 0, tilt: 0 });
          const pan =
            Math.round((((event.clientX - rect.left) / rect.width) * 360 - 180) * 10) / 10;
          const tilt =
            Math.round((90 - ((event.clientY - rect.top) / rect.height) * 180) * 10) / 10;
          place({ pan, tilt });
        }}
      >
        <img src={src} draggable={false} alt={node.name} />
      </button>
      {node.hotspots.map((spot) => {
        // A hotspot spanning the antimeridian is visible at both edges.
        const offsets = [0];
        if (spot.pan - spot.width / 2 < -180) offsets.push(360);
        if (spot.pan + spot.width / 2 > 180) offsets.push(-360);
        return offsets.map((shift) => (
          <button
            type="button"
            className="panorama-spot"
            key={spot.id + '-' + shift}
            data-disabled={spot.disabled || undefined}
            style={{
              ...location({ ...spot, pan: spot.pan + shift }),
              width: spot.width / 3.6 + '%',
              height: spot.height / 1.8 + '%',
            }}
            tabIndex={shift ? -1 : 0}
            aria-hidden={!!shift}
            aria-pressed={spot.id === active}
            aria-label={'Select hotspot ' + spot.id + ' · ' + spot.name}
            title={spot.name}
            onClick={() => select(spot.id)}
          >
            {spot.id}
          </button>
        ));
      })}
      <Crosshair size={24} className="panorama-camera" aria-hidden="true" style={location(node)} />
    </div>
  );
}
