import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Scan,
  Film,
} from 'lucide-react';
import type { AspectRatio, PreviewUrlResponseDTO } from '@cutcraft/shared';
import { mapTimelineToSourceTime } from '@cutcraft/timeline-engine';
import { apiRequest } from '../../lib/api';
import { useTimelineStore } from '../../stores/timelineStore';

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.floor((safe % 1) * 1000);
  return `${mins.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms
    .toString()
    .padStart(3, '0')}`;
}

const ASPECT_RATIO_NUMERIC: Record<AspectRatio, number> = {
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  '1:1': 1,
  '4:5': 4 / 5,
};

type PreviewQuality = 'proxy' | 'original';

export function PreviewPlayer() {
  const { sequence, assets, playhead, isPlaying, setPlayhead, setIsPlaying } = useTimelineStore();
  const stageRef = useRef<HTMLDivElement>(null);
  const monitorContainerRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);

  const [urlCache, setUrlCache] = useState<Record<string, string>>({});
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [monitorVolume, setMonitorVolume] = useState(1);
  const [monitorMuted, setMonitorMuted] = useState(false);
  const [previewQuality, setPreviewQuality] = useState<PreviewQuality>('proxy');
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Measure the available stage area dynamically so the canvas NEVER overflows
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      // Account for p-4 (16px on each side = 32px)
      setStageSize({
        width: Math.max(0, Math.floor(rect.width - 32)),
        height: Math.max(0, Math.floor(rect.height - 32)),
      });
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const ratio = ASPECT_RATIO_NUMERIC[sequence?.aspectRatio ?? '16:9'] ?? 16 / 9;

  // Compute exact pixel dimensions that fit inside the measured stage while preserving aspect ratio
  const fittedCanvas = useMemo(() => {
    const availW = stageSize.width;
    const availH = stageSize.height;
    if (availW <= 0 || availH <= 0) {
      return { width: 320, height: 180 };
    }
    if (availW / availH > ratio) {
      const height = availH;
      const width = Math.floor(height * ratio);
      return { width, height };
    }
    const width = availW;
    const height = Math.floor(width / ratio);
    return { width, height };
  }, [stageSize.width, stageSize.height, ratio]);

  // Topmost visible active visual clip at playhead
  const activeClip = useMemo(() => {
    if (!sequence) return null;
    const visibleTracks = sequence.tracks
      .filter((t) => t.visible && (t.type === 'video' || t.type === 'overlay' || t.type === 'image'))
      .sort((a, b) => b.order - a.order);

    for (const track of visibleTracks) {
      const hit = sequence.clips.find(
        (c) =>
          c.enabled &&
          c.trackId === track.id &&
          playhead >= c.timelineStart &&
          playhead < c.timelineEnd,
      );
      if (hit) return hit;
    }
    return null;
  }, [sequence, playhead]);

  const activeAsset = useMemo(
    () => (activeClip?.assetId ? assets.find((a) => a.id === activeClip.assetId) ?? null : null),
    [activeClip, assets],
  );

  // Fetch presigned preview URL cached by assetId + quality
  const cacheKey = activeAsset ? `${activeAsset.id}:${previewQuality}` : '';
  useEffect(() => {
    if (!activeAsset || !cacheKey || urlCache[cacheKey]) return;
    let cancelled = false;
    const qParam = previewQuality === 'original' ? '?quality=original' : '';
    apiRequest<PreviewUrlResponseDTO>(`/assets/${activeAsset.id}/preview-url${qParam}`)
      .then((res) => {
        if (!cancelled) {
          setUrlCache((prev) => ({ ...prev, [cacheKey]: res.url }));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeAsset, cacheKey, previewQuality, urlCache]);

  const previewUrl = cacheKey ? urlCache[cacheKey] : undefined;

  // Sync HTML5 video element time, speed, and audio
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeClip || activeAsset?.type !== 'video') return;
    const srcTime = mapTimelineToSourceTime(activeClip, playhead);
    if (srcTime !== null && Math.abs(video.currentTime - srcTime) > 0.15) {
      video.currentTime = srcTime;
    }
    video.playbackRate = activeClip.playbackSpeed;
    video.muted = activeClip.muted || monitorMuted;
    video.volume = Math.min(1, Math.max(0, activeClip.volume * monitorVolume));

    if (isPlaying) {
      video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [activeClip, activeAsset?.type, playhead, isPlaying, previewUrl, monitorMuted, monitorVolume]);

  // Playhead transport clock
  useEffect(() => {
    if (!isPlaying || !sequence) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    lastTickRef.current = performance.now();
    const tick = (now: number) => {
      const dt = (now - lastTickRef.current) / 1000;
      lastTickRef.current = now;
      const current = useTimelineStore.getState().playhead;
      const duration = useTimelineStore.getState().sequence?.duration ?? 0;
      const next = current + dt;
      if (duration > 0 && next >= duration) {
        setPlayhead(duration);
        setIsPlaying(false);
        return;
      }
      setPlayhead(next);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, sequence, setPlayhead, setIsPlaying]);

  const duration = sequence?.duration ?? 0;
  const frameStep = 1 / Math.max(15, sequence?.frameRate ?? 30);

  const stepFrame = (deltaFrames: number) => {
    setIsPlaying(false);
    const next = Math.max(0, Math.min(duration > 0 ? duration : Number.MAX_SAFE_INTEGER, playhead + deltaFrames * frameStep));
    setPlayhead(next);
  };

  const toggleFullscreen = () => {
    if (!monitorContainerRef.current) return;
    if (!document.fullscreenElement) {
      void monitorContainerRef.current.requestFullscreen().catch(() => undefined);
    } else {
      void document.exitFullscreen().catch(() => undefined);
    }
  };

  const transformStyle = activeClip
    ? {
        opacity: activeClip.transform.opacity,
        transform: `translate(${activeClip.transform.x}px, ${activeClip.transform.y}px) scale(${activeClip.transform.scale}) rotate(${activeClip.transform.rotation}deg)`,
      }
    : undefined;

  return (
    <section
      ref={monitorContainerRef}
      className="flex-1 flex flex-col bg-[#08090c] min-w-0 min-h-0 overflow-hidden"
    >
      {/* Monitor header */}
      <div className="h-8 shrink-0 px-3 border-b border-studio-border bg-studio-panel/80 flex items-center justify-between text-[11px] text-studio-muted">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-medium text-studio-text">Program Monitor</span>
          <span className="font-mono px-1.5 py-0.5 rounded bg-studio-surface border border-studio-border text-[10px]">
            {sequence?.aspectRatio ?? '16:9'}
          </span>
          <span className="font-mono text-[10px] hidden md:inline">
            {sequence?.resolution.width ?? 1920}×{sequence?.resolution.height ?? 1080} · {sequence?.frameRate ?? 30}fps
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={previewQuality}
            onChange={(e) => setPreviewQuality(e.target.value as PreviewQuality)}
            title="Preview stream quality"
            aria-label="Preview resolution quality"
            className="h-6 px-1.5 rounded bg-studio-surface border border-studio-border text-[10px] font-mono text-studio-text focus:outline-none focus:border-studio-accent"
          >
            <option value="proxy">Proxy (Fast)</option>
            <option value="original">Original (Full)</option>
          </select>
          <span
            title="Fit-to-screen active"
            className="h-6 px-1.5 rounded bg-studio-surface border border-studio-border inline-flex items-center gap-1 text-[10px] font-mono"
          >
            <Scan className="w-3 h-3 text-studio-accent-soft" />
            Fit
          </span>
          <button
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen preview'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen preview'}
            className="p-1 rounded hover:bg-studio-hover hover:text-studio-text transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Aspect-locked, strictly contained preview stage */}
      <div
        ref={stageRef}
        className="flex-1 min-h-0 min-w-0 overflow-hidden relative flex items-center justify-center p-4"
      >
        <div
          style={{
            width: `${fittedCanvas.width}px`,
            height: `${fittedCanvas.height}px`,
          }}
          className="relative shrink-0 rounded-md bg-black border border-studio-border/90 overflow-hidden flex items-center justify-center shadow-[0_12px_40px_rgba(0,0,0,0.65)]"
        >
          {activeClip && previewUrl && activeAsset?.type === 'video' ? (
            <video
              ref={videoRef}
              src={previewUrl}
              playsInline
              className="w-full h-full object-contain bg-black"
              style={transformStyle}
            />
          ) : activeClip && previewUrl && activeAsset?.type === 'image' ? (
            <img
              src={previewUrl}
              alt={activeClip.label}
              className="w-full h-full object-contain bg-black"
              style={transformStyle}
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 text-studio-muted p-6 text-center max-w-full">
              <Film className="w-8 h-8 opacity-30" />
              <div className="text-xs font-medium truncate max-w-full">
                {activeClip ? activeClip.label : 'No clip at playhead'}
              </div>
              <div className="text-[11px] opacity-60">
                Add media from the left panel or scrub the timeline ruler.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Scrubber strip */}
      <div className="h-2 shrink-0 bg-studio-bg px-4 flex items-center">
        <input
          type="range"
          min={0}
          max={Math.max(1, duration)}
          step={0.01}
          value={Math.min(playhead, Math.max(1, duration))}
          onChange={(e) => setPlayhead(Number(e.target.value))}
          aria-label="Preview timeline scrubber"
          className="w-full h-1 accent-violet-500 cursor-pointer"
        />
      </div>

      {/* Transport bar */}
      <div className="h-11 shrink-0 border-t border-studio-border bg-studio-panel px-3 flex items-center justify-between gap-3">
        <div className="text-[11px] font-mono text-studio-text tabular-nums shrink-0 min-w-[132px]">
          <span>{formatTimecode(playhead)}</span>
          <span className="text-studio-muted"> / {formatTimecode(duration)}</span>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => setPlayhead(0)}
            title="Jump to start"
            aria-label="Jump to start"
            className="p-1.5 rounded hover:bg-studio-hover text-studio-muted hover:text-studio-text transition-colors"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => stepFrame(-1)}
            title="Previous frame"
            aria-label="Previous frame"
            className="p-1.5 rounded hover:bg-studio-hover text-studio-muted hover:text-studio-text transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => setIsPlaying(!isPlaying)}
            title="Play / Pause (Space)"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="w-8 h-8 rounded-full bg-studio-accent hover:bg-studio-accent-hover flex items-center justify-center text-white shadow transition-colors mx-0.5"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>
          <button
            onClick={() => stepFrame(1)}
            title="Next frame"
            aria-label="Next frame"
            className="p-1.5 rounded hover:bg-studio-hover text-studio-muted hover:text-studio-text transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => setPlayhead(duration)}
            title="Jump to end"
            aria-label="Jump to end"
            className="p-1.5 rounded hover:bg-studio-hover text-studio-muted hover:text-studio-text transition-colors"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0 min-w-[116px] justify-end">
          <button
            onClick={() => setMonitorMuted((m) => !m)}
            title={monitorMuted ? 'Unmute monitor' : 'Mute monitor'}
            aria-label={monitorMuted ? 'Unmute monitor' : 'Mute monitor'}
            className={`p-1 rounded hover:bg-studio-hover transition-colors ${
              monitorMuted ? 'text-amber-400' : 'text-studio-muted hover:text-studio-text'
            }`}
          >
            {monitorMuted || monitorVolume === 0 ? (
              <VolumeX className="w-3.5 h-3.5" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={monitorMuted ? 0 : monitorVolume}
            onChange={(e) => {
              const v = Number(e.target.value);
              setMonitorVolume(v);
              if (v > 0 && monitorMuted) setMonitorMuted(false);
            }}
            aria-label="Monitor volume"
            className="w-16 accent-violet-500 cursor-pointer"
          />
        </div>
      </div>
    </section>
  );
}
