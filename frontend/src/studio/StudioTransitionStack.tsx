import {
  useCallback,
  useMemo,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { defaultStudioStageFrame, type StudioStageFrame } from './document';
import { studioTransitionLayers, type StudioTransitionLayer } from './score-transitions';
import type { StudioPictureTransition } from './stage-projection';

const contents: CSSProperties = { display: 'contents' };

export function usePictureLayers(
  transition: StudioPictureTransition | undefined,
  frame: StudioStageFrame | undefined,
) {
  const active = !!transition;
  const motion = useMemo(
    () =>
      active && typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : undefined,
    [active],
  );
  const subscribe = useCallback(
    (notify: () => void) => {
      motion?.addEventListener('change', notify);
      return () => motion?.removeEventListener('change', notify);
    },
    [motion],
  );
  const reduced = useSyncExternalStore(
    subscribe,
    () => motion?.matches ?? false,
    () => false,
  );
  if (!transition) return;
  const sample = transition.sample;
  return studioTransitionLayers(
    reduced ? { ...sample, progress: 0 } : sample,
    frame ?? defaultStudioStageFrame,
  );
}

function Picture({
  layer,
  children,
  copy = false,
}: {
  layer?: StudioTransitionLayer;
  children: ReactNode;
  copy?: boolean;
}) {
  return (
    <div
      data-transition-picture={layer?.picture}
      aria-hidden={copy || undefined}
      inert={copy || undefined}
      style={
        layer
          ? {
              position: 'absolute',
              inset: 0,
              clipPath: `path(evenodd, "${layer.clip}")`,
              opacity: layer.opacity,
              mixBlendMode: layer.additive ? 'plus-lighter' : undefined,
            }
          : contents
      }
    >
      <div
        style={
          layer && (layer.dx || layer.dy)
            ? {
                position: 'absolute',
                inset: 0,
                transform: `translate(${layer.dx}px, ${layer.dy}px)`,
              }
            : contents
        }
      >
        {children}
      </div>
    </div>
  );
}

/** The incoming picture owns the one live set of controls and media. Keep it
 * mounted at both boundaries, even when the first sample is fully clipped. */
export function StudioTransitionStack({
  layers,
  children,
  outgoing,
  detail,
}: {
  layers?: StudioTransitionLayer[];
  children: ReactNode;
  outgoing?: ReactNode;
  detail?: ReactNode;
}) {
  const current = layers?.find((l) => l.picture === 'incoming');
  const prior = layers?.find((l) => l.picture === 'outgoing');
  const inside = layers?.find((l) => l.picture === 'incoming' && l !== current);
  return (
    <div
      className={layers ? 'studio-stage-layer' : undefined}
      style={layers ? { isolation: 'isolate' } : contents}
    >
      {prior && outgoing && (
        <Picture copy layer={prior}>
          {outgoing}
        </Picture>
      )}
      <Picture layer={current}>{children}</Picture>
      {inside && inside.opacity > 0 && (
        <Picture copy layer={inside}>
          {detail}
        </Picture>
      )}
    </div>
  );
}
