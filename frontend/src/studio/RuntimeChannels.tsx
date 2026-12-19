import type { StudioProjectV1 } from './document';
import type { RuntimeSprite } from './runtime-sprites';

export function RuntimeChannels({
  project,
  sprites,
}: {
  project: StudioProjectV1;
  sprites: readonly RuntimeSprite[];
}) {
  const members = new Map(project.cast.map((member) => [member.id, member.name]));
  return (
    <details className="studio-runtime-channels">
      <summary>Script channels ({sprites.length})</summary>
      <div>
        <table aria-label="Script channels">
          <thead>
            <tr>
              <th>Channel</th>
              <th>Cast</th>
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
