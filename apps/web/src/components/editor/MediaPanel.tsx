import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Film, Music, Image as ImageIcon, Plus, Search, RefreshCw } from 'lucide-react';
import type { AssetDTO } from '@cutcraft/shared';
import { useTimelineStore } from '../../stores/timelineStore';

function formatDuration(sec: number | null): string {
  if (!sec || !Number.isFinite(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function MediaPanel() {
  const { assets, addClipFromAsset, refreshAssets } = useTimelineStore();
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const filtered = assets.filter((a) =>
    a.displayFilename.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshAssets();
    setRefreshing(false);
  };

  const renderIcon = (asset: AssetDTO) => {
    if (asset.type === 'audio') return <Music className="w-4 h-4 text-emerald-400" />;
    if (asset.type === 'image') return <ImageIcon className="w-4 h-4 text-amber-400" />;
    return <Film className="w-4 h-4 text-indigo-400" />;
  };

  return (
    <aside className="w-64 shrink-0 border-r border-studio-border bg-studio-panel flex flex-col min-h-0">
      <div className="h-9 px-3 border-b border-studio-border flex items-center justify-between text-xs font-medium text-studio-muted">
        <span className="inline-flex items-center gap-1.5">
          <Film className="w-3.5 h-3.5" />
          Media Assets ({assets.length})
        </span>
        <button
          onClick={() => void handleRefresh()}
          title="Refresh media list"
          className="p-1 rounded hover:bg-studio-hover hover:text-studio-text"
        >
          <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="p-2 border-b border-studio-border/60">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-studio-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter media..."
            className="w-full rounded-md bg-studio-surface border border-studio-border pl-8 pr-2 py-1 text-xs focus:outline-none focus:border-studio-accent"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {filtered.length === 0 ? (
          <div className="p-4 text-center text-xs text-studio-muted space-y-2">
            <p>{assets.length === 0 ? 'No uploaded media yet.' : 'No matching assets.'}</p>
            {assets.length === 0 && (
              <Link
                to="/media"
                className="inline-block text-studio-accent hover:underline text-[11px]"
              >
                Open Media Library to upload
              </Link>
            )}
          </div>
        ) : (
          filtered.map((asset) => (
            <div
              key={asset.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/cutcraft-asset-id', asset.id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              className="group rounded-lg bg-studio-surface/70 hover:bg-studio-hover border border-studio-border/80 p-2 flex items-center gap-2.5 cursor-grab active:cursor-grabbing"
            >
              <div className="w-12 h-8 rounded bg-studio-bg border border-studio-border shrink-0 overflow-hidden flex items-center justify-center">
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
                <div className="text-[10px] font-mono text-studio-muted">
                  {asset.type.toUpperCase()} · {formatDuration(asset.metadata.duration)}
                </div>
              </div>
              <button
                onClick={() => addClipFromAsset(asset)}
                title="Add clip at playhead"
                className="p-1 rounded bg-studio-accent/20 text-studio-accent hover:bg-studio-accent hover:text-white transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
