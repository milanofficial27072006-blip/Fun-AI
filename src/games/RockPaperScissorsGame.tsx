import React, { useCallback, useState } from 'react';
import { Hand, Scissors, ScrollText } from 'lucide-react';
import { playGameSfx } from './gameAudio';
import { getGameMeta, type GameResult } from './gameCatalog';
import { GameShell } from './GameShell';

type Choice = 'rock' | 'paper' | 'scissors';
type MatchFormat = 'bo3' | 'bo5' | 'endless';
type RoundOutcome = 'win' | 'lose' | 'draw';

interface RpsProps {
  compact?: boolean;
  highScore: number;
  muted: boolean;
  onToggleMute: () => void;
  onGameComplete: (result: GameResult) => void;
  onClose?: () => void;
}

const CHOICES: ReadonlyArray<{ id: Choice; label: string; Icon: React.FC<{ className?: string }> }> = [
  { id: 'rock', label: 'Rock', Icon: Hand },
  { id: 'paper', label: 'Paper', Icon: ScrollText },
  { id: 'scissors', label: 'Scissors', Icon: Scissors },
];

const FORMATS: ReadonlyArray<{ id: MatchFormat; label: string; targetWins: number | null }> = [
  { id: 'bo3', label: 'Best of 3', targetWins: 2 },
  { id: 'bo5', label: 'Best of 5', targetWins: 3 },
  { id: 'endless', label: 'Endless', targetWins: null },
];

function decideRound(player: Choice, ai: Choice): RoundOutcome {
  if (player === ai) return 'draw';
  if (
    (player === 'rock' && ai === 'scissors') ||
    (player === 'paper' && ai === 'rock') ||
    (player === 'scissors' && ai === 'paper')
  ) {
    return 'win';
  }
  return 'lose';
}

