import {
  Film,
  Captions,
  Music,
  Type,
  ArrowLeftRight,
  Sparkles,
  Wand2,
  Clapperboard,
} from 'lucide-react';

export type EditorToolId =
  | 'media'
  | 'captions'
  | 'audio'
  | 'text'
  | 'transitions'
  | 'effects'
  | 'ai'
  | 'shorts';

const TOOLS: Array<{
  id: EditorToolId;
  label: string;
  icon: typeof Film;
}> = [
  { id: 'media', label: 'Media', icon: Film },
  { id: 'captions', label: 'Captions', icon: Captions },
  { id: 'audio', label: 'Audio', icon: Music },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'transitions', label: 'Transitions', icon: ArrowLeftRight },
  { id: 'effects', label: 'Effects', icon: Sparkles },
  { id: 'ai', label: 'AI Tools', icon: Wand2 },
  { id: 'shorts', label: 'Shorts', icon: Clapperboard },
];

export function ToolRail({
  activeTool,
  onSelectTool,
}: {
  activeTool: EditorToolId;
  onSelectTool: (id: EditorToolId) => void;
}) {
  return (
    <nav
      aria-label="Creative tools"
      className="w-[74px] shrink-0 rounded-xl bg-studio-panel border border-studio-border p-1.5 flex flex-col items-center gap-1 overflow-y-auto"
    >
      {TOOLS.map(({ id, label, icon: Icon }) => {
        const active = activeTool === id;
        return (
          <button
            key={id}
            onClick={() => onSelectTool(id)}
            title={label}
            aria-current={active ? 'true' : undefined}
            className={`w-full rounded-lg py-2 px-1 flex flex-col items-center justify-center gap-1 transition-colors ${
              active
                ? 'bg-studio-accent/20 text-white border border-studio-accent/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                : 'text-studio-secondary hover:text-studio-text hover:bg-studio-hover border border-transparent'
            }`}
          >
            <Icon className={`w-4 h-4 ${active ? 'text-studio-accent-soft' : ''}`} />
            <span className="text-[10px] font-medium leading-none tracking-tight">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
