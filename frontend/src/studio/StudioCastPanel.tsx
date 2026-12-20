import {
  ArrowRight,
  Brush,
  Check,
  ChevronDown,
  Circle,
  CodeXml,
  Copy,
  Crosshair,
  FilePlus2,
  Film,
  FolderOpen,
  Globe,
  Image,
  ImagePlus,
  Library,
  Link2,
  List,
  LocateFixed,
  MousePointerClick,
  Music2,
  Palette,
  Pencil,
  PenTool,
  Plus,
  Replace,
  Square,
  TextCursorInput,
  Trash2,
  Type,
  Workflow,
  Video,
  X,
} from 'lucide-react';
import {
  lazy,
  Suspense,
  type ComponentProps,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { behaviorDocumentLimits } from '../behaviors/document';
import type { BehaviorStudioScope } from '../behaviors/language';
import { BEHAVIOR_STUDIO_VERSION } from '../behaviors/language-contract';
import { ToolbarMenu } from '../components/ToolbarMenu';
import { Modal } from '../components/Modal';
import { isWorkspaceFileDrag } from '../imports/fileRouting';
import type { Graph } from '../model/types';
import { writeStudioBehaviorDrag } from './behavior-drag';
import { StudioChartNodeOptions } from './StudioChartNodeOptions';
import { StudioStyledText } from './StudioStyledText';
import {
  reviewStudioBehaviorRemoval,
  studioBehaviorDefinitionRemovalBlocker,
  type StudioBehaviorTarget,
  type StudioBehaviorRemovalReview,
} from './behavior-authoring';
import {
  studioCastBehaviors,
  studioCastScriptTargets,
  type StudioCastBehaviorTarget,
} from './cast-behaviors';
import {
  studioCastOriginalChangedMessage,
  studioCastOriginalKey,
  type CastContent,
  type CastMember,
  type ScoreSpan,
  studioCastSpriteUses,
  studioFilmLoopCastIds,
  type StudioProjectV1,
} from './document';
import type { EmbeddedTrack } from './embedded-tracks';
import { indexedPngColors } from './indexed-png';
import { StudioBehaviorRemovalImpact } from './StudioBehaviorRemovalImpact';
import { isEditableStudioCastContent } from './cast-content';
import { StudioDockPanelVisibility } from './StudioDock';
import { useStudioDraftSave } from './useStudioDraftSave';
import { StudioVectorArtwork } from './StudioVectorArtwork';
import './cast-panel.css';

const StudioCastMediaPreview = lazy(() => import('./StudioCastMediaPreview'));
const StudioCastGifPreview = lazy(() => import('./StudioCastGifPreview'));
const StudioPanoramaEditor = lazy(() => import('./StudioPanoramaEditor'));
const StudioPaletteEditor = lazy(() => import('./StudioPaletteEditor'));
type MediaContent = Extract<CastContent, { kind: 'media' }>;
type LayeredContent = Extract<CastContent, { kind: 'media' | 'animatedGif' }>;

function CastStageLayer({
  id,
  content,
  disabled,
  onSave,
}: {
  id: string;
  content: LayeredContent;
  disabled: boolean;
  onSave: StudioCastPanelProps['onSaveMedia'];
}) {
  const { save, saving, error, alert } = useStudioDraftSave('Could not save the Stage layer.');
  const hint = useId();
  return (
    <div className="studio-cast-usage studio-cast-layer">
      <label>
        <input
          type="checkbox"
          checked={!!content.directToStage}
          disabled={!onSave || disabled || saving}
          aria-describedby={hint}
          onChange={(event) => {
            if (!onSave) return;
            const next = { ...content };
            if (event.currentTarget.checked) next.directToStage = true;
            else delete next.directToStage;
            void save(
              () => onSave(id, content, next),
              () => {},
            );
          }}
        />
        Direct to Stage
      </label>
      <small id={hint}>
        {content.directToStage
          ? 'All placements appear above other artwork. Ink and opacity are ignored.'
          : 'Composited with other sprites in layer order.'}
      </small>
      {error && (
        <p role="alert" ref={alert} tabIndex={-1}>
          {error}
        </p>
      )}
    </div>
  );
}

export const studioLoopDragType = 'application/x-visual-nerve-film-loop-selection';
export const studioCastDragType = 'application/x-visual-nerve-studio-cast';
export const studioCastAudioDragType = 'application/x-visual-nerve-studio-cast-audio';
export type { StudioCastBehaviorTarget } from './cast-behaviors';
export type StudioCastUsageTarget =
  | { kind: 'sprite'; spriteId: string }
  | { kind: 'span'; spanId: string }
  | { kind: 'palette'; pointId: string }
  | { kind: 'audio'; clipId: string };

const rasterImages = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';
const audioFiles =
  'audio/wav,audio/x-wav,audio/mpeg,audio/ogg,audio/flac,audio/x-flac,.wav,.mp3,.ogg,.oga,.opus,.flac';
const videoFiles = 'video/mp4,video/webm,.mp4,.webm';
const mediaFiles = audioFiles + ',' + videoFiles;
type CastFilePicker = 'convert' | 'image' | 'media' | 'replace';
type CastFileRequest = { documentSession: number; castId?: string; originalKey?: string };

const appearances = {
  palette: { icon: Palette, type: 'Color palette' },
  asset: { icon: Image, type: 'Image' },
  animatedGif: { icon: Film, type: 'Animated GIF' },
  panorama: { icon: Globe, type: 'Panorama' },
  filmLoop: { icon: Film, type: 'Film Loop' },
  vector: { icon: PenTool, type: 'Vector shape' },
  media: { icon: Video, type: 'Media' },
  ellipse: { icon: Circle, type: 'Ellipse' },
  rectangle: { icon: Square, type: 'Rectangle' },
  text: { icon: Type, type: 'Text' },
  button: { icon: MousePointerClick, type: 'Button' },
  chartNode: { icon: Workflow, type: 'Chart node' },
};
const behaviorActions: Record<StudioCastBehaviorTarget['kind'], string> = {
  library: 'Open in Behavior library',
  model: 'Review in Score',
  cast: 'Open in Code',
  sprite: 'Open in Inspector',
  span: 'Open in Span Behaviors',
  frame: 'Open in Code',
  scene: 'Open in Code',
  movie: 'Open in Code',
};
const castTypes = {
  all: 'All types',
  palette: 'Color palettes',
  asset: 'Images',
  animatedGif: 'Animated GIFs',
  panorama: 'Panoramas',
  media: 'Audio and video',
  filmLoop: 'Film Loops',
  vector: 'Vector shapes',
  shape: 'Shapes',
  text: 'Text',
  button: 'Buttons',
  chartNode: 'Chart nodes',
  behaviors: 'Behaviors',
} as const;
const castSortOrders = {
  project: 'Project order',
  name: 'Name A–Z',
  type: 'Type',
  usage: 'Most used',
} as const;
type CastType = keyof typeof castTypes;
type CastSort = keyof typeof castSortOrders;
type CastBehavior = ReturnType<typeof studioCastBehaviors>[number];

interface CastScorePlacement {
  sceneId?: string;
  sceneName: string;
  frame: number;
  channels: readonly { id: string; name: string }[];
  onPlace: (castId: string, channelId?: string) => void;
}

const nameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function ordered<T>(
  items: readonly T[],
  order: CastSort,
  name: (item: T) => string,
  type: (item: T) => string,
  useCount: (item: T) => number,
) {
  if (order === 'project') return items;
  return [...items].sort((a, b) => {
    if (order === 'type') {
      const byType = nameOrder.compare(type(a), type(b));
      if (byType) return byType;
    }
    if (order === 'usage') {
      const byUsage = useCount(b) - useCount(a);
      if (byUsage) return byUsage;
    }
    return nameOrder.compare(name(a), name(b));
  });
}

function revealCastMember(member: HTMLButtonElement) {
  // Follow the Cast item's scroll containers without scrolling the surrounding workspace.
  for (const selector of [
    '.studio-cast-list',
    '.studio-cast-panel',
    '.studio-dock-panel-content',
    '.workspace-studio-cast',
  ]) {
    const port = member.closest<HTMLElement>(selector);
    if (!port || !port.clientHeight || port.scrollHeight <= port.clientHeight) continue;
    const top = port.getBoundingClientRect().top + port.clientTop;
    const bottom = top + port.clientHeight;
    const header =
      selector === '.workspace-studio-cast'
        ? port.querySelector('.studio-dock-panel[data-inline="true"] > .studio-dock-panel-header')
        : undefined;
    const visibleTop = Math.max(top, header?.getBoundingClientRect().bottom ?? top);
    const { top: start, bottom: end } = member.getBoundingClientRect();
    if (start < visibleTop) port.scrollTop += start - visibleTop;
    else if (end > bottom) port.scrollTop += end - bottom;
  }
}

interface StudioCastPanelProps {
  project: StudioProjectV1 | undefined;
  runtimeSprites?: readonly { castId: string }[];
  graph?: Graph;
  documentSession?: number;
  selectedCastId?: string;
  cueNotice?: string;
  stagePlacementToReveal?: { castId?: string; spanId: string };
  onSelect: (id: string) => void;
  onImport: (file: File, media?: boolean) => void;
  onSequence?: (source: string | File[]) => void;
  canEditPanorama?: boolean;
  onReplace: (id: string, file: File, media?: boolean) => void;
  assetSavePending?: boolean;
  onPlace: (id: string) => void;
  spritePlacementPending?: boolean;
  chartPlacementNodes?: Readonly<Record<string, string>>;
  onChartNodeChange: (castId: string, nodeId: string) => void;
  onPlaceAudio?: (id: string) => void;
  audioPlacementPending?: boolean;
  canDragAudio?: boolean;
  scorePlacement?: CastScorePlacement;
  onRename?: (id: string, expectedName: string, name: string) => Promise<void>;
  onEditContent?: (id: string) => void;
  onAddTracks?: (id: string, original: MediaContent, tracks: EmbeddedTrack[]) => Promise<void>;
  onSaveMedia?: (id: string, original: LayeredContent, edited: LayeredContent) => Promise<void>;
  onEditFilmLoop?: (id: string) => void;
  onVector?: (id?: string) => void;
  onSavePalette?: (member: CastMember, expected?: CastMember) => Promise<void>;
  onConvert?: (source: File | CastMember) => void;
  onBitmapPalette?: (member: CastMember, colors: readonly string[]) => void;
  onDropFilmLoop?: (ids: readonly string[]) => void;
  onPaint?: (id?: string) => void;
  onOpenMemberScripts?: (id: string) => void;
  onDelete?: (member: CastMember) => Promise<void>;
  onRevealUsage?: (target: StudioCastUsageTarget) => void;
  onOpenBehavior?: (id: string, target: StudioCastBehaviorTarget) => void;
  onEditScript?: (id?: string) => void;
  onNewMovieScript?: () => void;
  onRemoveBehavior?: (review: StudioBehaviorRemovalReview) => Promise<void>;
  onOpenBehaviorLibrary?: () => void;
  onOpenCollections?: () => void;
  onAttachBehavior?: (
    id: string,
    scopes: readonly BehaviorStudioScope[],
    acceptsAudio: boolean,
  ) => void;
  compact?: boolean;
  busy: boolean;
  error?: string;
}

function scoreUsageRange({ firstFrame, endFrame }: Pick<ScoreSpan, 'firstFrame' | 'endFrame'>) {
  return endFrame === firstFrame + 1
    ? `frame ${firstFrame}`
    : `frames ${firstFrame} through ${endFrame - 1}`;
}

function CastUsageReference({
  name,
  context,
  target,
  onRevealUsage,
}: {
  name: string;
  context: string[];
  target: StudioCastUsageTarget;
  onRevealUsage?: StudioCastPanelProps['onRevealUsage'];
}) {
  const content = (
    <>
      <span>{name}</span>
      <small>{context.join(' · ')}</small>
    </>
  );
  if (!onRevealUsage) return <div className="studio-cast-reference">{content}</div>;
  const panel = target.kind === 'sprite' ? 'Inspector' : 'Score';
  return (
    <button
      type="button"
      className="studio-cast-reference"
      aria-label={`Show ${name} in ${panel}, ${context.join(', ')}`}
      onClick={() => onRevealUsage(target)}
    >
      {content}
    </button>
  );
}

export function StudioCastPanel({
  project,
  runtimeSprites,
  graph,
  documentSession = 0,
  selectedCastId,
  cueNotice,
  stagePlacementToReveal,
  onSelect,
  onImport,
  onSequence,
  canEditPanorama,
  onReplace,
  assetSavePending,
  onPlace,
  chartPlacementNodes,
  onChartNodeChange,
  spritePlacementPending,
  onPlaceAudio,
  audioPlacementPending,
  canDragAudio,
  scorePlacement,
  onRename,
  onEditContent,
  onSaveMedia,
  onAddTracks,
  onEditFilmLoop,
  onVector,
  onSavePalette,
  onBitmapPalette,
  onConvert,
  onDropFilmLoop,
  onPaint,
  onOpenMemberScripts,
  onNewMovieScript,
  onDelete,
  onRevealUsage,
  onOpenBehavior,
  onEditScript,
  onRemoveBehavior,
  onOpenBehaviorLibrary,
  onOpenCollections,
  onAttachBehavior,
  compact,
  busy: importing,
  error,
}: StudioCastPanelProps) {
  const heading = useId();
  const castPanel = useRef<HTMLElement>(null);
  const convertInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const mediaInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const fileRequests = useRef<Partial<Record<CastFilePicker, CastFileRequest>>>({});
  const renameButton = useRef<HTMLButtonElement>(null);
  const renameFocus = useRef<{ id: string; documentSession: number }>(undefined);
  const revealSelection = useRef<string>(undefined);
  const selectedMember = useRef<HTMLButtonElement>(null);
  const revealedStagePlacement = useRef<string>(undefined);
  const visible = useContext(StudioDockPanelVisibility);
  const dragDepth = useRef(0);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [dropError, setDropError] = useState('');
  const memberWrite = useRef(false);
  const [savingMember, setSavingMember] = useState(false);
  const [deleteError, setDeleteError] = useState<{ documentSession: number; message: string }>();
  const busy = importing || savingMember;
  const fileControlsDisabled = busy || assetSavePending;
  const [renameDraft, setRename] = useState<{
    documentSession: number;
    id: string;
    expectedName: string;
    name: string;
    error?: string;
  }>();
  const rename = renameDraft?.documentSession === documentSession ? renameDraft : undefined;
  const [query, setQuery] = useState('');
  const [castType, setCastType] = useState<CastType>('all');
  const [sort, setSort] = useState<CastSort>('project');
  const [compactRows, setCompactRows] = useState(false);
  const [previewAsset, setPreviewAsset] = useState<string>();
  const [palette, setPalette] = useState<{
    documentSession: number;
    diagramId?: string;
    member?: CastMember;
    duplicate?: boolean;
  }>();
  const activePalette =
    onSavePalette &&
    palette?.documentSession === documentSession &&
    palette.diagramId === graph?.diagram.id
      ? palette
      : undefined;
  useEffect(() => {
    if (palette && !activePalette) setPalette(undefined);
  }, [palette, activePalette]);
  function openPalette(member?: CastMember, duplicate = false) {
    if (!onSavePalette || busy) return;
    setRename(undefined);
    setPalette({ documentSession, diagramId: graph?.diagram.id, member, duplicate });
  }
  const [panorama, setPanorama] = useState<{
    documentSession: number;
    diagramId: string;
    version: number;
    project?: StudioProjectV1;
    member?: CastMember;
    file?: File;
  }>();
  const activePanorama =
    canEditPanorama &&
    panorama?.documentSession === documentSession &&
    panorama.diagramId === graph?.diagram.id
      ? panorama
      : undefined;
  useEffect(() => {
    if (panorama && !activePanorama) setPanorama(undefined);
  }, [panorama, activePanorama]);
  function openPanorama(member?: CastMember, file?: File) {
    if (!graph || !canEditPanorama || fileControlsDisabled) return;
    setRename(undefined);
    setPanorama({
      documentSession,
      diagramId: graph.diagram.id,
      version: graph.diagram.version,
      project,
      member,
      file,
    });
  }
  const [behaviorRemoval, setBehaviorRemoval] = useState<{
    documentSession: number;
    diagramId: string;
    review: StudioBehaviorRemovalReview;
  }>();
  const members = project?.cast ?? [];
  const behaviors = useMemo(
    () => (graph ? studioCastBehaviors(graph, project) : []),
    [graph, project],
  );
  const removingBehavior =
    behaviorRemoval?.documentSession === documentSession &&
    behaviorRemoval.diagramId === graph?.diagram.id
      ? behaviorRemoval
      : undefined;
  useEffect(() => {
    if (behaviorRemoval && (!removingBehavior || !onRemoveBehavior)) setBehaviorRemoval(undefined);
  }, [behaviorRemoval, removingBehavior, onRemoveBehavior]);
  const selected = members.find((member) => member.id === selectedCastId);
  const assets = new Map(project?.assets.map((asset) => [asset.id, asset]));
  const bitmap =
    onBitmapPalette && selected?.content.kind === 'asset'
      ? assets.get(selected.content.assetId)
      : undefined;
  const embeddedColors = useMemo(() => {
    if (bitmap?.mime !== 'image/png') return;
    try {
      return indexedPngColors(bitmap);
    } catch {
      // Other Cast actions, including Replace, must stay available for unreadable originals.
      return;
    }
  }, [bitmap]);
  const media = new Map(project?.mediaAssets?.map((asset) => [asset.id, asset]));
  const selectedMedia =
    selected?.content.kind === 'media' ? media.get(selected.content.assetId) : undefined;
  const isAudio = selectedMedia?.kind === 'audio';
  const isPalette = selected?.content.kind === 'palette';
  const basePalette = isPalette && project?.paletteCastId === selected.id;
  const palettePoints = isPalette
    ? project?.palettePoints?.filter(({ castId }) => castId === selected.id)
    : undefined;
  const uses = useMemo(() => studioCastSpriteUses(project), [project]);
  const selectedUses = selected ? uses.get(selected.id) : undefined;
  const chartNodes = graph?.nodes;
  const chartNodeIds = useMemo(() => new Set(chartNodes?.map(({ id }) => id)), [chartNodes]);
  const chartPlacementNode = (castId: string) => {
    const chosen = chartPlacementNodes?.[castId];
    return chosen && chartNodeIds.has(chosen) ? chosen : uses.get(castId)?.[0]?.nodeId;
  };
  const needsChartNode = selected?.content.kind === 'chartNode';
  const selectedChartNode = needsChartNode ? chartPlacementNode(selected.id) : undefined;
  const placementDisabled = busy || (needsChartNode && !selectedChartNode);
  const selectedClips = project?.audioClips?.filter(({ castId }) => castId === selected?.id);
  const loopUses = useMemo(() => {
    const owners = new Map<string, CastMember[]>();
    for (const member of members)
      if (member.content.kind === 'filmLoop')
        for (const id of studioFilmLoopCastIds(member.content.source)) {
          const users = owners.get(id) ?? [];
          users.push(member);
          owners.set(id, users);
        }
    return owners;
  }, [members]);
  const selectedLoops = selected && loopUses.get(selected.id);
  const hasSelectedUses = !!(
    basePalette ||
    palettePoints?.length ||
    selectedUses?.length ||
    selectedClips?.length ||
    selectedLoops?.length
  );
  const scriptCounts = new Map<string, number>();
  for (const { castId } of project?.castBehaviors ?? [])
    scriptCounts.set(castId, (scriptCounts.get(castId) ?? 0) + 1);
  const hasSelectedScripts = !!selected && scriptCounts.has(selected.id);
  const projectScenes = project?.scenes;
  const projectChannels = project?.channels;
  const projectSpans = project?.spans;
  const sceneNames = useMemo(
    () => new Map(projectScenes?.map(({ id, name }) => [id, name])),
    [projectScenes],
  );
  const channels = useMemo(
    () => new Map(projectChannels?.map((channel) => [channel.id, channel])),
    [projectChannels],
  );
  const spansBySprite = useMemo(() => {
    const index = new Map<string, ScoreSpan[]>();
    for (const span of projectSpans ?? []) {
      const spans = index.get(span.spriteId);
      if (spans) spans.push(span);
      else index.set(span.spriteId, [span]);
    }
    return index;
  }, [projectSpans]);
  const sequenceUsesMember = (spriteId: string) =>
    spansBySprite
      .get(spriteId)
      ?.some((span) => span.castFrames?.some((key) => key.castId === selected?.id));
  const occupiedChannels = new Map<string, number>();
  for (const { castId } of runtimeSprites ?? [])
    occupiedChannels.set(castId, (occupiedChannels.get(castId) ?? 0) + 1);
  const usageCounts = new Map([...uses].map(([id, sprites]) => [id, sprites.length]));
  if (project?.paletteCastId) usageCounts.set(project.paletteCastId, 1);
  for (const { castId } of project?.palettePoints ?? [])
    usageCounts.set(castId, (usageCounts.get(castId) ?? 0) + 1);
  for (const clip of project?.audioClips ?? [])
    usageCounts.set(clip.castId, (usageCounts.get(clip.castId) ?? 0) + 1);
  for (const [id, loops] of loopUses)
    usageCounts.set(id, (usageCounts.get(id) ?? 0) + loops.length);
  const usageId = `${heading}-usage`;
  const usageHelp = `${usageId}-help`;
  const scriptHelp = `${usageId}-scripts`;
  const search = query.trim().toLocaleLowerCase();
  const matchesName = (name: string) => name.toLocaleLowerCase().includes(search);
  const showMembers = castType !== 'behaviors';
  const showBehaviors = !!graph && (castType === 'all' || castType === 'behaviors');
  const visibleMembers = ordered(
    members.filter(
      ({ name, content }) => matchesName(name) && (castType === 'all' || content.kind === castType),
    ),
    sort,
    ({ name }) => name,
    ({ content }) => castTypes[content.kind],
    ({ id }) => usageCounts.get(id) ?? 0,
  );
  const visibleBehaviors = ordered(
    behaviors.filter(({ definition }) => matchesName(definition.name)),
    sort,
    ({ definition }) => definition.name,
    ({ type }) => type,
    ({ uses }) => uses.length,
  );
  const searchShowsBehaviors = !!search && showBehaviors && visibleBehaviors.length > 0;
  const selectionHidden = selected && !visibleMembers.some(({ id }) => id === selected.id);
  const castError =
    dropError || (deleteError?.documentSession === documentSession && deleteError.message) || error;
  useLayoutEffect(() => {
    const request = stagePlacementToReveal;
    if (
      !visible ||
      !request?.castId ||
      request.castId !== selectedCastId ||
      selectionHidden ||
      revealedStagePlacement.current === request.spanId
    )
      return;
    // The dock can move the Cast portal between its own panel and the sidebar in this commit.
    const frame = requestAnimationFrame(() => {
      const member = selectedMember.current;
      if (!member?.getClientRects().length) return;
      revealCastMember(member);
      revealedStagePlacement.current = request.spanId;
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedCastId, selectionHidden, stagePlacementToReveal, visible]);

  // A fast save can finish before React removes the disabled rename form.
  // Restore focus after that commit, provided the user did not move elsewhere.
  useLayoutEffect(() => {
    const request = renameFocus.current;
    if (!request || busy || rename) return;
    renameFocus.current = undefined;
    const button = renameButton.current;
    if (
      button &&
      visible &&
      request.id === selectedCastId &&
      request.documentSession === documentSession &&
      button.ownerDocument.activeElement === button.ownerDocument.body
    )
      button.focus();
  }, [busy, rename, visible, selectedCastId, documentSession]);

  const closeRename = () => {
    setRename(undefined);
    renameButton.current?.focus();
  };

  async function writeMember(write: () => Promise<void>, reportError: (message: string) => void) {
    if (busy || memberWrite.current) return false;
    memberWrite.current = true;
    setSavingMember(true);
    setDropError('');
    setDeleteError(undefined);
    try {
      await write();
      return true;
    } catch (issue) {
      reportError(issue instanceof Error ? issue.message : 'The Cast change could not be saved.');
      return false;
    } finally {
      memberWrite.current = false;
      setSavingMember(false);
    }
  }

  function openFilePicker(kind: CastFilePicker, input: HTMLInputElement | null, castId?: string) {
    if (!input) return;
    fileRequests.current[kind] = {
      documentSession,
      castId,
      originalKey: castId ? studioCastOriginalKey(project, castId) : undefined,
    };
    input.click();
  }

  function takeFileSelection(kind: CastFilePicker, input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    const file = files[0];
    input.value = '';
    const request = fileRequests.current[kind];
    delete fileRequests.current[kind];
    if (!file || busy) return;
    if (request && request.documentSession !== documentSession) {
      setDropError('The workspace changed. Select the asset file again.');
      return;
    }
    if (request?.castId && request.originalKey !== studioCastOriginalKey(project, request.castId)) {
      setDropError(studioCastOriginalChangedMessage);
      return;
    }
    setDropError('');
    return { file, files, castId: request?.castId };
  }

  function importImages(files: File[]) {
    if (
      onSequence &&
      (files.length > 1 || files[0].type === 'image/gif' || /\.gif$/i.test(files[0].name))
    )
      onSequence(files);
    else onImport(files[0]);
  }

  const acceptsDrop = (event: DragEvent) =>
    (event.dataTransfer.types.includes('Files') && !isWorkspaceFileDrag(event.dataTransfer)) ||
    (!!onDropFilmLoop && event.dataTransfer.types.includes(studioLoopDragType));
  const claimDrop = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const dragStarted = (event: DragEvent, id: string, audio: boolean) => {
    if (busy) {
      event.preventDefault();
      return;
    }
    event.stopPropagation();
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData(audio ? studioCastAudioDragType : studioCastDragType, id);
  };

  return (
    <aside
      ref={castPanel}
      aria-labelledby={heading}
      className="studio-cast-panel"
      data-compact={compact || undefined}
      data-compact-rows={compactRows || undefined}
      data-dropping={draggingFiles && !fileControlsDisabled}
      onDragEnter={(event) => {
        if (!acceptsDrop(event)) return;
        claimDrop(event);
        dragDepth.current++;
        setDraggingFiles(true);
      }}
      onDragOver={(event) => {
        if (!acceptsDrop(event)) return;
        claimDrop(event);
        event.dataTransfer.dropEffect = fileControlsDisabled ? 'none' : 'copy';
      }}
      onDragLeave={(event) => {
        if (dragDepth.current === 0) return;
        event.stopPropagation();
        dragDepth.current--;
        if (dragDepth.current === 0) setDraggingFiles(false);
      }}
      onDrop={(event) => {
        if (event.dataTransfer.types.includes(studioLoopDragType)) {
          claimDrop(event);
          dragDepth.current = 0;
          setDraggingFiles(false);
          if (fileControlsDisabled || !onDropFilmLoop) return;
          const [source, ...ids] = event.dataTransfer.getData(studioLoopDragType).split('/');
          if (
            !source ||
            source !== graph?.diagram.id ||
            !ids.length ||
            ids.some((id) => !projectSpans?.some((span) => span.id === id))
          ) {
            setDropError('Choose spans from this diagram.');
            return;
          }
          setDropError('');
          onDropFilmLoop(ids);
          return;
        }
        const files = event.dataTransfer.files;
        if (!event.dataTransfer.types.includes('Files') && files.length === 0) return;
        dragDepth.current = 0;
        setDraggingFiles(false);
        if (isWorkspaceFileDrag(event.dataTransfer)) return;
        claimDrop(event);
        if (fileControlsDisabled) return;
        if (
          onSequence &&
          files.length > 1 &&
          Array.from(files).every(
            (file) => file.type.startsWith('image/') || /\.(gif|png|jpe?g|webp)$/i.test(file.name),
          )
        ) {
          setDropError('');
          importImages(Array.from(files));
          return;
        }
        if (files.length !== 1) {
          setDropError('Drop one file at a time.');
          return;
        }
        setDropError('');
        const file = files[0];
        if (
          onConvert &&
          event.shiftKey &&
          (/^image\/(png|jpeg|webp)$/.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name))
        ) {
          onConvert(file);
          return;
        }
        if (canEditPanorama && /\.mov$/i.test(file.name)) {
          openPanorama(undefined, file);
          return;
        }
        if (
          /^(audio|video)\//.test(file.type) ||
          /\.(wav|mp3|ogg|oga|opus|flac|mp4|webm)$/i.test(file.name)
        )
          onImport(file, true);
        else importImages([file]);
      }}
    >
      <header className="studio-cast-header">
        <h2 id={heading} tabIndex={-1}>
          Cast
        </h2>
        <div className="studio-cast-imports" role="group" aria-label="Cast library and imports">
          {onPaint && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="New bitmap in Paint"
              title="New bitmap in Paint"
              disabled={fileControlsDisabled}
              onClick={() => onPaint()}
            >
              <Brush size={16} aria-hidden="true" />
            </button>
          )}
          {onVector && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="New vector shape"
              title="New vector shape"
              disabled={fileControlsDisabled}
              onClick={() => onVector()}
            >
              <PenTool size={16} aria-hidden="true" />
            </button>
          )}
          {onSavePalette && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="New color palette"
              title="New color palette"
              disabled={busy}
              onClick={() => openPalette()}
            >
              <Palette size={16} aria-hidden="true" />
            </button>
          )}
          {onNewMovieScript && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="New movie script"
              title="New movie script · on startMovie"
              disabled={busy || behaviors.length >= behaviorDocumentLimits.definitions}
              onClick={onNewMovieScript}
            >
              <CodeXml size={16} aria-hidden="true" />
            </button>
          )}
          {onOpenCollections && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Cast collections"
              title="Cast collections"
              disabled={busy}
              onClick={onOpenCollections}
            >
              <FolderOpen size={16} aria-hidden="true" />
            </button>
          )}
          <div className="studio-cast-bitmap-tools">
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Add image"
              title={onSequence ? 'Add an image, GIF or image sequence' : 'Add image'}
              disabled={fileControlsDisabled}
              onClick={() => openFilePicker('image', importInput.current)}
            >
              <ImagePlus size={16} aria-hidden="true" />
            </button>
            {onConvert && (
              <>
                <ToolbarMenu
                  label="Image options"
                  text={false}
                  icon={<ChevronDown size={14} aria-hidden="true" />}
                >
                  <button
                    type="button"
                    disabled={fileControlsDisabled}
                    onClick={() => openFilePicker('convert', convertInput.current)}
                  >
                    <ImagePlus size={16} aria-hidden="true" />
                    Import and convert
                  </button>
                  <button
                    type="button"
                    disabled={fileControlsDisabled || selected?.content.kind !== 'asset'}
                    onClick={() => selected && onConvert(selected)}
                  >
                    <Copy size={16} aria-hidden="true" />
                    Convert selected image
                  </button>
                  <p>
                    Shift-drop a PNG, JPEG or WebP on Cast or Stage to preview color depth and trim
                    white edges.
                  </p>
                </ToolbarMenu>
                <input
                  ref={convertInput}
                  type="file"
                  aria-label="Import and convert bitmap"
                  hidden
                  accept={rasterImages}
                  disabled={fileControlsDisabled}
                  onChange={(event) => {
                    const selection = takeFileSelection('convert', event.currentTarget);
                    if (selection) onConvert(selection.file);
                  }}
                />
              </>
            )}
          </div>
          <input
            aria-label="Import image to Cast"
            multiple={!!onSequence}
            accept={onSequence ? rasterImages + ',image/gif,.gif' : rasterImages}
            ref={importInput}
            type="file"
            disabled={fileControlsDisabled}
            hidden
            onChange={(event) => {
              const selection = takeFileSelection('image', event.currentTarget);
              if (selection) importImages(selection.files);
            }}
          />
          {canEditPanorama && graph && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Add panorama"
              title="Add panorama · 360° images or QuickTime VR"
              disabled={fileControlsDisabled}
              onClick={() => openPanorama()}
            >
              <Globe size={16} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Add media"
            title="Add media"
            disabled={fileControlsDisabled}
            onClick={() => openFilePicker('media', mediaInput.current)}
          >
            <Video size={16} aria-hidden="true" />
          </button>
          <input
            aria-label="Import audio or video to Cast"
            accept={mediaFiles}
            ref={mediaInput}
            type="file"
            disabled={fileControlsDisabled}
            hidden
            onChange={(event) => {
              const selection = takeFileSelection('media', event.currentTarget);
              if (selection) onImport(selection.file, true);
            }}
          />
        </div>
      </header>
      {(members.length > 0 || behaviors.length > 0) && (
        <div className="studio-cast-discovery" role="group" aria-label="Find Cast entries">
          <div className="studio-cast-search-row">
            <input
              type="search"
              aria-label="Search Cast by name"
              placeholder="Search Cast"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
            {showMembers && (
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Compact Cast rows"
                aria-pressed={compactRows}
                title={compactRows ? 'Show previews' : 'Show compact list'}
                onClick={() => setCompactRows(!compactRows)}
              >
                <List size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="studio-cast-filter-row">
            <select
              aria-label="Cast type"
              value={castType}
              onChange={(event) => setCastType(event.currentTarget.value as CastType)}
            >
              {Object.entries(castTypes).map(([value, name]) =>
                value === 'behaviors' && !graph ? null : (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ),
              )}
            </select>
            <select
              aria-label="Sort Cast"
              value={sort}
              onChange={(event) => setSort(event.currentTarget.value as CastSort)}
            >
              {Object.entries(castSortOrders).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {showMembers && (!compact || !members.length) && (
        <p className="studio-cast-drop">Drop an image, WAV, MP3, Ogg, FLAC, MP4 or WebM here</p>
      )}
      {showMembers && (visibleMembers.length > 0 || !searchShowsBehaviors) && (
        <ul className="studio-cast-list" aria-label="Cast members" aria-busy={busy}>
          {visibleMembers.length === 0 &&
            (search || castType !== 'all') &&
            !(showBehaviors && visibleBehaviors.length > 0) && (
              <li className="studio-cast-no-results">No matching Cast members.</li>
            )}
          {visibleMembers.map((member) => {
            const { content } = member;
            const asset = content.kind === 'asset' ? assets.get(content.assetId) : undefined;
            const poster =
              content.kind === 'animatedGif'
                ? assets.get(content.frames[0].assetId)
                : content.kind === 'panorama'
                  ? assets.get(content.nodes.find((n) => n.id === content.startNodeId)!.assetId)
                  : asset;
            const original = content.kind === 'media' ? media.get(content.assetId) : undefined;
            const audio = original?.kind === 'audio';
            const needsNode = content.kind === 'chartNode' && !chartPlacementNode(member.id);
            const draggable =
              content.kind !== 'palette' &&
              !busy &&
              !needsNode &&
              (audio ? !!canDragAudio : !spritePlacementPending);
            const { icon: ThumbnailIcon, type } = audio
              ? { icon: Music2, type: 'Audio' }
              : original?.kind === 'video'
                ? { icon: Video, type: 'Video' }
                : appearances[content.kind === 'shape' ? content.shape : content.kind];
            const count = usageCounts.get(member.id) ?? 0;
            const occupied = occupiedChannels.get(member.id) ?? 0;
            const scriptCount = scriptCounts.get(member.id) ?? 0;
            const descriptionId = `${heading}-${member.id}`;
            return (
              <li key={member.id}>
                <button
                  type="button"
                  ref={
                    member.id === selectedCastId
                      ? (button) => {
                          selectedMember.current = button;
                          if (button && revealSelection.current === member.id) {
                            revealSelection.current = undefined;
                            button.focus();
                          }
                        }
                      : undefined
                  }
                  className="studio-cast-member"
                  aria-label={member.name}
                  aria-describedby={descriptionId}
                  aria-pressed={member.id === selectedCastId}
                  disabled={busy}
                  draggable={draggable}
                  title={
                    content.kind === 'palette' && onSavePalette
                      ? 'Double-click to edit color palette'
                      : content.kind === 'vector' && onVector
                        ? 'Double-click to edit vector shape'
                        : content.kind === 'filmLoop' && onEditFilmLoop
                          ? 'Double-click to edit Film Loop'
                          : content.kind === 'panorama' && canEditPanorama
                            ? 'Double-click to edit panorama'
                            : asset && onPaint
                              ? 'Double-click to edit in Paint'
                              : undefined
                  }
                  onDoubleClick={
                    content.kind === 'palette' && onSavePalette
                      ? () => openPalette(member)
                      : content.kind === 'vector' && onVector
                        ? () => onVector(member.id)
                        : content.kind === 'filmLoop' && onEditFilmLoop
                          ? () => onEditFilmLoop(member.id)
                          : content.kind === 'panorama' && canEditPanorama
                            ? () => openPanorama(member)
                            : asset && onPaint && !fileControlsDisabled
                              ? () => onPaint(member.id)
                              : undefined
                  }
                  onClick={() => {
                    setRename(undefined);
                    setDeleteError(undefined);
                    onSelect(member.id);
                  }}
                  onDragStart={
                    draggable ? (event) => dragStarted(event, member.id, audio) : undefined
                  }
                >
                  {!compactRows && (
                    <span className="studio-cast-thumbnail">
                      {content.kind === 'palette' ? (
                        <span className="studio-cast-swatches" aria-hidden="true">
                          {content.colors.slice(0, 8).map((backgroundColor) => (
                            <span key={backgroundColor} style={{ backgroundColor }} />
                          ))}
                        </span>
                      ) : content.kind === 'vector' ? (
                        <span
                          className="cast-vector-preview"
                          style={{
                            aspectRatio:
                              content.intrinsicSize.widthPx / content.intrinsicSize.heightPx,
                          }}
                          aria-hidden="true"
                        >
                          <StudioVectorArtwork content={content} />
                        </span>
                      ) : poster ? (
                        <img
                          alt=""
                          className="studio-cast-image"
                          decoding="async"
                          draggable={false}
                          loading="lazy"
                          src={`data:${poster.mime};base64,${poster.data}`}
                        />
                      ) : (content.kind === 'text' || content.kind === 'button') &&
                        content.text.trim() ? (
                        <span
                          className={
                            content.kind === 'button'
                              ? 'studio-cast-text-preview studio-cast-button-preview'
                              : 'studio-cast-text-preview'
                          }
                          aria-hidden="true"
                          style={
                            content.kind === 'text'
                              ? {
                                  color: content.style?.color,
                                  backgroundColor: content.style?.background,
                                  fontWeight: content.style?.fontWeight,
                                  fontStyle: content.style?.fontStyle,
                                }
                              : undefined
                          }
                        >
                          {content.kind === 'text' ? (
                            <StudioStyledText text={content.text} runs={content.runs} thumbnail />
                          ) : (
                            content.text
                          )}
                        </span>
                      ) : (
                        <ThumbnailIcon size={20} strokeWidth={1.6} aria-hidden="true" />
                      )}
                    </span>
                  )}
                  <span className="studio-cast-member-text">
                    <strong title={member.name}>{member.name}</strong>
                    <small id={descriptionId}>
                      {asset?.mime ?? type}
                      {content.kind === 'palette' && ` · ${content.colors.length} colors`}
                      {content.kind === 'animatedGif' && ` · ${content.frames.length} frames`}
                      {content.kind === 'panorama' &&
                        ` · ${content.nodes.length} ${content.nodes.length === 1 ? 'view' : 'views'}`}
                      {(count > 0 || !occupied) && ` · ${count} ${count === 1 ? 'use' : 'uses'}`}
                      {occupied > 0 &&
                        ` · ${occupied} script ${occupied === 1 ? 'channel' : 'channels'}`}
                      {scriptCount > 0 &&
                        ` · ${scriptCount} ${scriptCount === 1 ? 'Behavior' : 'Behaviors'}`}
                      {needsNode && ' · Choose a Chart node to place'}
                    </small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {showMembers && selectionHidden && (
        <div className="studio-cast-hidden-selection">
          <span>
            Selected outside filters: <strong>{selected.name}</strong>
          </span>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Show selection"
            title="Show selection"
            onClick={() => {
              revealSelection.current = selected.id;
              setQuery('');
              setCastType('all');
            }}
          >
            <LocateFixed size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      {showMembers && isPalette && (
        <div className="studio-cast-usage">
          <strong id={usageId}>{basePalette ? 'Movie base palette' : 'Color palette'}</strong>
          {!!palettePoints?.length && (
            <ul aria-label="Score points using this palette">
              {palettePoints.map((point) => (
                <li key={point.id}>
                  <CastUsageReference
                    name="Palette"
                    context={[
                      sceneNames.get(point.sceneId) ?? 'Unknown scene',
                      `frame ${point.frame}`,
                    ]}
                    target={{ kind: 'palette', pointId: point.id }}
                    onRevealUsage={onRevealUsage}
                  />
                </li>
              ))}
            </ul>
          )}
          <p id={usageHelp}>
            {hasSelectedUses
              ? 'Remove this palette from the Palette channel in Score before deleting it.'
              : 'Choose this palette in the Palette channel in Score.'}
          </p>
        </div>
      )}
      {showMembers && selectedLoops && (
        <details className="studio-cast-usage" key={'loops-' + selected.id}>
          <summary>
            Used by {selectedLoops.length} Film {selectedLoops.length === 1 ? 'Loop' : 'Loops'}
          </summary>
          <ul>
            {selectedLoops.map((m) => (
              <li key={m.id}>
                {onEditFilmLoop ? (
                  <button type="button" disabled={busy} onClick={() => onEditFilmLoop(m.id)}>
                    {m.name}
                  </button>
                ) : (
                  m.name
                )}
                {m.content.kind === 'filmLoop' &&
                  m.content.source.sprites.map(({ id, name, ink }) =>
                    ink?.kind === 'mask' && ink.castId === selected.id ? (
                      <p key={id}>Mask for {name}</p>
                    ) : null,
                  )}
              </li>
            ))}
          </ul>
          <p>Replace this original in the Film Loop before deleting it.</p>
        </details>
      )}
      {showMembers && selectedUses && (
        <details className="studio-cast-usage" key={selected?.id}>
          <summary id={usageId}>
            Used by {selectedUses.length} {selectedUses.length === 1 ? 'sprite' : 'sprites'}
          </summary>
          <ul role="list" aria-label="Sprites using this Cast member">
            {selectedUses.flatMap(({ id, castId, ink, name, transform: { xPx, yPx } }) => {
              const masked = ink?.kind === 'mask' && ink.castId === selected?.id;
              const spans = spansBySprite
                .get(id)
                ?.filter(
                  (span) =>
                    castId === selected?.id ||
                    masked ||
                    span.castFrames?.some((key) => key.castId === selected?.id),
                );
              return spans?.length
                ? spans.map((span) => {
                    const channel = channels.get(span.channelId);
                    const sceneName = channel && sceneNames.get(channel.sceneId);
                    return (
                      <li key={`span:${span.id}`}>
                        <CastUsageReference
                          name={name}
                          context={[
                            ...(masked ? ['Mask'] : []),
                            sceneName ?? 'Unknown scene',
                            channel?.name ?? 'Unknown channel',
                            scoreUsageRange(span),
                          ]}
                          target={{ kind: 'span', spanId: span.id }}
                          onRevealUsage={sceneName ? onRevealUsage : undefined}
                        />
                      </li>
                    );
                  })
                : [
                    <li key={`sprite:${id}`}>
                      <CastUsageReference
                        name={name}
                        context={[...(masked ? ['Mask'] : []), 'Untimed', `X ${xPx}`, `Y ${yPx}`]}
                        target={{ kind: 'sprite', spriteId: id }}
                        onRevealUsage={onRevealUsage}
                      />
                    </li>,
                  ];
            })}
          </ul>
          {onDelete && (
            <p id={usageHelp}>
              {selectedUses.some(({ ink }) => ink?.kind === 'mask' && ink.castId === selected?.id)
                ? 'Change the mask in Inspector and remove any other sprite or Score uses before deleting this Cast member.'
                : selectedUses.some((sprite) => sequenceUsesMember(sprite.id))
                  ? 'Replace the Score frames that use this image and change any sprite’s base image before deleting this Cast member.'
                  : 'Remove these sprites in Inspector before deleting this Cast member.'}
            </p>
          )}
        </details>
      )}
      {showMembers && selectedClips && selectedClips.length > 0 && (
        <details className="studio-cast-usage" key={selected?.id}>
          <summary id={usageId}>
            Used by {selectedClips.length} Score {selectedClips.length === 1 ? 'clip' : 'clips'}
          </summary>
          <ul role="list" aria-label="Score clips using this Cast member">
            {selectedClips.map((clip) => {
              const sceneName = sceneNames.get(clip.sceneId);
              return (
                <li key={clip.id}>
                  <CastUsageReference
                    name={clip.name}
                    context={[sceneName ?? 'Unknown scene', scoreUsageRange(clip)]}
                    target={{ kind: 'audio', clipId: clip.id }}
                    onRevealUsage={sceneName ? onRevealUsage : undefined}
                  />
                </li>
              );
            })}
          </ul>
          {onDelete && (
            <p id={usageHelp}>Remove these clips in Score before deleting this Cast member.</p>
          )}
        </details>
      )}
      {showMembers && onDelete && hasSelectedScripts && (
        <small id={scriptHelp}>
          Detach the Behaviors in Code before deleting this Cast member.
        </small>
      )}
      {showMembers && selectedMedia && selected?.id === selectedCastId && cueNotice && (
        <small role="status" className="studio-cast-status">
          {cueNotice}
        </small>
      )}
      {showMembers &&
        selected &&
        (selected.content.kind === 'animatedGif' ||
          (selected.content.kind === 'media' && selectedMedia?.kind === 'video')) && (
          <CastStageLayer
            key={documentSession + '/' + selected.id}
            id={selected.id}
            content={selected.content}
            disabled={!!fileControlsDisabled}
            onSave={onSaveMedia}
          />
        )}
      {showMembers && selected?.content.kind === 'animatedGif' && (
        <details
          className="studio-cast-usage"
          key={`${documentSession}/${selected.id}`}
          onToggle={(event) => {
            setPreviewAsset(event.currentTarget.open ? selected.id : undefined);
          }}
        >
          <summary>Preview GIF</summary>
          {visible && previewAsset === selected.id && (
            <Suspense fallback={<p role="status">Loading GIF preview…</p>}>
              <StudioCastGifPreview content={selected.content} assets={assets} />
            </Suspense>
          )}
        </details>
      )}
      {showMembers && selectedMedia && selected?.content.kind === 'media' && (
        <details
          className="studio-cast-usage"
          key={selectedMedia.id}
          onToggle={(event) => {
            setPreviewAsset(event.currentTarget.open ? selectedMedia.id : undefined);
          }}
        >
          <summary>Preview media</summary>
          {previewAsset === selectedMedia.id && (
            <CastMediaPreview
              project={project}
              key={`${documentSession}/${selected.id}`}
              asset={selectedMedia}
              content={selected.content}
              disabled={fileControlsDisabled}
              onAddTracks={
                onAddTracks && ((original, tracks) => onAddTracks(selected.id, original, tracks))
              }
              onSave={
                onSaveMedia && ((original, edited) => onSaveMedia(selected.id, original, edited))
              }
            />
          )}
        </details>
      )}
      {showMembers && onRename && selected && rename?.id === selected.id && (
        <form
          key={`${documentSession}:${rename.id}`}
          className="studio-cast-rename"
          aria-label="Rename Cast member"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const name = rename.name.trim();
            if (!name) return;
            const saved = await writeMember(
              () => onRename(rename.id, rename.expectedName, name),
              (message) =>
                setRename((draft) => (draft === rename ? { ...draft, error: message } : draft)),
            );
            if (!saved || !form.isConnected) return;
            const { ownerDocument } = form;
            const restoreFocus =
              form.contains(ownerDocument.activeElement) ||
              ownerDocument.activeElement === ownerDocument.body;
            if (restoreFocus) renameFocus.current = { id: rename.id, documentSession };
            setRename((draft) => (draft === rename ? undefined : draft));
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            if (!busy) closeRename();
          }}
        >
          <label>
            Cast member name
            <input
              value={rename.name}
              onChange={(event) =>
                setRename({ ...rename, name: event.currentTarget.value, error: undefined })
              }
              required
              autoFocus
              disabled={busy}
            />
          </label>
          <div>
            <button
              type="submit"
              className="studio-action-icon"
              aria-label="Save name"
              title="Save name"
              disabled={busy || !rename.name.trim()}
            >
              <Check size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Cancel"
              title="Cancel"
              disabled={busy}
              onClick={closeRename}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          {rename.error && !savingMember && (
            <p className="studio-cast-error" role="alert">
              {rename.error}
            </p>
          )}
        </form>
      )}
      {castError && (
        <p className="studio-cast-error" role="alert">
          {castError}
        </p>
      )}
      {busy && (
        <p className="studio-cast-status" role="status">
          Updating Cast…
        </p>
      )}
      {showBehaviors && (castType === 'behaviors' || !search || visibleBehaviors.length > 0) && (
        <CastBehaviors
          behaviors={visibleBehaviors}
          reveal={castType === 'behaviors' || !!search}
          searching={!!search}
          onOpenBehavior={onOpenBehavior}
          onEditScript={onEditScript}
          requestRemoveBehavior={
            graph && onRemoveBehavior && !busy
              ? (id) => {
                  const review = reviewStudioBehaviorRemoval(graph, id);
                  if (review)
                    setBehaviorRemoval({ documentSession, diagramId: graph.diagram.id, review });
                }
              : undefined
          }
          canCreateScript={!busy && behaviors.length < behaviorDocumentLimits.definitions}
          onOpenBehaviorLibrary={onOpenBehaviorLibrary}
          diagramId={graph?.diagram.id}
          onAttachBehavior={onAttachBehavior}
        />
      )}
      {showMembers && members.length > 0 && (
        <footer className="studio-cast-actions">
          {onSavePalette && isPalette && (
            <>
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Edit color palette"
                title="Edit color palette"
                disabled={busy}
                onClick={() => openPalette(selected)}
              >
                <Palette size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Duplicate palette"
                title="Duplicate palette"
                disabled={busy}
                onClick={() => openPalette(selected, true)}
              >
                <Copy size={16} aria-hidden="true" />
              </button>
            </>
          )}
          {onOpenMemberScripts && selected && !isPalette && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label={`Open Cast scripts · ${selected.name}`}
              title="Open Cast scripts in Code"
              disabled={busy}
              onClick={() => {
                setRename(undefined);
                onOpenMemberScripts(selected.id);
              }}
            >
              <CodeXml size={16} aria-hidden="true" />
            </button>
          )}
          {onVector && selected?.content.kind === 'vector' && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Edit vector shape"
              title="Edit vector shape"
              disabled={busy}
              onClick={() => onVector(selected.id)}
            >
              <PenTool size={16} aria-hidden="true" />
            </button>
          )}
          {onEditFilmLoop && selected?.content.kind === 'filmLoop' && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Edit Film Loop"
              title="Edit Film Loop"
              disabled={busy}
              onClick={() => onEditFilmLoop(selected.id)}
            >
              <Film size={16} aria-hidden="true" />
            </button>
          )}
          {canEditPanorama && selected?.content.kind === 'panorama' && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Edit panorama"
              title="Edit panorama"
              disabled={fileControlsDisabled}
              onClick={() => openPanorama(selected)}
            >
              <Globe size={16} aria-hidden="true" />
            </button>
          )}
          {onSequence && selected?.content.kind === 'asset' && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Cast to Time"
              title="Cast to Time · animate images on one Score channel"
              disabled={fileControlsDisabled}
              onClick={() => onSequence(selected.id)}
            >
              <Film size={16} aria-hidden="true" />
            </button>
          )}
          {onBitmapPalette && selected && embeddedColors && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Bitmap palette"
              title="Bitmap palette"
              disabled={fileControlsDisabled}
              onClick={() => onBitmapPalette(selected, embeddedColors)}
            >
              <Palette size={16} aria-hidden="true" />
            </button>
          )}
          {onPaint && selected?.content.kind === 'asset' && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Edit image in Paint"
              title="Edit image in Paint"
              disabled={fileControlsDisabled}
              onClick={() => {
                setRename(undefined);
                onPaint(selected.id);
              }}
            >
              <Brush size={16} aria-hidden="true" />
            </button>
          )}
          {onEditContent && selected?.content.kind === 'asset' && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Edit registration point"
              title="Edit registration point"
              disabled={busy}
              onClick={() => {
                setRename(undefined);
                onEditContent(selected.id);
              }}
            >
              <Crosshair size={16} aria-hidden="true" />
            </button>
          )}
          {onEditContent && selected && isEditableStudioCastContent(selected.content) && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Edit content"
              title="Edit content"
              disabled={busy}
              onClick={() => {
                setRename(undefined);
                onEditContent(selected.id);
              }}
            >
              <Pencil size={16} aria-hidden="true" />
            </button>
          )}
          {onRename && (
            <button
              ref={renameButton}
              type="button"
              className="studio-action-icon"
              aria-label="Rename"
              title="Rename"
              disabled={busy || !selected}
              onClick={() => {
                if (!selected) return;
                setDeleteError(undefined);
                setRename({
                  documentSession,
                  id: selected.id,
                  expectedName: selected.name,
                  name: selected.name,
                });
              }}
            >
              <TextCursorInput size={16} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Replace"
            title="Replace"
            disabled={
              fileControlsDisabled || (selected?.content.kind !== 'asset' && !selectedMedia)
            }
            onClick={() => openFilePicker('replace', replaceInput.current, selected?.id)}
          >
            <Replace size={16} aria-hidden="true" />
          </button>
          <input
            aria-label={selectedMedia ? 'Replacement Cast media' : 'Replacement Cast image'}
            accept={selectedMedia ? (isAudio ? audioFiles : videoFiles) : rasterImages}
            ref={replaceInput}
            type="file"
            disabled={fileControlsDisabled}
            hidden
            onChange={(event) => {
              const selection = takeFileSelection('replace', event.currentTarget);
              if (!selection) return;
              const member = members.find(({ id }) => id === selection.castId);
              if (!member) return;
              if (member.content.kind === 'media') onReplace(member.id, selection.file, true);
              else onReplace(member.id, selection.file);
            }}
          />
          {onDelete && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Delete"
              title="Delete"
              disabled={busy || !selected || hasSelectedUses || hasSelectedScripts}
              aria-describedby={
                [hasSelectedUses && `${usageId} ${usageHelp}`, hasSelectedScripts && scriptHelp]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              onClick={async () => {
                if (!selected || hasSelectedUses || hasSelectedScripts) return;
                const deleted = await writeMember(
                  () => onDelete(selected),
                  (message) => setDeleteError({ documentSession, message }),
                );
                if (deleted)
                  setRename((draft) =>
                    draft?.documentSession === documentSession && draft.id === selected.id
                      ? undefined
                      : draft,
                  );
              }}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          )}
          {isAudio && selected && onPlaceAudio && (
            <button
              type="button"
              disabled={busy || audioPlacementPending}
              onClick={() => onPlaceAudio(selected.id)}
            >
              <Plus size={15} aria-hidden="true" />
              Place audio at Score frame
            </button>
          )}
          {needsChartNode && (
            <label className="studio-cast-chart-placement">
              Chart node
              <select
                disabled={busy || !chartNodes?.length}
                value={selectedChartNode ?? ''}
                onChange={(event) => onChartNodeChange(selected.id, event.currentTarget.value)}
              >
                <option value="" disabled>
                  {chartNodes?.length ? 'Choose a Chart node' : 'Add a node in Charts first'}
                </option>
                {chartNodes && <StudioChartNodeOptions nodes={chartNodes} />}
              </select>
            </label>
          )}
          {selected && scorePlacement && !isAudio && !isPalette && (
            <CastScorePlacementControl
              sceneId={scorePlacement.sceneId}
              sceneName={scorePlacement.sceneName}
              frame={scorePlacement.frame}
              channels={scorePlacement.channels}
              busy={placementDisabled}
              pending={spritePlacementPending}
              onPlace={(channelId) => {
                setDropError('');
                scorePlacement.onPlace(selected.id, channelId);
              }}
            />
          )}
          {!isAudio && !isPalette && (
            <button
              type="button"
              className={scorePlacement && selected ? undefined : 'primary'}
              disabled={placementDisabled || !selected}
              aria-disabled={spritePlacementPending || undefined}
              onClick={() => {
                if (!selected || spritePlacementPending) return;
                setDropError('');
                onPlace(selected.id);
              }}
            >
              <Plus size={15} aria-hidden="true" />
              Place untimed on Stage
            </button>
          )}
        </footer>
      )}
      {activePalette &&
        onSavePalette &&
        createPortal(
          <Suspense fallback={<p role="status">Loading palette…</p>}>
            <StudioPaletteEditor
              project={project}
              member={activePalette.member}
              duplicate={activePalette.duplicate}
              close={() => setPalette(undefined)}
              onSave={onSavePalette}
              onSaved={(id) => {
                setPalette(undefined);
                revealSelection.current = id;
                setQuery('');
                if (castType !== 'palette') setCastType('all');
                onSelect(id);
              }}
            />
          </Suspense>,
          document.fullscreenElement ?? document.body,
        )}
      {activePanorama && (
        <Suspense fallback={<p role="status">Loading panorama…</p>}>
          <StudioPanoramaEditor
            {...activePanorama}
            close={() => setPanorama(undefined)}
            onSaved={(id) => {
              setPanorama(undefined);
              onSelect(id);
            }}
          />
        </Suspense>
      )}
      {graph &&
        removingBehavior &&
        onRemoveBehavior &&
        createPortal(
          <CastBehaviorRemoval
            key={removingBehavior.review.definition.id}
            graph={graph}
            project={project}
            review={removingBehavior.review}
            close={() => setBehaviorRemoval(undefined)}
            remove={() => onRemoveBehavior(removingBehavior.review)}
            onDeleted={() => {
              setBehaviorRemoval((current) => (current === removingBehavior ? undefined : current));
              requestAnimationFrame(() => {
                if (document.activeElement !== document.body) return;
                const focus =
                  castPanel.current?.querySelector<HTMLElement>(
                    '.studio-cast-behaviors > summary',
                  ) ?? castPanel.current?.querySelector('h2');
                focus?.focus({ preventScroll: true });
              });
            }}
          />,
          document.body,
        )}
    </aside>
  );
}

function CastBehaviorRemoval({
  graph,
  project,
  review,
  close,
  remove,
  onDeleted,
}: {
  graph: Graph;
  project?: StudioProjectV1;
  review: StudioBehaviorRemovalReview;
  close: () => void;
  remove: () => Promise<void>;
  onDeleted: () => void;
}) {
  const { definition } = review;
  const pendingWrite = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const blocker = useMemo(
    () => studioBehaviorDefinitionRemovalBlocker(graph, project, definition.id),
    [graph, project, definition.id],
  );
  return (
    <Modal title="Delete Behavior definition" close={close} dismissible={!pending}>
      <p>
        Delete <strong>{definition.name}</strong> and its attachments from this project?
      </p>
      <StudioBehaviorRemovalImpact review={review} />
      {(blocker || error) && (
        <p className="studio-cast-error" role="alert">
          {blocker || error}
        </p>
      )}
      <div className="modal-actions">
        <button type="button" data-modal-initial-focus disabled={pending} onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="danger"
          disabled={!!blocker}
          aria-disabled={pending || undefined}
          onClick={async (event) => {
            if (blocker || pendingWrite.current) return;
            const button = event.currentTarget;
            pendingWrite.current = true;
            setPending(true);
            setError('');
            try {
              await remove();
              if (button.isConnected) onDeleted();
            } catch (issue) {
              setError(
                issue instanceof Error ? issue.message : 'The Behavior could not be deleted.',
              );
            } finally {
              pendingWrite.current = false;
              setPending(false);
            }
          }}
        >
          Delete definition
        </button>
      </div>
      {pending && <p role="status">Deleting Behavior…</p>}
    </Modal>
  );
}

function CastScorePlacementControl({
  sceneId,
  sceneName,
  frame,
  channels,
  busy,
  pending,
  onPlace,
}: Pick<CastScorePlacement, 'sceneId' | 'sceneName' | 'frame' | 'channels'> & {
  busy: boolean;
  pending?: boolean;
  onPlace: (channelId?: string) => void;
}) {
  const positionId = useId();
  const [selection, setSelection] = useState<{ sceneId?: string; channelId: string }>();
  const channel = channels.find(
    ({ id }) => selection?.sceneId === sceneId && selection?.channelId === id,
  );
  return (
    <div className="studio-cast-score-placement" role="group" aria-label="Score placement">
      <span id={positionId}>
        {sceneName} · Frame {frame}
        {channels.length === 0 && ' · New channel'}
      </span>
      {channels.length > 0 && (
        <label>
          Score channel
          <select
            value={channel?.id ?? ''}
            disabled={busy}
            onChange={(event) => setSelection({ sceneId, channelId: event.currentTarget.value })}
          >
            <option value="">Automatic</option>
            {channels.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        type="button"
        className="primary"
        aria-describedby={positionId}
        disabled={busy}
        aria-disabled={pending || undefined}
        onClick={() => {
          if (!pending) onPlace(channel?.id);
        }}
      >
        <Plus size={15} aria-hidden="true" />
        Place at Score frame
      </button>
    </div>
  );
}

export function CastMediaPreview(props: ComponentProps<typeof StudioCastMediaPreview>) {
  return (
    <Suspense fallback={<small role="status">Loading media preview…</small>}>
      <StudioCastMediaPreview {...props} />
    </Suspense>
  );
}

function CastBehaviors({
  behaviors,
  reveal,
  searching,
  onOpenBehavior,
  onEditScript,
  requestRemoveBehavior,
  canCreateScript,
  onOpenBehaviorLibrary,
  onAttachBehavior,
  diagramId,
}: Pick<
  StudioCastPanelProps,
  'onOpenBehavior' | 'onOpenBehaviorLibrary' | 'onAttachBehavior' | 'onEditScript'
> & {
  canCreateScript: boolean;
  behaviors: readonly CastBehavior[];
  reveal: boolean;
  searching: boolean;
  diagramId?: string;
  requestRemoveBehavior?: (id: string) => void;
}) {
  return (
    <details
      className="studio-cast-behaviors"
      data-reveal={reveal || undefined}
      open={reveal || undefined}
    >
      <summary>Behaviors ({behaviors.length})</summary>
      <div className="studio-cast-behaviors-content">
        {(onEditScript || onOpenBehaviorLibrary) && (
          <div className="studio-cast-behavior-actions" role="group" aria-label="Cast script tools">
            {onEditScript && (
              <button
                type="button"
                className="studio-action-icon"
                aria-label="New Cast script"
                title="New Cast script"
                disabled={!canCreateScript}
                onClick={() => onEditScript()}
              >
                <FilePlus2 size={16} aria-hidden="true" />
              </button>
            )}
            {onOpenBehaviorLibrary && (
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Open Behavior library"
                title="Open Behavior library"
                onClick={onOpenBehaviorLibrary}
              >
                <Library size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {behaviors.length ? (
          <ul aria-label="Behavior definitions" className="studio-cast-behaviors-list">
            {behaviors.map(({ definition, type, uses, target, attachScopes, acceptsAudio }) => (
              <li key={definition.id}>
                {onEditScript && definition.version === BEHAVIOR_STUDIO_VERSION ? (
                  <button
                    type="button"
                    className="studio-cast-script-name"
                    aria-label={`Edit source · ${definition.name}`}
                    onClick={() => onEditScript(definition.id)}
                  >
                    {definition.name}
                  </button>
                ) : (
                  <strong>{definition.name}</strong>
                )}
                <small>
                  v{definition.version} · {type}
                </small>
                {uses.length ? (
                  <details className="studio-cast-behavior-uses">
                    <summary>
                      {uses.length} {uses.length === 1 ? 'use' : 'uses'}
                    </summary>
                    <ul aria-label={`Uses of ${definition.name}`}>
                      {uses.map(({ id, label, enabled, target: usageTarget, scriptId }) => (
                        <li key={id}>
                          {label}
                          {!enabled && ' · Disabled'}
                          {onEditScript && scriptId && (
                            <button
                              type="button"
                              className="studio-action-icon"
                              aria-label={`Open ${label} · ${definition.name}`}
                              title={`Open ${label}`}
                              onClick={() => onEditScript(scriptId)}
                            >
                              <ArrowRight size={16} aria-hidden="true" />
                            </button>
                          )}
                          {onOpenBehavior && usageTarget && usageTarget.kind !== 'library' && (
                            <button
                              type="button"
                              className="studio-action-icon"
                              aria-label={`Open ${label} · ${definition.name}`}
                              title={`Open ${label}`}
                              onClick={() => onOpenBehavior(definition.id, usageTarget)}
                            >
                              <ArrowRight size={16} aria-hidden="true" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <small>Unused</small>
                )}
                <div className="studio-cast-behavior-actions">
                  {onOpenBehavior &&
                    target &&
                    (uses.length > 0 ||
                      !onEditScript ||
                      definition.version !== BEHAVIOR_STUDIO_VERSION) && (
                      <button
                        type="button"
                        className="studio-action-icon"
                        aria-label={`${behaviorActions[target.kind]} · ${definition.name}`}
                        title={behaviorActions[target.kind]}
                        onClick={() => onOpenBehavior(definition.id, target)}
                      >
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                    )}
                  {diagramId && onAttachBehavior && attachScopes.length > 0 && (
                    <button
                      type="button"
                      draggable={attachScopes.some(
                        (scope) => scope === 'sprite' || scope === 'frame',
                      )}
                      data-behavior-definition-id={definition.id}
                      className="studio-action-icon studio-cast-behavior-attach"
                      aria-label={`Attach Behavior · ${definition.name}`}
                      title="Attach Behavior"
                      onClick={() => onAttachBehavior(definition.id, attachScopes, acceptsAudio)}
                      onDragStart={(event) => {
                        event.stopPropagation();
                        writeStudioBehaviorDrag(event.dataTransfer, diagramId, definition.id);
                      }}
                    >
                      <Link2 size={16} aria-hidden="true" />
                    </button>
                  )}
                  {requestRemoveBehavior && definition.version === BEHAVIOR_STUDIO_VERSION && (
                    <button
                      type="button"
                      className="studio-action-icon danger"
                      aria-label={`Delete Behavior definition · ${definition.name}`}
                      title="Delete Behavior definition"
                      onClick={() => requestRemoveBehavior(definition.id)}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p>{searching ? 'No matching Behaviors.' : 'No Behaviors in this diagram.'}</p>
        )}
      </div>
    </details>
  );
}

const attachmentKinds = [
  { kind: 'sprite', scope: 'sprite', label: 'Stage sprite' },
  { kind: 'span', scope: 'sprite', label: 'Score span' },
  { kind: 'cast', scope: 'cast', label: 'Cast member' },
  { kind: 'frame', scope: 'frame', label: 'Score frame' },
  { kind: 'scene', scope: 'scene', label: 'Scene' },
  { kind: 'movie', scope: 'movie', label: 'Movie' },
] as const;
type AttachmentKind = (typeof attachmentKinds)[number]['kind'];

export function StudioCastBehaviorAttachment({
  project,
  name,
  scopes,
  acceptsAudio,
  selectedCastId,
  selectedSpriteId,
  selectedSpanId,
  position,
  onAttach,
  onAttached,
  close,
}: {
  project: StudioProjectV1;
  name: string;
  scopes: readonly BehaviorStudioScope[];
  acceptsAudio?: boolean;
  selectedCastId?: string;
  selectedSpriteId?: string;
  selectedSpanId?: string;
  position?: { sceneId: string; frame: number };
  onAttach: (target: StudioBehaviorTarget, bindingId: string) => Promise<void>;
  onAttached: (bindingId: string) => void;
  close: () => void;
}) {
  const targets = {
    cast: studioCastScriptTargets(project).filter(({ audio }) => !audio || acceptsAudio),
    sprite: project.sprites,
    span: project.spans,
    frame: project.scenes,
    scene: project.scenes,
    movie: [project],
  };
  const kinds = attachmentKinds.filter(({ scope }) => scopes.includes(scope));
  const [kind, setKind] = useState<AttachmentKind | ''>(() => {
    const preferred = selectedSpanId ? 'span' : selectedSpriteId ? 'sprite' : undefined;
    return (
      kinds.find(({ kind }) => kind === preferred && targets[kind].length)?.kind ??
      kinds.find(({ kind }) => targets[kind].length)?.kind ??
      ''
    );
  });
  const [spriteId, setSpriteId] = useState(selectedSpriteId ?? '');
  const [castId, setCastId] = useState(
    () =>
      targets.cast.find(({ id }) => id === selectedCastId)?.id ??
      (targets.cast.length === 1 ? targets.cast[0].id : ''),
  );
  const [spanId, setSpanId] = useState(selectedSpanId ?? '');
  const [sceneId, setSceneId] = useState(position?.sceneId ?? project.scenes[0]?.id ?? '');
  const [frame, setFrame] = useState(String(position?.frame ?? 0));
  const attempt = useRef<string>(undefined);
  const { alert, clearError, error, save, saving } = useStudioDraftSave(
    'The Behavior could not be attached.',
  );
  const sprites = new Map(project.sprites.map((sprite) => [sprite.id, sprite]));
  const channels = new Map(project.channels.map((channel) => [channel.id, channel]));
  const scenes = new Map(project.scenes.map((scene) => [scene.id, scene]));
  const scene = scenes.get(sceneId);
  const frameNumber = Number(frame);
  function selectedTarget(): StudioBehaviorTarget | undefined {
    if (kind === 'cast' && targets.cast.some(({ id }) => id === castId)) return { castId };
    if (kind === 'movie') return { movie: true };
    if (kind === 'scene' && scene) return { sceneId };
    if (kind === 'sprite' && sprites.has(spriteId)) return { spriteId };
    if (kind === 'span' && project.spans.some(({ id }) => id === spanId)) return { spanId };
    if (
      kind === 'frame' &&
      scene &&
      frame.trim() &&
      Number.isSafeInteger(frameNumber) &&
      frameNumber >= 0 &&
      frameNumber < scene.frameCount
    )
      return { sceneId, frame: frameNumber };
  }
  const target = selectedTarget();

  return (
    <Modal title="Attach Behavior" close={close} dismissible={!saving}>
      <p>
        <strong>{name}</strong>
      </p>
      <form
        aria-busy={saving || undefined}
        onChange={() => {
          attempt.current = undefined;
          clearError();
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (!target) return;
          const bindingId = (attempt.current ??= crypto.randomUUID());
          void save(
            () => onAttach(target, bindingId),
            () => {
              close();
              onAttached(bindingId);
            },
          );
        }}
      >
        <label>
          Attach target
          <select
            value={kind}
            disabled={saving}
            onChange={(event) => setKind(event.currentTarget.value as AttachmentKind)}
          >
            <option value="" disabled>
              Choose a target type
            </option>
            {kinds.map(({ kind, label }) => (
              <option key={kind} value={kind} disabled={!targets[kind].length}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {!kinds.some(({ kind }) => targets[kind].length > 0) && (
          <p>There are no compatible saved targets in this project.</p>
        )}
        {kind === 'cast' && (
          <label>
            Cast member for attachment
            <select
              value={castId}
              disabled={saving}
              onChange={(event) => setCastId(event.currentTarget.value)}
            >
              <option value="">Choose a Cast member</option>
              {targets.cast.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'sprite' && (
          <label>
            Stage sprite
            <select
              value={spriteId}
              disabled={saving}
              onChange={(event) => setSpriteId(event.currentTarget.value)}
            >
              <option value="">Choose a Stage sprite</option>
              {project.sprites.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'span' && (
          <label>
            Score span
            <select
              value={spanId}
              disabled={saving}
              onChange={(event) => setSpanId(event.currentTarget.value)}
            >
              <option value="">Choose a Score span</option>
              {project.spans.map(({ id, spriteId, channelId, firstFrame, endFrame }) => {
                const channel = channels.get(channelId);
                const scene = scenes.get(channel?.sceneId ?? '');
                return (
                  <option key={id} value={id}>
                    {sprites.get(spriteId)?.name} · {scene?.name} · {channel?.name} · frames{' '}
                    {firstFrame} through {endFrame - 1}
                  </option>
                );
              })}
            </select>
          </label>
        )}
        {(kind === 'frame' || kind === 'scene') && (
          <label>
            Scene for attachment
            <select
              value={sceneId}
              disabled={saving}
              onChange={(event) => {
                setSceneId(event.currentTarget.value);
                setFrame('0');
              }}
            >
              {project.scenes.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'frame' && (
          <label>
            Frame for attachment
            <input
              type="number"
              min={0}
              max={scene ? scene.frameCount - 1 : undefined}
              step={1}
              value={frame}
              disabled={saving}
              onChange={(event) => setFrame(event.currentTarget.value)}
              required
            />
          </label>
        )}
        {error && (
          <p ref={alert} className="notice" role="alert" tabIndex={-1}>
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={saving || !target}>
            {saving ? 'Attaching…' : 'Attach Behavior'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
