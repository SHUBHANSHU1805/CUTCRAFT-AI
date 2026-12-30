import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Scissors,
  Undo2,
  Redo2,
  Download,
  Check,
  Loader2,
  AlertCircle,
  PanelLeft,
  PanelRight,
  Sparkles,
  RotateCcw,
  Save,
} from 'lucide-react';
import type { AspectRatio, ProjectDTO } from '@cutcraft/shared';
import { apiRequest } from '../../lib/api';
import { useTimelineStore } from '../../stores/timelineStore';

type OpenMenu = 'file' | 'edit' | 'clip' | 'view' | 'help' | null;

export function CommandBar({
  leftCollapsed,
  rightCollapsed,
  onToggleLeft,
  onToggleRight,
  onResetLayout,
  onOpenAI,
  onOpenExport,
}: {
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onResetLayout: () => void;
  onOpenAI: () => void;
  onOpenExport: () => void;
}) {
  const project = useTimelineStore((s) => s.project);
  const sequence = useTimelineStore((s) => s.sequence);
  const revision = useTimelineStore((s) => s.revision);
  const saveStatus = useTimelineStore((s) => s.saveStatus);
  const saveError = useTimelineStore((s) => s.saveError);
  const undoCount = useTimelineStore((s) => s.undoStack.length);
  const redoCount = useTimelineStore((s) => s.redoStack.length);
  const selectedCount = useTimelineStore((s) => s.selectedClipIds.length);
  const undo = useTimelineStore((s) => s.undo);
  const redo = useTimelineStore((s) => s.redo);
  const splitAtPlayhead = useTimelineStore((s) => s.splitAtPlayhead);
  const duplicateSelectedClip = useTimelineStore((s) => s.duplicateSelectedClip);
  const deleteSelectedClips = useTimelineStore((s) => s.deleteSelectedClips);
  const changeAspectRatio = useTimelineStore((s) => s.changeAspectRatio);
  const saveNow = useTimelineStore((s) => s.saveNow);

  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(project?.name ?? '');

  useEffect(() => {
    setDraftName(project?.name ?? '');
  }, [project?.name]);

  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenu]);

  const commitProjectName = async () => {
    setEditingName(false);
    const trimmed = draftName.trim();
    if (!project || !trimmed || trimmed === project.name) {
      setDraftName(project?.name ?? '');
      return;
    }
    try {
      const updated = await apiRequest<ProjectDTO>(`/projects/${project.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: trimmed }),
      });
      useTimelineStore.setState({ project: updated });
    } catch {
      setDraftName(project.name);
    }
  };

  if (!project || !sequence) return null;

  const MenuItem = ({
    label,
    shortcut,
    disabled,
    danger,
    onClick,
  }: {
    label: string;
    shortcut?: string;
    disabled?: boolean;
    danger?: boolean;
    onClick: () => void;
  }) => (
    <button
      disabled={disabled}
      onClick={() => {
        setOpenMenu(null);
        onClick();
      }}
      className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-6 disabled:opacity-35 disabled:cursor-not-allowed hover:bg-studio-hover ${
        danger ? 'text-red-300' : 'text-studio-text'
      }`}
    >
      <span>{label}</span>
      {shortcut && <span className="font-mono text-[10px] text-studio-muted">{shortcut}</span>}
    </button>
  );

  return (
    <header className="h-[52px] shrink-0 px-2.5 flex items-center justify-between gap-3 bg-studio-bg select-none">
      {/* Left: Brand, Dashboard, Editable title, Menus */}
      <div className="flex items-center gap-2.5 min-w-0">
        <Link
          to="/dashboard"
          title="Back to CUTCRAFT Dashboard"
          className="w-8 h-8 rounded-lg bg-studio-accent/20 border border-studio-accent/45 flex items-center justify-center text-studio-accent-soft hover:bg-studio-accent hover:text-white transition-colors shrink-0"
        >
          <Scissors className="w-4 h-4" />
        </Link>

        <button
          onClick={onToggleLeft}
          title={leftCollapsed ? 'Show left panel' : 'Collapse left panel'}
          className={`p-1.5 rounded-md transition-colors shrink-0 ${
            !leftCollapsed
              ? 'text-studio-text bg-studio-surface'
              : 'text-studio-secondary hover:text-studio-text hover:bg-studio-surface'
          }`}
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div className="min-w-0 flex flex-col justify-center">
          <div className="flex items-center gap-2 min-w-0">
            {editingName ? (
              <input
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={() => void commitProjectName()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void commitProjectName();
                  if (e.key === 'Escape') {
                    setDraftName(project.name);
                    setEditingName(false);
                  }
                }}
                className="bg-studio-surface border border-studio-accent rounded px-1.5 py-0.5 text-[13px] font-semibold text-white focus:outline-none w-44"
              />
            ) : (
              <button
                onClick={() => setEditingName(true)}
                title="Click to rename project"
                className="text-[13px] font-semibold text-studio-text hover:text-white truncate max-w-[180px] text-left leading-tight"
              >
                {project.name}
              </button>
            )}

            {/* Desktop Menus */}
            <div className="hidden lg:flex items-center gap-0.5 text-xs text-studio-secondary ml-1">
              {(['file', 'edit', 'clip', 'view', 'help'] as const).map((menu) => (
                <div key={menu} className="relative" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => setOpenMenu((cur) => (cur === menu ? null : menu))}
                    className={`px-2 py-0.5 rounded capitalize transition-colors ${
                      openMenu === menu
                        ? 'bg-studio-surface text-white'
                        : 'hover:bg-studio-surface/70 hover:text-studio-text'
                    }`}
                  >
                    {menu}
                  </button>
                  {openMenu === menu && (
                    <div className="absolute left-0 top-full mt-1 w-52 rounded-lg bg-studio-elevated border border-studio-border-strong shadow-2xl py-1 z-50">
                      {menu === 'file' && (
                        <>
                          <MenuItem label="Save Timeline" shortcut="Ctrl+S" onClick={() => void saveNow()} />
                          <MenuItem label="Export Video..." shortcut="MP4" onClick={onOpenExport} />
                        </>
                      )}
                      {menu === 'edit' && (
                        <>
                          <MenuItem label="Undo" shortcut="Ctrl+Z" disabled={undoCount === 0} onClick={undo} />
                          <MenuItem label="Redo" shortcut="Ctrl+Shift+Z" disabled={redoCount === 0} onClick={redo} />
                        </>
                      )}
                      {menu === 'clip' && (
                        <>
                          <MenuItem label="Split at Playhead" shortcut="S" onClick={splitAtPlayhead} />
                          <MenuItem label="Duplicate Clip" disabled={selectedCount === 0} onClick={duplicateSelectedClip} />
                          <MenuItem label="Delete Selected" shortcut="Del" disabled={selectedCount === 0} danger onClick={deleteSelectedClips} />
                        </>
                      )}
                      {menu === 'view' && (
                        <>
                          <MenuItem label={leftCollapsed ? 'Show Media Panel' : 'Hide Media Panel'} onClick={onToggleLeft} />
                          <MenuItem label={rightCollapsed ? 'Show Inspector' : 'Hide Inspector'} onClick={onToggleRight} />
                          <MenuItem label="Reset Workspace Layout" onClick={onResetLayout} />
                        </>
                      )}
                      {menu === 'help' && (
                        <div className="px-3 py-2 text-[11px] text-studio-secondary space-y-1">
                          <div><span className="font-mono text-studio-text">Space</span> — Play / Pause</div>
                          <div><span className="font-mono text-studio-text">S</span> — Split at playhead</div>
                          <div><span className="font-mono text-studio-text">Ctrl+Z</span> — Undo</div>
                          <div><span className="font-mono text-studio-text">Del</span> — Delete clip</div>
                          <div><span className="font-mono text-studio-text">Ctrl+Wheel</span> — Zoom timeline</div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-[10px] font-mono text-studio-muted leading-none mt-0.5 tabular-nums">
            {saveStatus === 'saving' ? (
              <span className="inline-flex items-center gap-1 text-studio-accent-soft">
                <Loader2 className="w-2.5 h-2.5 animate-spin" />
                Saving…
              </span>
            ) : saveStatus === 'dirty' ? (
              <span className="inline-flex items-center gap-1 text-studio-warning">
                <Save className="w-2.5 h-2.5" />
                Unsaved
              </span>
            ) : saveStatus === 'error' ? (
              <span className="inline-flex items-center gap-1 text-studio-danger" title={saveError || ''}>
                <AlertCircle className="w-2.5 h-2.5" />
                Sync error
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-studio-success">
                <Check className="w-2.5 h-2.5" />
                Autosaved
              </span>
            )}
            <span>·</span>
            <span>Rev {revision}</span>
          </div>
        </div>
      </div>

      {/* Center: Undo / Redo / Aspect Ratio */}
      <div className="hidden md:flex items-center gap-1.5 shrink-0">
        <button
          onClick={undo}
          disabled={undoCount === 0}
          title="Undo (Ctrl+Z)"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-studio-secondary hover:text-studio-text hover:bg-studio-panel disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
        >
          <Undo2 className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Undo</span>
        </button>
        <button
          onClick={redo}
          disabled={redoCount === 0}
          title="Redo (Ctrl+Shift+Z)"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-studio-secondary hover:text-studio-text hover:bg-studio-panel disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
        >
          <Redo2 className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Redo</span>
        </button>

        <select
          value={sequence.aspectRatio}
          onChange={(e) => changeAspectRatio(e.target.value as AspectRatio)}
          title="Sequence aspect ratio"
          aria-label="Sequence aspect ratio"
          className="ml-1 px-2.5 py-1.5 rounded-lg bg-studio-panel border border-studio-border text-xs font-mono text-studio-text focus:outline-none focus:border-studio-accent"
        >
          <option value="16:9">16:9</option>
          <option value="9:16">9:16</option>
          <option value="1:1">1:1</option>
          <option value="4:5">4:5</option>
        </select>
        <span className="hidden xl:inline px-2 py-1.5 rounded-lg bg-studio-panel/60 border border-studio-border/60 text-[11px] font-mono text-studio-secondary tabular-nums">
          {sequence.resolution.width}×{sequence.resolution.height}
        </span>
      </div>

      {/* Right: AI toggle, Reset, Inspector toggle, Export */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          onClick={onOpenAI}
          title="Open AI Assistant"
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-studio-panel hover:bg-studio-hover border border-studio-border text-xs text-studio-text transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5 text-studio-accent-soft" />
          <span className="hidden xl:inline">AI Agent</span>
        </button>
        <button
          onClick={onResetLayout}
          title="Reset workspace layout"
          className="hidden md:inline-flex p-1.5 rounded-lg text-studio-secondary hover:text-studio-text hover:bg-studio-panel transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={onToggleRight}
          title={rightCollapsed ? 'Show inspector panel' : 'Collapse inspector panel'}
          className={`p-1.5 rounded-lg transition-colors ${
            !rightCollapsed
              ? 'text-studio-text bg-studio-panel border border-studio-border'
              : 'text-studio-secondary hover:text-studio-text hover:bg-studio-panel'
          }`}
        >
          <PanelRight className="w-4 h-4" />
        </button>
        <button
          onClick={onOpenExport}
          title="Export timeline to MP4 (H.264)"
          className="ml-1 inline-flex items-center gap-1.5 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 px-3.5 py-1.5 text-xs font-semibold transition-colors shadow"
        >
          <Download className="w-3.5 h-3.5" />
          Export video
        </button>
      </div>
    </header>
  );
}
