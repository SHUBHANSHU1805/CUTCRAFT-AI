import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Undo2,
  Redo2,
  Play,
  Download,
  Sparkles,
  Film,
  Layers,
  Captions,
  Volume2,
  Sliders,
} from 'lucide-react';
import type { ProjectDTO } from '@cutcraft/shared';
import { apiRequest } from '../lib/api';

export function EditorPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [project, setProject] = useState<ProjectDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    apiRequest<ProjectDTO>(`/projects/${projectId}`)
      .then(setProject)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load project'))
      .finally(() => setLoading(false));
  }, [projectId]);

  if (loading) {
    return (
      <div className="h-screen bg-studio-bg flex items-center justify-center text-sm text-studio-muted">
        Loading project workspace...
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="h-screen bg-studio-bg flex flex-col items-center justify-center gap-3 p-6">
        <p className="text-sm text-red-300">{error || 'Project not found'}</p>
        <Link to="/dashboard" className="text-xs text-studio-accent hover:underline">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-studio-bg text-studio-text overflow-hidden">
      {/* A. Top Toolbar */}
      <header className="h-12 shrink-0 border-b border-studio-border bg-studio-panel px-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/dashboard"
            className="p-1.5 rounded-md text-studio-muted hover:text-studio-text hover:bg-studio-hover"
            title="Back to Dashboard"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <div className="text-sm font-medium truncate">{project.name}</div>
            <div className="text-[10px] text-studio-muted font-mono">
              Rev {project.revision} · Saved
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            disabled
            title="Undo (Phase 3)"
            className="p-1.5 rounded-md text-studio-muted/50 cursor-not-allowed"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            disabled
            title="Redo (Phase 3)"
            className="p-1.5 rounded-md text-studio-muted/50 cursor-not-allowed"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <span className="mx-2 h-4 w-px bg-studio-border" />
          <span className="px-2 py-1 rounded bg-studio-surface border border-studio-border text-xs font-mono">
            {project.aspectRatio}
          </span>
          <span className="px-2 py-1 rounded bg-studio-surface border border-studio-border text-xs font-mono text-studio-muted">
            {project.resolution.width}×{project.resolution.height}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            disabled
            title="Export activates in Phase 4 (FFmpeg Render Worker)"
            className="inline-flex items-center gap-1.5 rounded-lg bg-studio-accent/40 px-3 py-1.5 text-xs font-medium text-white/70 cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
        </div>
      </header>

      {/* Main Middle Area */}
      <div className="flex-1 flex min-h-0">
        {/* B. Left Sidebar */}
        <aside className="w-64 shrink-0 border-r border-studio-border bg-studio-panel flex flex-col">
          <div className="h-9 px-3 border-b border-studio-border flex items-center gap-2 text-xs font-medium text-studio-muted">
            <Film className="w-3.5 h-3.5" />
            Media & Assets
          </div>
          <div className="flex-1 p-4 text-xs text-studio-muted flex flex-col items-center justify-center text-center gap-2">
            <Layers className="w-6 h-6 opacity-50" />
            <p>Project media ingestion, transcripts, and scene index will appear here in Phase 2 & 5.</p>
          </div>
        </aside>

        {/* C. Center Preview */}
        <section className="flex-1 flex flex-col bg-[#08090b] min-w-0">
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="w-full max-w-3xl aspect-video rounded-lg bg-studio-panel border border-studio-border flex flex-col items-center justify-center gap-2 text-studio-muted">
              <Play className="w-10 h-10 opacity-40" />
              <div className="text-xs font-mono">00:00.000 / 00:00.000</div>
              <p className="text-[11px] opacity-70">Preview player wired to active sequence clips in Phase 3.</p>
            </div>
          </div>
        </section>

        {/* E. Right Sidebar */}
        <aside className="w-72 shrink-0 border-l border-studio-border bg-studio-panel flex flex-col">
          <div className="h-9 px-3 border-b border-studio-border flex items-center justify-between text-xs font-medium text-studio-muted">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-studio-accent" />
              AI Assistant & Inspector
            </span>
            <Sliders className="w-3.5 h-3.5" />
          </div>
          <div className="flex-1 p-4 text-xs text-studio-muted flex flex-col justify-between">
            <div className="space-y-2">
              <div className="rounded-lg bg-studio-surface border border-studio-border p-3">
                <div className="text-studio-text font-medium mb-1">Natural-Language Edit Planner</div>
                <p className="text-[11px] leading-relaxed">
                  Phase 5 connects provider-independent LLM planning to the validated timeline operation engine.
                </p>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* D. Bottom Timeline Workspace */}
      <section className="h-60 shrink-0 border-t border-studio-border bg-studio-panel flex flex-col">
        <div className="h-8 px-3 border-b border-studio-border flex items-center justify-between text-[11px] text-studio-muted">
          <span className="font-medium text-studio-text">Multi-Track Timeline</span>
          <span className="font-mono">Phase 3 Interactive Engine Ready</span>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-studio-border/60">
          {[
            { name: 'Video 1', icon: Film },
            { name: 'Overlay / B-Roll', icon: Layers },
            { name: 'Captions', icon: Captions },
            { name: 'Audio 1', icon: Volume2 },
          ].map(({ name, icon: Icon }) => (
            <div key={name} className="h-12 flex">
              <div className="w-40 shrink-0 border-r border-studio-border px-3 flex items-center gap-2 text-xs text-studio-muted bg-studio-surface/40">
                <Icon className="w-3.5 h-3.5" />
                <span className="truncate">{name}</span>
              </div>
              <div className="flex-1 bg-studio-bg/40 relative flex items-center px-3 text-[11px] text-studio-muted/50">
                Drop media here (Phase 2–3)
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
