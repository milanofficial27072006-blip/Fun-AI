import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import { playGameSfx } from './gameAudio';
import { getGameMeta, type GameResult } from './gameCatalog';
import { GameShell } from './GameShell';

type Grid = number[][];
type Dir = 'LEFT' | 'RIGHT' | 'UP' | 'DOWN';

interface Game2048Props {
  compact?: boolean;
  highScore: number;
  muted: boolean;
  onToggleMute: () => void;
  onGameComplete: (result: GameResult) => void;
  onClose?: () => void;
}

const SIZE = 4;

function createEmptyGrid(): Grid {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
}

function addRandomTile(grid: Grid): Grid {
  const next = grid.map((r) => [...r]);
  const empty: Array<[number, number]> = [];
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (next[r][c] === 0) empty.push([r, c]);
    }
  }
  if (empty.length === 0) return next;
  const [rr, cc] = empty[Math.floor(Math.random() * empty.length)];
  next[rr][cc] = Math.random() < 0.9 ? 2 : 4;
  return next;
}

function createInitialGrid(): Grid {
  return addRandomTile(addRandomTile(createEmptyGrid()));
}

function slideRowLeft(row: number[]): { next: number[]; gained: number; merged: boolean } {
  const compact = row.filter((v) => v !== 0);
  const out: number[] = [];
  let gained = 0;
  let merged = false;
  let i = 0;
  while (i < compact.length) {
    if (i + 1 < compact.length && compact[i] === compact[i + 1]) {
      const val = compact[i] * 2;
      out.push(val);
      gained += val;
      merged = true;
      i += 2;
    } else {
      out.push(compact[i]);
      i += 1;
    }
  }
  while (out.length < SIZE) out.push(0);
  return { next: out, gained, merged };
}

function rotateGridCW(grid: Grid): Grid {
  const next = createEmptyGrid();
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      next[c][SIZE - 1 - r] = grid[r][c];
    }
  }
  return next;
}

function moveGrid(grid: Grid, dir: Dir): { next: Grid; moved: boolean; gained: number; merged: boolean } {
  // Normalize direction to LEFT using rotations
  const rotations = dir === 'LEFT' ? 0 : dir === 'DOWN' ? 1 : dir === 'RIGHT' ? 2 : 3;
  let working = grid.map((r) => [...r]);
  for (let i = 0; i < rotations; i++) working = rotateGridCW(working);

  let gained = 0;
  let moved = false;
  let merged = false;
  const shifted = working.map((row) => {
    const res = slideRowLeft(row);
    gained += res.gained;
    if (res.merged) merged = true;
    for (let i = 0; i < SIZE; i++) {
      if (res.next[i] !== row[i]) moved = true;
    }
    return res.next;
  });

  // Rotate back
  let result = shifted;
  const backRotations = (4 - rotations) % 4;
  for (let i = 0; i < backRotations; i++) result = rotateGridCW(result);

  return { next: result, moved, gained, merged };
}

function hasMovesAvailable(grid: Grid): boolean {
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (grid[r][c] === 0) return true;
      if (c + 1 < SIZE && grid[r][c] === grid[r][c + 1]) return true;
      if (r + 1 < SIZE && grid[r][c] === grid[r + 1][c]) return true;
    }
  }
  return false;
}

function maxTile(grid: Grid): number {
  let max = 0;
  for (const row of grid) {
    for (const v of row) {
      if (v > max) max = v;
    }
  }
  return max;
}

