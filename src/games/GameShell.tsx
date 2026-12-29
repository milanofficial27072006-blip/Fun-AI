import React, { useEffect, useRef, useState } from 'react';
import {
  HelpCircle,
  Maximize2,
  Minimize2,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { GameMeta } from './gameCatalog';

interface GameShellProps {
  meta: GameMeta;
  compact?: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onRestart: () => void;
  onClose?: () => void;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Shared frame for all 6 games: monochrome header, rules toggle,
 * SFX mute button, safe fullscreen/expanded overlay fallback, restart & close.
 */
export const GameShell: React.FC<GameShellProps> = ({
  meta,
  compact = false,
  muted,
  onToggleMute,
  onRestart,
  onClose,
  headerRight,
  children,
}) => {
  const [showRules, setShowRules] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setExpanded(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && expanded && !document.fullscreenElement) {
        setExpanded(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [expanded]);

  const toggleFullscreen = async () => {
    if (expanded) {
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // ignore
        }
      }
      setExpanded(false);
      return;
    }

    setExpanded(true);
    const el = containerRef.current;
    if (el && typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen();
      } catch {
        // Iframe may block native fullscreen; CSS expanded overlay fallback stays active
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className={
        expanded
          ? 'fixed inset-0 z-50 flex flex-col overflow-y-auto bg-[#FFFFFF] dark:bg-[#0A0A0A]'
          : `flex flex-col overflow-hidden rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] dark:border-[#262626] dark:bg-[#141414] ${
              compact ? 'w-full max-w-[540px]' : 'w-full'
            }`
      }
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E5E5] bg-[#FFFFFF] px-3.5 py-2.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold text-[#000000] dark:text-[#F5F5F5]">
            {meta.title}
          </span>
          <span className="hidden text-[11px] text-[#404040] sm:inline dark:text-[#A3A3A3]" aria-hidden="true">
            ·
          </span>
          <span className="hidden text-[11px] text-[#404040] sm:inline dark:text-[#A3A3A3]">
            {meta.category}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {headerRight}
          <button
            type="button"
            onClick={() => setShowRules((v) => !v)}
            aria-label="Toggle rules"
            title="Rules & controls"
            className={`rounded-md p-1.5 transition-colors ${
              showRules
                ? 'bg-[#171717] text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]'
                : 'text-[#525252] hover:bg-[#E5E5E5] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]'
            }`}
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
            title={muted ? 'Unmute SFX' : 'Mute SFX'}
            className="rounded-md p-1.5 text-[#525252] transition-colors hover:bg-[#E5E5E5] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={expanded ? 'Exit fullscreen' : 'Fullscreen'}
            title={expanded ? 'Exit fullscreen' : 'Fullscreen'}
            className="rounded-md p-1.5 text-[#525252] transition-colors hover:bg-[#E5E5E5] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onRestart}
            aria-label="Restart game"
            title="Restart"
            className="rounded-md p-1.5 text-[#525252] transition-colors hover:bg-[#E5E5E5] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close game"
              title="Close"
              className="rounded-md p-1.5 text-[#525252] transition-colors hover:bg-[#E5E5E5] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Rules */}
      {showRules && (
        <div className="border-b border-[#E5E5E5] bg-[#FAFAFA] px-4 py-3 text-xs text-[#525252] dark:border-[#262626] dark:bg-[#111111] dark:text-[#A3A3A3]">
          <ul className="list-disc space-y-1 pl-4">
            {meta.rules.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
          <div className="mt-2 font-medium text-[#171717] dark:text-[#F5F5F5]">
            Controls: <span className="font-normal text-[#737373]">{meta.controls}</span>
          </div>
        </div>
      )}

      {/* Main Playfield */}
      <div
        className={`flex flex-1 flex-col items-center justify-center ${
          expanded ? 'p-6' : compact ? 'p-3.5' : 'p-5'
        }`}
      >
        {children}
      </div>
    </div>
  );
};
