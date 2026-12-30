import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useTimelineStore } from '../stores/timelineStore';
import { CommandBar } from '../components/editor/CommandBar';
import { ToolRail, type EditorToolId } from '../components/editor/ToolRail';
import { ContextualPanel } from '../components/editor/ContextualPanel';
import { PreviewPlayer } from '../components/editor/PreviewPlayer';
import { TimelinePanel } from '../components/editor/TimelinePanel';
import { InspectorPanel } from '../components/editor/InspectorPanel';
import { ExportModal } from '../components/editor/ExportModal';
import { ResizeHandle } from '../components/ui/StudioPrimitives';
import { computeWorkspaceLayout, type WorkspaceLayoutPreferences } from '../lib/workspaceLayout';

const LAYOUT_STORAGE_KEY = 'cutcraft_workspace_layout_v2';

interface WorkspaceLayout {
  leftWidth: number;
  rightWidth: number;
  timelineHeight: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
}

const DEFAULT_LAYOUT: WorkspaceLayout = {
  leftWidth: 300,
  rightWidth: 320,
  timelineHeight: 256,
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
      leftWidth: typeof parsed.leftWidth === 'number' ? clamp(parsed.leftWidth, 216, 440) : DEFAULT_LAYOUT.leftWidth,
      rightWidth: typeof parsed.rightWidth === 'number' ? clamp(parsed.rightWidth, 256, 440) : DEFAULT_LAYOUT.rightWidth,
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
  const project = useTimelineStore((s) => s.project);
  const sequence = useTimelineStore((s) => s.sequence);
  const loading = useTimelineStore((s) => s.loading);
  const error = useTimelineStore((s) => s.error);
  const selectedClipIds = useTimelineStore((s) => s.selectedClipIds);
  const isPlaying = useTimelineStore((s) => s.isPlaying);
  const loadEditor = useTimelineStore((s) => s.loadEditor);
  const reset = useTimelineStore((s) => s.reset);
  const undo = useTimelineStore((s) => s.undo);
  const redo = useTimelineStore((s) => s.redo);
  const splitAtPlayhead = useTimelineStore((s) => s.splitAtPlayhead);
  const deleteSelectedClips = useTimelineStore((s) => s.deleteSelectedClips);
  const setIsPlaying = useTimelineStore((s) => s.setIsPlaying);
  const saveNow = useTimelineStore((s) => s.saveNow);

  const [layout, setLayout] = useState<WorkspaceLayout>(loadLayout);
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [resizingAxis, setResizingAxis] = useState<'left' | 'right' | 'timeline' | null>(null);
  const [activeTool, setActiveTool] = useState<EditorToolId>('media');
  const [inspectorTab, setInspectorTab] = useState<'inspector' | 'ai'>('inspector');
  const [showExport, setShowExport] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    } catch {
      // Ignore storage quota errors
    }
  }, [layout]);

  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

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

  // Reserve 74px for the ToolRail + gutters inside the responsive layout calculator
  const prefs: WorkspaceLayoutPreferences = {
    media: layout.leftWidth,
    inspector: layout.rightWidth,
    timeline: layout.timelineHeight,
    leftCollapsed: layout.leftCollapsed,
    rightCollapsed: layout.rightCollapsed,
  };
  const computed = computeWorkspaceLayout(Math.max(800, viewport.width - 96), viewport.height, prefs);

  const startResize = (axis: 'left' | 'right' | 'timeline') => (e: ReactMouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const initial = { ...computed };
    setResizingAxis(axis);

    const onMove = (ev: MouseEvent) => {
      if (axis === 'left') {
        setLayout((prev) => ({
          ...prev,
          leftWidth: clamp(initial.leftWidth + (ev.clientX - startX), computed.leftBounds.min, computed.leftBounds.max),
        }));
      } else if (axis === 'right') {
        setLayout((prev) => ({
          ...prev,
          rightWidth: clamp(initial.rightWidth - (ev.clientX - startX), computed.rightBounds.min, computed.rightBounds.max),
        }));
      } else {
        setLayout((prev) => ({
          ...prev,
          timelineHeight: clamp(
            initial.timelineHeight - (ev.clientY - startY),
            computed.timelineBounds.min,
            computed.timelineBounds.max,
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

  const openAIInspector = () => {
    setInspectorTab('ai');
    setLayout((prev) => ({ ...prev, rightCollapsed: false }));
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-studio-bg text-studio-text overflow-hidden">
      {/* 1. Top Command Bar */}
      <CommandBar
        leftCollapsed={layout.leftCollapsed}
        rightCollapsed={layout.rightCollapsed}
        onToggleLeft={() => setLayout((prev) => ({ ...prev, leftCollapsed: !prev.leftCollapsed }))}
        onToggleRight={() => setLayout((prev) => ({ ...prev, rightCollapsed: !prev.rightCollapsed }))}
        onResetLayout={() => setLayout(DEFAULT_LAYOUT)}
        onOpenAI={openAIInspector}
        onOpenExport={() => setShowExport(true)}
      />

      {/* 2. Main rounded-panel studio shell */}
      <div className="flex-1 flex flex-col min-h-0 min-w-0 px-2 pb-2 gap-1.5 overflow-hidden">
        {/* Top Row: Tool Rail | Contextual Panel | Program Monitor | Inspector / AI */}
        <div className="flex-1 flex min-h-0 min-w-0 gap-1.5 overflow-hidden">
          <ToolRail
            activeTool={activeTool}
            onSelectTool={(id) => {
              setActiveTool(id);
              if (layout.leftCollapsed) {
                setLayout((prev) => ({ ...prev, leftCollapsed: false }));
              }
            }}
          />

          {!layout.leftCollapsed && (
            <>
              <div
                style={{ width: `${computed.leftWidth}px` }}
                className="shrink-0 min-h-0 min-w-0 rounded-xl bg-studio-panel border border-studio-border overflow-hidden flex"
              >
                <ContextualPanel activeTool={activeTool} onOpenAIInspector={openAIInspector} />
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
                title="Resize left panel (double-click to reset)"
              />
            </>
          )}

          {/* Central Program Monitor */}
          <div className="flex-1 min-w-0 min-h-0 rounded-xl bg-studio-panel border border-studio-border overflow-hidden flex">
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
                title="Resize inspector panel (double-click to reset)"
              />
              <div
                style={{ width: `${computed.rightWidth}px` }}
                className="shrink-0 min-h-0 min-w-0 rounded-xl bg-studio-panel border border-studio-border overflow-hidden flex"
              >
                <InspectorPanel
                  externalTab={inspectorTab}
                  onExternalTabChange={setInspectorTab}
                />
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
          title="Resize timeline height (double-click to reset)"
        />

        {/* 3. Full-width Rounded Multi-Track Timeline */}
        <div
          style={{ height: `${computed.timelineHeight}px` }}
          className="shrink-0 min-h-0 min-w-0 rounded-xl bg-studio-panel border border-studio-border overflow-hidden flex"
        >
          <TimelinePanel />
        </div>
      </div>

      {showExport && <ExportModal onClose={() => setShowExport(false)} />}
    </div>
  );
}
