import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import {
  isStudioCastFrameContent,
  studioCastFrameLimit,
  supportsStudioInk,
  supportsStudioMatte,
  type CastContent,
  type ScoreSpan,
  type StudioAssetV1,
  type StudioProjectV1,
} from './document';
import { studioSpanCastFrameAt } from './keyframes';
import { reviewStudioCastExchange, type StudioScoreSpanChange } from './score-authoring';
import { studioInkError, studioMatteError } from './sprite-matte';
import { StudioCastFrameShape } from './StudioCastFrameShape';
import { useStudioDraftSave } from './useStudioDraftSave';
import './cast-exchange.css';

interface Props {
  project: StudioProjectV1;
  sceneId: string;
  span: ScoreSpan;
  initialFrame: number;
  onEditSpans: (change: StudioScoreSpanChange) => Promise<void>;
  close: () => void;
}

function exchange(span: ScoreSpan, base: string, frame: number, castId: string, oneFrame: boolean) {
  const others = (span.castFrames ?? []).filter((item) => item.frame !== frame);
  // The dimensions belong to the position in the sequence. Only the original changes.
  others.push({ ...studioSpanCastFrameAt(span, frame), frame, castId });
  if (
    oneFrame &&
    frame + 1 < span.endFrame - span.firstFrame &&
    !others.some((item) => item.frame === frame + 1)
  ) {
    const restore = studioSpanCastFrameAt(span, frame + 1);
    if ((restore?.castId ?? base) !== castId)
      others.push({ ...restore, frame: frame + 1, castId: restore?.castId ?? base });
  }
  return others.sort((a, b) => a.frame - b.frame);
}

interface Picture {
  id: string;
  name: string;
  content: Extract<CastContent, { kind: 'shape' | 'asset' }>;
  asset?: StudioAssetV1;
}

function Preview({
  picture,
  title,
  width,
  height,
}: {
  picture?: Picture;
  title: string;
  width: number;
  height: number;
}) {
  return (
    <figure>
      {picture?.asset && (
        <img alt={title} src={`data:${picture.asset.mime};base64,${picture.asset.data}`} />
      )}
      {picture?.content.kind === 'shape' && (
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
          <StudioCastFrameShape content={picture.content} width={width} height={height} />
        </svg>
      )}
      <figcaption>{picture?.name}</figcaption>
    </figure>
  );
}

