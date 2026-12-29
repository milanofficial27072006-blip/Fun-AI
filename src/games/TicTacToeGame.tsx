import React, { useCallback, useEffect, useState } from 'react';
import { playGameSfx } from './gameAudio';
import { getGameMeta, type GameResult } from './gameCatalog';
import { GameShell } from './GameShell';

type Cell = 'X' | 'O' | null;
type Difficulty = 'easy' | 'medium' | 'hard' | '2p';

interface TicTacToeProps {
  compact?: boolean;
  highScore: number;
  muted: boolean;
  onToggleMute: () => void;
  onGameComplete: (result: GameResult) => void;
  onClose?: () => void;
}

const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function checkWinner(board: Cell[]): { winner: 'X' | 'O' | 'draw' | null; line: number[] } {
  for (const line of WIN_LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line };
    }
  }
  if (board.every((cell) => cell !== null)) {
    return { winner: 'draw', line: [] };
  }
  return { winner: null, line: [] };
}

function getEmptyIndices(board: Cell[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < board.length; i++) {
    if (board[i] === null) out.push(i);
  }
  return out;
}

function minimax(board: Cell[], isMaximizing: boolean, depth: number): number {
  const { winner } = checkWinner(board);
  if (winner === 'O') return 10 - depth;
  if (winner === 'X') return depth - 10;
  if (winner === 'draw') return 0;

  const empties = getEmptyIndices(board);
  if (isMaximizing) {
    let best = -Infinity;
    for (const idx of empties) {
      board[idx] = 'O';
      const val = minimax(board, false, depth + 1);
      board[idx] = null;
      if (val > best) best = val;
    }
    return best;
  } else {
    let best = Infinity;
    for (const idx of empties) {
      board[idx] = 'X';
      const val = minimax(board, true, depth + 1);
      board[idx] = null;
      if (val < best) best = val;
    }
    return best;
  }
}

function pickAiMove(board: Cell[], difficulty: Exclude<Difficulty, '2p'>): number {
  const empties = getEmptyIndices(board);
  if (empties.length === 0) return -1;

  if (difficulty === 'easy') {
    return empties[Math.floor(Math.random() * empties.length)];
  }

  // Medium: win if possible, block X win, else 55% optimal / 45% random
  if (difficulty === 'medium') {
    for (const idx of empties) {
      board[idx] = 'O';
      const winNow = checkWinner(board).winner === 'O';
      board[idx] = null;
      if (winNow) return idx;
    }
    for (const idx of empties) {
      board[idx] = 'X';
      const blockNow = checkWinner(board).winner === 'X';
      board[idx] = null;
      if (blockNow) return idx;
    }
    if (Math.random() < 0.45) {
      return empties[Math.floor(Math.random() * empties.length)];
    }
  }

  // Hard (unbeatable minimax)
  let bestScore = -Infinity;
  let bestMoves: number[] = [];
  for (const idx of empties) {
    board[idx] = 'O';
    const score = minimax(board, false, 0);
    board[idx] = null;
    if (score > bestScore) {
      bestScore = score;
      bestMoves = [idx];
    } else if (score === bestScore) {
      bestMoves.push(idx);
    }
  }
  return bestMoves[Math.floor(Math.random() * bestMoves.length)];
}

