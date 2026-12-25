import { Film, Sparkles, Download, Settings } from 'lucide-react';

const CONFIG = {
  media: {
    icon: Film,
    title: 'Media Library',
    phase: 'Phase 2',
    description: 'Resumable multipart S3 uploads, FFprobe metadata extraction, thumbnails, waveforms, and proxy playback.',
  },
  shorts: {
    icon: Sparkles,
    title: 'AI Shorts Studio',
    phase: 'Phase 6',
    description: 'Automatic highlight discovery, configurable hook scoring, 9:16 smart reframing, and animated captions.',
  },
  exports: {
    icon: Download,
    title: 'Recent Exports',
    phase: 'Phase 4',
    description: 'Asynchronous BullMQ FFmpeg rendering jobs with live Socket.IO progress and downloadable MP4 outputs.',
  },
  settings: {
    icon: Settings,
    title: 'Settings',
    phase: 'Phase 1',
    description: 'Provider configuration status is checked via /api/v1/health. Configure API keys inside your .env file.',
  },
};

export function ModulePlaceholderPage({ section }: { section: keyof typeof CONFIG }) {
  const { icon: Icon, title, phase, description } = CONFIG[section];
  return (
    <div className="p-8 max-w-4xl mx-auto">
      <div className="rounded-xl border border-studio-border bg-studio-panel p-10 text-center">
        <div className="w-12 h-12 rounded-xl bg-studio-surface border border-studio-border flex items-center justify-center mx-auto mb-3 text-studio-accent">
          <Icon className="w-6 h-6" />
        </div>
        <div className="inline-flex items-center rounded-full bg-studio-surface border border-studio-border px-2.5 py-0.5 text-[10px] font-mono text-studio-muted mb-2">
          Scheduled for {phase}
        </div>
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-sm text-studio-muted mt-2 max-w-md mx-auto">{description}</p>
      </div>
    </div>
  );
}