export default function StudioCastExchange({
  project,
  span,
  initialFrame,
  sceneId,
  onEditSpans,
  close,
}: Props) {
  const { alert, error, save, saving, clearError } = useStudioDraftSave(
    'The exchange could not be saved.',
  );
  const { id: spanId, firstFrame, endFrame, channelId } = span;
  const [frame, setFrame] = useState(
    String(initialFrame >= firstFrame && initialFrame < endFrame ? initialFrame : firstFrame),
  );
  const [target, setTarget] = useState('');
  const [oneFrame, setOneFrame] = useState(false);
  const sprite = project.sprites.find(({ id }) => id === span.spriteId)!;
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]));
  const pictures = project.cast.flatMap<Picture>(({ id, name, content }) => {
    if (!isStudioCastFrameContent(content)) return [];
    const asset = content.kind === 'asset' ? assets.get(content.assetId) : undefined;
    return [{ id, name, content, asset }];
  });
  const image = (castId: string) => pictures.find(({ id }) => id === castId);
  const relative = +frame - firstFrame;
  const valid =
    frame !== '' && Number.isSafeInteger(+frame) && +frame >= firstFrame && +frame < endFrame;
  const active = studioSpanCastFrameAt(span, relative);
  const current = image(active?.castId ?? sprite.castId);
  const size = {
    width: sprite.transform.widthPx * (active?.widthScale ?? 1),
    height: sprite.transform.heightPx * (active?.heightScale ?? 1),
  };
  const replacement = target ? image(target) : current;
  const markers = span.castFrames ?? [];
  const marked = valid && markers.some(({ frame }) => frame === relative);
  const edited = replacement && exchange(span, sprite.castId, relative, replacement.id, oneFrame);
  const next = markers.find((marker) => marker.frame > relative);
  const until = oneFrame ? +frame : next ? next.frame + firstFrame - 1 : endFrame - 1;
  const matte = sprite.matte !== undefined;
  const ink = sprite.ink?.kind === 'blend' ? undefined : sprite.ink;
  const mask = ink?.kind === 'mask' ? image(ink.castId) : undefined;
  const acceptsInk = (picture: Picture) =>
    !ink || (picture.id !== mask?.id && supportsStudioInk(picture.content, picture.asset));
  const canExchange = (picture: Picture) =>
    acceptsInk(picture) && (!matte || supportsStudioMatte(picture.content, picture.asset));
  const invalidInk =
    ink &&
    replacement &&
    (!acceptsInk(replacement)
      ? 'Choose a PNG that is not used as the mask.'
      : replacement.asset && studioInkError(replacement.asset, ink, mask?.asset));
  const invalidMask =
    matte && replacement && !supportsStudioMatte(replacement.content, replacement.asset)
      ? 'Choose a shape or PNG for Matte.'
      : sprite.matte && replacement?.asset && studioMatteError(replacement.asset);
  const warning = !valid
    ? `Choose a Score frame from ${firstFrame} to ${endFrame - 1}.`
    : invalidInk ||
      invalidMask ||
      (edited && edited.length > studioCastFrameLimit
        ? `A span can have at most ${studioCastFrameLimit} exchanges. Remove one before adding more.`
        : undefined);
  const canApply = !saving && !warning && replacement && replacement.id !== current?.id;

  function commit(remove: boolean) {
    if (saving || (remove ? !marked : !canApply)) return;
    const castFrames = remove ? markers.filter((marker) => marker.frame !== relative) : edited!;
    void save(
      () =>
        onEditSpans({
          kind: 'range',
          sceneId,
          originals: [span],
          edits: [{ spanId, channelId, firstFrame, endFrame, castFrames }],
          castReview: reviewStudioCastExchange(project, span, castFrames),
        }),
      close,
    );
  }

  return createPortal(
    <Modal title="Exchange Cast Member" close={close} dismissible={!saving}>
      <form
        className="cast-exchange"
        noValidate
        onChange={clearError}
        aria-busy={saving}
        onSubmit={(event) => {
          event.stopPropagation();
          event.preventDefault();
          commit(false);
        }}
      >
        <div className="cast-exchange-target">
          <Field title="Score frame">
            <input
              data-modal-initial-focus
              type="number"
              min={firstFrame}
              max={endFrame - 1}
              disabled={saving}
              value={frame}
              onChange={(event) => setFrame(event.target.value)}
            />
          </Field>
          <Field title="Jump to exchange">
            <select
              disabled={!markers.length || saving}
              value={marked ? relative : ''}
              onChange={(event) => {
                setFrame(String(+event.target.value + firstFrame));
                setTarget('');
              }}
            >
              <option value="" disabled>
                {markers.length ? 'Choose a frame' : 'No exchanges'}
              </option>
              {markers.map((marker) => (
                <option key={marker.frame} value={marker.frame}>
                  {marker.frame + firstFrame} · {image(marker.castId)?.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="cast-exchange-preview">
          <Preview picture={current} title="Current Cast image" {...size} />
          <ArrowRight size={18} aria-hidden="true" />
          <Preview picture={replacement} title="Replacement Cast image" {...size} />
        </div>
        <Field title="Cast member">
          <select
            value={replacement?.id}
            disabled={saving}
            onChange={(event) => setTarget(event.target.value)}
          >
            {pictures.map((picture) => (
              <option key={picture.id} value={picture.id} disabled={!canExchange(picture)}>
                {picture.name}
              </option>
            ))}
          </select>
        </Field>
        {!pictures.some((picture) => picture.id !== current?.id && canExchange(picture)) && (
          <p>Add another {ink ? 'PNG' : 'image or shape'} to Cast to exchange this frame.</p>
        )}
        {matte && <p>Matte supports shapes and PNG images throughout the span.</p>}
        {ink && <p>This Ink needs a PNG for every frame.{mask && ` Mask · ${mask.name}`}</p>}
        <label className="check-field">
          <input
            type="checkbox"
            checked={oneFrame}
            disabled={saving}
            onChange={(event) => setOneFrame(event.target.checked)}
          />
          This frame only
        </label>
        {valid && (
          <p>
            {until === +frame
              ? `Use this image on frame ${frame}.`
              : `Hold this image through frame ${until}.`}{' '}
            Other spans and Cast originals stay unchanged.
          </p>
        )}
        {(error || warning) && (
          <p role="alert" ref={alert} tabIndex={-1}>
            {error || warning}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="danger"
            disabled={!marked || saving}
            onClick={() => commit(true)}
          >
            Remove exchange
          </button>
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!canApply}>
            Apply exchange
          </button>
        </div>
      </form>
    </Modal>,
    document.fullscreenElement ?? document.body,
  );
}
