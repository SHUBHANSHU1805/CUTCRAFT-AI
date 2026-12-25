import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Film, Clock, Copy, Trash2, AlertCircle, X } from 'lucide-react';
import type { AspectRatio, ProjectDTO } from '@cutcraft/shared';
import { apiRequest } from '../lib/api';

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function DashboardPage({ title = 'Dashboard' }: { title?: string }) {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<ProjectDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');

  const loadProjects = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<ProjectDTO[]>('/projects');
      setProjects(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProjects();
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const created = await apiRequest<ProjectDTO>('/projects', {
        method: 'POST',
        body: JSON.stringify({ name, description, aspectRatio, frameRate: 30 }),
      });
      setShowCreate(false);
      setName('');
      setDescription('');
      navigate(`/editor/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  const handleDuplicate = async (id: string) => {
    try {
      const copy = await apiRequest<ProjectDTO>(`/projects/${id}/duplicate`, { method: 'POST' });
      setProjects((prev) => [copy, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to duplicate project');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/projects/${id}`, { method: 'DELETE' });
      setProjects((prev) => prev.filter((p) => p.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete project');
    }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="text-sm text-studio-muted mt-0.5">
            Create and manage AI-native multi-track video editing projects.
          </p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-studio-accent hover:bg-studio-accent-hover px-4 py-2 text-sm font-medium text-white transition-colors"
        >
          <Plus className="w-4 h-4" />
          New Project
        </button>
      </div>

      {error && (
        <div className="mb-6 flex items-center gap-2 rounded-lg border border-studio-danger/40 bg-studio-danger/10 p-3 text-sm text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-56 rounded-xl bg-studio-panel border border-studio-border animate-pulse" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-studio-border bg-studio-panel/60 p-14 text-center">
          <div className="w-12 h-12 rounded-xl bg-studio-surface border border-studio-border flex items-center justify-center mx-auto mb-3 text-studio-muted">
            <Film className="w-6 h-6" />
          </div>
          <h2 className="text-base font-medium">No projects yet</h2>
          <p className="text-sm text-studio-muted mt-1 mb-5">
            Create your first project to open the multi-track timeline editor.
          </p>
          <button
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-studio-accent hover:bg-studio-accent-hover px-4 py-2 text-sm font-medium text-white transition-colors"
          >
            <Plus className="w-4 h-4" />
            Create New Project
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((project) => (
            <div
              key={project.id}
              className="group rounded-xl bg-studio-panel border border-studio-border hover:border-studio-accent/50 overflow-hidden transition-colors flex flex-col"
            >
              <button
                onClick={() => navigate(`/editor/${project.id}`)}
                className="relative h-36 bg-studio-surface flex items-center justify-center border-b border-studio-border text-studio-muted group-hover:text-studio-accent transition-colors"
              >
                <Film className="w-8 h-8" />
                <span className="absolute top-2.5 right-2.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-mono text-studio-text">
                  {project.aspectRatio}
                </span>
                <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-mono text-studio-text">
                  <Clock className="w-3 h-3" />
                  {formatDuration(project.duration)}
                </span>
              </button>

              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <button
                    onClick={() => navigate(`/editor/${project.id}`)}
                    className="text-sm font-semibold hover:text-studio-accent text-left transition-colors truncate block w-full"
                  >
                    {project.name}
                  </button>
                  <p className="text-xs text-studio-muted mt-0.5 line-clamp-1">
                    {project.description || `${project.resolution.width}×${project.resolution.height} · ${project.frameRate} fps`}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-studio-border/60 text-[11px] text-studio-muted">
                  <span>Updated {new Date(project.updatedAt).toLocaleDateString()}</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleDuplicate(project.id)}
                      title="Duplicate project"
                      className="p-1.5 rounded hover:bg-studio-hover hover:text-studio-text transition-colors"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDelete(project.id)}
                      title="Delete project"
                      className="p-1.5 rounded hover:bg-studio-hover hover:text-studio-danger transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showCreate && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-md rounded-xl bg-studio-panel border border-studio-border p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold">Create New Project</h2>
              <button
                onClick={() => setShowCreate(false)}
                className="p-1 rounded hover:bg-studio-hover text-studio-muted"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-studio-muted mb-1.5">Project Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Product Launch Edit"
                  className="w-full rounded-lg bg-studio-surface border border-studio-border px-3 py-2 text-sm focus:outline-none focus:border-studio-accent"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-studio-muted mb-1.5">Description (optional)</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Raw interview footage + B-roll cut"
                  className="w-full rounded-lg bg-studio-surface border border-studio-border px-3 py-2 text-sm focus:outline-none focus:border-studio-accent"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-studio-muted mb-1.5">Aspect Ratio</label>
                <div className="grid grid-cols-4 gap-2">
                  {(['16:9', '9:16', '1:1', '4:5'] as AspectRatio[]).map((ratio) => (
                    <button
                      type="button"
                      key={ratio}
                      onClick={() => setAspectRatio(ratio)}
                      className={`py-2 rounded-lg text-xs font-mono border transition-colors ${
                        aspectRatio === ratio
                          ? 'bg-studio-accent/20 border-studio-accent text-white'
                          : 'bg-studio-surface border-studio-border text-studio-muted hover:text-studio-text'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-lg text-sm text-studio-muted hover:bg-studio-hover"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-lg bg-studio-accent hover:bg-studio-accent-hover disabled:opacity-50 text-sm font-medium text-white"
                >
                  {creating ? 'Creating...' : 'Create Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
