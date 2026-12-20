import { Pause, Play, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { StudioAnimatedGif, StudioAssetV1 } from './document';
import './cast-gif-preview.css';

export default function StudioCastGifPreview({
  content,
  assets,
}: {
  content: StudioAnimatedGif;
  assets: ReadonlyMap<string, StudioAssetV1>;
}) {
  const { frames, loopCount } = content;
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [repeats, setRepeats] = useState(0);
  const current = Math.min(index, frames.length - 1);
  const frame = frames[current];
  const image = assets.get(frame.assetId);
  const delay = frame.delayMs || 100;
  const last = current === frames.length - 1 && loopCount !== 0 && repeats >= (loopCount ?? 0);

  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(() => {
      if (last) setPlaying(false);
      else if (current === frames.length - 1) {
        setIndex(0);
        setRepeats(repeats + 1);
      } else setIndex(current + 1);
    }, delay);
    return () => window.clearTimeout(id);
  }, [current, playing, delay, last, frames.length, repeats]);

  function seek(index: number) {
    setPlaying(false);
    setRepeats(0);
    setIndex(index);
  }
  const action = playing ? 'Pause GIF preview' : 'Play GIF preview';
  return (
    <div className="studio-cast-gif">
      {image && <img alt="GIF preview" src={'data:image/png;base64,' + image.data} />}
      <div>
        <button
          type="button"
          className="studio-action-icon"
          title={action}
          aria-label={action}
          disabled={frames.length === 1}
          onClick={() => {
            if (!playing && last) seek(0);
            setPlaying(!playing);
          }}
        >
          {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
        </button>
        <input
          aria-label="GIF preview frame"
          type="range"
          min={1}
          max={frames.length}
          value={current + 1}
          onChange={(event) => seek(+event.target.value - 1)}
        />
        <button
          type="button"
          className="studio-action-icon"
          title="Rewind GIF preview"
          aria-label="Rewind GIF preview"
          onClick={() => seek(0)}
        >
          <RotateCcw size={15} aria-hidden="true" />
        </button>
      </div>
      <p>
        {current + 1} / {frames.length} · {delay} ms ·{' '}
        {loopCount === 0 ? 'Forever' : loopCount === undefined ? 'Once' : `${loopCount + 1} plays`}
      </p>
    </div>
  );
}
