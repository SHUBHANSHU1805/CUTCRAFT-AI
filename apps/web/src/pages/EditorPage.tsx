import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Undo2,
  Redo2,
  Scissors,
  Trash2,
  Download,
  Check,
  Loader2,
  AlertCircle,
  Save,
} from 'lucide-react';
import type { AspectRatio } from '@cutcraft/shared';
import { useTimelineStore } from '../stores/timelineStore';
import { MediaPanel } from '../components/editor/MediaPanel';
import { PreviewPlayer } from '../components/editor/PreviewPlayer';
import { TimelinePanel } from '../components/editor/TimelinePanel';
import { InspectorPanel } from '../components/editor/InspectorPanel';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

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
    setIsPlaying,
    isPlaying,
    saveNow,
  } = useTimelineStore();

  // Resizable panel dimensions with safe bounds for 1366x768, 1440x900, and 1920x1080
  const [leftWidth, setLeftWidth] = useState(268);
  const [rightWidth, setRightWidth] = useState(288);
  const [timelineHeight, setTimelineHeight] = useState(248);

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

  const startResize = (axis: 'left' | 'right' | 'timeline') => (e: ReactMouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const initialLeft = leftWidth;
    const initialRight = rightWidth;
    const initialTimeline = timelineHeight;

    const onMove = (ev: MouseEvent) => {
      if (axis === 'left') {
        const maxLeft = Math.min(440, window.innerWidth - rightWidth - 360);
        setLeftWidth(clamp(initialLeft + (ev.clientX - startX), 210, Math.max(220, maxLeft)));
      } else if (axis === 'right') {
        const maxRight = Math.min(440, window.innerWidth - leftWidth - 360);
        setRightWidth(clamp(initialRight - (ev.clientX - startX), 240, Math.max(250, maxRight)));
      } else {
        const maxHeight = Math.min(460, window.innerHeight - 280);
        setTimelineHeight(clamp(initialTimeline - (ev.clientY - startY), 180, Math.max(200, maxHeight)));
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
    };

    document.body.style.cursor = axis === 'timeline' ? 'row-resize' : 'col-resize';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  if (loading) {
    return (
      <div className="h-screen bg-studio-bg flex items-center justify-center gap-2 text-sm text-studio-muted">
        <Loader2 className="w-4 h-4 animate-spin text-studio-accent-soft" />
        Loading project workspace...
      </div>
    );
  }

  if (error || !project || !sequence) {
    return (
      <div className="h-screen bg-studio-bg flex flex-col items-center justify-center gap-3 p-6">
        <p className="text-sm text-red-300">{error || 'Project not found'}</p>
        <Link to="/dashboard" className="text-xs text-studio-accent-soft hover:underline">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-studio-bg text-studio-text overflow-hidden">
      {/* A. Top Toolbar */}
      <header className="h-12 shrink-0 border-b border-studio-border bg-studio-panel px-3 flex items-center justify-between gap-3 overflow-hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            to="/dashboard"
            className="p-1.5 rounded-md text-studio-muted hover:text-studio-text hover:bg-studio-hover transition-colors shrink-0"
            title="Back to Dashboard"
            aria-label="Back to Dashboard"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate tracking-tight">{project.name}</div>
            <div className="flex items-center gap-1.5 text-[10px] font-mono text-studio-muted">
              <span>Rev {revision}</span>
              <span>·</span>
              {saveStatus === 'saving' ? (
                <span className="inline-flex items-center gap-1 text-violet-300">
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

        {/* Center quick editing controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={undo}
            disabled={undoStack.length === 0}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="p-1.5 rounded-md text-studio-text hover:bg-studio-hover disabled:text-studio-muted/35 disabled:cursor-not-allowed transition-colors"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={redo}
            disabled={redoStack.length === 0}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            className="p-1.5 rounded-md text-studio-text hover:bg-studio-hover disabled:text-studio-muted/35 disabled:cursor-not-allowed transition-colors"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <span className="mx-1.5 h-4 w-px bg-studio-border" />
          <button
            onClick={splitAtPlayhead}
            title="Split clip at playhead (S)"
            aria-label="Split clip at playhead"
            className="p-1.5 rounded-md text-studio-text hover:bg-studio-hover transition-colors"
          >
            <Scissors className="w-4 h-4" />
          </button>
          <button
            onClick={deleteSelectedClips}
            disabled={selectedClipIds.length === 0}
            title="Delete selected clip (Del)"
            aria-label="Delete selected clip"
            className="p-1.5 rounded-md text-studio-text hover:bg-studio-hover hover:text-studio-danger disabled:text-studio-muted/35 disabled:cursor-not-allowed transition-colors"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <span className="mx-1.5 h-4 w-px bg-studio-border" />
          <select
            value={sequence.aspectRatio}
            onChange={(e) => changeAspectRatio(e.target.value as AspectRatio)}
            className="px-2 py-1 rounded bg-studio-surface border border-studio-border text-xs font-mono focus:outline-none focus:border-studio-accent"
            title="Sequence aspect ratio"
            aria-label="Sequence aspect ratio"
          >
            <option value="16:9">16:9</option>
            <option value="9:16">9:16</option>
            <option value="1:1">1:1</option>
            <option value="4:5">4:5</option>
          </select>
          <span className="hidden lg:inline px-2 py-1 rounded bg-studio-surface border border-studio-border text-[11px] font-mono text-studio-muted">
            {sequence.resolution.width}×{sequence.resolution.height}
          </span>
        </div>

        {/* Right actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => void saveNow()}
            disabled={saveStatus === 'saving' || saveStatus === 'saved'}
            title="Save timeline now (Ctrl+S)"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-md bg-studio-surface hover:bg-studio-hover disabled:opacity-45 border border-studio-border px-2.5 py-1.5 text-xs font-medium text-studio-text transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            Save
          </button>
          <button
            disabled
            title="Export activates in Phase 4 (FFmpeg Render Worker)"
            className="inline-flex items-center gap-1.5 rounded-lg bg-studio-accent/45 px-3 py-1.5 text-xs font-medium text-white/75 cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
        </div>
      </header>

      {/* B + C + E. Middle 3-column workspace (strict min-h-0 / min-w-0 containment) */}
      <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden">
        <div
          style={{ width: `${leftWidth}px` }}
          className="shrink-0 min-h-0 min-w-0 overflow-hidden flex"
        >
          <MediaPanel />
        </div>

        {/* Left resize handle */}
        <div
          onMouseDown={startResize('left')}
          title="Drag to resize media panel"
          className="w-1 shrink-0 bg-studio-border hover:bg-studio-accent/70 cursor-col-resize transition-colors"
        />

        <div className="flex-1 min-w-0 min-h-0 overflow-hidden flex">
          <PreviewPlayer />
        </div>

        {/* Right resize handle */}
        <div
          onMouseDown={startResize('right')}
          title="Drag to resize inspector panel"
          className="w-1 shrink-0 bg-studio-border hover:bg-studio-accent/70 cursor-col-resize transition-colors"
        />

        <div
          style={{ width: `${rightWidth}px` }}
          className="shrink-0 min-h-0 min-w-0 overflow-hidden flex"
        >
          <InspectorPanel />
        </div>
      </div>

      {/* Horizontal timeline resize handle */}
      <div
        onMouseDown={startResize('timeline')}
        title="Drag to resize timeline height"
        className="h-1 shrink-0 bg-studio-border hover:bg-studio-accent/70 cursor-row-resize transition-colors"
      />

      {/* D. Bottom Multi-Track Timeline */}
      <div
        style={{ height: `${timelineHeight}px` }}
        className="shrink-0 min-h-0 min-w-0 overflow-hidden flex"
      >
        <TimelinePanel />
      </div>
    </div>
  );
}
