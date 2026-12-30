import { useEffect, useState, type ReactNode } from 'react';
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
  Loader2,
  Check,
  X,
  AlertTriangle,
} from 'lucide-react';
import type { AISessionDTO, EditOperation, SequenceState } from '@cutcraft/shared';
import { apiRequest } from '../../lib/api';
import { useTimelineStore } from '../../stores/timelineStore';
import { StudioSlider } from '../ui/StudioPrimitives';

const SUGGESTED_COMMANDS = [
  'Remove the first 10 seconds',
  'Convert the sequence to 9:16',
  'Mute the audio track',
  'Speed up the first clip to 1.5x',
  'Duplicate the selected clip',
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

export function InspectorPanel({
  externalTab,
  onExternalTabChange,
}: {
  externalTab?: 'inspector' | 'ai';
  onExternalTabChange?: (tab: 'inspector' | 'ai') => void;
} = {}) {
  const {
    project,
    sequence,
    revision,
    selectedClipIds,
    undoStack,
    saveStatus,
    saveNow,
    applyServerSequence,
    changeClipVolume,
    toggleMuteClip,
    changeClipSpeed,
    changeAspectRatio,
    addTrack,
    duplicateSelectedClip,
    deleteSelectedClips,
    updateClipTransform,
  } = useTimelineStore();

  const [internalTab, setInternalTab] = useState<'inspector' | 'ai'>('inspector');
  const tab = externalTab ?? internalTab;
  const setTab = (next: 'inspector' | 'ai') => {
    setInternalTab(next);
    onExternalTabChange?.(next);
  };
  const [prompt, setPrompt] = useState('');
  const [planning, setPlanning] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [activePlan, setActivePlan] = useState<AISessionDTO | null>(null);
  const [selectedOpIndices, setSelectedOpIndices] = useState<number[]>([]);
  const [aiHistory, setAiHistory] = useState<AISessionDTO[]>([]);

  useEffect(() => {
    if (tab !== 'ai' || !project) return;
    void apiRequest<AISessionDTO[]>(`/projects/${project.id}/ai/history`)
      .then(setAiHistory)
      .catch(() => undefined);
  }, [tab, project]);

  const clip =
    selectedClipIds.length > 0
      ? sequence?.clips.find((c) => c.id === selectedClipIds[0]) ?? null
      : null;

  const handlePlan = async () => {
    if (!project || !prompt.trim() || planning) return;
    setPlanning(true);
    setAiError(null);
    try {
      if (saveStatus === 'dirty') {
        await saveNow();
      }
      const session = await apiRequest<AISessionDTO>(`/projects/${project.id}/ai/plan`, {
        method: 'POST',
        body: JSON.stringify({ prompt: prompt.trim() }),
      });
      setActivePlan(session);
      setSelectedOpIndices(session.operations.map((o) => o.index));
      setAiHistory((prev) => [session, ...prev.filter((s) => s.id !== session.id)]);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate AI edit plan');
    } finally {
      setPlanning(false);
    }
  };

  const handleApprovePlan = async () => {
    if (!project || !activePlan || selectedOpIndices.length === 0) return;
    setExecuting(true);
    setAiError(null);
    try {
      const res = await apiRequest<{
        session: AISessionDTO;
        revision: number;
        sequence: SequenceState;
        inverse: EditOperation[];
      }>(`/projects/${project.id}/ai/execute`, {
        method: 'POST',
        body: JSON.stringify({
          sessionId: activePlan.id,
          baseRevision: activePlan.baseRevision,
          operationIndices: selectedOpIndices,
        }),
      });

      const approvedOps = activePlan.operations
        .filter((o) => selectedOpIndices.includes(o.index))
        .map((o) => o.operation);

      applyServerSequence({
        sequence: res.sequence,
        revision: res.revision,
        label: `AI: ${activePlan.summary.slice(0, 42)}`,
        forward: approvedOps,
        inverse: res.inverse,
      });

      setActivePlan(null);
      setSelectedOpIndices([]);
      setPrompt('');
      setAiHistory((prev) => prev.map((s) => (s.id === res.session.id ? res.session : s)));
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to apply AI plan');
    } finally {
      setExecuting(false);
    }
  };

  const handleRejectPlan = async () => {
    if (!project || !activePlan) return;
    try {
      const rejected = await apiRequest<AISessionDTO>(
        `/projects/${project.id}/ai/${activePlan.id}/reject`,
        { method: 'POST' },
      );
      setAiHistory((prev) => prev.map((s) => (s.id === rejected.id ? rejected : s)));
    } catch {
      // Clear local preview even if network fails
    }
    setActivePlan(null);
    setSelectedOpIndices([]);
  };

  const toggleOpIndex = (idx: number) => {
    setSelectedOpIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b),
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
              <div className="rounded-lg bg-studio-surface border border-studio-border p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-studio-text font-medium text-[11px]">
                    <Wand2 className="w-3.5 h-3.5 text-studio-accent-soft" />
                    AI Edit Planner
                  </span>
                  <span className="font-mono text-[9px] text-studio-muted">Rev {revision}</span>
                </div>
                <p className="text-[11px] text-studio-secondary leading-relaxed">
                  Describe edits in plain English. Plans are schema-validated and dry-run against
                  your timeline before you approve.
                </p>
              </div>

              {aiError && (
                <div className="rounded-lg bg-red-500/10 border border-red-500/35 p-2.5 text-[11px] text-red-200 leading-relaxed flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-400" />
                  <span>{aiError}</span>
                </div>
              )}

              {/* Active Structured Edit Plan Preview Card */}
              {activePlan && (
                <div className="rounded-lg bg-studio-surface border border-studio-accent/50 overflow-hidden shadow-lg">
                  <div className="px-3 py-2 border-b border-studio-border bg-studio-accent/15 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-white">Proposed Edit Plan</span>
                    <span className="text-[9px] font-mono text-violet-200 uppercase">
                      {activePlan.provider}
                    </span>
                  </div>
                  <div className="p-3 space-y-2.5">
                    <p className="text-[11px] text-studio-text leading-relaxed">
                      {activePlan.summary}
                    </p>
                    <div className="space-y-1.5">
                      {activePlan.operations.map((op) => {
                        const checked = selectedOpIndices.includes(op.index);
                        return (
                          <label
                            key={op.index}
                            className={`flex items-start gap-2 p-2 rounded-md border cursor-pointer transition-colors ${
                              checked
                                ? 'bg-studio-elevated border-studio-accent/40'
                                : 'bg-studio-bg/50 border-studio-border opacity-60'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleOpIndex(op.index)}
                              className="mt-0.5 accent-violet-500"
                            />
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="text-[11px] text-studio-text leading-tight">
                                {op.description}
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[9px] text-studio-muted">
                                  {op.type}
                                </span>
                                {op.destructive && (
                                  <span className="text-[9px] font-mono text-amber-300 bg-amber-500/15 border border-amber-500/30 px-1 rounded">
                                    destructive
                                  </span>
                                )}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        onClick={() => void handleRejectPlan()}
                        disabled={executing}
                        className="inline-flex items-center justify-center gap-1 py-1.5 rounded-md border border-studio-border bg-studio-bg hover:bg-studio-elevated text-studio-secondary text-[11px]"
                      >
                        <X className="w-3.5 h-3.5" />
                        Reject
                      </button>
                      <button
                        onClick={() => void handleApprovePlan()}
                        disabled={executing || selectedOpIndices.length === 0}
                        className="inline-flex items-center justify-center gap-1 py-1.5 rounded-md bg-studio-accent hover:bg-studio-accent-hover disabled:opacity-45 text-white font-medium text-[11px]"
                      >
                        {executing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        Approve ({selectedOpIndices.length})
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Suggested commands */}
              {!activePlan && (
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
                          setAiError(null);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-md bg-studio-surface/70 hover:bg-studio-hover border border-studio-border text-[11px] text-studio-text transition-colors"
                      >
                        {cmd}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* History */}
              <div className="space-y-2 pt-2 border-t border-studio-border/60">
                <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-studio-muted">
                  <History className="w-3 h-3" />
                  AI & Undo History ({aiHistory.length + undoStack.length})
                </div>
                {aiHistory.length === 0 && undoStack.length === 0 ? (
                  <p className="text-[11px] text-studio-muted/70">No operations recorded yet.</p>
                ) : (
                  <div className="space-y-1 max-h-40 overflow-y-auto">
                    {aiHistory.slice(0, 5).map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between px-2 py-1 rounded bg-studio-surface/60 border border-studio-border/60 text-[10px]"
                      >
                        <span className="truncate text-studio-text">{s.prompt}</span>
                        <span className="font-mono text-studio-muted shrink-0 ml-2 capitalize">
                          {s.status}
                        </span>
                      </div>
                    ))}
                    {undoStack
                      .slice()
                      .reverse()
                      .slice(0, 5)
                      .map((entry, idx) => (
                        <div
                          key={`${entry.label}-${idx}`}
                          className="flex items-center justify-between px-2 py-1 rounded bg-studio-surface/40 border border-studio-border/40 text-[10px]"
                        >
                          <span className="truncate text-studio-secondary">{entry.label}</span>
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
                    if (e.key === 'Enter') void handlePlan();
                  }}
                  placeholder="Describe an edit..."
                  className="flex-1 min-w-0 rounded-lg bg-studio-surface border border-studio-border px-2.5 py-1.5 text-xs focus:outline-none focus:border-studio-accent"
                />
                <button
                  onClick={() => void handlePlan()}
                  disabled={!prompt.trim() || planning}
                  title="Generate AI edit plan"
                  aria-label="Generate AI edit plan"
                  className="p-2 rounded-lg bg-studio-accent hover:bg-studio-accent-hover disabled:opacity-40 text-white transition-colors shrink-0"
                >
                  {planning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>
        ) : selectedClipIds.length > 1 ? (
          <div className="p-4 space-y-4">
            <div className="rounded-lg bg-studio-surface border border-studio-border p-3.5 space-y-1">
              <div className="text-xs font-semibold text-white">
                {selectedClipIds.length} clips selected
              </div>
              <p className="text-[11px] text-studio-secondary">
                Use batch actions below or select a single clip to edit individual transform, speed, and audio properties.
              </p>
            </div>
            <button
              onClick={deleteSelectedClips}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 py-2 text-xs transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete {selectedClipIds.length} Selected Clips
            </button>
          </div>
        ) : !clip && sequence ? (
          <div>
            <div className="px-3.5 py-3 border-b border-studio-border bg-studio-surface/35 flex items-center justify-between">
              <div>
                <div className="text-studio-text font-semibold text-xs">{sequence.name}</div>
                <div className="text-[10px] font-mono text-studio-muted mt-0.5 tabular-nums">
                  Sequence Properties
                </div>
              </div>
              <span className="rounded-full bg-studio-surface border border-studio-border px-2 py-0.5 text-[10px] font-mono text-studio-secondary tabular-nums">
                {sequence.duration.toFixed(2)}s
              </span>
            </div>

            <CollapsibleSection title="Canvas" defaultOpen>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-studio-secondary">
                  <span>Aspect Ratio</span>
                  <select
                    value={sequence.aspectRatio}
                    onChange={(e) => changeAspectRatio(e.target.value as '16:9' | '9:16' | '1:1' | '4:5')}
                    className="px-2 py-1 rounded bg-studio-surface border border-studio-border text-[11px] font-mono text-studio-text focus:outline-none focus:border-studio-accent"
                  >
                    <option value="16:9">16:9</option>
                    <option value="9:16">9:16</option>
                    <option value="1:1">1:1</option>
                    <option value="4:5">4:5</option>
                  </select>
                </div>
                <div className="flex items-center justify-between text-[11px] text-studio-secondary">
                  <span>Resolution</span>
                  <span className="font-mono text-studio-text tabular-nums">
                    {sequence.resolution.width} × {sequence.resolution.height}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-studio-secondary">
                  <span>Frame Rate</span>
                  <span className="font-mono text-studio-text tabular-nums">
                    {sequence.frameRate} fps
                  </span>
                </div>
              </div>
            </CollapsibleSection>

            <CollapsibleSection title="Timeline Summary" defaultOpen>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-studio-surface border border-studio-border p-2.5">
                  <div className="text-[10px] font-mono text-studio-muted">TRACKS</div>
                  <div className="text-base font-semibold font-mono text-studio-text tabular-nums mt-0.5">
                    {sequence.tracks.length}
                  </div>
                </div>
                <div className="rounded-lg bg-studio-surface border border-studio-border p-2.5">
                  <div className="text-[10px] font-mono text-studio-muted">CLIPS</div>
                  <div className="text-base font-semibold font-mono text-studio-text tabular-nums mt-0.5">
                    {sequence.clips.length}
                  </div>
                </div>
              </div>
            </CollapsibleSection>

            <CollapsibleSection title="Quick Actions" defaultOpen>
              <div className="space-y-1.5">
                <button
                  onClick={() => addTrack('video')}
                  className="w-full py-1.5 px-2.5 rounded-md bg-studio-surface hover:bg-studio-hover border border-studio-border text-left text-[11px] text-studio-text transition-colors"
                >
                  + Add Video Track
                </button>
                <button
                  onClick={() => addTrack('audio')}
                  className="w-full py-1.5 px-2.5 rounded-md bg-studio-surface hover:bg-studio-hover border border-studio-border text-left text-[11px] text-studio-text transition-colors"
                >
                  + Add Audio Track
                </button>
                <button
                  onClick={() => setTab('ai')}
                  className="w-full py-1.5 px-2.5 rounded-md bg-studio-accent/15 hover:bg-studio-accent/25 border border-studio-accent/40 text-left text-[11px] text-violet-200 transition-colors inline-flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Open AI Assistant
                </button>
              </div>
            </CollapsibleSection>

            <p className="px-3.5 py-2 text-[10px] text-studio-muted leading-relaxed">
              Select any clip on the timeline to inspect its transform, speed, audio, and effects.
            </p>
          </div>
        ) : !clip ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-studio-muted gap-2 p-6">
            <Sliders className="w-6 h-6 opacity-40" />
            <p className="text-xs">Select a clip on the timeline to inspect its properties.</p>
          </div>
        ) : (
          <div>
            {/* Clip summary */}
            <div className="px-3.5 py-3 border-b border-studio-border bg-studio-surface/30">
              <div className="text-studio-text font-semibold truncate">{clip.label}</div>
              <div className="text-[10px] font-mono text-studio-muted mt-0.5 tabular-nums">
                TL {clip.timelineStart.toFixed(2)}s – {clip.timelineEnd.toFixed(2)}s · SRC{' '}
                {clip.sourceStart.toFixed(2)}s – {clip.sourceEnd.toFixed(2)}s
              </div>
            </div>

            <CollapsibleSection title="Transform" defaultOpen>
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

              <div className="space-y-1">
                <div className="flex justify-between text-studio-muted text-[11px]">
                  <span>Scale</span>
                  <span className="font-mono text-studio-text tabular-nums">{Math.round(clip.transform.scale * 100)}%</span>
                </div>
                <StudioSlider
                  min={0.2}
                  max={3}
                  step={0.05}
                  value={clip.transform.scale}
                  onChange={(v) => updateClipTransform(clip.id, { scale: v })}
                  ariaLabel="Scale"
                  className="w-full"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-studio-muted text-[11px]">
                  <span>Rotation</span>
                  <span className="font-mono text-studio-text tabular-nums">{clip.transform.rotation}°</span>
                </div>
                <StudioSlider
                  min={-180}
                  max={180}
                  step={1}
                  value={clip.transform.rotation}
                  onChange={(v) => updateClipTransform(clip.id, { rotation: v })}
                  ariaLabel="Rotation"
                  className="w-full"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-studio-muted text-[11px]">
                  <span>Opacity</span>
                  <span className="font-mono text-studio-text tabular-nums">{Math.round(clip.transform.opacity * 100)}%</span>
                </div>
                <StudioSlider
                  min={0}
                  max={1}
                  step={0.05}
                  value={clip.transform.opacity}
                  onChange={(v) => updateClipTransform(clip.id, { opacity: v })}
                  ariaLabel="Opacity"
                  className="w-full"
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
                  <span className="font-mono text-studio-text tabular-nums">{clip.playbackSpeed.toFixed(2)}×</span>
                </div>
                <StudioSlider
                  min={0.25}
                  max={4}
                  step={0.05}
                  value={clip.playbackSpeed}
                  onChange={(v) => changeClipSpeed(clip.id, v)}
                  ariaLabel="Playback speed"
                  className="w-full"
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
                <StudioSlider
                  min={0}
                  max={2}
                  step={0.05}
                  value={clip.volume}
                  onChange={(v) => changeClipVolume(clip.id, v)}
                  accent="emerald"
                  ariaLabel="Clip volume"
                  className="w-full"
                />
              </div>
            </CollapsibleSection>

            <CollapsibleSection title="Effects" defaultOpen={false}>
              {clip.effects.length === 0 ? (
                <p className="text-[11px] text-studio-muted">
                  No effects applied to this clip. Effect stack controls expand in a future phase.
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
