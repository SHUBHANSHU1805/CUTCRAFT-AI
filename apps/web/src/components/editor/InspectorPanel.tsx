import { useState, type ReactNode } from 'react';
import {
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
  Copy,
  Trash2,
  ChevronDown,
  ChevronRight,
  Send,
  History,
  Wand2,
  RotateCcw,
} from 'lucide-react';
import { useTimelineStore } from '../../stores/timelineStore';

const SUGGESTED_COMMANDS = [
  'Remove the first 10 seconds',
  'Remove long awkward pauses',
  'Add subtitles to the entire video',
  'Convert the sequence to 9:16',
  'Create three vertical Shorts',
];

function CollapsibleSection({
  title,
  defaultOpen = true,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-studio-border/70">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between text-[11px] font-medium text-studio-text hover:bg-studio-hover/60 transition-colors"
      >
        <span>{title}</span>
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-studio-muted" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-studio-muted" />
        )}
      </button>
      {open && <div className="px-3.5 pb-3.5 pt-0.5 space-y-3">{children}</div>}
    </div>
  );
}

export function InspectorPanel() {
  const {
    sequence,
    selectedClipIds,
    undoStack,
    changeClipVolume,
    toggleMuteClip,
    changeClipSpeed,
    duplicateSelectedClip,
    deleteSelectedClips,
    updateClipTransform,
  } = useTimelineStore();

  const [tab, setTab] = useState<'inspector' | 'ai'>('inspector');
  const [prompt, setPrompt] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const clip =
    selectedClipIds.length > 0
      ? sequence?.clips.find((c) => c.id === selectedClipIds[0]) ?? null
      : null;

  const handleSubmitPrompt = () => {
    if (!prompt.trim()) return;
    setNotice(
      'AI edit planner is scheduled for Phase 5. No changes were applied to your timeline. Connect an LLM provider in Phase 5 to generate validated edit-plan batches.',
    );
  };

  return (
    <aside className="h-full w-full bg-studio-panel flex flex-col min-h-0 min-w-0 overflow-hidden">
      <div className="h-9 shrink-0 border-b border-studio-border grid grid-cols-2 text-xs font-medium">
        <button
          onClick={() => setTab('inspector')}
          className={`flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
            tab === 'inspector'
              ? 'border-studio-accent text-white bg-studio-surface/30'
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
              ? 'border-studio-accent text-white bg-studio-surface/30'
              : 'border-transparent text-studio-muted hover:text-studio-text'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-studio-accent-soft" />
          AI Assistant
        </button>
      </div>

      <div className="flex-1 overflow-y-auto text-xs min-h-0">
        {tab === 'ai' ? (
          <div className="h-full flex flex-col">
            <div className="flex-1 p-3.5 space-y-3.5 overflow-y-auto">
              <div className="rounded-lg bg-studio-surface border border-studio-border p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-studio-text font-medium text-[11px]">
                    <Wand2 className="w-3.5 h-3.5 text-studio-accent-soft" />
                    Edit Planner
                  </span>
                  <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[9px] font-mono text-amber-300">
                    Phase 5
                  </span>
                </div>
                <p className="text-[11px] text-studio-muted leading-relaxed">
                  Natural-language prompts will generate previewable, validated timeline operation
                  batches with approve/reject controls and revision checks.
                </p>
              </div>

              {notice && (
                <div className="rounded-lg bg-violet-500/10 border border-violet-500/30 p-2.5 text-[11px] text-violet-200 leading-relaxed">
                  {notice}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-studio-muted">
                  Suggested commands
                </div>
                <div className="space-y-1.5">
                  {SUGGESTED_COMMANDS.map((cmd) => (
                    <button
                      key={cmd}
                      onClick={() => {
                        setPrompt(cmd);
                        setNotice(null);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-md bg-studio-surface/70 hover:bg-studio-hover border border-studio-border text-[11px] text-studio-text transition-colors"
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-studio-border/60">
                <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-studio-muted">
                  <History className="w-3 h-3" />
                  Session Operations ({undoStack.length})
                </div>
                {undoStack.length === 0 ? (
                  <p className="text-[11px] text-studio-muted/70">No timeline operations recorded yet.</p>
                ) : (
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {undoStack
                      .slice()
                      .reverse()
                      .slice(0, 8)
                      .map((entry, idx) => (
                        <div
                          key={`${entry.label}-${idx}`}
                          className="flex items-center justify-between px-2 py-1 rounded bg-studio-surface/50 border border-studio-border/60 text-[10px]"
                        >
                          <span className="truncate text-studio-text">{entry.label}</span>
                          <span className="font-mono text-studio-muted shrink-0 ml-2">
                            {entry.forward.length} op
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>

            <div className="p-2.5 border-t border-studio-border bg-studio-panel shrink-0">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSubmitPrompt();
                  }}
                  placeholder="Describe an edit (Phase 5)..."
                  className="flex-1 min-w-0 rounded-lg bg-studio-surface border border-studio-border px-2.5 py-1.5 text-xs focus:outline-none focus:border-studio-accent"
                />
                <button
                  onClick={handleSubmitPrompt}
                  disabled={!prompt.trim()}
                  title="Preview edit plan (Phase 5)"
                  aria-label="Send prompt"
                  className="p-2 rounded-lg bg-studio-accent hover:bg-studio-accent-hover disabled:opacity-40 text-white transition-colors shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : !clip ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-studio-muted gap-2 p-6">
            <Sliders className="w-6 h-6 opacity-40" />
            <p className="text-xs">Select a clip on the timeline to inspect and adjust its properties.</p>
          </div>
        ) : (
          <div>
            {/* Clip summary */}
            <div className="px-3.5 py-3 border-b border-studio-border bg-studio-surface/30">
              <div className="text-studio-text font-semibold truncate">{clip.label}</div>
              <div className="text-[10px] font-mono text-studio-muted mt-0.5">
                TL {clip.timelineStart.toFixed(2)}s – {clip.timelineEnd.toFixed(2)}s · SRC{' '}
                {clip.sourceStart.toFixed(2)}s – {clip.sourceEnd.toFixed(2)}s
              </div>
            </div>

            <CollapsibleSection title="Transform" defaultOpen>
              {/* Position */}
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10px] text-studio-muted">Position X</span>
                  <input
                    type="number"
                    value={clip.transform.x}
                    onChange={(e) => updateClipTransform(clip.id, { x: Number(e.target.value) || 0 })}
                    className="w-full rounded bg-studio-surface border border-studio-border px-2 py-1 text-[11px] font-mono focus:outline-none focus:border-studio-accent"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-studio-muted">Position Y</span>
                  <input
                    type="number"
                    value={clip.transform.y}
                    onChange={(e) => updateClipTransform(clip.id, { y: Number(e.target.value) || 0 })}
                    className="w-full rounded bg-studio-surface border border-studio-border px-2 py-1 text-[11px] font-mono focus:outline-none focus:border-studio-accent"
                  />
                </label>
              </div>

              {/* Scale */}
              <div className="space-y-1">
                <div className="flex justify-between text-studio-muted text-[11px]">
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
                  className="w-full accent-violet-500"
                />
              </div>

              {/* Rotation */}
              <div className="space-y-1">
                <div className="flex justify-between text-studio-muted text-[11px]">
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
                  className="w-full accent-violet-500"
                />
              </div>

              {/* Opacity */}
              <div className="space-y-1">
                <div className="flex justify-between text-studio-muted text-[11px]">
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
                  className="w-full accent-violet-500"
                />
              </div>

              <button
                onClick={() =>
                  updateClipTransform(clip.id, { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 })
                }
                className="w-full py-1 rounded bg-studio-surface hover:bg-studio-hover border border-studio-border text-[10px] text-studio-muted hover:text-studio-text inline-flex items-center justify-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Transform
              </button>
            </CollapsibleSection>

            <CollapsibleSection title="Playback Speed" defaultOpen>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-studio-muted text-[11px]">
                  <span>Speed</span>
                  <span className="font-mono text-studio-text">{clip.playbackSpeed.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={4}
                  step={0.05}
                  value={clip.playbackSpeed}
                  onChange={(e) => changeClipSpeed(clip.id, Number(e.target.value))}
                  className="w-full accent-violet-500"
                />
                <div className="grid grid-cols-4 gap-1 pt-0.5">
                  {[0.5, 1, 1.5, 2].map((s) => (
                    <button
                      key={s}
                      onClick={() => changeClipSpeed(clip.id, s)}
                      className={`py-0.5 rounded text-[10px] font-mono border ${
                        Math.abs(clip.playbackSpeed - s) < 0.01
                          ? 'bg-studio-accent/25 border-studio-accent/60 text-white'
                          : 'bg-studio-surface border-studio-border text-studio-muted hover:text-studio-text'
                      }`}
                    >
                      {s}×
                    </button>
                  ))}
                </div>
              </div>
            </CollapsibleSection>

            <CollapsibleSection title="Audio" defaultOpen>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-studio-muted text-[11px]">Volume</span>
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
            </CollapsibleSection>

            <CollapsibleSection title="Effects" defaultOpen={false}>
              {clip.effects.length === 0 ? (
                <p className="text-[11px] text-studio-muted">
                  No effects applied to this clip. Effect stack controls expand in Phase 4/5.
                </p>
              ) : (
                <div className="space-y-1">
                  {clip.effects.map((fx) => (
                    <div
                      key={fx.id}
                      className="px-2 py-1 rounded bg-studio-surface border border-studio-border flex items-center justify-between text-[11px]"
                    >
                      <span>{fx.type}</span>
                      <span className="text-[10px] font-mono text-studio-muted">
                        {fx.enabled ? 'ON' : 'OFF'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CollapsibleSection>

            {/* Quick actions */}
            <div className="p-3.5 grid grid-cols-2 gap-2">
              <button
                onClick={duplicateSelectedClip}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-studio-surface hover:bg-studio-hover border border-studio-border py-2 text-xs transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
                Duplicate
              </button>
              <button
                onClick={deleteSelectedClips}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 py-2 text-xs transition-colors"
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
