import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  Film,
  Layers,
  Captions,
  Volume2,
  VolumeX,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Plus,
  Magnet,
  Scissors,
  Copy,
  Trash2,
  Undo2,
  Redo2,
  MousePointer2,
  ZoomIn,
  ZoomOut,
  Maximize,
} from 'lucide-react';
import {
  formatTimelineSnapTime,
  snapTimelineRange,
  type TimelineSnapGuide,
} from '../../lib/timelineSnap';
import { collectCutcraftSnapPoints } from '../../lib/timelineAdapters';
import { createHorizontalEdgeAutoScroller } from '../../lib/timelineEdgeAutoScroll';
import type { AssetDTO, Clip, Track, TrackType } from '@cutcraft/shared';
import { useTimelineStore } from '../../stores/timelineStore';
import { StudioSlider } from '../ui/StudioPrimitives';

const TRACK_COLORS: Record<TrackType, { fill: string; border: string; bar: string }> = {
  video: {
    fill: 'bg-violet-950/70',
    border: 'border-violet-400/70',
    bar: 'bg-violet-400',
  },
  overlay: {
    fill: 'bg-fuchsia-950/70',
    border: 'border-fuchsia-400/70',
    bar: 'bg-fuchsia-400',
  },
  audio: {
    fill: 'bg-emerald-950/70',
    border: 'border-emerald-400/70',
    bar: 'bg-emerald-400',
  },
  caption: {
    fill: 'bg-amber-950/70',
    border: 'border-amber-400/70',
    bar: 'bg-amber-400',
  },
  image: {
    fill: 'bg-sky-950/70',
    border: 'border-sky-400/70',
    bar: 'bg-sky-400',
  },
};

function trackIcon(type: TrackType) {
  if (type === 'audio') return Volume2;
  if (type === 'caption') return Captions;
  if (type === 'overlay' || type === 'image') return Layers;
  return Film;
}

