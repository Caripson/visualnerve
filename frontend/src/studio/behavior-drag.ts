import type { DragEvent } from 'react';

export const studioBehaviorDragType = 'application/x-visual-nerve-studio-behavior';

export function writeStudioBehaviorDrag(
  transfer: DataTransfer,
  diagramId: string,
  definitionId: string,
) {
  transfer.effectAllowed = 'copy';
  transfer.setData(studioBehaviorDragType, JSON.stringify({ diagramId, definitionId }));
  const active = new AbortController();
  const root = document.documentElement;
  root.dataset.studioBehaviorDragging = '';
  const finish = () => {
    delete root.dataset.studioBehaviorDragging;
    active.abort();
  };
  for (const event of ['dragend', 'drop', 'blur', 'pagehide'])
    window.addEventListener(event, finish, { capture: true, signal: active.signal });
}

export function claimStudioBehaviorDrag(event: DragEvent, dropEffect: 'copy' | 'none') {
  if (!event.dataTransfer.types.includes(studioBehaviorDragType)) return false;
  event.preventDefault();
  event.stopPropagation();
  event.dataTransfer.dropEffect = dropEffect;
  return true;
}

export function readStudioBehaviorDrag(transfer: DataTransfer, diagramId: string) {
  try {
    const data: unknown = JSON.parse(transfer.getData(studioBehaviorDragType));
    if (
      data &&
      typeof data === 'object' &&
      'diagramId' in data &&
      data.diagramId === diagramId &&
      'definitionId' in data &&
      typeof data.definitionId === 'string'
    )
      return data.definitionId;
  } catch {
    // The local drop target only recognizes a matching Studio payload.
  }
}
