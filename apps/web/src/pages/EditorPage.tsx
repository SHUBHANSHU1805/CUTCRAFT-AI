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
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
} from 'lucide-react';
import type { AspectRatio } from '@cutcraft/shared';
import { useTimelineStore } from '../stores/timelineStore';
import { MediaPanel } from '../components/editor/MediaPanel';
import { PreviewPlayer } from '../components/editor/PreviewPlayer';
import { TimelinePanel } from '../components/editor/TimelinePanel';
import { InspectorPanel } from '../components/editor/InspectorPanel';
import { ExportModal } from '../components/editor/ExportModal';
import { PanelButton, ResizeHandle } from '../components/ui/StudioPrimitives';
import { computeWorkspaceLayout, type WorkspaceLayoutPreferences } from '../lib/workspaceLayout';

const LAYOUT_STORAGE_KEY = 'cutcraft_workspace_layout_v1';

interface WorkspaceLayout {
  leftWidth: number;
  rightWidth: number;
  timelineHeight: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
}

const DEFAULT_LAYOUT: WorkspaceLayout = {
  leftWidth: 268,
  rightWidth: 292,
  timelineHeight: 248,
  leftCollapsed: false,
  rightCollapsed: false,
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function loadLayout(): WorkspaceLayout {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<WorkspaceLayout>;
    return {
      leftWidth: typeof parsed.leftWidth === 'number' ? clamp(parsed.leftWidth, 210, 440) : DEFAULT_LAYOUT.leftWidth,
      rightWidth: typeof parsed.rightWidth === 'number' ? clamp(parsed.rightWidth, 240, 440) : DEFAULT_LAYOUT.rightWidth,
      timelineHeight:
        typeof parsed.timelineHeight === 'number'
          ? clamp(parsed.timelineHeight, 180, 460)
          : DEFAULT_LAYOUT.timelineHeight,
      leftCollapsed: Boolean(parsed.leftCollapsed),
      rightCollapsed: Boolean(parsed.rightCollapsed),
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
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

  const [layout, setLayout] = useState<WorkspaceLayout>(loadLayout);
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [resizingAxis, setResizingAxis] = useState<'left' | 'right' | 'timeline' | null>(null);
  const [showExport, setShowExport] = useState(false);

  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const prefs: WorkspaceLayoutPreferences = {
    media: layout.leftWidth,
    inspector: layout.rightWidth,
    timeline: layout.timelineHeight,
    leftCollapsed: layout.leftCollapsed,
    rightCollapsed: layout.rightCollapsed,
  };
  const computed = computeWorkspaceLayout(viewport.width, viewport.height, prefs);

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    } catch {
      // Ignore storage quota errors
    }
  }, [layout]);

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
    const initial = { ...layout };
    setResizingAxis(axis);

    const onMove = (ev: MouseEvent) => {
      if (axis === 'left') {
        const rightUsed = initial.rightCollapsed ? 0 : initial.rightWidth;
        const maxLeft = Math.min(440, window.innerWidth - rightUsed - 360);
        setLayout((prev) => ({
          ...prev,
          leftWidth: clamp(initial.leftWidth + (ev.clientX - startX), 210, Math.max(220, maxLeft)),
        }));
      } else if (axis === 'right') {
        const leftUsed = initial.leftCollapsed ? 0 : initial.leftWidth;
        const maxRight = Math.min(440, window.innerWidth - leftUsed - 360);
        setLayout((prev) => ({
          ...prev,
          rightWidth: clamp(initial.rightWidth - (ev.clientX - startX), 240, Math.max(250, maxRight)),
        }));
      } else {
        const maxHeight = Math.min(460, window.innerHeight - 280);
        setLayout((prev) => ({
          ...prev,
          timelineHeight: clamp(
            initial.timelineHeight - (ev.clientY - startY),
            180,
            Math.max(200, maxHeight),
          ),
        }));
      }
    };

    const onUp = () => {
      setResizingAxis(null);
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
      <div className="h-screen bg-studio-bg flex items-center justify-center gap-2 text-sm text-studio-secondary">
        <Loader2 className="w-4 h-4 animate-spin text-studio-accent" />
        Loading project workspace...
      </div>
    );
  }

  if (error || !project || !sequence) {
    return (
      <div className="h-screen bg-studio-bg flex flex-col items-center justify-center gap-3 p-6">
        <p className="text-sm text-studio-danger">{error || 'Project not found'}</p>
        <Link to="/dashboard" className="text-xs text-studio-accent-soft hover:underline">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-studio-bg text-studio-text overflow-hidden">
      {/* Global Project Toolbar */}
      <header className="h-12 shrink-0 border-b border-studio-border bg-studio-panel px-3 flex items-center justify-between gap-3 overflow-hidden">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            to="/dashboard"
            className="p-1.5 rounded-md text-studio-secondary hover:text-studio-text hover:bg-studio-elevated transition-colors shrink-0"
            title="Back to Dashboard"
            aria-label="Back to Dashboard"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <PanelButton
            onClick={() => setLayout((prev) => ({ ...prev, leftCollapsed: !prev.leftCollapsed }))}
            title={layout.leftCollapsed ? 'Show Media Panel' : 'Collapse Media Panel'}
            aria-label={layout.leftCollapsed ? 'Show Media Panel' : 'Collapse Media Panel'}
            className="p-1.5 shrink-0"
          >
            {layout.leftCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </PanelButton>
          <span className="h-4 w-px bg-studio-border shrink-0" />
          <div className="min-w-0">
            <div className="text-[13px] font-semibold truncate tracking-tight leading-tight">
              {project.name}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] font-mono text-studio-muted tabular-nums">
              <span>Rev {revision}</span>
              <span>·</span>
              {saveStatus === 'saving' ? (
                <span className="inline-flex items-center gap-1 text-studio-accent-soft">
                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                  Saving...
                </span>
              ) : saveStatus === 'dirty' ? (
                <span className="text-studio-warning">Unsaved</span>
              ) : saveStatus === 'error' ? (
                <span className="inline-flex items-center gap-1 text-studio-danger" title={saveError || ''}>
                  <AlertCircle className="w-2.5 h-2.5" />
                  Save failed
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-studio-success">
                  <Check className="w-2.5 h-2.5" />
                  Saved
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Center quick editing controls */}
        <div className="flex items-center gap-1 shrink-0">
          <PanelButton
            onClick={undo}
            disabled={undoStack.length === 0}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="p-1.5"
          >
            <Undo2 className="w-4 h-4" />
          </PanelButton>
          <PanelButton
            onClick={redo}
            disabled={redoStack.length === 0}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            className="p-1.5"
          >
            <Redo2 className="w-4 h-4" />
          </PanelButton>
          <span className="mx-1.5 h-4 w-px bg-studio-border" />
          <PanelButton
            onClick={splitAtPlayhead}
            title="Split clip at playhead (S)"
            aria-label="Split clip at playhead"
            className="p-1.5"
          >
            <Scissors className="w-4 h-4" />
          </PanelButton>
          <PanelButton
            onClick={deleteSelectedClips}
            disabled={selectedClipIds.length === 0}
            title="Delete selected clip (Del)"
            aria-label="Delete selected clip"
            className="p-1.5 hover:text-studio-danger"
          >
            <Trash2 className="w-4 h-4" />
          </PanelButton>
          <span className="mx-1.5 h-4 w-px bg-studio-border" />
          <select
            value={sequence.aspectRatio}
            onChange={(e) => changeAspectRatio(e.target.value as AspectRatio)}
            className="px-2 py-1 rounded-md bg-studio-surface border border-studio-border text-xs font-mono text-studio-text focus:outline-none focus:border-studio-accent"
            title="Sequence aspect ratio"
            aria-label="Sequence aspect ratio"
          >
            <option value="16:9">16:9</option>
            <option value="9:16">9:16</option>
            <option value="1:1">1:1</option>
            <option value="4:5">4:5</option>
          </select>
          <span className="hidden lg:inline px-2 py-1 rounded-md bg-studio-surface border border-studio-border text-[11px] font-mono text-studio-secondary tabular-nums">
            {sequence.resolution.width}×{sequence.resolution.height}
          </span>
        </div>

        {/* Right actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <PanelButton
            onClick={() => setLayout(DEFAULT_LAYOUT)}
            title="Reset workspace layout"
            aria-label="Reset workspace layout"
            className="p-1.5 hidden md:inline-flex"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </PanelButton>
          <PanelButton
            onClick={() => setLayout((prev) => ({ ...prev, rightCollapsed: !prev.rightCollapsed }))}
            title={layout.rightCollapsed ? 'Show Inspector Panel' : 'Collapse Inspector Panel'}
            aria-label={layout.rightCollapsed ? 'Show Inspector Panel' : 'Collapse Inspector Panel'}
            className="p-1.5"
          >
            {layout.rightCollapsed ? (
              <PanelRightOpen className="w-4 h-4" />
            ) : (
              <PanelRightClose className="w-4 h-4" />
            )}
          </PanelButton>
          <span className="mx-0.5 h-4 w-px bg-studio-border" />
          <PanelButton
            variant="surface"
            onClick={() => void saveNow()}
            disabled={saveStatus === 'saving' || saveStatus === 'saved'}
            title="Save timeline now (Ctrl+S)"
            className="hidden sm:inline-flex gap-1.5 px-2.5 py-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            Save
          </PanelButton>
          <button
            onClick={() => setShowExport(true)}
            title="Export timeline to MP4 (H.264)"
            className="inline-flex items-center gap-1.5 rounded-md bg-studio-accent hover:bg-studio-accent-hover px-3 py-1.5 text-xs font-medium text-white transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
        </div>
      </header>

      {/* Middle 3-column workspace (strict min-h-0 / min-w-0 containment) */}
      <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden">
        {!layout.leftCollapsed && (
          <>
            <div
              style={{ width: `${computed.leftWidth}px` }}
              className="shrink-0 min-h-0 min-w-0 overflow-hidden flex"
            >
              <MediaPanel />
            </div>
            <ResizeHandle
              orientation="vertical"
              active={resizingAxis === 'left'}
              valueNow={computed.leftWidth}
              valueMin={computed.leftBounds.min}
              valueMax={computed.leftBounds.max}
              onMouseDown={startResize('left')}
              onDoubleClick={() => setLayout((prev) => ({ ...prev, leftWidth: DEFAULT_LAYOUT.leftWidth }))}
              onKeyboardStep={(delta) =>
                setLayout((prev) => ({
                  ...prev,
                  leftWidth:
                    delta === 'reset'
                      ? DEFAULT_LAYOUT.leftWidth
                      : delta === 'min'
                        ? computed.leftBounds.min
                        : delta === 'max'
                          ? computed.leftBounds.max
                          : clamp(computed.leftWidth + delta, computed.leftBounds.min, computed.leftBounds.max),
                }))
              }
              title="Drag or use arrow keys to resize media panel (double-click to reset)"
            />
          </>
        )}

        <div className="flex-1 min-w-0 min-h-0 overflow-hidden flex">
          <PreviewPlayer />
        </div>

        {!layout.rightCollapsed && (
          <>
            <ResizeHandle
              orientation="vertical"
              active={resizingAxis === 'right'}
              valueNow={computed.rightWidth}
              valueMin={computed.rightBounds.min}
              valueMax={computed.rightBounds.max}
              onMouseDown={startResize('right')}
              onDoubleClick={() => setLayout((prev) => ({ ...prev, rightWidth: DEFAULT_LAYOUT.rightWidth }))}
              onKeyboardStep={(delta) =>
                setLayout((prev) => ({
                  ...prev,
                  rightWidth:
                    delta === 'reset'
                      ? DEFAULT_LAYOUT.rightWidth
                      : delta === 'min'
                        ? computed.rightBounds.min
                        : delta === 'max'
                          ? computed.rightBounds.max
                          : clamp(computed.rightWidth - delta, computed.rightBounds.min, computed.rightBounds.max),
                }))
              }
              title="Drag or use arrow keys to resize inspector panel (double-click to reset)"
            />
            <div
              style={{ width: `${computed.rightWidth}px` }}
              className="shrink-0 min-h-0 min-w-0 overflow-hidden flex"
            >
              <InspectorPanel />
            </div>
          </>
        )}
      </div>

      <ResizeHandle
        orientation="horizontal"
        active={resizingAxis === 'timeline'}
        valueNow={computed.timelineHeight}
        valueMin={computed.timelineBounds.min}
        valueMax={computed.timelineBounds.max}
        onMouseDown={startResize('timeline')}
        onDoubleClick={() => setLayout((prev) => ({ ...prev, timelineHeight: DEFAULT_LAYOUT.timelineHeight }))}
        onKeyboardStep={(delta) =>
          setLayout((prev) => ({
            ...prev,
            timelineHeight:
              delta === 'reset'
                ? DEFAULT_LAYOUT.timelineHeight
                : delta === 'min'
                  ? computed.timelineBounds.min
                  : delta === 'max'
                    ? computed.timelineBounds.max
                    : clamp(computed.timelineHeight - delta, computed.timelineBounds.min, computed.timelineBounds.max),
          }))
        }
        title="Drag or use arrow keys to resize timeline height (double-click to reset)"
      />

      {/* Bottom Multi-Track Timeline */}
      <div
        style={{ height: `${computed.timelineHeight}px` }}
        className="shrink-0 min-h-0 min-w-0 overflow-hidden flex"
      >
        <TimelinePanel />
      </div>

      {showExport && <ExportModal onClose={() => setShowExport(false)} />}
    </div>
  );
}
