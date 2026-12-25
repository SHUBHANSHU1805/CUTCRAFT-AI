import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import {
  Upload,
  Search,
  Grid,
  List,
  Film,
  Music,
  Image as ImageIcon,
  Trash2,
  RefreshCw,
  Play,
  X,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Clock,
  HardDrive,
} from 'lucide-react';
import type {
  AssetDTO,
  AssetRealtimeEventPayload,
  AssetState,
  AssetType,
  PreviewUrlResponseDTO,
} from '@cutcraft/shared';
import { apiRequest } from '../lib/api';
import { getSocket } from '../lib/socket';
import { performMultipartUpload, type ActiveUpload } from '../lib/uploader';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDuration(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '—';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function stateBadge(state: AssetState) {
  switch (state) {
    case 'READY':
      return { cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', label: 'Ready', icon: CheckCircle2 };
    case 'FAILED':
      return { cls: 'bg-red-500/15 text-red-300 border-red-500/30', label: 'Failed', icon: AlertCircle };
    case 'DELETING':
      return { cls: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30', label: 'Deleting', icon: Loader2 };
    case 'PROXY_GENERATING':
      return { cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30', label: 'Generating Proxy', icon: Loader2 };
    default:
      return { cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30', label: state.replace(/_/g, ' '), icon: Loader2 };
  }
}

export function MediaLibraryPage() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [assets, setAssets] = useState<AssetDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | AssetType>('all');
  const [sortBy, setSortBy] = useState<'createdAt' | 'originalFilename' | 'fileSizeBytes' | 'duration'>('createdAt');
  const [dragActive, setDragActive] = useState(false);
  const [uploads, setUploads] = useState<ActiveUpload[]>([]);
  const [previewAsset, setPreviewAsset] = useState<{ asset: AssetDTO; preview: PreviewUrlResponseDTO } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ sortBy, sortOrder: sortBy === 'originalFilename' ? 'asc' : 'desc' });
      if (typeFilter !== 'all') params.set('type', typeFilter);
      if (search.trim()) params.set('search', search.trim());
      const data = await apiRequest<AssetDTO[]>(`/assets?${params.toString()}`);
      setAssets(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load media library');
    } finally {
      setLoading(false);
    }
  }, [typeFilter, sortBy, search]);

  useEffect(() => {
    const timer = setTimeout(() => void loadAssets(), 180);
    return () => clearTimeout(timer);
  }, [loadAssets]);

  // Real-time Socket.IO updates
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleEvent = (payload: AssetRealtimeEventPayload) => {
      if (payload.event === 'asset:deleted') {
        setAssets((prev) => prev.filter((a) => a.id !== payload.assetId));
        return;
      }

      if (payload.event === 'asset:ready' || payload.event === 'asset:uploaded') {
        void loadAssets();
        return;
      }

      setAssets((prev) =>
        prev.map((a) =>
          a.id === payload.assetId
            ? {
                ...a,
                processingState: payload.processingState,
                processingProgress: payload.progress ?? a.processingProgress,
                stages: payload.stages ?? a.stages,
                metadata: payload.metadata ?? a.metadata,
                processingError: payload.error ?? (payload.event === 'asset:processing' ? null : a.processingError),
              }
            : a,
        ),
      );
    };

    const events = [
      'asset:uploaded',
      'asset:processing',
      'asset:metadata-ready',
      'asset:proxy-progress',
      'asset:ready',
      'asset:failed',
      'asset:deleted',
    ] as const;

    for (const evt of events) socket.on(evt, handleEvent);
    return () => {
      for (const evt of events) socket.off(evt, handleEvent);
    };
  }, [loadAssets]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);

    for (const file of files) {
      const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const abortController = new AbortController();

      setUploads((prev) => [
        {
          id: localId,
          filename: file.name,
          sizeBytes: file.size,
          progress: 0,
          status: 'initiating',
          abortController,
        },
        ...prev,
      ]);

      try {
        const asset = await performMultipartUpload(file, abortController.signal, (update) => {
          setUploads((prev) =>
            prev.map((u) => (u.id === localId ? { ...u, ...update } : u)),
          );
        });
        setAssets((prev) => [asset, ...prev.filter((a) => a.id !== asset.id)]);
        setTimeout(() => {
          setUploads((prev) => prev.filter((u) => u.id !== localId));
        }, 2500);
      } catch (err) {
        setUploads((prev) =>
          prev.map((u) =>
            u.id === localId
              ? {
                  ...u,
                  status: abortController.signal.aborted ? 'aborted' : 'failed',
                  error: err instanceof Error ? err.message : 'Upload failed',
                }
              : u,
          ),
        );
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    void handleFiles(e.dataTransfer.files);
  };

  const handlePreview = async (asset: AssetDTO) => {
    setPreviewLoading(true);
    try {
      const preview = await apiRequest<PreviewUrlResponseDTO>(`/assets/${asset.id}/preview-url`);
      setPreviewAsset({ asset, preview });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate preview URL');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleRetry = async (assetId: string) => {
    try {
      const updated = await apiRequest<AssetDTO>(`/assets/${assetId}/retry`, { method: 'POST' });
      setAssets((prev) => prev.map((a) => (a.id === assetId ? updated : a)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed');
    }
  };

  const handleDelete = async (assetId: string) => {
    try {
      await apiRequest(`/assets/${assetId}`, { method: 'DELETE' });
      setAssets((prev) => prev.filter((a) => a.id !== assetId));
      if (previewAsset?.asset.id === assetId) setPreviewAsset(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete asset');
    }
  };

  const renderIcon = (type: AssetType) => {
    if (type === 'audio') return <Music className="w-7 h-7" />;
    if (type === 'image') return <ImageIcon className="w-7 h-7" />;
    return <Film className="w-7 h-7" />;
  };

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Media Library</h1>
          <p className="text-sm text-studio-muted mt-0.5">
            Multipart uploads directly to private object storage with FFmpeg proxy & metadata ingestion.
          </p>
        </div>
        <button
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-2 rounded-lg bg-studio-accent hover:bg-studio-accent-hover px-4 py-2 text-sm font-medium text-white transition-colors"
        >
          <Upload className="w-4 h-4" />
          Upload Media
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".mp4,.mov,.webm,.mp3,.wav,.jpg,.jpeg,.png"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
      </div>

      {/* Drag and drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`cursor-pointer rounded-xl border border-dashed p-6 text-center transition-colors ${
          dragActive
            ? 'border-studio-accent bg-studio-accent/10'
            : 'border-studio-border bg-studio-panel/60 hover:border-studio-accent/50'
        }`}
      >
        <Upload className="w-6 h-6 mx-auto mb-2 text-studio-muted" />
        <p className="text-sm font-medium">Drop video, audio, or image files here</p>
        <p className="text-xs text-studio-muted mt-1">
          Supported: MP4, MOV, WebM, MP3, WAV, JPEG, PNG · Resumable multipart upload
        </p>
      </div>

      {/* Active uploads */}
      {uploads.length > 0 && (
        <div className="space-y-2">
          {uploads.map((u) => (
            <div
              key={u.id}
              className="rounded-lg bg-studio-panel border border-studio-border px-4 py-3 flex items-center gap-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium truncate">{u.filename}</span>
                  <span className="font-mono text-studio-muted">
                    {u.status === 'failed' ? 'Failed' : u.status === 'aborted' ? 'Cancelled' : `${u.progress}%`}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-studio-surface overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      u.status === 'failed'
                        ? 'bg-studio-danger'
                        : u.status === 'completed'
                          ? 'bg-studio-success'
                          : 'bg-studio-accent'
                    }`}
                    style={{ width: `${u.progress}%` }}
                  />
                </div>
                {u.error && <p className="text-[11px] text-red-300 mt-1">{u.error}</p>}
              </div>
              {u.status === 'uploading' && (
                <button
                  onClick={() => u.abortController.abort()}
                  className="p-1.5 rounded hover:bg-studio-hover text-studio-muted hover:text-studio-danger"
                  title="Cancel upload"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-studio-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search media..."
              className="w-60 rounded-lg bg-studio-panel border border-studio-border pl-9 pr-3 py-1.5 text-sm focus:outline-none focus:border-studio-accent"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | AssetType)}
            className="rounded-lg bg-studio-panel border border-studio-border px-3 py-1.5 text-sm focus:outline-none focus:border-studio-accent"
          >
            <option value="all">All types</option>
            <option value="video">Video</option>
            <option value="audio">Audio</option>
            <option value="image">Image</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="rounded-lg bg-studio-panel border border-studio-border px-3 py-1.5 text-sm focus:outline-none focus:border-studio-accent"
          >
            <option value="createdAt">Newest first</option>
            <option value="originalFilename">Filename (A–Z)</option>
            <option value="fileSizeBytes">Largest first</option>
            <option value="duration">Longest duration</option>
          </select>
        </div>

        <div className="inline-flex rounded-lg border border-studio-border bg-studio-panel p-0.5">
          <button
            onClick={() => setView('grid')}
            className={`p-1.5 rounded ${view === 'grid' ? 'bg-studio-surface text-white' : 'text-studio-muted'}`}
            title="Grid view"
          >
            <Grid className="w-4 h-4" />
          </button>
          <button
            onClick={() => setView('list')}
            className={`p-1.5 rounded ${view === 'list' ? 'bg-studio-surface text-white' : 'text-studio-muted'}`}
            title="List view"
          >
            <List className="w-4 h-4" />
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-studio-danger/40 bg-studio-danger/10 p-3 text-sm text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-52 rounded-xl bg-studio-panel border border-studio-border animate-pulse" />
          ))}
        </div>
      ) : assets.length === 0 ? (
        <div className="rounded-xl border border-studio-border bg-studio-panel/60 p-14 text-center">
          <Film className="w-8 h-8 mx-auto mb-2 text-studio-muted opacity-50" />
          <h2 className="text-base font-medium">No media assets found</h2>
          <p className="text-sm text-studio-muted mt-1">
            Upload your first video, audio clip, or image to start building your library.
          </p>
        </div>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {assets.map((asset) => {
            const badge = stateBadge(asset.processingState);
            const BadgeIcon = badge.icon;
            return (
              <div
                key={asset.id}
                className="rounded-xl bg-studio-panel border border-studio-border overflow-hidden flex flex-col"
              >
                <button
                  onClick={() => void handlePreview(asset)}
                  className="relative h-32 bg-studio-surface flex items-center justify-center border-b border-studio-border text-studio-muted hover:text-white transition-colors overflow-hidden"
                >
                  {asset.thumbnailUrl ? (
                    <img
                      src={asset.thumbnailUrl}
                      alt={asset.displayFilename}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    renderIcon(asset.type)
                  )}
                  <span className="absolute inset-0 flex items-center justify-center bg-black/0 hover:bg-black/40 transition-colors">
                    <Play className="w-7 h-7 opacity-0 hover:opacity-100" />
                  </span>
                  {asset.metadata.duration !== null && (
                    <span className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-mono text-white">
                      {formatDuration(asset.metadata.duration)}
                    </span>
                  )}
                </button>

                <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-medium truncate" title={asset.displayFilename}>
                      {asset.displayFilename}
                    </div>
                    <div className="text-[11px] text-studio-muted font-mono mt-0.5">
                      {asset.metadata.width && asset.metadata.height
                        ? `${asset.metadata.width}×${asset.metadata.height}`
                        : asset.type.toUpperCase()}{' '}
                      · {formatBytes(asset.fileSizeBytes)}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.cls}`}
                      >
                        <BadgeIcon
                          className={`w-3 h-3 ${
                            badge.icon === Loader2 ? 'animate-spin' : ''
                          }`}
                        />
                        {badge.label}
                      </span>
                      <div className="flex items-center gap-1">
                        {asset.processingState === 'FAILED' && (
                          <button
                            onClick={() => void handleRetry(asset.id)}
                            title="Retry processing"
                            className="p-1 rounded hover:bg-studio-hover text-amber-300"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => void handleDelete(asset.id)}
                          title="Delete asset"
                          className="p-1 rounded hover:bg-studio-hover text-studio-muted hover:text-studio-danger"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {asset.processingState !== 'READY' && asset.processingState !== 'FAILED' && (
                      <div className="h-1 rounded-full bg-studio-surface overflow-hidden">
                        <div
                          className="h-full bg-studio-accent transition-all"
                          style={{ width: `${asset.processingProgress}%` }}
                        />
                      </div>
                    )}
                    {asset.processingError && (
                      <p className="text-[10px] text-red-300 line-clamp-2" title={asset.processingError}>
                        {asset.processingError}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-studio-border bg-studio-panel overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-studio-border bg-studio-surface/60 text-studio-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Asset</th>
                <th className="px-4 py-2.5 font-medium">Type</th>
                <th className="px-4 py-2.5 font-medium">Duration</th>
                <th className="px-4 py-2.5 font-medium">Resolution</th>
                <th className="px-4 py-2.5 font-medium">Size</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-studio-border/60">
              {assets.map((asset) => {
                const badge = stateBadge(asset.processingState);
                return (
                  <tr key={asset.id} className="hover:bg-studio-hover/40">
                    <td className="px-4 py-3 font-medium">{asset.displayFilename}</td>
                    <td className="px-4 py-3 uppercase text-studio-muted">{asset.type}</td>
                    <td className="px-4 py-3 font-mono text-studio-muted">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatDuration(asset.metadata.duration)}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-studio-muted">
                      {asset.metadata.width && asset.metadata.height
                        ? `${asset.metadata.width}×${asset.metadata.height}`
                        : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-studio-muted">
                      <span className="inline-flex items-center gap-1">
                        <HardDrive className="w-3 h-3" />
                        {formatBytes(asset.fileSizeBytes)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => void handlePreview(asset)}
                          className="p-1.5 rounded hover:bg-studio-hover text-studio-muted hover:text-white"
                          title="Preview"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                        {asset.processingState === 'FAILED' && (
                          <button
                            onClick={() => void handleRetry(asset.id)}
                            className="p-1.5 rounded hover:bg-studio-hover text-amber-300"
                            title="Retry"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => void handleDelete(asset.id)}
                          className="p-1.5 rounded hover:bg-studio-hover text-studio-muted hover:text-studio-danger"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Preview Modal */}
      {(previewAsset || previewLoading) && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-3xl rounded-xl bg-studio-panel border border-studio-border overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-studio-border flex items-center justify-between">
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">
                  {previewAsset?.asset.displayFilename || 'Loading preview...'}
                </div>
                {previewAsset && (
                  <div className="text-[11px] font-mono text-studio-muted">
                    Source: {previewAsset.preview.kind.toUpperCase()} · {previewAsset.asset.mimeType}
                  </div>
                )}
              </div>
              <button
                onClick={() => setPreviewAsset(null)}
                className="p-1 rounded hover:bg-studio-hover text-studio-muted"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-black flex items-center justify-center min-h-[280px] p-4">
              {previewLoading && !previewAsset ? (
                <Loader2 className="w-6 h-6 animate-spin text-studio-muted" />
              ) : previewAsset?.asset.type === 'video' ? (
                <video
                  src={previewAsset.preview.url}
                  controls
                  autoPlay
                  className="max-h-[60vh] w-full rounded"
                />
              ) : previewAsset?.asset.type === 'audio' ? (
                <audio src={previewAsset.preview.url} controls autoPlay className="w-full max-w-lg" />
              ) : previewAsset ? (
                <img
                  src={previewAsset.preview.url}
                  alt={previewAsset.asset.displayFilename}
                  className="max-h-[60vh] rounded"
                />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
