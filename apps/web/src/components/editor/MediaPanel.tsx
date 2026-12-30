import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Film,
  Music,
  Image as ImageIcon,
  Plus,
  Search,
  RefreshCw,
  Grid,
  List,
  Upload,
  ExternalLink,
  Clock,
} from 'lucide-react';
import type { AssetDTO, AssetType } from '@cutcraft/shared';
import { useTimelineStore } from '../../stores/timelineStore';

function formatDuration(sec: number | null): string {
  if (!sec || !Number.isFinite(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

interface ContextMenuState {
  x: number;
  y: number;
  asset: AssetDTO;
}

export function MediaPanel({ initialFilter = 'all' }: { initialFilter?: 'all' | AssetType }) {
  const navigate = useNavigate();
  const { assets, sequence, addClipFromAsset, refreshAssets } = useTimelineStore();
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | AssetType>(initialFilter);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [refreshing, setRefreshing] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [contextMenu]);

  const filtered = assets.filter((a) => {
    const matchesType = typeFilter === 'all' || a.type === typeFilter;
    const matchesQuery = a.displayFilename.toLowerCase().includes(query.trim().toLowerCase());
    return matchesType && matchesQuery;
  });

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshAssets();
    setRefreshing(false);
  };

  const handleContextMenu = (e: ReactMouseEvent, asset: AssetDTO) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, asset });
  };

  const renderIcon = (asset: AssetDTO, size = 'w-4 h-4') => {
    if (asset.type === 'audio') return <Music className={`${size} text-emerald-400`} />;
    if (asset.type === 'image') return <ImageIcon className={`${size} text-amber-400`} />;
    return <Film className={`${size} text-violet-400`} />;
  };

  return (
    <aside className="h-full w-full bg-studio-panel flex flex-col min-h-0 min-w-0 overflow-hidden">
      {/* Header */}
      <div className="h-9 shrink-0 px-3 border-b border-studio-border flex items-center justify-between text-xs font-medium text-studio-muted">
        <span className="inline-flex items-center gap-1.5 text-studio-text">
          <Film className="w-3.5 h-3.5 text-studio-accent-soft" />
          Media
          <span className="font-mono text-[10px] text-studio-muted">({assets.length})</span>
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => void handleRefresh()}
            title="Refresh media list"
            aria-label="Refresh media list"
            className="p-1 rounded hover:bg-studio-hover hover:text-studio-text transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => navigate('/media')}
            title="Import media in Media Library"
            aria-label="Import media"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-studio-accent/20 hover:bg-studio-accent text-violet-300 hover:text-white text-[10px] font-medium transition-colors"
          >
            <Upload className="w-3 h-3" />
            Import
          </button>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="p-2 border-b border-studio-border/70 space-y-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-studio-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search media..."
              className="w-full rounded-md bg-studio-surface border border-studio-border pl-8 pr-2 py-1 text-xs focus:outline-none focus:border-studio-accent"
            />
          </div>
          <div className="inline-flex rounded-md border border-studio-border bg-studio-surface p-0.5 shrink-0">
            <button
              onClick={() => setViewMode('grid')}
              title="Grid view"
              aria-label="Grid view"
              className={`p-1 rounded ${viewMode === 'grid' ? 'bg-studio-elevated text-white' : 'text-studio-muted hover:text-studio-text'}`}
            >
              <Grid className="w-3 h-3" />
            </button>
            <button
              onClick={() => setViewMode('list')}
              title="List view"
              aria-label="List view"
              className={`p-1 rounded ${viewMode === 'list' ? 'bg-studio-elevated text-white' : 'text-studio-muted hover:text-studio-text'}`}
            >
              <List className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto">
          {(['all', 'video', 'audio', 'image'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTypeFilter(t)}
              className={`px-2 py-0.5 rounded-full text-[10px] font-medium capitalize transition-colors border shrink-0 ${
                typeFilter === t
                  ? 'bg-studio-accent/20 border-studio-accent/50 text-violet-200'
                  : 'bg-studio-surface border-studio-border text-studio-muted hover:text-studio-text'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Asset items */}
      <div className="flex-1 overflow-y-auto p-2">
        {filtered.length === 0 ? (
          <div className="p-4 text-center text-xs text-studio-muted space-y-2 mt-6">
            <Film className="w-6 h-6 mx-auto opacity-35" />
            <p>{assets.length === 0 ? 'No uploaded media yet.' : 'No matching assets.'}</p>
            {assets.length === 0 && (
              <Link
                to="/media"
                className="inline-flex items-center gap-1 text-studio-accent-soft hover:underline text-[11px]"
              >
                <Upload className="w-3 h-3" />
                Open Media Library
              </Link>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-2 gap-2">
            {filtered.map((asset) => (
              <div
                key={asset.id}
                draggable
                onDragStart={(e) => {
                  setDraggingId(asset.id);
                  e.dataTransfer.setData('application/cutcraft-asset-id', asset.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onDragEnd={() => setDraggingId(null)}
                onContextMenu={(e) => handleContextMenu(e, asset)}
                onDoubleClick={() => addClipFromAsset(asset)}
                title={`${asset.displayFilename} — Drag onto timeline or double-click to insert`}
                className={`group rounded-lg bg-studio-surface hover:bg-studio-hover border overflow-hidden cursor-grab active:cursor-grabbing transition-colors ${
                  draggingId === asset.id
                    ? 'border-studio-accent opacity-60'
                    : 'border-studio-border hover:border-studio-border-strong'
                }`}
              >
                <div className="relative h-16 bg-studio-bg flex items-center justify-center overflow-hidden">
                  {asset.thumbnailUrl ? (
                    <img
                      src={asset.thumbnailUrl}
                      alt={asset.displayFilename}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    renderIcon(asset, 'w-5 h-5')
                  )}
                  <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 text-[9px] font-mono text-white leading-none">
                    {formatDuration(asset.metadata.duration)}
                  </span>
                  {asset.metadata.width && asset.metadata.height && (
                    <span className="absolute top-1 left-1 rounded bg-black/75 px-1 py-0.5 text-[9px] font-mono text-zinc-200 leading-none">
                      {asset.metadata.height}p
                    </span>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      addClipFromAsset(asset);
                    }}
                    title="Add at playhead"
                    aria-label={`Add ${asset.displayFilename} at playhead`}
                    className="opacity-0 group-hover:opacity-100 absolute bottom-1 left-1 w-5 h-5 rounded bg-studio-accent hover:bg-studio-accent-hover text-white flex items-center justify-center transition-opacity shadow"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
                <div className="p-1.5">
                  <div className="text-[11px] font-medium truncate text-studio-text">
                    {asset.displayFilename}
                  </div>
                  <div className="text-[9px] font-mono text-studio-muted uppercase">
                    {asset.type}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-1">
            {filtered.map((asset) => (
              <div
                key={asset.id}
                draggable
                onDragStart={(e) => {
                  setDraggingId(asset.id);
                  e.dataTransfer.setData('application/cutcraft-asset-id', asset.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onDragEnd={() => setDraggingId(null)}
                onContextMenu={(e) => handleContextMenu(e, asset)}
                onDoubleClick={() => addClipFromAsset(asset)}
                className={`group rounded-md bg-studio-surface/70 hover:bg-studio-hover border p-1.5 flex items-center gap-2 cursor-grab active:cursor-grabbing transition-colors ${
                  draggingId === asset.id ? 'border-studio-accent opacity-60' : 'border-studio-border/80'
                }`}
              >
                <div className="w-11 h-7 rounded bg-studio-bg border border-studio-border shrink-0 overflow-hidden flex items-center justify-center">
                  {asset.thumbnailUrl ? (
                    <img
                      src={asset.thumbnailUrl}
                      alt={asset.displayFilename}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    renderIcon(asset)
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium truncate" title={asset.displayFilename}>
                    {asset.displayFilename}
                  </div>
                  <div className="text-[9px] font-mono text-studio-muted">
                    {formatDuration(asset.metadata.duration)}
                    {asset.metadata.width && asset.metadata.height
                      ? ` · ${asset.metadata.width}×${asset.metadata.height}`
                      : ''}
                  </div>
                </div>
                <button
                  onClick={() => addClipFromAsset(asset)}
                  title="Add clip at playhead"
                  className="p-1 rounded bg-studio-accent/20 text-violet-300 hover:bg-studio-accent hover:text-white transition-colors shrink-0"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right-click context menu */}
      {contextMenu && (
        <div
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          className="fixed z-50 w-44 rounded-lg bg-studio-elevated border border-studio-border-strong shadow-2xl py-1 text-xs"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => {
              addClipFromAsset(contextMenu.asset);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-studio-hover flex items-center gap-2"
          >
            <Plus className="w-3.5 h-3.5 text-studio-accent-soft" />
            Add at playhead
          </button>
          <button
            onClick={() => {
              addClipFromAsset(contextMenu.asset, undefined, sequence?.duration ?? 0);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-studio-hover flex items-center gap-2"
          >
            <Clock className="w-3.5 h-3.5 text-studio-muted" />
            Append to end
          </button>
          <div className="my-1 border-t border-studio-border" />
          <button
            onClick={() => {
              setContextMenu(null);
              navigate('/media');
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-studio-hover flex items-center gap-2 text-studio-muted hover:text-studio-text"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open in Media Library
          </button>
        </div>
      )}
    </aside>
  );
}
