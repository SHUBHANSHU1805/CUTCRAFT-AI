import { Link } from 'react-router-dom';
import {
  Captions,
  Type,
  ArrowLeftRight,
  Sparkles,
  Wand2,
  Clapperboard,
  ArrowRight,
} from 'lucide-react';
import { MediaPanel } from './MediaPanel';
import type { EditorToolId } from './ToolRail';

const COMING_SOON_COPY: Record<
  Exclude<EditorToolId, 'media' | 'audio'>,
  { title: string; badge: string; description: string; icon: typeof Captions; link?: { to: string; label: string } }
> = {
  captions: {
    title: 'Captions',
    badge: 'Phase 6',
    description:
      'Automatic transcription, word-level timing, caption editing, and SRT/VTT export connect here once a transcription provider is configured.',
    icon: Captions,
  },
  text: {
    title: 'Text Overlays',
    badge: 'Phase 6',
    description:
      'Title cards and lower-third overlays will add editable overlay clips directly onto your timeline.',
    icon: Type,
  },
  transitions: {
    title: 'Transitions',
    badge: 'Phase 5.3',
    description:
      'Fade, dissolve, wipe, and zoom transitions backed by FFmpeg xfade filters will appear here.',
    icon: ArrowLeftRight,
  },
  effects: {
    title: 'Effects & Color',
    badge: 'Phase 5.3',
    description:
      'Non-destructive visual effects and color adjustments rendered identically in preview and FFmpeg export.',
    icon: Sparkles,
  },
  ai: {
    title: 'AI Tools',
    badge: 'Live in Inspector',
    description:
      'Use the AI Assistant tab on the right panel to run validated natural-language timeline edits.',
    icon: Wand2,
  },
  shorts: {
    title: 'AI Shorts Studio',
    badge: 'Phase 6',
    description:
      'Highlight scoring, smart 9:16 reframing, and automatic vertical Shorts sequence creation.',
    icon: Clapperboard,
    link: { to: '/shorts', label: 'Open Shorts Studio' },
  },
};

export function ContextualPanel({
  activeTool,
  onOpenAIInspector,
}: {
  activeTool: EditorToolId;
  onOpenAIInspector: () => void;
}) {
  if (activeTool === 'media' || activeTool === 'audio') {
    return <MediaPanel key={activeTool} initialFilter={activeTool === 'audio' ? 'audio' : 'all'} />;
  }

  const info = COMING_SOON_COPY[activeTool];
  const Icon = info.icon;

  return (
    <aside className="h-full w-full bg-studio-panel flex flex-col min-h-0 min-w-0 overflow-hidden">
      <div className="h-10 shrink-0 px-3.5 border-b border-studio-border flex items-center justify-between">
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-studio-text">
          <Icon className="w-4 h-4 text-studio-accent-soft" />
          {info.title}
        </span>
        <span className="rounded-full bg-studio-surface border border-studio-border px-2 py-0.5 text-[9px] font-mono text-studio-secondary">
          {info.badge}
        </span>
      </div>

      <div className="flex-1 p-4 flex flex-col items-center justify-center text-center gap-3 overflow-y-auto">
        <div className="w-11 h-11 rounded-xl bg-studio-surface border border-studio-border flex items-center justify-center text-studio-accent-soft">
          <Icon className="w-5 h-5" />
        </div>
        <div className="space-y-1 max-w-[220px]">
          <h3 className="text-xs font-semibold text-studio-text">{info.title}</h3>
          <p className="text-[11px] text-studio-secondary leading-relaxed">{info.description}</p>
        </div>

        {activeTool === 'ai' && (
          <button
            onClick={onOpenAIInspector}
            className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-studio-accent hover:bg-studio-accent-hover px-3 py-1.5 text-xs font-medium text-white transition-colors"
          >
            Open AI Assistant
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}

        {info.link && (
          <Link
            to={info.link.to}
            className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-studio-surface hover:bg-studio-hover border border-studio-border px-3 py-1.5 text-xs text-studio-text transition-colors"
          >
            {info.link.label}
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>
    </aside>
  );
}