export const RockPaperScissorsGame: React.FC<RpsProps> = ({
  compact,
  highScore,
  muted,
  onToggleMute,
  onGameComplete,
  onClose,
}) => {
  const meta = getGameMeta('rps');
  const [format, setFormat] = useState<MatchFormat>('bo3');
  const [playerWins, setPlayerWins] = useState(0);
  const [aiWins, setAiWins] = useState(0);
  const [draws, setDraws] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(highScore);
  const [lastRound, setLastRound] = useState<{
    player: Choice;
    ai: Choice;
    outcome: RoundOutcome;
  } | null>(null);
  const [seriesOver, setSeriesOver] = useState<'win' | 'lose' | null>(null);

  const resetMatch = useCallback(
    (nextFormat: MatchFormat = format) => {
      setFormat(nextFormat);
      setPlayerWins(0);
      setAiWins(0);
      setDraws(0);
      setStreak(0);
      setLastRound(null);
      setSeriesOver(null);
      playGameSfx('click', muted);
    },
    [format, muted]
  );

  const handlePick = (choice: Choice) => {
    if (seriesOver) return;
    const aiChoice = CHOICES[Math.floor(Math.random() * CHOICES.length)].id;
    const outcome = decideRound(choice, aiChoice);
    setLastRound({ player: choice, ai: aiChoice, outcome });

    let nextP = playerWins;
    let nextA = aiWins;
    let nextStreak = streak;

    if (outcome === 'win') {
      nextP += 1;
      nextStreak += 1;
      setPlayerWins(nextP);
      setStreak(nextStreak);
      setBestStreak((b) => Math.max(b, nextStreak));
      playGameSfx('score', muted);
    } else if (outcome === 'lose') {
      nextA += 1;
      nextStreak = 0;
      setAiWins(nextA);
      setStreak(0);
      playGameSfx('mismatch', muted);
    } else {
      setDraws((d) => d + 1);
      playGameSfx('move', muted);
    }

    const fmtObj = FORMATS.find((f) => f.id === format);
    if (fmtObj?.targetWins) {
      if (nextP >= fmtObj.targetWins) {
        setSeriesOver('win');
        playGameSfx('win', muted);
        onGameComplete({
          gameId: 'rps',
          score: Math.max(nextStreak, nextP),
          won: true,
          meta: { mode: format },
        });
      } else if (nextA >= fmtObj.targetWins) {
        setSeriesOver('lose');
        playGameSfx('lose', muted);
        onGameComplete({
          gameId: 'rps',
          score: Math.max(nextStreak, nextP),
          won: false,
          meta: { mode: format },
        });
      }
    } else if (outcome === 'win' || outcome === 'lose') {
      onGameComplete({
        gameId: 'rps',
        score: nextStreak,
        won: outcome === 'win',
        meta: { mode: 'endless' },
      });
    }
  };

  const renderChoiceLabel = (c: Choice) => CHOICES.find((x) => x.id === c)?.label || c;

  return (
    <GameShell
      meta={meta}
      compact={compact}
      muted={muted}
      onToggleMute={onToggleMute}
      onRestart={() => resetMatch(format)}
      onClose={onClose}
    >
      <div className="flex w-full max-w-[360px] flex-col items-center gap-4">
        {/* Format Toggle */}
        <div className="inline-flex w-full rounded-md border border-[#E5E5E5] bg-[#F5F5F5] p-0.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
          {FORMATS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => resetMatch(f.id)}
              className={`flex-1 rounded py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                format === f.id
                  ? 'bg-[#171717] text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#525252] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:text-[#F5F5F5]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Scoreboard */}
        <div className="grid w-full grid-cols-3 gap-2 text-center">
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-2 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">You</div>
            <div className="font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {playerWins}
            </div>
          </div>
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-2 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">Draws</div>
            <div className="font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {draws}
            </div>
          </div>
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-2 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">AI</div>
            <div className="font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {aiWins}
            </div>
          </div>
        </div>

        {/* Match Arena */}
        <div className="flex w-full flex-col items-center justify-center rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] px-4 py-5 text-center dark:border-[#262626] dark:bg-[#1A1A1A]">
          {lastRound ? (
            <>
              <div className="flex items-center gap-6 text-xs text-[#737373]">
                <div className="flex flex-col items-center gap-1">
                  <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                    {renderChoiceLabel(lastRound.player)}
                  </span>
                  <span>You</span>
                </div>
                <span className="text-[11px] font-medium text-[#737373]">vs</span>
                <div className="flex flex-col items-center gap-1">
                  <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                    {renderChoiceLabel(lastRound.ai)}
                  </span>
                  <span>AI</span>
                </div>
              </div>
              <div className="mt-3 text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
                {seriesOver === 'win'
                  ? 'You won the match!'
                  : seriesOver === 'lose'
                    ? 'AI won the match.'
                    : lastRound.outcome === 'win'
                      ? 'You win this round!'
                      : lastRound.outcome === 'lose'
                        ? 'AI wins this round.'
                        : 'Draw round.'}
              </div>
            </>
          ) : (
            <div className="text-xs text-[#737373]">Choose Rock, Paper, or Scissors to start.</div>
          )}
          <div className="mt-2 font-mono text-[11px] tabular-nums text-[#737373]">
            Streak: {streak} · Best: {bestStreak}
          </div>
        </div>

        {/* Choices */}
        <div className="grid w-full grid-cols-3 gap-2">
          {CHOICES.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => handlePick(id)}
              disabled={Boolean(seriesOver)}
              className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] py-4 text-xs font-medium text-[#171717] transition-colors hover:border-[#171717] hover:bg-[#FAFAFA] disabled:opacity-40 dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5] dark:hover:border-[#737373]"
            >
              <Icon className="h-5 w-5" />
              {label}
            </button>
          ))}
        </div>

        {seriesOver && (
          <button
            type="button"
            onClick={() => resetMatch(format)}
            className="w-full rounded-md bg-[#171717] py-2 text-xs font-medium text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]"
          >
            Play Again
          </button>
        )}
      </div>
    </GameShell>
  );
};
