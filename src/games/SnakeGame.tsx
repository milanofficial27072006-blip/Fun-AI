import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Pause, Play } from 'lucide-react';
import { playGameSfx } from './gameAudio';
import { getGameMeta, type GamePhase, type GameResult } from './gameCatalog';
import { GameShell } from './GameShell';

type Point = { x: number; y: number };
type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

interface SnakeProps {
  compact?: boolean;
  highScore: number;
  muted: boolean;
  onToggleMute: () => void;
  onGameComplete: (result: GameResult) => void;
  onClose?: () => void;
}

const GRID_SIZE = 18;
const INITIAL_SPEED_MS = 165;
const MIN_SPEED_MS = 72;

function randomFood(snake: Point[]): Point {
  const occupied = new Set(snake.map((p) => `${p.x},${p.y}`));
  const free: Point[] = [];
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      if (!occupied.has(`${x},${y}`)) free.push({ x, y });
    }
  }
  if (free.length === 0) return { x: 0, y: 0 };
  return free[Math.floor(Math.random() * free.length)];
}

function initialSnake(): Point[] {
  const mid = Math.floor(GRID_SIZE / 2);
  return [
    { x: mid, y: mid },
    { x: mid - 1, y: mid },
    { x: mid - 2, y: mid },
  ];
}

const OPPOSITE: Record<Direction, Direction> = {
  UP: 'DOWN',
  DOWN: 'UP',
  LEFT: 'RIGHT',
  RIGHT: 'LEFT',
};