export const TicTacToeGame: React.FC<TicTacToeProps> = ({
  compact,
  highScore,
  muted,
  onToggleMute,
  onGameComplete,
  onClose,
}) => {
  const meta = getGameMeta('tictactoe');
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [board, setBoard] = useState<Cell[]>(Array(9).fill(null));
  const [turn, setTurn] = useState<'X' | 'O'>('X');
  const [winner, setWinner] = useState<'X' | 'O' | 'draw' | null>(null);
  const [winLine, setWinLine] = useState<number[]>([]);
  const [scores, setScores] = useState({ x: 0, o: 0, draw: 0 });
  const [streak, setStreak] = useState(0);
  const [aiThinking, setAiThinking] = useState(false);

  const resetBoard = useCallback(() => {
    setBoard(Array(9).fill(null));
    setTurn('X');
    setWinner(null);
    setWinLine([]);
    setAiThinking(false);
    playGameSfx('click', muted);
  }, [muted]);

  const finishMatch = useCallback(
    (result: 'X' | 'O' | 'draw', line: number[]) => {
      setWinner(result);
      setWinLine(line);
      if (result === 'X') {
        playGameSfx('win', muted);
        setScores((s) => ({ ...s, x: s.x + 1 }));
        setStreak((st) => {
          const next = st + 1;
          onGameComplete({
            gameId: 'tictactoe',
            score: next,
            won: true,
            meta: { difficulty },
          });
          return next;
        });
      } else if (result === 'O') {
        playGameSfx(difficulty === '2p' ? 'win' : 'lose', muted);
        setScores((s) => ({ ...s, o: s.o + 1 }));
        setStreak(0);
        onGameComplete({
          gameId: 'tictactoe',
          score: 0,
          won: false,
          meta: { difficulty },
        });
      } else {
        playGameSfx('mismatch', muted);
        setScores((s) => ({ ...s, draw: s.draw + 1 }));
        onGameComplete({
          gameId: 'tictactoe',
          score: streak,
          won: false,
          meta: { difficulty },
        });
      }
    },
    [difficulty, muted, onGameComplete, streak]
  );

  const boardRef = React.useRef<Cell[]>(board);
  useEffect(() => {
    boardRef.current = board;
  }, [board]);

  // Trigger AI move when it's O's turn
  useEffect(() => {
    if (difficulty === '2p' || turn !== 'O' || winner) return;
    setAiThinking(true);
    const timer = window.setTimeout(() => {
      const copy = [...boardRef.current];
      const move = pickAiMove(copy, difficulty);
      if (move === -1) {
        setAiThinking(false);
        return;
      }
      copy[move] = 'O';
      setBoard(copy);
      setAiThinking(false);
      const outcome = checkWinner(copy);
      if (outcome.winner) {
        finishMatch(outcome.winner, outcome.line);
      } else {
        playGameSfx('move', muted);
        setTurn('X');
      }
    }, 280);
    return () => window.clearTimeout(timer);
  }, [difficulty, turn, winner, muted, finishMatch]);

  const handleCellClick = (index: number) => {
    if (winner || board[index] || aiThinking) return;
    if (difficulty !== '2p' && turn !== 'X') return;

    const next = [...board];
    next[index] = turn;
    setBoard(next);
    const outcome = checkWinner(next);
    if (outcome.winner) {
      finishMatch(outcome.winner, outcome.line);
    } else {
      playGameSfx('move', muted);
      setTurn(turn === 'X' ? 'O' : 'X');
    }
  };

  const handleChangeDifficulty = (next: Difficulty) => {
    setDifficulty(next);
    setBoard(Array(9).fill(null));
    setTurn('X');
    setWinner(null);
    setWinLine([]);
    setAiThinking(false);
    playGameSfx('click', muted);
  };

  return (
    <GameShell
      meta={meta}
      compact={compact}
      muted={muted}
      onToggleMute={onToggleMute}
      onRestart={resetBoard}
      onClose={onClose}
    >
      <div className="flex w-full max-w-[340px] flex-col items-center gap-4">
        {/* Difficulty / Mode Selector */}
        <div className="inline-flex w-full rounded-md border border-[#E5E5E5] bg-[#F5F5F5] p-0.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
          {(
            [
              { id: 'easy', label: 'Easy' },
              { id: 'medium', label: 'Medium' },
              { id: 'hard', label: 'Hard' },
              { id: '2p', label: '2 Player' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleChangeDifficulty(item.id)}
              className={`flex-1 rounded py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                difficulty === item.id
                  ? 'bg-[#171717] text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#525252] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:text-[#F5F5F5]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Scoreboard */}
        <div className="grid w-full grid-cols-3 gap-2 text-center">
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-2 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">
              {difficulty === '2p' ? 'Player X' : 'You (X)'}
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {scores.x}
            </div>
          </div>
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-2 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">
              Draws
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {scores.draw}
            </div>
          </div>
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-2 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">
              {difficulty === '2p' ? 'Player O' : 'AI (O)'}
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {scores.o}
            </div>
          </div>
        </div>

        {/* Status Line */}
        <div className="flex w-full items-center justify-between text-xs text-[#737373]">
          <span className="font-medium text-[#171717] dark:text-[#F5F5F5]">
            {winner === 'draw'
              ? 'It is a draw.'
              : winner
                ? winner === 'X'
                  ? difficulty === '2p'
                    ? 'Player X wins.'
                    : 'You win.'
                  : difficulty === '2p'
                    ? 'Player O wins.'
                    : 'AI wins.'
                : aiThinking
                  ? 'AI thinking...'
                  : `${turn === 'X' ? (difficulty === '2p' ? 'Player X' : 'Your') : difficulty === '2p' ? 'Player O' : 'AI'} turn (${turn})`}
          </span>
          <span className="font-mono tabular-nums">Best streak: {highScore}</span>
        </div>

        {/* 3x3 Board */}
        <div className="grid w-full grid-cols-3 gap-2">
          {board.map((cell, idx) => {
            const isWinCell = winLine.includes(idx);
            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleCellClick(idx)}
                disabled={Boolean(cell || winner || aiThinking)}
                aria-label={`Cell ${idx + 1} ${cell || 'empty'}`}
                className={`flex aspect-square items-center justify-center rounded-lg border text-3xl font-semibold transition-all select-none ${
                  isWinCell
                    ? 'border-[#171717] bg-[#171717] text-[#FFFFFF] dark:border-[#F5F5F5] dark:bg-[#F5F5F5] dark:text-[#171717]'
                    : cell
                      ? 'border-[#E5E5E5] bg-[#F5F5F5] text-[#171717] dark:border-[#262626] dark:bg-[#1E1E1E] dark:text-[#F5F5F5]'
                      : 'border-[#E5E5E5] bg-[#FFFFFF] text-[#171717] hover:border-[#171717] hover:bg-[#FAFAFA] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5] dark:hover:border-[#737373]'
                }`}
              >
                {cell}
              </button>
            );
          })}
        </div>

        {/* Play Again Button when finished */}
        {winner && (
          <button
            type="button"
            onClick={resetBoard}
            className="w-full rounded-md bg-[#171717] py-2 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717] dark:hover:bg-[#E5E5E5]"
          >
            Play Again
          </button>
        )}
      </div>
    </GameShell>
  );
};
