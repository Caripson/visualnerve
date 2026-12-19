import { Film, ListRestart, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '../components/Modal';
import type { Graph } from '../model/types';
import {
  getStudioProject,
  type StudioFilmLoop,
  type StudioFilmLoopSource,
  type StudioProjectV1,
} from './document';
import {
  captureStudioFilmLoop,
  studioFilmLoopBounds,
  type StudioFilmLoopCapture,
} from './film-loop';
import {
  filmLoopMember,
  type StudioFilmLoopRequest,
  type StudioFilmLoopEdit,
} from './film-loop-edit';
import { StudioFilmLoopPreview } from './StudioFilmLoopPreview';
import { StudioFilmLoopScore } from './StudioFilmLoopScore';
import type { StudioKeyframeRequest } from './StudioKeyframeDialog';
import { useStudioDraftSave } from './useStudioDraftSave';
import './film-loop.css';

interface Props {
  graph: Graph;
  request: StudioFilmLoopRequest;
  onCancel: () => void;
  onSave: (edit: StudioFilmLoopEdit) => Promise<void>;
}

type Playback = Pick<StudioFilmLoop, 'loop' | 'audio' | 'framing'>;

function Settings({
  settings,
  set,
  hasAudio,
}: {
  settings: Playback;
  set: (settings: Playback) => void;
  hasAudio: boolean;
}) {
  return (
    <>
      <label>
        Framing
        <select
          value={settings.framing}
          onChange={(e) =>
            set({ ...settings, framing: e.target.value as StudioFilmLoop['framing'] })
          }
        >
          <option value="scale">Scale to sprite</option>
          <option value="crop">Crop from top left</option>
          <option value="center">Crop from center</option>
        </select>
      </label>
      <div className="film-switches">
        <label>
          <input
            type="checkbox"
            checked={settings.loop}
            onChange={(event) => set({ ...settings, loop: event.target.checked })}
          />
          Loop
        </label>
        {hasAudio && (
          <label>
            <input
              type="checkbox"
              checked={settings.audio}
              onChange={(event) => set({ ...settings, audio: event.target.checked })}
            />
            Play audio
          </label>
        )}
      </div>
    </>
  );
}

function Summary({ content }: { content: StudioFilmLoop }) {
  const { channels, scene, audioClips } = content.source;
  return (
    <div className="film-summary">
      <Film size={16} aria-hidden="true" />
      <span>
        {scene.frameCount} {scene.frameCount === 1 ? 'frame' : 'frames'} · {channels.length}{' '}
        {channels.length === 1 ? 'channel' : 'channels'}
        {audioClips.length ? ' · ' + audioClips.length + ' audio' : ''}
      </span>
      <span>
        {Math.ceil(content.bounds.widthPx)} × {Math.ceil(content.bounds.heightPx)} px
      </span>
    </div>
  );
}

function usePreview(initial = 0) {
  const [frame, setFrame] = useState(initial);
  const [playing, play] = useState(false);
  return {
    frame,
    onFrame: setFrame,
    playing,
    play,
    seek: (frame: number) => {
      play(false);
      setFrame(frame);
    },
  };
}

function Capture({
  graph,
  request,
  project,
  onSave,
  onCancel,
}: Props & {
  project: StudioProjectV1;
  request: Extract<StudioFilmLoopRequest, { kind: 'capture' }>;
}) {
  const guard = useStudioDraftSave('The Film Loop could not be saved.');
  const { sceneId, spanIds } = request;
  const ids = new Set(spanIds);
  const spans = project.spans.filter((s) => ids.has(s.id));
  const scene = project.scenes.find((s) => s.id === sceneId)!;
  const [first, setFirst] = useState(() => String(Math.min(...spans.map((s) => s.firstFrame))));
  const [last, setLast] = useState(() => String(Math.max(...spans.map((s) => s.endFrame)) - 1));
  const [clips, setClips] = useState<string[]>([]);
  const [combine, setCombine] = useState(false);
  const [replace, setReplace] = useState('');
  const loops = project.cast.filter((m) => m.content.kind === 'filmLoop');
  const fresh = 'Film Loop ' + (loops.length + 1);
  const [name, setName] = useState(fresh);
  const [settings, setSettings] = useState<Playback>({ loop: true, audio: true, framing: 'scale' });
  const preview = usePreview();
  const firstFrame = first === '' ? NaN : Number(first),
    endFrame = last === '' ? NaN : Number(last) + 1;
  const draft = useMemo(() => {
    const input: StudioFilmLoopCapture = {
      sceneId,
      spanIds,
      name: 'Preview',
      firstFrame,
      endFrame,
      audioClipIds: clips,
    };
    try {
      const result = captureStudioFilmLoop(graph, input);
      return { content: filmLoopMember(result.graph, result.castId).content, input };
    } catch (error) {
      return { warning: error instanceof Error ? error.message : 'Check the range.' };
    }
  }, [graph, sceneId, spanIds, firstFrame, endFrame, clips]);
  const content = draft.content && { ...draft.content, ...settings };
  const sounds = project.audioClips?.filter(
    (c) =>
      c.sceneId === sceneId &&
      (clips.includes(c.id) || (c.firstFrame < endFrame && c.endFrame > firstFrame)),
  );
  const submit = () => {
    if (!draft.input) return;
    preview.play(false);
    const input = { ...draft.input, name: name.trim(), ...settings };
    void guard.save(
      () => onSave({ kind: 'capture', input, combine, replaceCastId: replace || undefined }),
      () => {},
    );
  };
  return (
    <Modal
      title="Create Film Loop"
      className="film-dialog"
      close={onCancel}
      dismissible={!guard.saving}
    >
      <fieldset disabled={guard.saving} className="film-grid" onChange={guard.clearError}>
        <div>
          {content ? (
            <>
              <Summary content={content} />
              <StudioFilmLoopPreview {...preview} project={project} start={0} content={content} />
            </>
          ) : (
            <p className="film-warning" role="alert">
              {draft.warning}
            </p>
          )}
          <div className="film-selection">
            {spans.map((span) => (
              <span key={span.id}>
                {project.channels.find((c) => c.id === span.channelId)?.name} · {span.firstFrame}–
                {span.endFrame - 1}
              </span>
            ))}
          </div>
        </div>
        <aside className="film-options">
          {loops.length > 0 && (
            <label>
              Save to
              <select
                value={replace}
                onChange={(event) => {
                  setReplace(event.target.value);
                  const member = loops.find((m) => m.id === event.target.value);
                  setName(member?.name ?? fresh);
                  if (member?.content.kind === 'filmLoop') {
                    const { framing, audio, loop } = member.content;
                    setSettings({ framing, audio, loop });
                  }
                }}
              >
                <option value="">New Cast member</option>
                {loops.map((m) => (
                  <option key={m.id} value={m.id}>
                    Update · {m.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Film Loop name
            <input
              data-modal-initial-focus
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="film-range">
            <label>
              First frame
              <input
                type="number"
                min={0}
                max={scene.frameCount - 1}
                value={first}
                onChange={(e) => {
                  preview.seek(0);
                  setFirst(e.target.value);
                }}
              />
            </label>
            <label>
              Last frame (inclusive)
              <input
                type="number"
                min={0}
                max={scene.frameCount - 1}
                value={last}
                onChange={(e) => {
                  preview.seek(0);
                  setLast(e.target.value);
                }}
              />
            </label>
          </div>
          {!!sounds?.length && (
            <div className="film-audio-picker" role="group" aria-label="Include Score audio">
              <strong>Include Score audio</strong>
              {sounds.map((c) => (
                <label key={c.id}>
                  <input
                    type="checkbox"
                    checked={clips.includes(c.id)}
                    onChange={(e) => {
                      preview.seek(0);
                      setClips(
                        e.target.checked ? [...clips, c.id] : clips.filter((id) => id !== c.id),
                      );
                    }}
                  />
                  {c.name} · {c.firstFrame}–{c.endFrame - 1}
                </label>
              ))}
            </div>
          )}
          <Settings settings={settings} set={setSettings} hasAudio={!!clips.length} />
          <div className="film-switches">
            <label>
              <input
                type="checkbox"
                checked={combine}
                onChange={(e) => setCombine(e.target.checked)}
              />
              Replace selection on Score
            </label>
          </div>
          <p>
            {combine
              ? 'The selected spans and included sounds become one sprite. This requires complete spans and clips.'
              : 'The original spans and sounds remain in the main Score.'}
          </p>
          {replace && <p>This replaces the animation for every placement of this Cast member.</p>}
        </aside>
      </fieldset>
      {guard.error && (
        <p role="alert" tabIndex={-1} ref={guard.alert}>
          {guard.error}
        </p>
      )}
      <div className="modal-actions">
        <button type="button" disabled={guard.saving} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={!content || !name.trim() || guard.saving}
          onClick={submit}
        >
          {replace ? 'Update Film Loop' : 'Create Film Loop'}
        </button>
      </div>
    </Modal>
  );
}

type EditProps = Props & {
  project: StudioProjectV1;
  request: Extract<StudioFilmLoopRequest, { kind: 'edit' }>;
};

function Placement({ graph, request, project, onSave, onCancel }: EditProps) {
  const { name, content } = filmLoopMember(graph, request.castId);
  const sprite = project.sprites.find((item) => item.id === request.spriteId)!;
  const [first, setFirst] = useState(String(sprite.filmLoop?.startFrame ?? 0));
  const [loop, setLoop] = useState(sprite.filmLoop?.loop);
  const [audio, setAudio] = useState(sprite.filmLoop?.audio);
  const preview = usePreview(sprite.filmLoop?.startFrame ?? 0);
  const start = Number(first);
  const valid =
    first !== '' &&
    Number.isSafeInteger(start) &&
    start >= 0 &&
    start < content.source.scene.frameCount;
  const guard = useStudioDraftSave('The playback settings could not be saved.');
  const submit = () => {
    preview.play(false);
    const settings = {
      ...(start ? { startFrame: start } : {}),
      ...(loop !== undefined && { loop }),
      ...(audio !== undefined && { audio }),
    };
    void guard.save(
      () =>
        onSave({
          kind: 'placement',
          castId: request.castId,
          spriteId: sprite.id,
          settings: Object.keys(settings).length ? settings : null,
        }),
      () => {},
    );
  };
  return (
    <Modal
      title="Film Loop playback"
      className="film-dialog"
      close={onCancel}
      dismissible={!guard.saving}
    >
      <fieldset disabled={guard.saving} className="film-grid" onChange={guard.clearError}>
        <div>
          <Summary content={content} />
          <StudioFilmLoopPreview
            {...preview}
            start={valid ? start : 0}
            project={project}
            widthPx={sprite.transform.widthPx}
            heightPx={sprite.transform.heightPx}
            content={{ ...content, loop: loop ?? content.loop, audio: audio ?? content.audio }}
          />
        </div>
        <aside className="film-options">
          <strong>{sprite.name}</strong>
          <p>These settings affect only this placement of {name}.</p>
          <label>
            Starting frame
            <input
              data-modal-initial-focus
              type="number"
              min={0}
              max={content.source.scene.frameCount - 1}
              value={first}
              onChange={(e) => {
                setFirst(e.target.value);
                const n = Number(e.target.value);
                preview.seek(
                  n >= 0 && n < content.source.scene.frameCount && Number.isInteger(n) ? n : 0,
                );
              }}
            />
          </label>
          <label>
            Playback
            <select
              value={loop === undefined ? 'cast' : loop ? 'loop' : 'once'}
              onChange={(e) =>
                setLoop(e.target.value === 'cast' ? undefined : e.target.value === 'loop')
              }
            >
              <option value="cast">Cast default · {content.loop ? 'Loop' : 'Play once'}</option>
              <option value="loop">Loop</option>
              <option value="once">Play once</option>
            </select>
          </label>
          {!!content.source.audioClips.length && (
            <label>
              Audio
              <select
                value={audio === undefined ? 'cast' : audio ? 'play' : 'mute'}
                onChange={(e) =>
                  setAudio(e.target.value === 'cast' ? undefined : e.target.value === 'play')
                }
              >
                <option value="cast">Cast default · {content.audio ? 'On' : 'Off'}</option>
                <option value="play">Play audio</option>
                <option value="mute">Mute</option>
              </select>
            </label>
          )}
          <p>
            Extend this sprite on Score to repeat the animation. Play once holds the final image.
          </p>
        </aside>
      </fieldset>
      {guard.error && (
        <p role="alert" tabIndex={-1} ref={guard.alert}>
          {guard.error}
        </p>
      )}
      <div className="modal-actions">
        <button type="button" disabled={guard.saving} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={!valid || guard.saving}
          onClick={submit}
        >
          Save playback
        </button>
      </div>
    </Modal>
  );
}

function Original({ graph, request, project, onSave, onCancel }: EditProps) {
  const [member] = useState(() => filmLoopMember(graph, request.castId));
  const [content, setContent] = useState(member.content);
  const [undo, setUndo] = useState<StudioFilmLoop[]>([]);
  const [name, setName] = useState(member.name);
  const [restoring, setRestoring] = useState(false);
  const [destination, setDestination] = useState(request.sceneId ?? project.scenes[0]?.id);
  const [first, setFirst] = useState(String(request.frame));
  const guard = useStudioDraftSave('The Film Loop could not be saved.');
  const preview = usePreview();
  const [keyframe, open] = useState<StudioKeyframeRequest>();
  const uses = project.sprites.filter((s) => s.castId === member.id);
  const original = member.content;
  const changed =
    name !== member.name ||
    content.source !== original.source ||
    content.loop !== original.loop ||
    content.audio !== original.audio ||
    content.framing !== original.framing;
  const [warning, setWarning] = useState('');
  function updateSource(source: StudioFilmLoopSource) {
    preview.play(false);
    guard.clearError();
    try {
      const bounds = studioFilmLoopBounds(source, project.cast);
      setUndo((list) => [...list.slice(-29), content]);
      setContent({ ...content, source, bounds });
      setWarning('');
    } catch (e) {
      setWarning(e instanceof Error ? e.message : 'Check the edited artwork.');
    }
  }
  function submit() {
    preview.play(false);
    const edit: StudioFilmLoopEdit = restoring
      ? { kind: 'restore', castId: member.id, sceneId: destination, firstFrame: Number(first) }
      : { kind: 'update', castId: member.id, name, content };
    void guard.save(
      () => onSave(edit),
      () => {},
    );
  }
  return (
    <Modal
      title={restoring ? 'Restore Film Loop to Score' : 'Edit Film Loop'}
      className="film-dialog film-original"
      close={onCancel}
      dismissible={!guard.saving && !keyframe}
    >
      <fieldset disabled={guard.saving} className="film-grid" onChange={guard.clearError}>
        <div>
          <Summary content={content} />
          <StudioFilmLoopPreview {...preview} project={project} start={0} content={content} />
        </div>
        <aside className="film-options">
          {restoring ? (
            <>
              <strong>{name}</strong>
              {project.scenes.length > 0 && (
                <label>
                  Destination scene
                  <select value={destination} onChange={(e) => setDestination(e.target.value)}>
                    {project.scenes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                First frame
                <input
                  type="number"
                  min={0}
                  value={first}
                  onChange={(e) => setFirst(e.target.value)}
                />
              </label>
              <p>
                Restore the saved layers, keys and audio on new channels. The Film Loop and its
                placements stay in place.
              </p>
            </>
          ) : (
            <>
              <label>
                Film Loop name
                <input
                  data-modal-initial-focus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <Settings
                settings={content}
                set={(settings) => setContent({ ...content, ...settings })}
                hasAudio={!!content.source.audioClips.length}
              />
              <p>
                {uses.length === 1
                  ? 'One sprite uses this animation.'
                  : uses.length + ' sprites use this animation.'}{' '}
                Editing this Score changes the Cast original.
              </p>
              <button
                type="button"
                disabled={changed}
                onClick={() => {
                  preview.seek(0);
                  setRestoring(true);
                  guard.clearError();
                }}
              >
                <ListRestart size={16} />
                Restore to Score…
              </button>
              {changed && <p>Save changes before restoring a copy to the main Score.</p>}
            </>
          )}
        </aside>
      </fieldset>
      {!restoring && (
        <div inert={guard.saving}>
          <StudioFilmLoopScore
            project={project}
            source={content.source}
            frame={preview.frame}
            seek={preview.seek}
            onChange={updateSource}
            request={keyframe}
            open={open}
          />
        </div>
      )}
      {(guard.error || warning) && (
        <p role="alert" tabIndex={-1} ref={guard.alert}>
          {guard.error || warning}
        </p>
      )}
      <div className="modal-actions">
        {!restoring && undo.length > 0 && (
          <button
            type="button"
            disabled={guard.saving}
            onClick={() => {
              preview.play(false);
              setContent({ ...content, source: undo.at(-1)!.source, bounds: undo.at(-1)!.bounds });
              setUndo((list) => list.slice(0, -1));
              setWarning('');
              guard.clearError();
            }}
          >
            <Undo2 size={15} />
            Undo Score edit
          </button>
        )}
        <button
          type="button"
          disabled={guard.saving}
          onClick={
            restoring
              ? () => {
                  setRestoring(false);
                  guard.clearError();
                }
              : onCancel
          }
        >
          {restoring ? 'Back' : 'Cancel'}
        </button>
        <button
          type="button"
          className="primary"
          disabled={
            guard.saving ||
            (restoring
              ? first === '' || !Number.isSafeInteger(Number(first)) || Number(first) < 0
              : !name.trim() || !changed)
          }
          onClick={submit}
        >
          {restoring ? 'Restore to Score' : 'Save Film Loop'}
        </button>
      </div>
    </Modal>
  );
}

export default function StudioFilmLoopDialog(props: Props) {
  const { request, graph } = props;
  const project = useMemo(() => getStudioProject(graph)!, [graph]);
  return createPortal(
    request.kind === 'capture' ? (
      <Capture {...props} request={request} project={project} />
    ) : request.spriteId ? (
      <Placement {...props} request={request} project={project} />
    ) : (
      <Original {...props} request={request} project={project} />
    ),
    document.fullscreenElement ?? document.body,
  );
}
