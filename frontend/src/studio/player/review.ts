import { checkExportActive, type ExportGuard } from '../../export/guard';
import type { Graph } from '../../model/types';
import {
  projectStudioPlayer,
  type StudioPlayerRunOptions,
  type StudioPlayerSelection,
} from './document';
import { buildStudioPlayerPackage } from './package';

export type ReviewedStudioPlayerPackage = ReturnType<typeof projectStudioPlayer> &
  Awaited<ReturnType<typeof buildStudioPlayerPackage>>;

export async function reviewStudioPlayerPackage(
  graph: Graph,
  selection: StudioPlayerSelection,
  options: StudioPlayerRunOptions,
  guard: ExportGuard,
): Promise<ReviewedStudioPlayerPackage> {
  await checkExportActive(guard);
  const projected = projectStudioPlayer(graph, selection, options);
  await checkExportActive(guard);
  const built = await buildStudioPlayerPackage(
    projected.content,
    new URL('/player-runtime/', location.origin),
    guard.signal,
  );
  await checkExportActive(guard);
  return { ...projected, ...built };
}
