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
import type { Clip, Track, TrackType } from '@cutcraft/shared';
import { useTimelineStore } from '../../stores/timelineStore';

const TRACK_COLORS: Record<TrackType, { fill: string; border: string; bar: string }> = {
  video: {
    fill: 'bg-violet-600/30',
    border: 'border-violet-400/70',
    bar: 'bg-violet-400',
  },
  overlay: {
    fill: 'bg-fuchsia-600/30',
    border: 'border-fuchsia-400/70',
    bar: 'bg-fuchsia-400',
  },
  audio: {
    fill: 'bg-emerald-600/30',
    border: 'border-emerald-400/70',
    bar: 'bg-emerald-400',
  },
  caption: {
    fill: 'bg-amber-600/30',
    border: 'border-amber-400/70',
    bar: 'bg-amber-400',
  },
  image: {
    fill: 'bg-sky-600/30',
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
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);
  const [toolMode, setToolMode] = useState<'select' | 'razor'>('select');
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [waveforms, setWaveforms] = useState<Record<string, number[]>>({});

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

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - dragState.startX;
      const dt = dx / zoom;

      if (dragState.mode === 'move') {
        const snap = findSnapTarget(Math.max(0, dragState.origStart + dt), clip.id);
        setSnapGuideTime(snap.snapped ? snap.value : null);
        moveClip(clip.id, clip.trackId, snap.value);
      } else if (dragState.mode === 'trim-left') {
        const maxStart = dragState.origEnd - 0.15;
        const snap = findSnapTarget(Math.max(0, dragState.origStart + dt), clip.id);
        const clamped = Math.min(maxStart, snap.value);
        setSnapGuideTime(snap.snapped ? clamped : null);
        const delta = clamped - dragState.origStart;
        const nextSrcStart = Math.max(0, dragState.origSrcStart + delta * clip.playbackSpeed);
        trimClip(clip.id, clamped, dragState.origEnd, nextSrcStart, dragState.origSrcEnd);
      } else if (dragState.mode === 'trim-right') {
        const minEnd = dragState.origStart + 0.15;
        const snap = findSnapTarget(dragState.origEnd + dt, clip.id);
        const clamped = Math.max(minEnd, snap.value);
        setSnapGuideTime(snap.snapped ? clamped : null);
        const delta = clamped - dragState.origEnd;
        const nextSrcEnd = Math.max(
          dragState.origSrcStart + 0.1,
          dragState.origSrcEnd + delta * clip.playbackSpeed,
        );
        trimClip(clip.id, dragState.origStart, clamped, dragState.origSrcStart, nextSrcEnd);
      }
    };

    const onUp = () => {
      setDrag(null);
      setSnapGuideTime(null);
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
      <div className="h-9 shrink-0 px-3 border-b border-studio-border bg-studio-panel flex items-center justify-between gap-2 text-[11px] text-studio-muted">
        <div className="flex items-center gap-1 min-w-0">
          <button
            onClick={() => setToolMode('select')}
            title="Selection tool (V)"
            aria-label="Selection tool"
            className={`p-1.5 rounded transition-colors ${
              toolMode === 'select'
                ? 'bg-studio-accent/25 text-violet-200 border border-studio-accent/40'
                : 'hover:bg-studio-hover hover:text-studio-text border border-transparent'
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
                : 'hover:bg-studio-hover hover:text-studio-text border border-transparent'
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
            className="p-1.5 rounded hover:bg-studio-hover hover:text-studio-text disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={redo}
            disabled={redoStack.length === 0}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            className="p-1.5 rounded hover:bg-studio-hover hover:text-studio-text disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <span className="mx-1 h-4 w-px bg-studio-border" />

          <button
            onClick={splitAtPlayhead}
            title="Split clip at playhead (S)"
            aria-label="Split at playhead"
            className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-studio-hover hover:text-studio-text"
          >
            <Scissors className="w-3 h-3" />
            <span className="hidden md:inline">Split</span>
          </button>
          <button
            onClick={duplicateSelectedClip}
            disabled={selectedClipIds.length === 0}
            title="Duplicate selected clip"
            aria-label="Duplicate clip"
            className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-studio-hover hover:text-studio-text disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Copy className="w-3 h-3" />
            <span className="hidden lg:inline">Duplicate</span>
          </button>
          <button
            onClick={deleteSelectedClips}
            disabled={selectedClipIds.length === 0}
            title="Delete selected clip (Del)"
            aria-label="Delete clip"
            className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-studio-hover hover:text-studio-danger disabled:opacity-35 disabled:cursor-not-allowed"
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
                : 'border-studio-border text-studio-muted hover:text-studio-text'
            }`}
          >
            <Magnet className="w-3 h-3" />
            <span className="hidden sm:inline">Snap</span>
          </button>

          <div className="relative">
            <button
              onClick={() => setShowAddMenu(!showAddMenu)}
              title="Add new track"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-studio-border hover:bg-studio-hover hover:text-studio-text"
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
                    className="w-full text-left px-3 py-1.5 text-xs hover:bg-studio-hover capitalize text-studio-text"
                  >
                    {type} track
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right side: zoom & fit */}
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono text-[10px] hidden xl:inline mr-1">
            {sequence.clips.length} clips
          </span>
          <button
            onClick={() => setZoom(zoom - 12)}
            title="Zoom out timeline"
            aria-label="Zoom out timeline"
            className="p-1 rounded hover:bg-studio-hover hover:text-studio-text"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={10}
            max={200}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            aria-label="Timeline zoom"
            className="w-20 accent-violet-500 cursor-pointer"
          />
          <button
            onClick={() => setZoom(zoom + 12)}
            title="Zoom in timeline"
            aria-label="Zoom in timeline"
            className="p-1 rounded hover:bg-studio-hover hover:text-studio-text"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={fitToSequence}
            title="Fit timeline to sequence duration"
            aria-label="Fit to sequence"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-studio-border hover:bg-studio-hover hover:text-studio-text text-[10px]"
          >
            <Maximize className="w-3 h-3" />
            Fit
          </button>
        </div>
      </div>

      {/* Main scrollable timeline area */}
      <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden">
        {/* Track headers column */}
        <div className="w-44 shrink-0 border-r border-studio-border bg-studio-panel flex flex-col min-h-0">
          <div className="h-7 border-b border-studio-border bg-studio-surface/60 shrink-0 px-2.5 flex items-center text-[10px] font-mono text-studio-muted">
            TRACKS
          </div>
          <div
            ref={headerScrollRef}
            className="flex-1 overflow-hidden divide-y divide-studio-border/60"
          >
            {sequence.tracks.map((track) => {
              const Icon = trackIcon(track.type);
              const color = TRACK_COLORS[track.type] ?? TRACK_COLORS.video;
              return (
                <div
                  key={track.id}
                  className="h-12 px-2 flex items-center justify-between gap-1 bg-studio-surface/20 relative"
                >
                  <span className={`absolute left-0 top-0 bottom-0 w-0.5 ${color.bar}`} />
                  <div className="flex items-center gap-1.5 min-w-0 text-xs text-studio-text pl-1">
                    <Icon className="w-3.5 h-3.5 shrink-0 text-studio-muted" />
                    <span className="truncate">{track.name}</span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      onClick={() => toggleTrackFlag(track.id, 'muted')}
                      title={track.muted ? 'Unmute track' : 'Mute track'}
                      className={`p-1 rounded ${
                        track.muted ? 'text-amber-400 bg-amber-500/10' : 'text-studio-muted hover:text-white'
                      }`}
                    >
                      {track.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                    </button>
                    <button
                      onClick={() => toggleTrackFlag(track.id, 'visible')}
                      title={track.visible ? 'Hide track' : 'Show track'}
                      className={`p-1 rounded ${
                        !track.visible ? 'text-zinc-500' : 'text-studio-muted hover:text-white'
                      }`}
                    >
                      {track.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    </button>
                    <button
                      onClick={() => toggleTrackFlag(track.id, 'locked')}
                      title={track.locked ? 'Unlock track' : 'Lock track'}
                      className={`p-1 rounded ${
                        track.locked ? 'text-red-400 bg-red-500/10' : 'text-studio-muted hover:text-white'
                      }`}
                    >
                      {track.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Scrollable lanes & ruler (STRICT horizontal overflow containment) */}
        <div
          ref={scrollRef}
          onScroll={(e) => {
            if (headerScrollRef.current) {
              headerScrollRef.current.scrollTop = e.currentTarget.scrollTop;
            }
          }}
          className="flex-1 min-w-0 min-h-0 overflow-x-auto overflow-y-auto relative bg-[#0c0e13]"
          onClick={() => selectClip(null)}
        >
          <div style={{ width: `${timelineWidth}px` }} className="relative min-h-full">
            {/* Professional ruler with major & minor ticks */}
            <div
              onMouseDown={handleRulerMouseDown}
              className="h-7 border-b border-studio-border bg-studio-surface/90 sticky top-0 z-20 cursor-ew-resize"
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
                  className="absolute top-0 bottom-0 border-l border-studio-muted/50 pl-1 text-[10px] font-mono text-studio-muted flex items-start pt-0.5 pointer-events-none"
                >
                  {formatTickLabel(t)}
                </div>
              ))}
            </div>

            {/* Track lanes */}
            <div className="divide-y divide-studio-border/50 relative">
              {sequence.tracks.map((track) => {
                const trackClips = sequence.clips.filter((c) => c.trackId === track.id);
                const color = TRACK_COLORS[track.type] ?? TRACK_COLORS.video;

                return (
                  <div
                    key={track.id}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => handleTrackDrop(e, track)}
                    className={`h-12 relative ${track.locked ? 'opacity-55' : ''}`}
                  >
                    {trackClips.map((clip) => {
                      const left = clip.timelineStart * zoom;
                      const width = Math.max(14, (clip.timelineEnd - clip.timelineStart) * zoom);
                      const isSelected = selectedClipIds.includes(clip.id);
                      const asset = clip.assetId
                        ? assets.find((a) => a.id === clip.assetId)
                        : undefined;
                      const peaks = clip.assetId ? waveforms[clip.assetId] : undefined;

                      return (
                        <div
                          key={clip.id}
                          style={{ left: `${left}px`, width: `${width}px` }}
                          onMouseDown={(e) => startClipDrag(e, clip, 'move', track)}
                          onClick={(e) => e.stopPropagation()}
                          className={`group absolute top-1 bottom-1 rounded-md border overflow-hidden cursor-grab active:cursor-grabbing ${color.fill} ${
                            isSelected
                              ? 'ring-2 ring-violet-400 border-violet-300 z-10 shadow-[0_0_0_1px_rgba(139,92,246,0.5)]'
                              : `${color.border} hover:brightness-110`
                          } ${drag?.clip.id === clip.id ? 'opacity-90' : ''}`}
                        >
                          {/* Video thumbnail strip (only when real thumbnail exists) */}
                          {(track.type === 'video' || track.type === 'overlay' || track.type === 'image') &&
                            asset?.thumbnailUrl && (
                              <div
                                className="absolute inset-0 opacity-35 bg-repeat-x bg-left pointer-events-none"
                                style={{
                                  backgroundImage: `url(${asset.thumbnailUrl})`,
                                  backgroundSize: 'auto 100%',
                                }}
                              />
                            )}

                          {/* Audio waveform SVG (only when real peaks loaded) */}
                          {track.type === 'audio' && peaks && peaks.length > 0 && (
                            <svg
                              className="absolute inset-0 w-full h-full opacity-55 pointer-events-none"
                              viewBox={`0 0 ${peaks.length} 40`}
                              preserveAspectRatio="none"
                            >
                              {peaks.map((p, idx) => {
                                const h = Math.max(2, p * 34);
                                return (
                                  <rect
                                    key={idx}
                                    x={idx}
                                    y={(40 - h) / 2}
                                    width={0.75}
                                    height={h}
                                    fill="#6ee7b7"
                                  />
                                );
                              })}
                            </svg>
                          )}

                          {/* Label bar */}
                          <div className="relative z-10 h-full px-2 flex items-center min-w-0">
                            <span className="truncate text-[10px] font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                              {clip.label}
                            </span>
                          </div>

                          {/* Left trim handle */}
                          <div
                            onMouseDown={(e) => startClipDrag(e, clip, 'trim-left', track)}
                            title="Drag to trim start"
                            className="absolute left-0 top-0 bottom-0 w-1.5 z-20 cursor-col-resize bg-white/0 group-hover:bg-white/45 transition-colors"
                          />
                          {/* Right trim handle */}
                          <div
                            onMouseDown={(e) => startClipDrag(e, clip, 'trim-right', track)}
                            title="Drag to trim end"
                            className="absolute right-0 top-0 bottom-0 w-1.5 z-20 cursor-col-resize bg-white/0 group-hover:bg-white/45 transition-colors"
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {/* Active snap guide */}
            {snapGuideTime !== null && (
              <div
                style={{ left: `${snapGuideTime * zoom}px` }}
                className="absolute top-0 bottom-0 w-px bg-violet-400/90 z-25 pointer-events-none"
              />
            )}

            {/* Playhead */}
            <div
              style={{ left: `${playhead * zoom}px` }}
              className="absolute top-0 bottom-0 w-[1.5px] bg-violet-400 z-30 pointer-events-none shadow-[0_0_8px_rgba(167,139,250,0.7)]"
            >
              <div className="w-3 h-2.5 bg-violet-400 -ml-[5.25px] rounded-b-sm" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
