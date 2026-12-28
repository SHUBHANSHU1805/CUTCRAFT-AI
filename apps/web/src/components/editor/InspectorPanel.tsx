import { useState } from 'react';
import { Sliders, Sparkles, Volume2, VolumeX, Copy, Trash2 } from 'lucide-react';
import { useTimelineStore } from '../../stores/timelineStore';

export function InspectorPanel() {
  const {
    sequence,
    selectedClipIds,
    changeClipVolume,
    toggleMuteClip,
    changeClipSpeed,
    duplicateSelectedClip,
    deleteSelectedClips,
    updateClipTransform,
  } = useTimelineStore();

  const [tab, setTab] = useState<'inspector' | 'ai'>('inspector');

  const clip =
    selectedClipIds.length > 0
      ? sequence?.clips.find((c) => c.id === selectedClipIds[0]) ?? null
      : null;

  return (
    <aside className="w-72 shrink-0 border-l border-studio-border bg-studio-panel flex flex-col min-h-0">
      <div className="h-9 border-b border-studio-border grid grid-cols-2 text-xs font-medium">
        <button
          onClick={() => setTab('inspector')}
          className={`flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
            tab === 'inspector'
              ? 'border-studio-accent text-white'
              : 'border-transparent text-studio-muted hover:text-studio-text'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          Inspector
        </button>
        <button
          onClick={() => setTab('ai')}
          className={`flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
            tab === 'ai'
              ? 'border-studio-accent text-white'
              : 'border-transparent text-studio-muted hover:text-studio-text'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          AI Assistant
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 text-xs">
        {tab === 'ai' ? (
          <div className="space-y-3">
            <div className="rounded-lg bg-studio-surface border border-studio-border p-3">
              <div className="text-studio-text font-medium mb-1">Natural-Language Edit Planner</div>
              <p className="text-[11px] text-studio-muted leading-relaxed">
                Phase 5 connects provider-independent LLM planning to the validated timeline operation
                engine you are editing right now.
              </p>
            </div>
            <div className="text-[11px] text-studio-muted">
              Every AI action will generate a previewable batch of structured operations with
              revision checks and full Undo support.
            </div>
          </div>
        ) : !clip ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-studio-muted gap-2 py-12">
            <Sliders className="w-6 h-6 opacity-40" />
            <p>Select a clip on the timeline to edit its speed, audio, and transform properties.</p>
          </div>
        ) : (
          <div className="space-y-5">
            <div>
              <div className="text-studio-text font-semibold truncate">{clip.label}</div>
              <div className="text-[10px] font-mono text-studio-muted mt-0.5">
                TL {clip.timelineStart.toFixed(2)}s – {clip.timelineEnd.toFixed(2)}s · SRC{' '}
                {clip.sourceStart.toFixed(2)}s – {clip.sourceEnd.toFixed(2)}s
              </div>
            </div>

            {/* Playback speed */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-studio-muted">
                <span>Playback Speed</span>
                <span className="font-mono text-studio-text">{clip.playbackSpeed.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={0.25}
                max={4}
                step={0.05}
                value={clip.playbackSpeed}
                onChange={(e) => changeClipSpeed(clip.id, Number(e.target.value))}
                className="w-full accent-indigo-500"
              />
            </div>

            {/* Audio */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-studio-muted">Volume</span>
                <button
                  onClick={() => toggleMuteClip(clip.id)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] ${
                    clip.muted
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                      : 'border-studio-border text-studio-muted hover:text-white'
                  }`}
                >
                  {clip.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                  {clip.muted ? 'Muted' : `${Math.round(clip.volume * 100)}%`}
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={clip.volume}
                onChange={(e) => changeClipVolume(clip.id, Number(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>

            {/* Transform */}
            <div className="space-y-3 pt-2 border-t border-studio-border/60">
              <div className="text-[11px] font-medium text-studio-text">Transform</div>

              <div className="space-y-1">
                <div className="flex justify-between text-studio-muted">
                  <span>Scale</span>
                  <span className="font-mono text-studio-text">{Math.round(clip.transform.scale * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={3}
                  step={0.05}
                  value={clip.transform.scale}
                  onChange={(e) => updateClipTransform(clip.id, { scale: Number(e.target.value) })}
                  className="w-full accent-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-studio-muted">
                  <span>Opacity</span>
                  <span className="font-mono text-studio-text">{Math.round(clip.transform.opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={clip.transform.opacity}
                  onChange={(e) => updateClipTransform(clip.id, { opacity: Number(e.target.value) })}
                  className="w-full accent-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-studio-muted">
                  <span>Rotation</span>
                  <span className="font-mono text-studio-text">{clip.transform.rotation}°</span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={clip.transform.rotation}
                  onChange={(e) => updateClipTransform(clip.id, { rotation: Number(e.target.value) })}
                  className="w-full accent-indigo-500"
                />
              </div>
            </div>

            {/* Quick actions */}
            <div className="grid grid-cols-2 gap-2 pt-3 border-t border-studio-border/60">
              <button
                onClick={duplicateSelectedClip}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-studio-surface hover:bg-studio-hover border border-studio-border py-2 text-xs"
              >
                <Copy className="w-3.5 h-3.5" />
                Duplicate
              </button>
              <button
                onClick={deleteSelectedClips}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 py-2 text-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
