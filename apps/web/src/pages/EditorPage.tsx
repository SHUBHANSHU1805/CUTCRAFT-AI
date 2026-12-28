import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Undo2,
  Redo2,
  Scissors,
  Trash2,
  Download,
  ZoomIn,
  ZoomOut,
  Check,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import type { AspectRatio } from '@cutcraft/shared';
import { useTimelineStore } from '../stores/timelineStore';
import { MediaPanel } from '../components/editor/MediaPanel';
import { PreviewPlayer } from '../components/editor/PreviewPlayer';
import { TimelinePanel } from '../components/editor/TimelinePanel';
import { InspectorPanel } from '../components/editor/InspectorPanel';

export function EditorPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const {
    project,
    sequence,
    revision,
    loading,
    error,
    saveStatus,
    saveError,
    zoom,
    undoStack,
    redoStack,
    selectedClipIds,
    loadEditor,
    reset,
    undo,
    redo,
    splitAtPlayhead,
    deleteSelectedClips,
    changeAspectRatio,
    setZoom,
    setIsPlaying,
    isPlaying,
    saveNow,
  } = useTimelineStore();

  useEffect(() => {
    if (!projectId) return;
    void loadEditor(projectId);
    return () => reset();
  }, [projectId, loadEditor, reset]);

  // Global editor keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying(!isPlaying);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveNow();
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        splitAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedClipIds.length > 0) {
          e.preventDefault();
          deleteSelectedClips();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPlaying, selectedClipIds, setIsPlaying, undo, redo, splitAtPlayhead, deleteSelectedClips, saveNow]);

  if (loading) {
    return (
      <div className="h-screen bg-studio-bg flex items-center justify-center gap-2 text-sm text-studio-muted">
        <Loader2 className="w-4 h-4 animate-spin" />
        Loading project workspace...
      </div>
    );
  }

  if (error || !project || !sequence) {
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
            <div className="flex items-center gap-1.5 text-[10px] font-mono text-studio-muted">
              <span>Rev {revision}</span>
              <span>·</span>
              {saveStatus === 'saving' ? (
                <span className="inline-flex items-center gap-1 text-indigo-300">
                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                  Saving...
                </span>
              ) : saveStatus === 'dirty' ? (
                <span className="text-amber-300">Unsaved</span>
              ) : saveStatus === 'error' ? (
                <span className="inline-flex items-center gap-1 text-red-300" title={saveError || ''}>
                  <AlertCircle className="w-2.5 h-2.5" />
                  Save failed
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <Check className="w-2.5 h-2.5" />
                  Saved
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={undo}
            disabled={undoStack.length === 0}
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded-md text-studio-text hover:bg-studio-hover disabled:text-studio-muted/40 disabled:cursor-not-allowed"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={redo}
            disabled={redoStack.length === 0}
            title="Redo (Ctrl+Shift+Z)"
            className="p-1.5 rounded-md text-studio-text hover:bg-studio-hover disabled:text-studio-muted/40 disabled:cursor-not-allowed"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <span className="mx-1.5 h-4 w-px bg-studio-border" />
          <button
            onClick={splitAtPlayhead}
            title="Split clip at playhead (S)"
            className="p-1.5 rounded-md text-studio-text hover:bg-studio-hover"
          >
            <Scissors className="w-4 h-4" />
          </button>
          <button
            onClick={deleteSelectedClips}
            disabled={selectedClipIds.length === 0}
            title="Delete selected clip (Del)"
            className="p-1.5 rounded-md text-studio-text hover:bg-studio-hover hover:text-studio-danger disabled:text-studio-muted/40 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <span className="mx-1.5 h-4 w-px bg-studio-border" />
          <select
            value={sequence.aspectRatio}
            onChange={(e) => changeAspectRatio(e.target.value as AspectRatio)}
            className="px-2 py-1 rounded bg-studio-surface border border-studio-border text-xs font-mono focus:outline-none focus:border-studio-accent"
            title="Aspect ratio"
          >
            <option value="16:9">16:9</option>
            <option value="9:16">9:16</option>
            <option value="1:1">1:1</option>
            <option value="4:5">4:5</option>
          </select>
          <span className="px-2 py-1 rounded bg-studio-surface border border-studio-border text-xs font-mono text-studio-muted">
            {sequence.resolution.width}×{sequence.resolution.height}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden sm:flex items-center gap-1 text-studio-muted">
            <button
              onClick={() => setZoom(zoom - 12)}
              className="p-1 rounded hover:bg-studio-hover hover:text-studio-text"
              title="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={10}
              max={200}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-20 accent-indigo-500"
            />
            <button
              onClick={() => setZoom(zoom + 12)}
              className="p-1 rounded hover:bg-studio-hover hover:text-studio-text"
              title="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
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

      {/* Middle 3-column workspace */}
      <div className="flex-1 flex min-h-0">
        <MediaPanel />
        <PreviewPlayer />
        <InspectorPanel />
      </div>

      {/* D. Bottom Multi-Track Timeline */}
      <TimelinePanel />
    </div>
  );
}