export const SnakeGame: React.FC<SnakeProps> = ({
  compact,
  highScore,
  muted,
  onToggleMute,
  onGameComplete,
  onClose,
}) => {
  const meta = getGameMeta('snake');
  const [phase, setPhase] = useState<GamePhase>('TITLE_MENU');
  const [snake, setSnake] = useState<Point[]>(() => initialSnake());
  const [food, setFood] = useState<Point>(() => randomFood(initialSnake()));
  const [score, setScore] = useState(0);
  const [bestLocal, setBestLocal] = useState(highScore);

  const dirRef = useRef<Direction>('RIGHT');
  const nextDirRef = useRef<Direction>('RIGHT');
  const snakeRef = useRef<Point[]>(snake);
  const foodRef = useRef<Point>(food);
  const scoreRef = useRef(0);
  const mutedRef = useRef(muted);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    snakeRef.current = snake;
  }, [snake]);

  useEffect(() => {
    setBestLocal((b) => Math.max(b, highScore));
  }, [highScore]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    foodRef.current = food;
  }, [food]);

  const startNewGame = useCallback(() => {
    const startSnake = initialSnake();
    const startFood = randomFood(startSnake);
    dirRef.current = 'RIGHT';
    nextDirRef.current = 'RIGHT';
    scoreRef.current = 0;
    snakeRef.current = startSnake;
    foodRef.current = startFood;
    setSnake(startSnake);
    setFood(startFood);
    setScore(0);
    setPhase('PLAYING');
    playGameSfx('click', mutedRef.current);
  }, []);

  const togglePause = useCallback(() => {
    setPhase((p) => {
      if (p === 'PLAYING') {
        playGameSfx('click', mutedRef.current);
        return 'PAUSED';
      }
      if (p === 'PAUSED') {
        playGameSfx('click', mutedRef.current);
        return 'PLAYING';
      }
      return p;
    });
  }, []);

  const queueDirection = useCallback((next: Direction) => {
    if (OPPOSITE[dirRef.current] === next) return;
    nextDirRef.current = next;
  }, []);

  // Keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const isArrow = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key);
      if (phase === 'PLAYING' && isArrow) {
        e.preventDefault();
      }
      if (key === ' ' && (phase === 'PLAYING' || phase === 'PAUSED')) {
        e.preventDefault();
        togglePause();
        return;
      }
      if (key === 'arrowup' || key === 'w') queueDirection('UP');
      else if (key === 'arrowdown' || key === 's') queueDirection('DOWN');
      else if (key === 'arrowleft' || key === 'a') queueDirection('LEFT');
      else if (key === 'arrowright' || key === 'd') queueDirection('RIGHT');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, queueDirection, togglePause]);

  // Game tick loop with progressive speed scaling
  useEffect(() => {
    if (phase !== 'PLAYING') return;
    const speedLevel = Math.floor(score / 40);
    const delay = Math.max(MIN_SPEED_MS, INITIAL_SPEED_MS - speedLevel * 11);

    const timer = window.setInterval(() => {
      const prev = snakeRef.current;
      const dir = nextDirRef.current;
      dirRef.current = dir;
      const head = prev[0];
      let nx = head.x;
      let ny = head.y;
      if (dir === 'UP') ny -= 1;
      else if (dir === 'DOWN') ny += 1;
      else if (dir === 'LEFT') nx -= 1;
      else nx += 1;

      const hitWall = nx < 0 || nx >= GRID_SIZE || ny < 0 || ny >= GRID_SIZE;
      const ateFood = nx === foodRef.current.x && ny === foodRef.current.y;
      const bodyToCheck = ateFood ? prev : prev.slice(0, prev.length - 1);
      const hitSelf = bodyToCheck.some((seg) => seg.x === nx && seg.y === ny);

      if (hitWall || hitSelf) {
        playGameSfx('lose', mutedRef.current);
        const finalScore = scoreRef.current;
        setPhase('GAME_OVER');
        onGameComplete({
          gameId: 'snake',
          score: finalScore,
          won: finalScore >= 100,
        });
        return;
      }

      const nextSnake = [{ x: nx, y: ny }, ...prev];
      if (ateFood) {
        const nextScore = scoreRef.current + 10;
        scoreRef.current = nextScore;
        setScore(nextScore);
        setBestLocal((b) => Math.max(b, nextScore));
        const nf = randomFood(nextSnake);
        foodRef.current = nf;
        setFood(nf);
        playGameSfx('score', mutedRef.current);
      } else {
        nextSnake.pop();
      }
      snakeRef.current = nextSnake;
      setSnake(nextSnake);
    }, delay);

    return () => window.clearInterval(timer);
  }, [phase, score, onGameComplete]);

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
    if (Math.abs(dx) < 18 && Math.abs(dy) < 18) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      queueDirection(dx > 0 ? 'RIGHT' : 'LEFT');
    } else {
      queueDirection(dy > 0 ? 'DOWN' : 'UP');
    }
  };

  const speedMultiplier = (1 + Math.floor(score / 40) * 0.2).toFixed(1);

  return (
    <GameShell
      meta={meta}
      compact={compact}
      muted={muted}
      onToggleMute={onToggleMute}
      onRestart={startNewGame}
      onClose={onClose}
      headerRight={
        phase === 'PLAYING' || phase === 'PAUSED' ? (
          <button
            type="button"
            onClick={togglePause}
            aria-label={phase === 'PAUSED' ? 'Resume game' : 'Pause game'}
            className="rounded-md p-1.5 text-[#525252] transition-colors hover:bg-[#E5E5E5] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
          >
            {phase === 'PAUSED' ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          </button>
        ) : null
      }
    >
      <div className="flex w-full max-w-[360px] flex-col items-center gap-3.5">
        {/* Metrics Strip */}
        <div className="grid w-full grid-cols-3 gap-2 text-center">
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
          <div className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] py-1.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
            <div className="text-[10px] font-medium uppercase tracking-wide text-[#737373]">Speed</div>
            <div className="font-mono text-base font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
              {speedMultiplier}×
            </div>
          </div>
        </div>

        {/* Board */}
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="relative aspect-square w-full overflow-hidden rounded-lg border border-[#E5E5E5] bg-[#F5F5F5] touch-none dark:border-[#262626] dark:bg-[#0A0A0A]"
          role="application"
          aria-label="Snake game board"
        >
          {/* Snake segments */}
          {snake.map((seg, i) => (
            <div
              key={`${seg.x}_${seg.y}_${i}`}
              style={{
                width: `${100 / GRID_SIZE}%`,
                height: `${100 / GRID_SIZE}%`,
                left: `${(seg.x * 100) / GRID_SIZE}%`,
                top: `${(seg.y * 100) / GRID_SIZE}%`,
              }}
              className="absolute p-[1px]"
            >
              <div
                className={`h-full w-full rounded-[3px] ${
                  i === 0
                    ? 'bg-[#171717] dark:bg-[#FFFFFF]'
                    : i < 4
                      ? 'bg-[#404040] dark:bg-[#D4D4D4]'
                      : 'bg-[#737373] dark:bg-[#A3A3A3]'
                }`}
              />
            </div>
          ))}

          {/* Food target */}
          <div
            style={{
              width: `${100 / GRID_SIZE}%`,
              height: `${100 / GRID_SIZE}%`,
              left: `${(food.x * 100) / GRID_SIZE}%`,
              top: `${(food.y * 100) / GRID_SIZE}%`,
            }}
            className="absolute flex items-center justify-center p-[2px]"
          >
            <div className="h-full w-full rounded-full border-2 border-[#171717] bg-[#FFFFFF] dark:border-[#F5F5F5] dark:bg-[#171717]" />
          </div>

          {/* Overlays */}
          {phase === 'TITLE_MENU' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#FFFFFF]/88 p-5 text-center backdrop-blur-[2px] dark:bg-[#0A0A0A]/88">
              <div className="text-base font-semibold text-[#171717] dark:text-[#F5F5F5]">
                Ready to play Snake?
              </div>
              <p className="mt-1 text-xs text-[#737373]">
                Use arrows, WASD, swipe, or the buttons below.
              </p>
              <button
                type="button"
                onClick={startNewGame}
                className="mt-4 rounded-md bg-[#171717] px-5 py-2 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717]"
              >
                Start Game
              </button>
            </div>
          )}

          {phase === 'PAUSED' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#FFFFFF]/82 p-5 text-center backdrop-blur-[2px] dark:bg-[#0A0A0A]/82">
              <div className="text-base font-semibold text-[#171717] dark:text-[#F5F5F5]">Paused</div>
              <button
                type="button"
                onClick={togglePause}
                className="mt-3 rounded-md bg-[#171717] px-5 py-2 text-xs font-medium text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]"
              >
                Resume
              </button>
            </div>
          )}

          {phase === 'GAME_OVER' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#FFFFFF]/90 p-5 text-center backdrop-blur-[2px] dark:bg-[#0A0A0A]/90">
              <div className="text-base font-semibold text-[#171717] dark:text-[#F5F5F5]">
                {score >= 100 ? 'Great run!' : 'Game Over'}
              </div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                {score}
              </div>
              <div className="mt-0.5 text-xs text-[#737373]">
                {score >= bestLocal && score > 0 ? 'New personal best!' : `Best: ${bestLocal}`}
              </div>
              <button
                type="button"
                onClick={startNewGame}
                className="mt-4 rounded-md bg-[#171717] px-5 py-2 text-xs font-medium text-[#FFFFFF] hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717]"
              >
                Play Again
              </button>
            </div>
          )}
        </div>

        {/* Mobile / Click D-Pad Controls */}
        <div className="grid grid-cols-3 gap-1.5" aria-label="Directional controls">
          <div />
          <button
            type="button"
            onClick={() => queueDirection('UP')}
            aria-label="Move up"
            className="flex h-10 w-12 items-center justify-center rounded-md border border-[#E5E5E5] bg-[#FAFAFA] text-[#171717] active:bg-[#E5E5E5] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-[#F5F5F5] dark:active:bg-[#262626]"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
          <div />
          <button
            type="button"
            onClick={() => queueDirection('LEFT')}
            aria-label="Move left"
            className="flex h-10 w-12 items-center justify-center rounded-md border border-[#E5E5E5] bg-[#FAFAFA] text-[#171717] active:bg-[#E5E5E5] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-[#F5F5F5] dark:active:bg-[#262626]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => (phase === 'PLAYING' || phase === 'PAUSED' ? togglePause() : startNewGame())}
            aria-label={phase === 'PLAYING' ? 'Pause' : 'Start or resume'}
            className="flex h-10 w-12 items-center justify-center rounded-md bg-[#171717] text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]"
          >
            {phase === 'PLAYING' ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => queueDirection('RIGHT')}
            aria-label="Move right"
            className="flex h-10 w-12 items-center justify-center rounded-md border border-[#E5E5E5] bg-[#FAFAFA] text-[#171717] active:bg-[#E5E5E5] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-[#F5F5F5] dark:active:bg-[#262626]"
          >
            <ArrowRight className="h-4 w-4" />
          </button>
          <div />
          <button
            type="button"
            onClick={() => queueDirection('DOWN')}
            aria-label="Move down"
            className="flex h-10 w-12 items-center justify-center rounded-md border border-[#E5E5E5] bg-[#FAFAFA] text-[#171717] active:bg-[#E5E5E5] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-[#F5F5F5] dark:active:bg-[#262626]"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
          <div />
        </div>
      </div>
    </GameShell>
  );
};
