import { Code2 } from 'lucide-react';
import { useMemo } from 'react';
import type { StudioPuppetChannel } from './score-puppets';
import type { StudioProjectV1 } from './document';
import type { RuntimeBitmap } from './runtime-bitmaps';
import type { RuntimeSprite } from './runtime-sprites';

export function PuppetChannels({
  channels,
  project,
}: {
  channels: readonly StudioPuppetChannel[];
  project: StudioProjectV1;
}) {
  const names = useMemo(
    () => new Map(project.sprites.map(({ id, name }) => [id, name])),
    [project.sprites],
  );
  return (
    <div
      className="studio-puppet-channels"
      role="group"
      aria-label="Score channels under script control"
    >
      {channels.map(({ channelId, scoreChannel, frame, spriteId }) => (
        <span key={channelId}>
          <Code2 size={14} aria-hidden="true" />
          Channel {scoreChannel} · {names.get(spriteId)} · Script control from frame {frame}
        </span>
      ))}
    </div>
  );
}

export function RuntimeChannels({
  project,
  sprites,
  bitmaps,
}: {
  bitmaps?: readonly RuntimeBitmap[];
  project: StudioProjectV1;
  sprites: readonly RuntimeSprite[];
}) {
  const members = new Map(project.cast.map((member) => [member.id, member.name]));
  for (const { castId, name } of bitmaps ?? []) members.set(castId, `${name} · Bitmap`);
  return (
    <details className="studio-runtime-channels">
      <summary>Script channels ({sprites.length})</summary>
      <div>
        <table aria-label="Script channels">
          <thead>
            <tr>
              <th>Channel</th>
              <th>{bitmaps?.length ? 'Source' : 'Cast'}</th>
              <th>Position</th>
              <th>Size</th>
              <th>Angle</th>
              <th>Layer</th>
              <th>Visibility</th>
            </tr>
          </thead>
          <tbody>
            {[...sprites]
              .sort((a, b) => a.channel - b.channel)
              .map((s) => (
                <tr key={s.spriteId}>
                  <th scope="row">{s.channel}</th>
                  <td>{members.get(s.castId)}</td>
                  <td>
                    {Math.round(s.x * 100) / 100}, {Math.round(s.y * 100) / 100}
                  </td>
                  <td>
                    {s.width} × {s.height}
                  </td>
                  <td>{s.angle}°</td>
                  <td>{s.layer}</td>
                  <td>{s.visible ? 'Visible' : 'Hidden'}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
