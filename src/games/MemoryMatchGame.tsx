import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Anchor,
  Bell,
  Compass,
  Crown,
  Diamond,
  Flame,
  Heart,
  Key,
  Moon,
  Music,
  Star,
  Sun,
} from 'lucide-react';
import { playGameSfx } from './gameAudio';
import { getGameMeta, type GameResult } from './gameCatalog';
import { GameShell } from './GameShell';

type Difficulty = 'easy' | 'medium' | 'hard';

interface CardItem {
  id: number;
  symbolKey: string;
  flipped: boolean;
  matched: boolean;
}

interface MemoryMatchProps {
  compact?: boolean;
  highScore: number;
  muted: boolean;
  onToggleMute: () => void;
  onGameComplete: (result: GameResult) => void;
  onClose?: () => void;
}

const SYMBOLS = [
  { key: 'star', Icon: Star },
  { key: 'moon', Icon: Moon },
  { key: 'sun', Icon: Sun },
  { key: 'heart', Icon: Heart },
  { key: 'diamond', Icon: Diamond },
  { key: 'crown', Icon: Crown },
  { key: 'compass', Icon: Compass },
  { key: 'flame', Icon: Flame },
  { key: 'music', Icon: Music },
  { key: 'bell', Icon: Bell },
  { key: 'key', Icon: Key },
  { key: 'anchor', Icon: Anchor },
];

const DIFFICULTY_CONFIG: Record<Difficulty, { pairs: number; cols: string; label: string }> = {
  easy: { pairs: 6, cols: 'grid-cols-4', label: 'Easy (6)' },
  medium: { pairs: 8, cols: 'grid-cols-4', label: 'Medium (8)' },
  hard: { pairs: 12, cols: 'grid-cols-6', label: 'Hard (12)' },
};

