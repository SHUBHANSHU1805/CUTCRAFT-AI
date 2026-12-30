import type { ButtonHTMLAttributes, MouseEvent as ReactMouseEvent, ReactNode } from 'react';

interface PanelButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  variant?: 'ghost' | 'surface' | 'accent';
}

export function PanelButton({
  active = false,
  variant = 'ghost',
  className = '',
  children,
  ...props
}: PanelButtonProps) {
  const base =
    'inline-flex items-center justify-center rounded-md text-xs font-medium transition-colors disabled:opacity-35 disabled:cursor-not-allowed';
  const style =
    variant === 'accent'
      ? 'bg-studio-accent hover:bg-studio-accent-hover text-white'
      : variant === 'surface'
        ? active
          ? 'bg-studio-accent/20 border border-studio-accent/50 text-violet-200'
          : 'bg-studio-surface hover:bg-studio-elevated border border-studio-border text-studio-text'
        : active
          ? 'bg-studio-accent/20 text-violet-200 border border-studio-accent/40'
          : 'text-studio-secondary hover:text-studio-text hover:bg-studio-elevated border border-transparent';

  return (
    <button className={`${base} ${style} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function StudioBadge({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
  children: ReactNode;
}) {
  const styles = {
    neutral: 'bg-studio-surface border-studio-border text-studio-secondary',
    accent: 'bg-studio-accent/15 border-studio-accent/40 text-violet-300',
    success: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
    warning: 'bg-amber-500/15 border-amber-500/35 text-amber-300',
    danger: 'bg-red-500/15 border-red-500/35 text-red-300',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-mono leading-none ${styles[tone]}`}
    >
      {children}
    </span>
  );
}

/**
 * Keyboard-accessible workspace resize separator.
 * Accessibility pattern adapted from MartinDelophy/ai-video-editor (WorkspaceDividers.jsx, MIT).
 */
export function ResizeHandle({
  orientation,
  active = false,
  onMouseDown,
  onDoubleClick,
  onKeyboardStep,
  valueNow,
  valueMin,
  valueMax,
  title,
}: {
  orientation: 'vertical' | 'horizontal';
  active?: boolean;
  onMouseDown: (e: ReactMouseEvent) => void;
  onDoubleClick?: () => void;
  onKeyboardStep?: (delta: number | 'min' | 'max' | 'reset') => void;
  valueNow?: number;
  valueMin?: number;
  valueMax?: number;
  title: string;
}) {
  const isVertical = orientation === 'vertical';
  return (
    <div
      role="separator"
      aria-orientation={isVertical ? 'vertical' : 'horizontal'}
      aria-label={title}
      aria-valuemin={valueMin}
      aria-valuemax={valueMax}
      aria-valuenow={valueNow}
      tabIndex={0}
      onMouseDown={onMouseDown}
      onDoubleClick={onDoubleClick}
      onKeyDown={(e) => {
        if (!onKeyboardStep) return;
        const step = e.shiftKey ? 40 : 8;
        if ((isVertical && e.key === 'ArrowLeft') || (!isVertical && e.key === 'ArrowUp')) {
          e.preventDefault();
          onKeyboardStep(-step);
        } else if ((isVertical && e.key === 'ArrowRight') || (!isVertical && e.key === 'ArrowDown')) {
          e.preventDefault();
          onKeyboardStep(step);
        } else if (e.key === 'Home') {
          e.preventDefault();
          onKeyboardStep('min');
        } else if (e.key === 'End') {
          e.preventDefault();
          onKeyboardStep('max');
        } else if (e.key === 'Enter') {
          e.preventDefault();
          onKeyboardStep('reset');
        }
      }}
      title={title}
      className={`shrink-0 transition-colors focus-visible:outline-none focus-visible:bg-studio-accent ${
        isVertical
          ? 'w-1 cursor-col-resize'
          : 'h-1 cursor-row-resize'
      } ${active ? 'bg-studio-accent' : 'bg-studio-border hover:bg-studio-accent/70'}`}
    />
  );
}

export function StudioSlider({
  min,
  max,
  step = 1,
  value,
  onChange,
  accent = 'purple',
  className = '',
  ariaLabel,
}: {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  accent?: 'purple' | 'emerald';
  className?: string;
  ariaLabel?: string;
}) {
  const safeMax = max > min ? max : min + 1;
  const pct = Math.max(0, Math.min(100, ((value - min) / (safeMax - min)) * 100));
  const fillColor = accent === 'emerald' ? '#22C55E' : '#8B5CF6';

  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={ariaLabel}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{
        background: `linear-gradient(to right, ${fillColor} 0%, ${fillColor} ${pct}%, #292C36 ${pct}%, #292C36 100%)`,
      }}
      className={`studio-range ${accent === 'emerald' ? 'studio-range-audio' : ''} ${className}`}
    />
  );
}
