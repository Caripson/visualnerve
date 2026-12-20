import { useMemo, useRef } from 'react';
import { createScoreWindowDrag } from './score-window-drag';
import type { StudioPanelLayoutV1 } from './StudioDock';

export type ScoreWindowId = 'score' | 'score2';

// A request from Stage or Cast should reveal the item in just one timeline.
// Prefer the last one used, unless that tab has since been folded or hidden.
export function useScoreWindows(diagramId: string, documentSession: number) {
  const score = useRef<HTMLDivElement>(null);
  const score2 = useRef<HTMLDivElement>(null);
  const drag = useMemo(() => createScoreWindowDrag(), [diagramId, documentSession]);
  const last = useRef<ScoreWindowId>('score');
  const regions = { score, score2 };
  const visible = (id: ScoreWindowId) => {
    const node = regions[id].current;
    return node && !node.closest('[hidden], [inert]');
  };
  function preferred(layout: StudioPanelLayoutV1): ScoreWindowId {
    const other = last.current === 'score' ? 'score2' : 'score';
    if (visible(last.current)) return last.current;
    if (visible(other)) return other;
    if (layout.panels[last.current].open) return last.current;
    return layout.panels.score2.open ? 'score2' : 'score';
  }
  function bind(id: ScoreWindowId) {
    const activate = () => {
      last.current = id;
    };
    return { ref: regions[id], onFocusCapture: activate, onPointerDownCapture: activate };
  }
  return { drag, bind, preferred, regions };
}
