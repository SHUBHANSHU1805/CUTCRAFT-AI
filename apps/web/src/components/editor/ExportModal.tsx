import { useEffect, useState } from 'react';
import { X, Download, Loader2, CheckCircle2, AlertCircle, Film } from 'lucide-react';
import {
  resolveRenderDimensions,
  type RenderJobDTO,
  type RenderRealtimeEventPayload,
  type RenderResolution,
} from '@cutcraft/shared';
import { apiRequest } from '../../lib/api';
import { getSocket } from '../../lib/socket';
import { useTimelineStore } from '../../stores/timelineStore';

export function ExportModal({ onClose }: { onClose: () => void }) {
  const { project, sequence, saveStatus, saveNow } = useTimelineStore();
  const [resolution, setResolution] = useState<RenderResolution>('1080p');
  const [frameRate, setFrameRate] = useState<number>(sequence?.frameRate || 30);
  const [submitting, setSubmitting] = useState(false);
  const [job, setJob] = useState<RenderJobDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  const dims = resolveRenderDimensions(sequence?.aspectRatio ?? '16:9', resolution);

  useEffect(() => {
    if (!job) return;
    const socket = getSocket();
    if (!socket) return;

    const handleEvent = (payload: RenderRealtimeEventPayload) => {
      if (payload.jobId !== job.id) return;
      if (payload.event === 'render:completed') {
        void apiRequest<RenderJobDTO>(`/render/${job.id}`).then(setJob).catch(() => undefined);
      } else {
        setJob((prev) =>
          prev
            ? {
                ...prev,
                status: payload.status,
                progress: payload.progress,
                error: payload.error ?? prev.error,
              }
            : prev,
        );
      }
    };

    socket.on('render:progress', handleEvent);
    socket.on('render:completed', handleEvent);
    socket.on('job:failed', handleEvent);
    return () => {
      socket.off('render:progress', handleEvent);
      socket.off('render:completed', handleEvent);
      socket.off('job:failed', handleEvent);
    };
  }, [job]);

  const handleStartRender = async () => {
    if (!project) return;
    setSubmitting(true);
    setError(null);
    try {
      if (saveStatus === 'dirty') {
        await saveNow();
      }
      const created = await apiRequest<RenderJobDTO>(`/projects/${project.id}/render`, {
        method: 'POST',
        body: JSON.stringify({
          format: 'mp4',
          codec: 'h264',
          resolution,
          frameRate,
        }),
      });
      setJob(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start render job');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!job) return;
    try {
      const updated = await apiRequest<RenderJobDTO>(`/render/${job.id}/cancel`, {
        method: 'POST',
      });
      setJob(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel render');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl bg-studio-panel border border-studio-border shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-studio-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-studio-accent-soft" />
            <h2 className="text-sm font-semibold">Export Video</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-studio-elevated text-studio-secondary hover:text-studio-text"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!job ? (
            <>
              <div className="rounded-lg bg-studio-surface border border-studio-border p-3 flex items-center justify-between">
                <div>
                  <div className="font-medium text-studio-text">{project?.name}</div>
                  <div className="text-[11px] font-mono text-studio-muted mt-0.5">
                    {sequence?.aspectRatio} · MP4 (H.264 + AAC) · {dims.width}×{dims.height}
                  </div>
                </div>
                <span className="font-mono text-[11px] text-studio-secondary">
                  {(sequence?.duration ?? 0).toFixed(1)}s
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-studio-secondary">Resolution</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['720p', '1080p'] as RenderResolution[]).map((res) => (
                    <button
                      key={res}
                      onClick={() => setResolution(res)}
                      className={`py-2 rounded-lg border font-mono text-xs transition-colors ${
                        resolution === res
                          ? 'bg-studio-accent/20 border-studio-accent text-white'
                          : 'bg-studio-surface border-studio-border text-studio-secondary hover:text-studio-text'
                      }`}
                    >
                      {res}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-studio-secondary">Frame Rate</label>
                <div className="grid grid-cols-3 gap-2">
                  {[24, 30, 60].map((fps) => (
                    <button
                      key={fps}
                      onClick={() => setFrameRate(fps)}
                      className={`py-2 rounded-lg border font-mono text-xs transition-colors ${
                        frameRate === fps
                          ? 'bg-studio-accent/20 border-studio-accent text-white'
                          : 'bg-studio-surface border-studio-border text-studio-secondary hover:text-studio-text'
                      }`}
                    >
                      {fps} fps
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-[11px] text-studio-muted">
                Rendered asynchronously by the FFmpeg worker using original high-resolution source
                media from object storage.
              </p>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={onClose}
                  className="px-4 py-2 rounded-md text-studio-secondary hover:bg-studio-elevated"
                >
                  Cancel
                </button>
                <button
                  onClick={() => void handleStartRender()}
                  disabled={submitting || !sequence || sequence.clips.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-studio-accent hover:bg-studio-accent-hover disabled:opacity-45 font-medium text-white"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Queueing...
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      Start Export
                    </>
                  )}
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="inline-flex items-center gap-2 text-sm font-medium">
                  {job.status === 'completed' ? (
                    <CheckCircle2 className="w-4 h-4 text-studio-success" />
                  ) : job.status === 'failed' || job.status === 'cancelled' ? (
                    <AlertCircle className="w-4 h-4 text-studio-danger" />
                  ) : (
                    <Loader2 className="w-4 h-4 animate-spin text-studio-accent-soft" />
                  )}
                  <span className="capitalize">{job.status}</span>
                </div>
                <span className="font-mono text-studio-secondary tabular-nums">{job.progress}%</span>
              </div>

              <div className="h-2 rounded-full bg-studio-surface overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    job.status === 'completed'
                      ? 'bg-studio-success'
                      : job.status === 'failed' || job.status === 'cancelled'
                        ? 'bg-studio-danger'
                        : 'bg-studio-accent'
                  }`}
                  style={{ width: `${job.progress}%` }}
                />
              </div>

              {job.error && (
                <p className="text-[11px] text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-2.5">
                  {job.error}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                {(job.status === 'queued' || job.status === 'processing') && (
                  <button
                    onClick={() => void handleCancel()}
                    className="px-3.5 py-2 rounded-md border border-studio-border text-studio-secondary hover:bg-studio-elevated hover:text-studio-danger"
                  >
                    Cancel Export
                  </button>
                )}
                {job.status === 'completed' && job.downloadUrl && (
                  <a
                    href={job.downloadUrl}
                    download
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-studio-accent hover:bg-studio-accent-hover text-white font-medium"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download MP4
                  </a>
                )}
                <button
                  onClick={onClose}
                  className="px-4 py-2 rounded-md bg-studio-surface hover:bg-studio-elevated border border-studio-border"
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