function getTileStyle(val: number): string {
  switch (val) {
    case 0:
      return 'bg-[#E5E5E5]/60 text-transparent dark:bg-[#1E1E1E]';
    case 2:
      return 'bg-[#FFFFFF] text-[#404040] border border-[#E5E5E5] dark:bg-[#262626] dark:text-[#E5E5E5] dark:border-[#333333]';
    case 4:
      return 'bg-[#FAFAFA] text-[#171717] border border-[#D4D4D4] dark:bg-[#303030] dark:text-[#F5F5F5] dark:border-[#404040]';
    case 8:
      return 'bg-[#E5E5E5] text-[#171717] dark:bg-[#404040] dark:text-[#FFFFFF]';
    case 16:
      return 'bg-[#D4D4D4] text-[#171717] dark:bg-[#525252] dark:text-[#FFFFFF]';
    case 32:
      return 'bg-[#A3A3A3] text-[#FFFFFF] dark:bg-[#666666] dark:text-[#FFFFFF]';
    case 64:
      return 'bg-[#737373] text-[#FFFFFF] dark:bg-[#8A8A8A] dark:text-[#0A0A0A]';
    case 128:
      return 'bg-[#525252] text-[#FFFFFF] dark:bg-[#B3B3B3] dark:text-[#0A0A0A]';
    case 256:
      return 'bg-[#404040] text-[#FFFFFF] dark:bg-[#D4D4D4] dark:text-[#0A0A0A]';
    case 512:
      return 'bg-[#262626] text-[#FFFFFF] dark:bg-[#E5E5E5] dark:text-[#0A0A0A]';
    default:
      return 'bg-[#171717] text-[#FFFFFF] dark:bg-[#FFFFFF] dark:text-[#0A0A0A]';
  }
}

