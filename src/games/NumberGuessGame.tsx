import React, { useCallback, useState } from 'react';
import { playGameSfx } from './gameAudio';
import { getGameMeta, type GameResult } from './gameCatalog';
import { GameShell } from './GameShell';

type Difficulty = 'easy' | 'medium' | 'hard';

interface GuessHistoryEntry {
  value: number;
  direction: 'higher' | 'lower' | 'exact';
  proximity: string;
}

interface NumberGuessProps {
  compact?: boolean;
  highScore: number;
  muted: boolean;
  onToggleMute: () => void;
  onGameComplete: (result: GameResult) => void;
  onClose?: () => void;
}

const CONFIG: Record<Difficulty, { max: number; maxAttempts: number; label: string; baseScore: number }> = {
  easy: { max: 50, maxAttempts: 8, label: '1–50', baseScore: 400 },
  medium: { max: 100, maxAttempts: 7, label: '1–100', baseScore: 700 },
  hard: { max: 500, maxAttempts: 9, label: '1–500', baseScore: 1200 },
};

function randomTarget(max: number): number {
  return Math.floor(Math.random() * max) + 1;
}

function getProximityHint(diff: number, max: number): string {
  const ratio = diff / max;
  if (diff === 0) return 'Exact match!';
  if (ratio <= 0.03) return 'Very close';
  if (ratio <= 0.08) return 'Warm';
  if (ratio <= 0.2) return 'Getting closer';
  return 'Far away';
}

export const NumberGuessGame: React.FC<NumberGuessProps> = ({
  compact,
  highScore,
  muted,
  onToggleMute,
  onGameComplete,
  onClose,
}) => {
  const meta = getGameMeta('guess');
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [target, setTarget] = useState<number>(() => randomTarget(CONFIG.medium.max));
  const [draft, setDraft] = useState('');
  const [history, setHistory] = useState<GuessHistoryEntry[]>([]);
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [roundScore, setRoundScore] = useState(0);
  const [feedback, setFeedback] = useState(`Guess a number between 1 and ${CONFIG.medium.max}.`);

  const cfg = CONFIG[difficulty];
  const remaining = Math.max(0, cfg.maxAttempts - history.length);

  const startNewRound = useCallback(
    (diff: Difficulty = difficulty) => {
      const nextCfg = CONFIG[diff];
      setDifficulty(diff);
      setTarget(randomTarget(nextCfg.max));
      setDraft('');
      setHistory([]);
      setStatus('playing');
      setRoundScore(0);
      setFeedback(`Guess a number between 1 and ${nextCfg.max}.`);
      playGameSfx('click', muted);
    },
    [difficulty, muted]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (status !== 'playing') return;
    const value = Number.parseInt(draft.trim(), 10);
    if (!Number.isFinite(value) || value < 1 || value > cfg.max) {
      setFeedback(`Enter a valid number between 1 and ${cfg.max}.`);
      playGameSfx('mismatch', muted);
      return;
    }

    const diff = Math.abs(target - value);
    const proximity = getProximityHint(diff, cfg.max);
    const direction: GuessHistoryEntry['direction'] =
      value === target ? 'exact' : value < target ? 'higher' : 'lower';

    const nextHistory = [{ value, direction, proximity }, ...history];
    setHistory(nextHistory);
    setDraft('');

    if (value === target) {
      const earned = Math.max(100, cfg.baseScore - (nextHistory.length - 1) * 75);
      setRoundScore(earned);
      setStatus('won');
      setFeedback(`Found ${target} in ${nextHistory.length} ${nextHistory.length === 1 ? 'try' : 'tries'}!`);
      playGameSfx('win', muted);
      onGameComplete({
        gameId: 'guess',
        score: earned,
        won: true,
        meta: { difficulty, attempts: nextHistory.length },
      });
    } else if (nextHistory.length >= cfg.maxAttempts) {
      setStatus('lost');
      setFeedback(`Out of tries. The hidden number was ${target}.`);
      playGameSfx('lose', muted);
      onGameComplete({
        gameId: 'guess',
        score: 0,
        won: false,
        meta: { difficulty, attempts: nextHistory.length },
      });
    } else {
      playGameSfx('move', muted);
      setFeedback(`Try ${direction === 'higher' ? 'higher' : 'lower'} than ${value} · ${proximity}.`);
    }
  };

  return (
    <GameShell
      meta={meta}
      compact={compact}
      muted={muted}
      onToggleMute={onToggleMute}
      onRestart={() => startNewRound(difficulty)}
      onClose={onClose}
    >
      <div className="flex w-full max-w-[360px] flex-col items-center gap-3.5">
        {/* Difficulty Selector */}
        <div className="inline-flex w-full rounded-md border border-[#E5E5E5] bg-[#F5F5F5] p-0.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
          {(['easy', 'medium', 'hard'] as const).map((diff) => (
            <button
              key={diff}
              type="button"
              onClick={() => startNewRound(diff)}
              className={`flex-1 rounded py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                difficulty === diff
                  ? 'bg-[#171717] text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#525252] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:text-[#F5F5F5]'
              }`}
            >
              {CONFIG[diff].label}
            </button>
          ))}
        </div>

        {/* Metrics */}
        <div className="grid w-full grid-cols-3 gap-2 text-center">
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-1.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">Tries Left</div>
            <div className="font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {remaining}
            </div>
          </div>
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-1.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">Range</div>
            <div className="font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {cfg.label}
            </div>
          </div>
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-1.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">Best</div>
            <div className="font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {highScore}
            </div>
          </div>
        </div>

        {/* Feedback Box */}
        <div className="w-full rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] px-4 py-3 text-center dark:border-[#262626] dark:bg-[#1A1A1A]">
          <div className="text-xs font-medium text-[#171717] dark:text-[#F5F5F5]">{feedback}</div>
          {status === 'won' && (
            <div className="mt-1 font-mono text-xs tabular-nums text-[#737373]">
              Score earned: {roundScore}
            </div>
          )}
        </div>

        {/* Input Form or Replay */}
        {status === 'playing' ? (
          <form onSubmit={handleSubmit} className="flex w-full gap-2">
            <input
              type="number"
              min={1}
              max={cfg.max}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Enter 1–${cfg.max}`}
              className="min-w-0 flex-1 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-2 font-mono text-sm tabular-nums text-[#171717] placeholder:text-[#737373] focus:border-[#171717] focus:outline-none dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5] dark:focus:border-[#737373]"
            />
            <button
              type="submit"
              className="rounded-md bg-[#171717] px-4 py-2 text-xs font-medium text-[#FFFFFF] hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717] whitespace-nowrap"
            >
              Guess
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => startNewRound(difficulty)}
            className="w-full rounded-md bg-[#171717] py-2 text-xs font-medium text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]"
          >
            Play Again
          </button>
        )}

        {/* Guess History */}
        {history.length > 0 && (
          <div className="max-h-36 w-full overflow-y-auto rounded-md border border-[#E5E5E5] bg-[#FFFFFF] divide-y divide-[#E5E5E5] dark:border-[#262626] dark:bg-[#0A0A0A] dark:divide-[#262626]">
            {history.map((entry, idx) => (
              <div key={`${entry.value}_${idx}`} className="flex items-center justify-between px-3 py-1.5 text-xs">
                <span className="font-mono font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                  {entry.value}
                </span>
                <span className="text-[#737373]">
                  {entry.direction === 'exact'
                    ? 'Exact match'
                    : entry.direction === 'higher'
                      ? `Higher · ${entry.proximity}`
                      : `Lower · ${entry.proximity}`}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </GameShell>
  );
};
