import { useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react';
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
} from 'lucide-react';
import type { Clip, Track, TrackType } from '@cutcraft/shared';
import { useTimelineStore } from '../../stores/timelineStore';

const TRACK_COLORS: Record<TrackType, string> = {
  video: 'bg-indigo-600/35 border-indigo-400/70',
  overlay: 'bg-violet-600/35 border-violet-400/70',
  audio: 'bg-emerald-600/35 border-emerald-400/70',
  caption: 'bg-amber-600/35 border-amber-400/70',
  image: 'bg-sky-600/35 border-sky-400/70',
};

function trackIcon(type: TrackType) {
  if (type === 'audio') return Volume2;
  if (type === 'caption') return Captions;
  if (type === 'overlay' || type === 'image') return Layers;
  return Film;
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
    setPlayhead,
    setZoom,
    setSnapEnabled,
    selectClip,
    moveClip,
    trimClip,
    addClipFromAsset,
    addTrack,
    toggleTrackFlag,
  } = useTimelineStore();

  const scrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);

  if (!sequence) return null;

  const totalSeconds = Math.max(60, Math.ceil(sequence.duration + 20));
  const timelineWidth = totalSeconds * zoom;
  const tickStep = zoom >= 90 ? 1 : zoom >= 40 ? 2 : zoom >= 20 ? 5 : 10;

  const ticks: number[] = [];
  for (let t = 0; t <= totalSeconds; t += tickStep) {
    ticks.push(t);
  }

  const snapTime = (raw: number, excludeClipId?: string): number => {
    if (!snapEnabled) return Math.max(0, raw);
    const thresholdSec = 8 / zoom;
    const targets = [0, playhead];
    for (const c of sequence.clips) {
      if (c.id === excludeClipId) continue;
      targets.push(c.timelineStart, c.timelineEnd);
    }
    for (const target of targets) {
      if (Math.abs(raw - target) <= thresholdSec) {
        return target;
      }
    }
    return Math.max(0, raw);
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
        const nextStart = snapTime(Math.max(0, dragState.origStart + dt), clip.id);
        moveClip(clip.id, clip.trackId, nextStart);
      } else if (dragState.mode === 'trim-left') {
        const maxStart = dragState.origEnd - 0.15;
        const clamped = Math.min(maxStart, snapTime(Math.max(0, dragState.origStart + dt), clip.id));
        const delta = clamped - dragState.origStart;
        const nextSrcStart = Math.max(0, dragState.origSrcStart + delta * clip.playbackSpeed);
        trimClip(clip.id, clamped, dragState.origEnd, nextSrcStart, dragState.origSrcEnd);
      } else if (dragState.mode === 'trim-right') {
        const minEnd = dragState.origStart + 0.15;
        const clamped = Math.max(minEnd, snapTime(dragState.origEnd + dt, clip.id));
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
    const dropTime = snapTime(Math.max(0, (e.clientX - rect.left) / zoom));
    addClipFromAsset(asset, track.id, dropTime);
  };

  return (
    <section
      className="h-64 shrink-0 border-t border-studio-border bg-studio-panel flex flex-col select-none"
      onWheel={(e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          setZoom(zoom + (e.deltaY < 0 ? 8 : -8));
        }
      }}
    >
      {/* Timeline header toolbar */}
      <div className="h-8 px-3 border-b border-studio-border flex items-center justify-between text-[11px] text-studio-muted">
        <div className="flex items-center gap-3">
          <span className="font-medium text-studio-text">Multi-Track Timeline</span>
          <button
            onClick={() => setSnapEnabled(!snapEnabled)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border transition-colors ${
              snapEnabled
                ? 'border-studio-accent/50 bg-studio-accent/15 text-studio-accent'
                : 'border-studio-border text-studio-muted hover:text-studio-text'
            }`}
            title="Toggle snapping"
          >
            <Magnet className="w-3 h-3" />
            Snap
          </button>
          <div className="relative">
            <button
              onClick={() => setShowAddMenu(!showAddMenu)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-studio-border hover:bg-studio-hover hover:text-studio-text"
            >
              <Plus className="w-3 h-3" />
              Add Track
            </button>
            {showAddMenu && (
              <div className="absolute bottom-full left-0 mb-1 w-32 rounded-lg bg-studio-surface border border-studio-border shadow-xl py-1 z-30">
                {(['video', 'overlay', 'audio', 'caption'] as TrackType[]).map((type) => (
                  <button
                    key={type}
                    onClick={() => {
                      addTrack(type);
                      setShowAddMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs hover:bg-studio-hover capitalize"
                  >
                    {type} track
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <span className="font-mono">{sequence.clips.length} clips · {zoom} px/s</span>
      </div>

      {/* Main scrollable timeline area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Track headers column */}
        <div className="w-44 shrink-0 border-r border-studio-border bg-studio-panel flex flex-col">
          <div className="h-6 border-b border-studio-border bg-studio-surface/50 shrink-0" />
          <div className="flex-1 overflow-hidden divide-y divide-studio-border/60">
            {sequence.tracks.map((track) => {
              const Icon = trackIcon(track.type);
              return (
                <div
                  key={track.id}
                  className="h-12 px-2.5 flex items-center justify-between gap-1 bg-studio-surface/20"
                >
                  <div className="flex items-center gap-1.5 min-w-0 text-xs text-studio-text">
                    <Icon className="w-3.5 h-3.5 shrink-0 text-studio-muted" />
                    <span className="truncate">{track.name}</span>
                  </div>
                  <div className="flex items-center gap-0.5">
                    <button
                      onClick={() => toggleTrackFlag(track.id, 'muted')}
                      title={track.muted ? 'Unmute track' : 'Mute track'}
                      className={`p-1 rounded ${track.muted ? 'text-amber-400' : 'text-studio-muted hover:text-white'}`}
                    >
                      {track.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                    </button>
                    <button
                      onClick={() => toggleTrackFlag(track.id, 'visible')}
                      title={track.visible ? 'Hide track' : 'Show track'}
                      className={`p-1 rounded ${!track.visible ? 'text-zinc-500' : 'text-studio-muted hover:text-white'}`}
                    >
                      {track.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    </button>
                    <button
                      onClick={() => toggleTrackFlag(track.id, 'locked')}
                      title={track.locked ? 'Unlock track' : 'Lock track'}
                      className={`p-1 rounded ${track.locked ? 'text-red-400' : 'text-studio-muted hover:text-white'}`}
                    >
                      {track.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Scrollable lanes & ruler */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-x-auto overflow-y-auto relative bg-studio-bg/50"
          onClick={() => selectClip(null)}
        >
          <div style={{ width: `${timelineWidth}px` }} className="relative min-h-full">
            {/* Time ruler */}
            <div
              onMouseDown={handleRulerMouseDown}
              className="h-6 border-b border-studio-border bg-studio-surface/60 sticky top-0 z-20 cursor-ew-resize"
            >
              {ticks.map((t) => (
                <div
                  key={t}
                  style={{ left: `${t * zoom}px` }}
                  className="absolute top-0 bottom-0 border-l border-studio-border/80 pl-1 text-[10px] font-mono text-studio-muted flex items-center"
                >
                  {Math.floor(t / 60)}:{(t % 60).toString().padStart(2, '0')}
                </div>
              ))}
            </div>

            {/* Track lanes */}
            <div className="divide-y divide-studio-border/60 relative">
              {sequence.tracks.map((track) => {
                const trackClips = sequence.clips.filter((c) => c.trackId === track.id);
                return (
                  <div
                    key={track.id}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => handleTrackDrop(e, track)}
                    className={`h-12 relative ${track.locked ? 'opacity-60' : ''}`}
                  >
                    {trackClips.map((clip) => {
                      const left = clip.timelineStart * zoom;
                      const width = Math.max(12, (clip.timelineEnd - clip.timelineStart) * zoom);
                      const isSelected = selectedClipIds.includes(clip.id);
                      const colorClass = TRACK_COLORS[track.type] ?? TRACK_COLORS.video;

                      return (
                        <div
                          key={clip.id}
                          style={{ left: `${left}px`, width: `${width}px` }}
                          onMouseDown={(e) => startClipDrag(e, clip, 'move', track)}
                          onClick={(e) => e.stopPropagation()}
                          className={`group absolute top-1 bottom-1 rounded-md border px-2 flex items-center overflow-hidden cursor-grab active:cursor-grabbing ${colorClass} ${
                            isSelected ? 'ring-2 ring-white border-white z-10' : 'hover:brightness-110'
                          } ${drag?.clip.id === clip.id ? 'opacity-90' : ''}`}
                        >
                          {/* Trim left handle */}
                          <div
                            onMouseDown={(e) => startClipDrag(e, clip, 'trim-left', track)}
                            className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize bg-white/0 group-hover:bg-white/40"
                          />
                          <div className="min-w-0 truncate text-[11px] font-medium text-white drop-shadow">
                            {clip.label}
                          </div>
                          {/* Trim right handle */}
                          <div
                            onMouseDown={(e) => startClipDrag(e, clip, 'trim-right', track)}
                            className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize bg-white/0 group-hover:bg-white/40"
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {/* Playhead line */}
            <div
              style={{ left: `${playhead * zoom}px` }}
              className="absolute top-0 bottom-0 w-px bg-red-500 z-30 pointer-events-none"
            >
              <div className="w-2.5 h-2.5 bg-red-500 -ml-[4.5px] rounded-b-sm" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
