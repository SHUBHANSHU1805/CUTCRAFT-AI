import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, SkipBack, SkipForward, Film } from 'lucide-react';
import type { PreviewUrlResponseDTO } from '@cutcraft/shared';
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

const ASPECT_CLASS: Record<string, string> = {
  '16:9': 'aspect-video max-w-3xl',
  '9:16': 'aspect-[9/16] max-h-[52vh]',
  '1:1': 'aspect-square max-h-[50vh]',
  '4:5': 'aspect-[4/5] max-h-[50vh]',
};

export function PreviewPlayer() {
  const { sequence, assets, playhead, isPlaying, setPlayhead, setIsPlaying } = useTimelineStore();
  const videoRef = useRef<HTMLVideoElement>(null);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);
  const [urlCache, setUrlCache] = useState<Record<string, string>>({});

  // Determine topmost visible active visual clip at playhead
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

  // Fetch presigned preview URL when active asset changes
  useEffect(() => {
    const assetId = activeAsset?.id;
    if (!assetId || urlCache[assetId]) return;
    let cancelled = false;
    apiRequest<PreviewUrlResponseDTO>(`/assets/${assetId}/preview-url`)
      .then((res) => {
        if (!cancelled) {
          setUrlCache((prev) => ({ ...prev, [assetId]: res.url }));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeAsset?.id, urlCache]);

  const previewUrl = activeAsset ? urlCache[activeAsset.id] : undefined;

  // Sync HTML5 video element time & playback state
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeClip || activeAsset?.type !== 'video') return;
    const srcTime = mapTimelineToSourceTime(activeClip, playhead);
    if (srcTime !== null && Math.abs(video.currentTime - srcTime) > 0.15) {
      video.currentTime = srcTime;
    }
    video.playbackRate = activeClip.playbackSpeed;
    video.muted = activeClip.muted;
    video.volume = Math.min(1, Math.max(0, activeClip.volume));

    if (isPlaying) {
      video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [activeClip, activeAsset?.type, playhead, isPlaying, previewUrl]);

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
  const aspectClass = ASPECT_CLASS[sequence?.aspectRatio ?? '16:9'] ?? 'aspect-video max-w-3xl';

  return (
    <section className="flex-1 flex flex-col bg-[#08090b] min-w-0 min-h-0">
      <div className="flex-1 flex items-center justify-center p-4 min-h-0">
        <div
          className={`relative w-full ${aspectClass} rounded-lg bg-studio-panel border border-studio-border overflow-hidden flex items-center justify-center shadow-2xl`}
        >
          {activeClip && previewUrl && activeAsset?.type === 'video' ? (
            <video
              ref={videoRef}
              src={previewUrl}
              playsInline
              className="w-full h-full object-contain bg-black"
              style={{
                opacity: activeClip.transform.opacity,
                transform: `scale(${activeClip.transform.scale}) rotate(${activeClip.transform.rotation}deg)`,
              }}
            />
          ) : activeClip && previewUrl && activeAsset?.type === 'image' ? (
            <img
              src={previewUrl}
              alt={activeClip.label}
              className="w-full h-full object-contain bg-black"
              style={{
                opacity: activeClip.transform.opacity,
                transform: `scale(${activeClip.transform.scale}) rotate(${activeClip.transform.rotation}deg)`,
              }}
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 text-studio-muted p-6 text-center">
              <Film className="w-9 h-9 opacity-30" />
              <div className="text-xs font-medium">
                {activeClip ? activeClip.label : 'No clip at playhead'}
              </div>
              <div className="text-[11px] opacity-60">
                Add media from the left panel or scrub the timeline ruler.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transport bar */}
      <div className="h-11 shrink-0 border-t border-studio-border bg-studio-panel px-4 flex items-center gap-3">
        <button
          onClick={() => setPlayhead(0)}
          title="Jump to start"
          className="p-1.5 rounded hover:bg-studio-hover text-studio-muted hover:text-studio-text"
        >
          <SkipBack className="w-4 h-4" />
        </button>
        <button
          onClick={() => setIsPlaying(!isPlaying)}
          title="Play / Pause (Space)"
          className="w-7 h-7 rounded-full bg-studio-accent hover:bg-studio-accent-hover flex items-center justify-center text-white"
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
        </button>
        <button
          onClick={() => setPlayhead(duration)}
          title="Jump to end"
          className="p-1.5 rounded hover:bg-studio-hover text-studio-muted hover:text-studio-text"
        >
          <SkipForward className="w-4 h-4" />
        </button>

        <span className="text-xs font-mono text-studio-text w-44 shrink-0">
          {formatTimecode(playhead)} / {formatTimecode(duration)}
        </span>

        <input
          type="range"
          min={0}
          max={Math.max(1, duration)}
          step={0.01}
          value={Math.min(playhead, Math.max(1, duration))}
          onChange={(e) => setPlayhead(Number(e.target.value))}
          className="flex-1 accent-indigo-500 cursor-pointer"
        />
      </div>
    </section>
  );
}