export const Game2048: React.FC<Game2048Props> = ({
  compact,
  highScore,
  muted,
  onToggleMute,
  onGameComplete,
  onClose,
}) => {
  const meta = getGameMeta('2048');
  const [grid, setGrid] = useState<Grid>(() => createInitialGrid());
  const [score, setScore] = useState(0);
  const [bestLocal, setBestLocal] = useState(highScore);
  const [won2048, setWon2048] = useState(false);
  const [keepPlaying, setKeepPlaying] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [reported, setReported] = useState(false);

  const gridRef = useRef<Grid>(grid);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    gridRef.current = grid;
  }, [grid]);

  useEffect(() => {
    setBestLocal((b) => Math.max(b, highScore));
  }, [highScore]);

  const restart = useCallback(() => {
    const fresh = createInitialGrid();
    gridRef.current = fresh;
    setGrid(fresh);
    setScore(0);
    setWon2048(false);
    setKeepPlaying(false);
    setGameOver(false);
    setReported(false);
    playGameSfx('click', muted);
  }, [muted]);

  const executeMove = useCallback(
    (dir: Dir) => {
      if (gameOver) return;
      const res = moveGrid(gridRef.current, dir);
      if (!res.moved) return;
      const withNew = addRandomTile(res.next);
      gridRef.current = withNew;
      setGrid(withNew);
      playGameSfx(res.merged ? 'merge' : 'move', muted);

      const nextScore = score + res.gained;
      setScore(nextScore);
      setBestLocal((b) => Math.max(b, nextScore));

      const highest = maxTile(withNew);
      if (highest >= 2048 && !won2048 && !keepPlaying) {
        setWon2048(true);
        playGameSfx('win', muted);
        if (!reported) {
          setReported(true);
          onGameComplete({
            gameId: '2048',
            score: nextScore,
            won: true,
            meta: { maxTile: highest },
          });
        }
      } else if (!hasMovesAvailable(withNew)) {
        setGameOver(true);
        playGameSfx('lose', muted);
        if (!reported) {
          setReported(true);
          onGameComplete({
            gameId: '2048',
            score: nextScore,
            won: highest >= 2048,
            meta: { maxTile: highest },
          });
        }
      }
    },
    [gameOver, score, muted, won2048, keepPlaying, reported, onGameComplete]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const key = e.key.toLowerCase();
      if (key === 'arrowleft' || key === 'a') {
        e.preventDefault();
        executeMove('LEFT');
      } else if (key === 'arrowright' || key === 'd') {
        e.preventDefault();
        executeMove('RIGHT');
      } else if (key === 'arrowup' || key === 'w') {
        e.preventDefault();
        executeMove('UP');
      } else if (key === 'arrowdown' || key === 's') {
        e.preventDefault();
        executeMove('DOWN');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [executeMove]);

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 20 && Math.abs(dy) < 20) return;
    if (Math.abs(dx) > Math.abs(dy)) executeMove(dx > 0 ? 'RIGHT' : 'LEFT');
    else executeMove(dy > 0 ? 'DOWN' : 'UP');
  };

  return (
    <GameShell
      meta={meta}
      compact={compact}
      muted={muted}
      onToggleMute={onToggleMute}
      onRestart={restart}
      onClose={onClose}
    >
      <div className="flex w-full max-w-[340px] flex-col items-center gap-3.5">
        <div className="grid w-full grid-cols-2 gap-2 text-center">
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-1.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">Score</div>
            <div className="font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {score}
            </div>
          </div>
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-1.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">Best</div>
            <div className="font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {bestLocal}
            </div>
          </div>
        </div>

        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="relative w-full rounded-lg border border-[#E5E5E5] bg-[#F5F5F5] p-2 touch-none dark:border-[#262626] dark:bg-[#0A0A0A]"
          role="application"
          aria-label="2048 game board"
        >
          <div className="grid grid-cols-4 gap-2">
            {grid.flat().map((val, idx) => (
              <div
                key={idx}
                className={`flex aspect-square items-center justify-center rounded-md font-mono font-bold tabular-nums transition-colors select-none ${
                  val >= 1024 ? 'text-base' : val >= 128 ? 'text-lg' : 'text-xl'
                } ${getTileStyle(val)}`}
              >
                {val > 0 ? val : ''}
              </div>
            ))}
          </div>

          {won2048 && !keepPlaying && (
            <div className="absolute inset-0 flex flex-col items-center justify-center rounded-lg bg-[#FFFFFF]/90 p-5 text-center backdrop-blur-[2px] dark:bg-[#0A0A0A]/90">
              <div className="text-lg font-semibold text-[#171717] dark:text-[#F5F5F5]">
                You reached 2048!
              </div>
              <div className="mt-1 font-mono text-sm tabular-nums text-[#737373]">
                Score: {score}
              </div>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setKeepPlaying(true)}
                  className="rounded-md bg-[#171717] px-4 py-2 text-xs font-medium text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]"
                >
                  Keep Playing
                </button>
                <button
                  type="button"
                  onClick={restart}
                  className="rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#171717] dark:border-[#262626] dark:bg-[#141414] dark:text-[#F5F5F5]"
                >
                  New Game
                </button>
              </div>
            </div>
          )}

          {gameOver && (
            <div className="absolute inset-0 flex flex-col items-center justify-center rounded-lg bg-[#FFFFFF]/90 p-5 text-center backdrop-blur-[2px] dark:bg-[#0A0A0A]/90">
              <div className="text-base font-semibold text-[#171717] dark:text-[#F5F5F5]">
                No more moves
              </div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                {score}
              </div>
              <button
                type="button"
                onClick={restart}
                className="mt-4 rounded-md bg-[#171717] px-5 py-2 text-xs font-medium text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]"
              >
                Play Again
              </button>
            </div>
          )}
        </div>

        {/* Directional controls for touch & mouse */}
        <div className="flex items-center gap-1.5" aria-label="Slide controls">
          <button
            type="button"
            onClick={() => executeMove('LEFT')}
            aria-label="Slide left"
            className="flex h-9 w-11 items-center justify-center rounded-md border border-[#E5E5E5] bg-[#FAFAFA] text-[#171717] active:bg-[#E5E5E5] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-[#F5F5F5]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => executeMove('UP')}
            aria-label="Slide up"
            className="flex h-9 w-11 items-center justify-center rounded-md border border-[#E5E5E5] bg-[#FAFAFA] text-[#171717] active:bg-[#E5E5E5] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-[#F5F5F5]"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => executeMove('DOWN')}
            aria-label="Slide down"
            className="flex h-9 w-11 items-center justify-center rounded-md border border-[#E5E5E5] bg-[#FAFAFA] text-[#171717] active:bg-[#E5E5E5] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-[#F5F5F5]"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => executeMove('RIGHT')}
            aria-label="Slide right"
            className="flex h-9 w-11 items-center justify-center rounded-md border border-[#E5E5E5] bg-[#FAFAFA] text-[#171717] active:bg-[#E5E5E5] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-[#F5F5F5]"
          >
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </GameShell>
  );
};