function buildDeck(pairs: number): CardItem[] {
  const chosen = SYMBOLS.slice(0, pairs);
  const deck: CardItem[] = [];
  let id = 0;
  for (const s of chosen) {
    deck.push({ id: id++, symbolKey: s.key, flipped: false, matched: false });
    deck.push({ id: id++, symbolKey: s.key, flipped: false, matched: false });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export const MemoryMatchGame: React.FC<MemoryMatchProps> = ({
  compact,
  highScore,
  muted,
  onToggleMute,
  onGameComplete,
  onClose,
}) => {
  const meta = getGameMeta('memory');
  const [difficulty, setDifficulty] = useState<Difficulty>('easy');
  const [cards, setCards] = useState<CardItem[]>(() => buildDeck(DIFFICULTY_CONFIG.easy.pairs));
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [started, setStarted] = useState(false);
  const [won, setWon] = useState(false);
  const [finalScore, setFinalScore] = useState(0);

  const lockRef = useRef(false);
  const flipTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    if (!started || won) return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [started, won]);

  useEffect(() => {
    return () => {
      if (flipTimeoutRef.current) window.clearTimeout(flipTimeoutRef.current);
    };
  }, []);

  const resetDeck = useCallback(
    (diff: Difficulty = difficulty) => {
      if (flipTimeoutRef.current) {
        window.clearTimeout(flipTimeoutRef.current);
        flipTimeoutRef.current = null;
      }
      lockRef.current = false;
      setDifficulty(diff);
      setCards(buildDeck(DIFFICULTY_CONFIG[diff].pairs));
      setSelectedIds([]);
      setMoves(0);
      setElapsedSec(0);
      setStarted(false);
      setWon(false);
      setFinalScore(0);
      playGameSfx('click', muted);
    },
    [difficulty, muted]
  );

  const handleCardClick = (id: number) => {
    if (lockRef.current || won) return;
    const target = cards.find((c) => c.id === id);
    if (!target || target.flipped || target.matched) return;

    if (!started) setStarted(true);
    playGameSfx('flip', muted);

    const updatedCards = cards.map((c) => (c.id === id ? { ...c, flipped: true } : c));
    setCards(updatedCards);

    const nextSelected = [...selectedIds, id];
    setSelectedIds(nextSelected);

    if (nextSelected.length === 2) {
      lockRef.current = true;
      const nextMoves = moves + 1;
      setMoves(nextMoves);

      const first = updatedCards.find((c) => c.id === nextSelected[0]);
      const second = updatedCards.find((c) => c.id === nextSelected[1]);

      if (first && second && first.symbolKey === second.symbolKey) {
        const matchedCards = updatedCards.map((c) =>
          c.id === first.id || c.id === second.id ? { ...c, matched: true } : c
        );
        setCards(matchedCards);
        setSelectedIds([]);
        lockRef.current = false;

        if (matchedCards.every((c) => c.matched)) {
          const base = DIFFICULTY_CONFIG[difficulty].pairs * 120;
          const penalty = Math.max(0, nextMoves - DIFFICULTY_CONFIG[difficulty].pairs) * 18 + elapsedSec * 2;
          const computed = Math.max(50, base - penalty);
          setFinalScore(computed);
          setWon(true);
          playGameSfx('win', muted);
          onGameComplete({
            gameId: 'memory',
            score: computed,
            won: true,
            meta: { difficulty, moves: nextMoves },
          });
        } else {
          playGameSfx('match', muted);
        }
      } else {
        playGameSfx('mismatch', muted);
        flipTimeoutRef.current = window.setTimeout(() => {
          setCards((prev) =>
            prev.map((c) =>
              c.id === nextSelected[0] || c.id === nextSelected[1] ? { ...c, flipped: false } : c
            )
          );
          setSelectedIds([]);
          lockRef.current = false;
        }, 620);
      }
    }
  };

  const renderSymbol = (symbolKey: string) => {
    const found = SYMBOLS.find((s) => s.key === symbolKey);
    if (!found) return null;
    const Icon = found.Icon;
    return <Icon className={difficulty === 'hard' ? 'h-4 w-4 sm:h-5 sm:w-5' : 'h-6 w-6'} />;
  };

  const formatTime = (s: number) => {
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${String(rem).padStart(2, '0')}`;
  };

  return (
    <GameShell
      meta={meta}
      compact={compact}
      muted={muted}
      onToggleMute={onToggleMute}
      onRestart={() => resetDeck(difficulty)}
      onClose={onClose}
    >
      <div className="flex w-full max-w-[400px] flex-col items-center gap-3.5">
        {/* Difficulty Selector */}
        <div className="inline-flex w-full rounded-md border border-[#E5E5E5] bg-[#F5F5F5] p-0.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
          {(['easy', 'medium', 'hard'] as const).map((diff) => (
            <button
              key={diff}
              type="button"
              onClick={() => resetDeck(diff)}
              className={`flex-1 rounded py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                difficulty === diff
                  ? 'bg-[#171717] text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#525252] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:text-[#F5F5F5]'
              }`}
            >
              {DIFFICULTY_CONFIG[diff].label}
            </button>
          ))}
        </div>

        {/* Metrics */}
        <div className="grid w-full grid-cols-3 gap-2 text-center">
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-1.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">Moves</div>
            <div className="font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {moves}
            </div>
          </div>
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-1.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">Time</div>
            <div className="font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {formatTime(elapsedSec)}
            </div>
          </div>
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-1.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">Best</div>
            <div className="font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {highScore}
            </div>
          </div>
        </div>

        {/* Card Grid */}
        <div className={`grid w-full gap-2 ${DIFFICULTY_CONFIG[difficulty].cols}`}>
          {cards.map((card) => {
            const revealed = card.flipped || card.matched;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => handleCardClick(card.id)}
                disabled={card.matched || won}
                aria-label={revealed ? `Card ${card.symbolKey}` : 'Hidden card'}
                className={`flex aspect-square items-center justify-center rounded-lg border transition-all select-none ${
                  card.matched
                    ? 'border-[#171717]/20 bg-[#F5F5F5] text-[#171717] opacity-60 dark:border-[#F5F5F5]/20 dark:bg-[#1E1E1E] dark:text-[#F5F5F5]'
                    : revealed
                      ? 'border-[#171717] bg-[#FFFFFF] text-[#171717] dark:border-[#F5F5F5] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]'
                      : 'border-[#171717] bg-[#171717] text-[#FFFFFF]/25 hover:bg-[#262626] dark:border-[#F5F5F5] dark:bg-[#F5F5F5] dark:text-[#171717]/25 dark:hover:bg-[#E5E5E5]'
                }`}
              >
                {revealed ? (
                  renderSymbol(card.symbolKey)
                ) : (
                  <span className="h-2.5 w-2.5 rotate-45 bg-current" />
                )}
              </button>
            );
          })}
        </div>

        {/* Victory Summary */}
        {won && (
          <div className="flex w-full items-center justify-between gap-3 rounded-lg border border-[#E5E5E5] bg-[#F5F5F5] px-4 py-3 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div>
              <div className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
                Board cleared! Score: <span className="font-mono tabular-nums">{finalScore}</span>
              </div>
              <div className="text-xs text-[#737373]">
                {moves} moves in {formatTime(elapsedSec)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => resetDeck(difficulty)}
              className="rounded-md bg-[#171717] px-3.5 py-2 text-xs font-medium text-[#FFFFFF] whitespace-nowrap dark:bg-[#F5F5F5] dark:text-[#171717]"
            >
              Play Again
            </button>
          </div>
        )}
      </div>
    </GameShell>
  );
};
