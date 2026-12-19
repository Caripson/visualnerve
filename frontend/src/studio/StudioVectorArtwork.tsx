import { memo, useId } from 'react';
import type { StudioVector } from './document';
import { studioVectorDrawing } from './vector-artwork';

export const StudioVectorArtwork = memo(function StudioVectorArtwork({
  content,
}: {
  content: StudioVector;
}) {
  const id = useId();
  const { viewBox, gradient, stroke, strokeWidth, paths } = studioVectorDrawing(
    content,
    'studio-vector-' + id,
  );
  return (
    <svg
      data-studio-vector=""
      width="100%"
      height="100%"
      viewBox={viewBox}
      preserveAspectRatio="none"
      overflow="hidden"
      aria-hidden="true"
      style={{ display: 'block', pointerEvents: 'none' }}
    >
      {gradient && (
        <defs>
          <gradient.tag id={gradient.id} gradientUnits="userSpaceOnUse" {...gradient.coords}>
            {gradient.stops.map(({ offset, color }, index) => (
              <stop key={index} offset={offset} stopColor={color} />
            ))}
          </gradient.tag>
        </defs>
      )}
      <g stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        {paths.map((path, index) => (
          <path key={index} {...path} />
        ))}
      </g>
    </svg>
  );
});
