import { useCallback, useEffect, useState } from 'react';
import { Download, Loader2, CheckCircle2, AlertCircle, XCircle, Film, RefreshCw } from 'lucide-react';
import type { RenderJobDTO, RenderRealtimeEventPayload } from '@cutcraft/shared';
import { apiRequest } from '../lib/api';
import { getSocket } from '../lib/socket';

export function ExportsPage() {
  const [jobs, setJobs] = useState<RenderJobDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<RenderJobDTO[]>('/render');
      setJobs(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load exports');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleEvent = (payload: RenderRealtimeEventPayload) => {
      if (payload.event === 'render:completed') {
        void loadJobs();
        return;
      }
      setJobs((prev) =>
        prev.map((j) =>
          j.id === payload.jobId
            ? {
                ...j,
                status: payload.status,
                progress: payload.progress,
                error: payload.error ?? j.error,
              }
            : j,
        ),
      );
    };

    socket.on('render:progress', handleEvent);
    socket.on('render:completed', handleEvent);
    socket.on('job:failed', handleEvent);
    return () => {
      socket.off('render:progress', handleEvent);
      socket.off('render:completed', handleEvent);
      socket.off('job:failed', handleEvent);
    };
  }, [loadJobs]);

  const handleCancel = async (jobId: string) => {
    try {
      const updated = await apiRequest<RenderJobDTO>(`/render/${jobId}/cancel`, { method: 'POST' });
      setJobs((prev) => prev.map((j) => (j.id === jobId ? updated : j)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel render');
    }
  };

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Recent Exports</h1>
          <p className="text-sm text-studio-secondary mt-0.5">
            Track asynchronous FFmpeg rendering jobs and download completed MP4 outputs.
          </p>
        </div>
        <button
          onClick={() => void loadJobs()}
          className="inline-flex items-center gap-1.5 rounded-md bg-studio-surface hover:bg-studio-elevated border border-studio-border px-3 py-1.5 text-xs font-medium"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 rounded-xl bg-studio-panel border border-studio-border animate-pulse" />
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <div className="rounded-xl border border-studio-border bg-studio-panel/60 p-14 text-center">
          <Film className="w-8 h-8 mx-auto mb-2 text-studio-muted opacity-50" />
          <h2 className="text-base font-medium">No exports yet</h2>
          <p className="text-sm text-studio-secondary mt-1">
            Open a project in the editor and click Export to queue an FFmpeg render.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-studio-border bg-studio-panel overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-studio-border bg-studio-surface/60 text-studio-secondary">
              <tr>
                <th className="px-4 py-2.5 font-medium">Job</th>
                <th className="px-4 py-2.5 font-medium">Format</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Progress</th>
                <th className="px-4 py-2.5 font-medium">Created</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-studio-border/60">
              {jobs.map((job) => (
                <tr key={job.id} className="hover:bg-studio-elevated/40">
                  <td className="px-4 py-3 font-mono text-[11px] text-studio-text">
                    {job.id.slice(-8)}
                  </td>
                  <td className="px-4 py-3 font-mono text-studio-secondary">
                    MP4 · {job.settings.resolution} · {job.settings.frameRate}fps
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1.5 capitalize">
                      {job.status === 'completed' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-studio-success" />
                      ) : job.status === 'failed' || job.status === 'cancelled' ? (
                        <AlertCircle className="w-3.5 h-3.5 text-studio-danger" />
                      ) : (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-studio-accent-soft" />
                      )}
                      {job.status}
                    </span>
                    {job.error && (
                      <div className="text-[10px] text-red-300 mt-0.5 max-w-xs truncate" title={job.error}>
                        {job.error}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 w-40">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 rounded-full bg-studio-surface overflow-hidden">
                        <div
                          className={`h-full ${
                            job.status === 'completed'
                              ? 'bg-studio-success'
                              : job.status === 'failed' || job.status === 'cancelled'
                                ? 'bg-studio-danger'
                                : 'bg-studio-accent'
                          }`}
                          style={{ width: `${job.progress}%` }}
                        />
                      </div>
                      <span className="font-mono text-[10px] text-studio-secondary w-8 text-right tabular-nums">
                        {job.progress}%
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-studio-secondary">
                    {new Date(job.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {job.status === 'completed' && job.downloadUrl ? (
                      <a
                        href={job.downloadUrl}
                        download
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-studio-accent hover:bg-studio-accent-hover text-white font-medium"
                      >
                        <Download className="w-3 h-3" />
                        Download
                      </a>
                    ) : job.status === 'queued' || job.status === 'processing' ? (
                      <button
                        onClick={() => void handleCancel(job.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-studio-border hover:bg-studio-elevated text-studio-secondary hover:text-studio-danger"
                      >
                        <XCircle className="w-3 h-3" />
                        Cancel
                      </button>
                    ) : (
                      <span className="text-studio-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