function formatTickLabel(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * Slices waveform peak array strictly to the clip's [sourceStart, sourceEnd] window.
 */
function sliceWaveformPeaks(
  peaks: number[],
  clip: Clip,
  assetDuration: number | null,
): number[] {
  if (peaks.length === 0) return [];
  const total = assetDuration && assetDuration > 0 ? assetDuration : Math.max(clip.sourceEnd, 1);
  const startRatio = Math.max(0, Math.min(1, clip.sourceStart / total));
  const endRatio = Math.max(startRatio + 0.01, Math.min(1, clip.sourceEnd / total));
  const startIdx = Math.floor(startRatio * peaks.length);
  const endIdx = Math.max(startIdx + 1, Math.ceil(endRatio * peaks.length));
  return peaks.slice(startIdx, endIdx);
}

/**
 * Renders distinct video thumbnail frames sampled at different source timestamps
 * from the real 3x3 FFmpeg contact sheet when available, or a single clean
 * left-aligned preview tile when only one thumbnail exists (no cluttered repeat-x).
 */
function ClipThumbnailStrip({
  asset,
  clip,
  widthPx,
  heightPx,
}: {
  asset: AssetDTO;
  clip: Clip;
  widthPx: number;
  heightPx: number;
}) {
  if (asset.contactSheetUrl) {
    const tileW = Math.max(48, Math.round(heightPx * (16 / 9)));
    const tileCount = Math.max(1, Math.min(12, Math.ceil(widthPx / tileW)));
    const totalDur =
      asset.metadata.duration && asset.metadata.duration > 0
        ? asset.metadata.duration
        : Math.max(clip.sourceEnd, 1);

    const tiles = Array.from({ length: tileCount }, (_, i) => {
      const frac = tileCount === 1 ? 0.5 : i / (tileCount - 1);
      const srcTime = clip.sourceStart + frac * (clip.sourceEnd - clip.sourceStart);
      const norm = Math.max(0, Math.min(0.999, srcTime / totalDur));
      const frameIndex = Math.min(8, Math.floor(norm * 9)); // 3x3 contact sheet = 9 distinct cells
      const col = frameIndex % 3;
      const row = Math.floor(frameIndex / 3);
      return {
        key: i,
        posX: col * 50,
        posY: row * 50,
      };
    });

    return (
      <div className="absolute inset-0 flex overflow-hidden pointer-events-none">
        {tiles.map((t) => (
          <div
            key={t.key}
            className="flex-1 h-full bg-no-repeat border-r border-black/25 last:border-r-0 opacity-75"
            style={{
              backgroundImage: `url(${asset.contactSheetUrl})`,
              backgroundSize: '300% 300%',
              backgroundPosition: `${t.posX}% ${t.posY}%`,
            }}
          />
        ))}
      </div>
    );
  }

  if (asset.thumbnailUrl) {
    return (
      <div className="absolute inset-0 flex overflow-hidden pointer-events-none">
        <img
          src={asset.thumbnailUrl}
          alt=""
          className="h-full w-auto max-w-[45%] object-cover opacity-70"
        />
      </div>
    );
  }

  return null;
}

/**
 * Renders real PCM waveform peaks SVG inside audio tracks (full height)
 * and video clips with audio (bottom strip).
 */
function ClipWaveform({
  peaks,
  clip,
  assetDuration,
  mode,
  muted,
}: {
  peaks: number[];
  clip: Clip;
  assetDuration: number | null;
  mode: 'full' | 'bottom-strip';
  muted: boolean;
}) {
  const sliced = sliceWaveformPeaks(peaks, clip, assetDuration);
  if (sliced.length === 0) return null;

  const isStrip = mode === 'bottom-strip';
  const vbHeight = isStrip ? 20 : 40;
  const maxAmp = isStrip ? 16 : 34;
  const color = isStrip ? '#a7f3d0' : '#6ee7b7';

  return (
    <svg
      className={`absolute left-0 right-0 bottom-0 w-full pointer-events-none ${
        isStrip ? 'h-[38%] bg-black/30 border-t border-white/10' : 'h-full'
      } ${muted ? 'opacity-25' : isStrip ? 'opacity-80' : 'opacity-75'}`}
      viewBox={`0 0 ${sliced.length} ${vbHeight}`}
      preserveAspectRatio="none"
    >
      {sliced.map((p, idx) => {
        const h = Math.max(1.5, p * maxAmp);
        return (
          <rect
            key={idx}
            x={idx}
            y={(vbHeight - h) / 2}
            width={0.78}
            height={h}
            rx={0.2}
            fill={color}
          />
        );
      })}
    </svg>
  );
}

interface DragState {
  mode: 'move' | 'trim-left' | 'trim-right';
  clip: Clip;
  startX: number;
  origStart: number;
  origEnd: number;
  origSrcStart: number;
  origSrcEnd: number;
}

export function TimelinePanel() {
  const {
    sequence,
    assets,
    playhead,
    zoom,
    snapEnabled,
    selectedClipIds,
    undoStack,
    redoStack,
    setPlayhead,
    setZoom,
    setSnapEnabled,
    selectClip,
    moveClip,
    trimClip,
    splitAtPlayhead,
    duplicateSelectedClip,
    deleteSelectedClips,
    undo,
    redo,
    addClipFromAsset,
    addTrack,
    toggleTrackFlag,
  } = useTimelineStore();

  const scrollRef = useRef<HTMLDivElement>(null);
  const headerScrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [snapGuide, setSnapGuide] = useState<TimelineSnapGuide | null>(null);
  const [clipMenu, setClipMenu] = useState<{ x: number; y: number; clip: Clip } | null>(null);
  const [toolMode, setToolMode] = useState<'select' | 'razor'>('select');
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [waveforms, setWaveforms] = useState<Record<string, number[]>>({});
  const [trackHeights, setTrackHeights] = useState<Record<string, number>>({});

  const toggleMuteClip = useTimelineStore((s) => s.toggleMuteClip);

  useEffect(() => {
    if (!clipMenu) return;
    const close = () => setClipMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [clipMenu]);

  // Load real waveform peak JSON when assets provide waveformUrl
  useEffect(() => {
    for (const asset of assets) {
      if (!asset.waveformUrl || waveforms[asset.id]) continue;
      fetch(asset.waveformUrl)
        .then((r) => r.json())
        .then((data: { peaks?: number[] }) => {
          if (Array.isArray(data.peaks)) {
            setWaveforms((prev) => ({ ...prev, [asset.id]: data.peaks! }));
          }
        })
        .catch(() => undefined);
    }
  }, [assets, waveforms]);

  if (!sequence) return null;

  const getTrackHeight = (track: Track): number => {
    const stored = trackHeights[track.id];
    if (typeof stored === 'number') return stored;
    return track.type === 'video' ? 60 : track.type === 'audio' ? 52 : 44;
  };

  const startTrackResize = (e: ReactMouseEvent, track: Track) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const initialHeight = getTrackHeight(track);

    const onMove = (ev: MouseEvent) => {
      const next = Math.max(38, Math.min(128, Math.round(initialHeight + (ev.clientY - startY))));
      setTrackHeights((prev) => ({ ...prev, [track.id]: next }));
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
    };

    document.body.style.cursor = 'row-resize';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const totalSeconds = Math.max(60, Math.ceil(sequence.duration + 20));
  const timelineWidth = totalSeconds * zoom;
  const majorStep = zoom >= 90 ? 1 : zoom >= 45 ? 2 : zoom >= 20 ? 5 : 10;
  const minorSubdivisions = zoom >= 45 ? 4 : 2;
  const minorStep = majorStep / minorSubdivisions;

  const majorTicks: number[] = [];
  for (let t = 0; t <= totalSeconds; t += majorStep) {
    majorTicks.push(t);
  }

  const minorTicks: number[] = [];
  for (let t = 0; t <= totalSeconds; t += minorStep) {
    if (Math.abs(t % majorStep) > 0.001 && Math.abs((t % majorStep) - majorStep) > 0.001) {
      minorTicks.push(t);
    }
  }

  const findSnapTarget = (raw: number, excludeClipId?: string): { value: number; snapped: boolean } => {
    if (!snapEnabled) return { value: Math.max(0, raw), snapped: false };
    const thresholdSec = 8 / zoom;
    const targets = [0, playhead];
    for (const c of sequence.clips) {
      if (c.id === excludeClipId) continue;
      targets.push(c.timelineStart, c.timelineEnd);
    }
    for (const target of targets) {
      if (Math.abs(raw - target) <= thresholdSec) {
        return { value: target, snapped: true };
      }
    }
    return { value: Math.max(0, raw), snapped: false };
  };

  const fitToSequence = () => {
    const viewportW = scrollRef.current?.clientWidth ?? 800;
    const targetDuration = Math.max(10, sequence.duration || 30);
    setZoom((viewportW - 64) / targetDuration);
    if (scrollRef.current) scrollRef.current.scrollLeft = 0;
  };

  const handleRulerMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const updateFromClientX = (clientX: number) => {
      const x = Math.max(0, clientX - rect.left);
      setPlayhead(x / zoom);
    };
    updateFromClientX(e.clientX);
    const onMove = (ev: MouseEvent) => updateFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startClipDrag = (
    e: ReactMouseEvent,
    clip: Clip,
    mode: DragState['mode'],
    track: Track,
  ) => {
    e.stopPropagation();
    selectClip(clip.id, e.shiftKey);

    if (toolMode === 'razor' && mode === 'move' && !track.locked) {
      const laneRect = (e.currentTarget.parentElement as HTMLElement | null)?.getBoundingClientRect();
      if (laneRect) {
        setPlayhead(Math.max(0, (e.clientX - laneRect.left) / zoom));
        setTimeout(() => splitAtPlayhead(), 0);
      }
      return;
    }

    if (track.locked) return;

    const dragState: DragState = {
      mode,
      clip,
      startX: e.clientX,
      origStart: clip.timelineStart,
      origEnd: clip.timelineEnd,
      origSrcStart: clip.sourceStart,
      origSrcEnd: clip.sourceEnd,
    };
    setDrag(dragState);

    const snapPoints = snapEnabled
      ? collectCutcraftSnapPoints(sequence, playhead, [clip.id])
      : [];
    const thresholdSec = 8 / zoom;

    const applyPointerPosition = (clientX: number, scrollDeltaOffset = 0) => {
      const dx = clientX - dragState.startX + scrollDeltaOffset;
      const dt = dx / zoom;

      if (dragState.mode === 'move') {
        const rawStart = Math.max(0, dragState.origStart + dt);
        const dur = dragState.origEnd - dragState.origStart;
        if (snapEnabled) {
          const snapped = snapTimelineRange(rawStart, dur, snapPoints, thresholdSec);
          setSnapGuide(snapped.guide);
          moveClip(clip.id, clip.trackId, snapped.start);
        } else {
          setSnapGuide(null);
          moveClip(clip.id, clip.trackId, rawStart);
        }
      } else if (dragState.mode === 'trim-left') {
        const maxStart = dragState.origEnd - 0.15;
        const snap = findSnapTarget(Math.max(0, dragState.origStart + dt), clip.id);
        const clamped = Math.min(maxStart, snap.value);
        setSnapGuide(
          snap.snapped
            ? {
                time: clamped,
                label: formatTimelineSnapTime(clamped),
                targetTrack: clip.trackId,
                targetEdge: 'start',
                movingEdge: 'start',
              }
            : null,
        );
        const delta = clamped - dragState.origStart;
        const nextSrcStart = Math.max(0, dragState.origSrcStart + delta * clip.playbackSpeed);
        trimClip(clip.id, clamped, dragState.origEnd, nextSrcStart, dragState.origSrcEnd);
      } else if (dragState.mode === 'trim-right') {
        const minEnd = dragState.origStart + 0.15;
        const snap = findSnapTarget(dragState.origEnd + dt, clip.id);
        const clamped = Math.max(minEnd, snap.value);
        setSnapGuide(
          snap.snapped
            ? {
                time: clamped,
                label: formatTimelineSnapTime(clamped),
                targetTrack: clip.trackId,
                targetEdge: 'end',
                movingEdge: 'end',
              }
            : null,
        );
        const delta = clamped - dragState.origEnd;
        const nextSrcEnd = Math.max(
          dragState.origSrcStart + 0.1,
          dragState.origSrcEnd + delta * clip.playbackSpeed,
        );
        trimClip(clip.id, dragState.origStart, clamped, dragState.origSrcStart, nextSrcEnd);
      }
    };

    let accumulatedScrollDelta = 0;
    const autoScroller = createHorizontalEdgeAutoScroller(
      scrollRef.current,
      (deltaPx, clientX) => {
        accumulatedScrollDelta += deltaPx;
        applyPointerPosition(clientX, accumulatedScrollDelta);
      },
    );

    const onMove = (ev: MouseEvent) => {
      autoScroller.update(ev.clientX);
      applyPointerPosition(ev.clientX, accumulatedScrollDelta);
    };

    const onUp = () => {
      autoScroller.stop();
      setDrag(null);
      setSnapGuide(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleTrackDrop = (e: DragEvent<HTMLDivElement>, track: Track) => {
    e.preventDefault();
    if (track.locked) return;
    const assetId = e.dataTransfer.getData('application/cutcraft-asset-id');
    if (!assetId) return;
    const asset = assets.find((a) => a.id === assetId);
    if (!asset) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dropTime = findSnapTarget(Math.max(0, (e.clientX - rect.left) / zoom)).value;
    addClipFromAsset(asset, track.id, dropTime);
  };

  return (
    <section
      className="h-full w-full bg-studio-panel flex flex-col min-h-0 min-w-0 overflow-hidden select-none"
      onWheel={(e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          setZoom(zoom + (e.deltaY < 0 ? 8 : -8));
        }
      }}
    >
      {/* Editing toolbar */}
      <div className="h-9 shrink-0 px-3 border-b border-studio-border bg-studio-panel flex items-center justify-between gap-2 text-[11px] text-studio-secondary">
        <div className="flex items-center gap-1 min-w-0">
          <button
            onClick={() => setToolMode('select')}
            title="Selection tool (V)"
            aria-label="Selection tool"
            className={`p-1.5 rounded transition-colors ${
              toolMode === 'select'
                ? 'bg-studio-accent/25 text-violet-200 border border-studio-accent/40'
                : 'hover:bg-studio-elevated hover:text-studio-text border border-transparent'
            }`}
          >
            <MousePointer2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setToolMode('razor')}
            title="Razor / split tool"
            aria-label="Razor tool"
            className={`p-1.5 rounded transition-colors ${
              toolMode === 'razor'
                ? 'bg-studio-accent/25 text-violet-200 border border-studio-accent/40'
                : 'hover:bg-studio-elevated hover:text-studio-text border border-transparent'
            }`}
          >
            <Scissors className="w-3.5 h-3.5" />
          </button>

          <span className="mx-1 h-4 w-px bg-studio-border" />

          <button
            onClick={undo}
            disabled={undoStack.length === 0}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="p-1.5 rounded hover:bg-studio-elevated hover:text-studio-text disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={redo}
            disabled={redoStack.length === 0}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            className="p-1.5 rounded hover:bg-studio-elevated hover:text-studio-text disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <span className="mx-1 h-4 w-px bg-studio-border" />

          <button
            onClick={splitAtPlayhead}
            title="Split clip at playhead (S)"
            aria-label="Split at playhead"
            className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-studio-elevated hover:text-studio-text"
          >
            <Scissors className="w-3 h-3" />
            <span className="hidden md:inline">Split</span>
          </button>
          <button
            onClick={duplicateSelectedClip}
            disabled={selectedClipIds.length === 0}
            title="Duplicate selected clip"
            aria-label="Duplicate clip"
            className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-studio-elevated hover:text-studio-text disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Copy className="w-3 h-3" />
            <span className="hidden lg:inline">Duplicate</span>
          </button>
          <button
            onClick={deleteSelectedClips}
            disabled={selectedClipIds.length === 0}
            title="Delete selected clip (Del)"
            aria-label="Delete clip"
            className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-studio-elevated hover:text-studio-danger disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3 h-3" />
            <span className="hidden lg:inline">Delete</span>
          </button>

          <span className="mx-1 h-4 w-px bg-studio-border" />

          <button
            onClick={() => setSnapEnabled(!snapEnabled)}
            title="Toggle snapping"
            aria-label="Toggle snapping"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border transition-colors ${
              snapEnabled
                ? 'border-studio-accent/50 bg-studio-accent/15 text-violet-200'
                : 'border-studio-border text-studio-secondary hover:text-studio-text'
            }`}
          >
            <Magnet className="w-3 h-3" />
            <span className="hidden sm:inline">Snap</span>
          </button>

          <div className="relative">
            <button
              onClick={() => setShowAddMenu(!showAddMenu)}
              title="Add new track"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-studio-border hover:bg-studio-elevated hover:text-studio-text"
            >
              <Plus className="w-3 h-3" />
              <span className="hidden sm:inline">Track</span>
            </button>
            {showAddMenu && (
              <div className="absolute bottom-full left-0 mb-1 w-32 rounded-lg bg-studio-elevated border border-studio-border-strong shadow-2xl py-1 z-40">
                {(['video', 'overlay', 'audio', 'caption'] as TrackType[]).map((type) => (
                  <button
                    key={type}
                    onClick={() => {
                      addTrack(type);
                      setShowAddMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs hover:bg-studio-surface capitalize text-studio-text"
                  >
                    {type} track
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right side: zoom & fit */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-[10px] text-studio-muted hidden xl:inline mr-1 tabular-nums">
            {sequence.clips.length} clips
          </span>
          <button
            onClick={() => setZoom(zoom - 12)}
            title="Zoom out timeline"
            aria-label="Zoom out timeline"
            className="p-1 rounded hover:bg-studio-elevated hover:text-studio-text"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <StudioSlider
            min={10}
            max={200}
            step={1}
            value={zoom}
            onChange={setZoom}
            ariaLabel="Timeline zoom"
            className="w-20"
          />
          <button
            onClick={() => setZoom(zoom + 12)}
            title="Zoom in timeline"
            aria-label="Zoom in timeline"
            className="p-1 rounded hover:bg-studio-elevated hover:text-studio-text"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              if (scrollRef.current) {
                const target = Math.max(0, playhead * zoom - scrollRef.current.clientWidth / 3);
                scrollRef.current.scrollTo({ left: target, behavior: 'smooth' });
              }
            }}
            title="Scroll timeline to playhead"
            aria-label="Scroll to playhead"
            className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded border border-studio-border hover:bg-studio-elevated hover:text-studio-text text-[10px]"
          >
            Playhead
          </button>
          <button
            onClick={fitToSequence}
            title="Fit timeline to sequence duration"
            aria-label="Fit to sequence"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-studio-border hover:bg-studio-elevated hover:text-studio-text text-[10px]"
          >
            <Maximize className="w-3 h-3" />
            Fit
          </button>
        </div>
      </div>

      {/* Main scrollable timeline area */}
      <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden">
        {/* Wider track headers column with adjustable per-track heights */}
        <div className="w-[216px] shrink-0 border-r border-studio-border bg-studio-panel flex flex-col min-h-0">
          <div className="h-7 border-b border-studio-border bg-studio-surface/70 shrink-0 px-3 flex items-center justify-between text-[10px] font-mono text-studio-muted">
            <span>TRACKS</span>
            <span className="text-[9px] opacity-70">↕ RESIZE</span>
          </div>
          <div
            ref={headerScrollRef}
            className="flex-1 overflow-hidden divide-y divide-studio-border/70"
          >
            {sequence.tracks.map((track) => {
              const Icon = trackIcon(track.type);
              const color = TRACK_COLORS[track.type] ?? TRACK_COLORS.video;
              const height = getTrackHeight(track);
              return (
                <div
                  key={track.id}
                  style={{ height: `${height}px` }}
                  className="px-2.5 flex items-center justify-between gap-2 bg-studio-surface/25 relative group/header"
                >
                  <span className={`absolute left-0 top-0 bottom-0 w-0.5 ${color.bar}`} />
                  <div className="flex items-center gap-2 min-w-0 flex-1 pl-1">
                    <Icon className="w-3.5 h-3.5 shrink-0 text-studio-muted" />
                    <span
                      className="text-xs font-medium text-studio-text leading-tight whitespace-nowrap truncate"
                      title={track.name}
                    >
                      {track.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      onClick={() => toggleTrackFlag(track.id, 'muted')}
                      title={track.muted ? 'Unmute track' : 'Mute track'}
                      className={`p-1 rounded transition-colors ${
                        track.muted
                          ? 'text-amber-400 bg-amber-500/15'
                          : 'text-studio-muted hover:text-studio-text hover:bg-studio-elevated'
                      }`}
                    >
                      {track.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                    </button>
                    <button
                      onClick={() => toggleTrackFlag(track.id, 'visible')}
                      title={track.visible ? 'Hide track' : 'Show track'}
                      className={`p-1 rounded transition-colors ${
                        !track.visible
                          ? 'text-zinc-500 bg-studio-elevated/60'
                          : 'text-studio-muted hover:text-studio-text hover:bg-studio-elevated'
                      }`}
                    >
                      {track.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    </button>
                    <button
                      onClick={() => toggleTrackFlag(track.id, 'locked')}
                      title={track.locked ? 'Unlock track' : 'Lock track'}
                      className={`p-1 rounded transition-colors ${
                        track.locked
                          ? 'text-red-400 bg-red-500/15'
                          : 'text-studio-muted hover:text-studio-text hover:bg-studio-elevated'
                      }`}
                    >
                      {track.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    </button>
                  </div>
                  {/* Per-track height resize handle */}
                  <div
                    onMouseDown={(e) => startTrackResize(e, track)}
                    title={`Drag to resize ${track.name} height`}
                    className="absolute left-0 right-0 bottom-0 h-1 cursor-row-resize bg-transparent group-hover/header:bg-studio-accent/50 transition-colors"
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Scrollable lanes & ruler (strict horizontal overflow containment) */}
        <div
          ref={scrollRef}
          onScroll={(e) => {
            if (headerScrollRef.current) {
              headerScrollRef.current.scrollTop = e.currentTarget.scrollTop;
            }
          }}
          className="flex-1 min-w-0 min-h-0 overflow-x-auto overflow-y-auto relative bg-[#0B0C10]"
          onClick={() => selectClip(null)}
        >
          <div style={{ width: `${timelineWidth}px` }} className="relative min-h-full">
            {/* Professional ruler with major & minor ticks */}
            <div
              onMouseDown={handleRulerMouseDown}
              className="h-7 border-b border-studio-border bg-studio-surface/95 sticky top-0 z-20 cursor-ew-resize"
            >
              {minorTicks.map((t) => (
                <div
                  key={`m-${t}`}
                  style={{ left: `${t * zoom}px` }}
                  className="absolute bottom-0 h-2 border-l border-studio-border-strong/70 pointer-events-none"
                />
              ))}
              {majorTicks.map((t) => (
                <div
                  key={`M-${t}`}
                  style={{ left: `${t * zoom}px` }}
                  className="absolute top-0 bottom-0 border-l border-studio-muted/50 pl-1 text-[10px] font-mono text-studio-secondary flex items-start pt-0.5 pointer-events-none tabular-nums"
                >
                  {formatTickLabel(t)}
                </div>
              ))}
            </div>

            {/* Track lanes */}
            <div className="divide-y divide-studio-border/60 relative">
              {sequence.tracks.map((track) => {
                const trackClips = sequence.clips.filter((c) => c.trackId === track.id);
                const color = TRACK_COLORS[track.type] ?? TRACK_COLORS.video;
                const height = getTrackHeight(track);

                return (
                  <div
                    key={track.id}
                    style={{ height: `${height}px` }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => handleTrackDrop(e, track)}
                    className={`relative ${track.locked ? 'opacity-55' : ''}`}
                  >
                    {trackClips.map((clip) => {
                      const left = clip.timelineStart * zoom;
                      const width = Math.max(16, (clip.timelineEnd - clip.timelineStart) * zoom);
                      const isSelected = selectedClipIds.includes(clip.id);
                      const asset = clip.assetId
                        ? assets.find((a) => a.id === clip.assetId)
                        : undefined;
                      const peaks = clip.assetId ? waveforms[clip.assetId] : undefined;
                      const isVisualTrack =
                        track.type === 'video' || track.type === 'overlay' || track.type === 'image';
                      const clipMuted = clip.muted || track.muted;

                      return (
                        <div
                          key={clip.id}
                          style={{ left: `${left}px`, width: `${width}px` }}
                          onMouseDown={(e) => startClipDrag(e, clip, 'move', track)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            selectClip(clip.id);
                            setClipMenu({ x: e.clientX, y: e.clientY, clip });
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className={`group absolute top-1 bottom-1 rounded-md border overflow-hidden cursor-grab active:cursor-grabbing ${color.fill} ${
                            isSelected
                              ? 'ring-2 ring-studio-accent-soft border-violet-300 z-10 shadow-[0_0_0_1px_rgba(139,92,246,0.5)]'
                              : `${color.border} hover:brightness-110`
                          } ${drag?.clip.id === clip.id ? 'opacity-90' : ''}`}
                        >
                          {/* Sampled video thumbnail strip (distinct frames from contact sheet) */}
                          {isVisualTrack && asset && (
                            <ClipThumbnailStrip
                              asset={asset}
                              clip={clip}
                              widthPx={width}
                              heightPx={Math.max(28, height - 8)}
                            />
                          )}

                          {/* Audio waveforms: full height on audio tracks, bottom strip on video clips */}
                          {peaks && peaks.length > 0 && (
                            track.type === 'audio' ? (
                              <ClipWaveform
                                peaks={peaks}
                                clip={clip}
                                assetDuration={asset?.metadata.duration ?? null}
                                mode="full"
                                muted={clipMuted}
                              />
                            ) : track.type === 'video' && asset?.metadata.hasAudio ? (
                              <ClipWaveform
                                peaks={peaks}
                                clip={clip}
                                assetDuration={asset?.metadata.duration ?? null}
                                mode="bottom-strip"
                                muted={clipMuted}
                              />
                            ) : null
                          )}

                          {/* Subtle dark scrim behind clip label for sharp readability */}
                          <div className="absolute inset-x-0 top-0 h-5 bg-gradient-to-b from-black/80 via-black/45 to-transparent pointer-events-none z-10" />

                          {/* Label bar */}
                          <div className="relative z-10 px-2 pt-0.5 flex items-center justify-between gap-1 min-w-0">
                            <span className="truncate text-[10px] font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                              {clip.label}
                            </span>
                            {clip.playbackSpeed !== 1 && (
                              <span className="text-[9px] font-mono text-violet-200 bg-black/60 px-1 rounded shrink-0">
                                {clip.playbackSpeed.toFixed(1)}×
                              </span>
                            )}
                          </div>

                          {/* Left trim handle */}
                          <div
                            onMouseDown={(e) => startClipDrag(e, clip, 'trim-left', track)}
                            title="Drag to trim start"
                            className="absolute left-0 top-0 bottom-0 w-1.5 z-20 cursor-col-resize bg-white/0 group-hover:bg-white/55 transition-colors"
                          />
                          {/* Right trim handle */}
                          <div
                            onMouseDown={(e) => startClipDrag(e, clip, 'trim-right', track)}
                            title="Drag to trim end"
                            className="absolute right-0 top-0 bottom-0 w-1.5 z-20 cursor-col-resize bg-white/0 group-hover:bg-white/55 transition-colors"
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {/* Active snap guide with formatted timecode pill */}
            {snapGuide && (
              <div
                style={{ left: `${snapGuide.time * zoom}px` }}
                className="absolute top-0 bottom-0 w-px bg-studio-accent-soft z-30 pointer-events-none"
              >
                <div className="absolute top-0.5 -translate-x-1/2 rounded bg-studio-accent px-1.5 py-0.5 text-[9px] font-mono text-white shadow whitespace-nowrap">
                  {snapGuide.label}
                </div>
              </div>
            )}

            {/* Playhead */}
            <div
              style={{ left: `${playhead * zoom}px` }}
              className="absolute top-0 bottom-0 w-[1.5px] bg-studio-accent-soft z-30 pointer-events-none shadow-[0_0_8px_rgba(167,139,250,0.7)]"
            >
              <div className="w-3 h-2.5 bg-studio-accent-soft -ml-[5.25px] rounded-b-sm" />
            </div>
          </div>
        </div>
      </div>

      {/* Clip context menu */}
      {clipMenu && (
        <div
          style={{ left: `${clipMenu.x}px`, top: `${clipMenu.y}px` }}
          className="fixed z-50 w-44 rounded-lg bg-studio-elevated border border-studio-border-strong shadow-2xl py-1 text-xs"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => {
              selectClip(clipMenu.clip.id);
              splitAtPlayhead();
              setClipMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-studio-surface flex items-center gap-2"
          >
            <Scissors className="w-3.5 h-3.5 text-studio-secondary" />
            Split at playhead
          </button>
          <button
            onClick={() => {
              selectClip(clipMenu.clip.id);
              duplicateSelectedClip();
              setClipMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-studio-surface flex items-center gap-2"
          >
            <Copy className="w-3.5 h-3.5 text-studio-secondary" />
            Duplicate clip
          </button>
          <button
            onClick={() => {
              toggleMuteClip(clipMenu.clip.id);
              setClipMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-studio-surface flex items-center gap-2"
          >
            {clipMenu.clip.muted ? (
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-amber-400" />
            )}
            {clipMenu.clip.muted ? 'Unmute clip' : 'Mute clip'}
          </button>
          <div className="my-1 border-t border-studio-border" />
          <button
            onClick={() => {
              selectClip(clipMenu.clip.id);
              deleteSelectedClips();
              setClipMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-red-500/15 text-red-300 flex items-center gap-2"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete clip
          </button>
        </div>
      )}
    </section>
  );
}
