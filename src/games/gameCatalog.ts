export type GameId = 'tictactoe' | 'snake' | '2048' | 'memory' | 'rps' | 'guess';

export type GameCategory = 'Classic' | 'Arcade' | 'Puzzle' | 'Strategy';

export type GamePhase = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'ROUND_SUMMARY' | 'GAME_OVER';

export interface GameMeta {
  id: GameId;
  title: string;
  shortTitle: string;
  category: GameCategory;
  description: string;
  rules: string[];
  controls: string;
  difficultyLabel: string;
  scoreLabel: string;
  keywords: string[];
}

export interface GameAchievement {
  id: string;
  title: string;
  description: string;
  gameId?: GameId;
}

export interface GameResult {
  gameId: GameId;
  score: number;
  won: boolean;
  meta?: {
    difficulty?: string;
    maxTile?: number;
    moves?: number;
    attempts?: number;
    mode?: string;
  };
}

export interface GameStats {
  userId: string;
  totalPlayed: number;
  totalWins: number;
  highScores: Partial<Record<GameId, number>>;
  playCounts: Partial<Record<GameId, number>>;
  favorites: GameId[];
  recentlyPlayed: GameId[];
  achievements: string[];
  updatedAtMs?: number;
}

export const GAME_IDS: ReadonlyArray<GameId> = [
  'tictactoe',
  'snake',
  '2048',
  'memory',
  'rps',
  'guess',
];

export const GAME_CATEGORIES: ReadonlyArray<'All' | GameCategory> = [
  'All',
  'Arcade',
  'Puzzle',
  'Strategy',
  'Classic',
];

export const GAMES_CATALOG: ReadonlyArray<GameMeta> = [
  {
    id: 'tictactoe',
    title: 'Tic Tac Toe',
    shortTitle: 'Tic Tac Toe',
    category: 'Strategy',
    description: 'Outsmart the AI across three difficulties or play locally with a friend.',
    rules: [
      'Players take turns placing X and O on a 3×3 grid.',
      'Align three marks horizontally, vertically, or diagonally to win.',
      'Switch between Easy, Medium, Unbeatable Hard AI, or 2-Player local mode.',
    ],
    controls: 'Click or tap any empty cell.',
    difficultyLabel: 'Easy · Medium · Hard · 2P',
    scoreLabel: 'Win streak',
    keywords: ['tic tac toe', 'tictactoe', 'tic-tac-toe', 'noughts and crosses', 'x and o', 'xo game'],
  },
  {
    id: 'snake',
    title: 'Snake',
    shortTitle: 'Snake',
    category: 'Arcade',
    description: 'Guide the growing snake, eat targets, and survive rising speeds.',
    rules: [
      'Steer the snake to eat food tiles and increase your score.',
      'Speed increases smoothly every 4 targets eaten.',
      'Avoid running into the walls or your own tail. Press Space to pause.',
    ],
    controls: 'Arrow keys / WASD, swipe, or on-screen controls.',
    difficultyLabel: 'Progressive speed',
    scoreLabel: 'Best score',
    keywords: ['snake', 'snake game', 'play snake'],
  },
  {
    id: '2048',
    title: '2048 Puzzle',
    shortTitle: '2048',
    category: 'Puzzle',
    description: 'Slide and merge matching numbers to reach the 2048 tile and beyond.',
    rules: [
      'Slide all tiles in one direction per move.',
      'When two tiles with the same number collide, they merge into one.',
      'Reach 2048 to win, or keep going to push your highest score.',
    ],
    controls: 'Arrow keys / WASD, swipe, or directional buttons.',
    difficultyLabel: 'Endless strategy',
    scoreLabel: 'Best score',
    keywords: ['2048', 'puzzle 2048', 'merge game', 'number merge'],
  },
  {
    id: 'memory',
    title: 'Memory Match',
    shortTitle: 'Memory Match',
    category: 'Puzzle',
    description: 'Flip cards, track positions, and clear matching pairs against the clock.',
    rules: [
      'Flip two cards each turn to uncover matching symbol pairs.',
      'Fewer moves and faster completion earn a higher score.',
      'Choose Easy (6 pairs), Medium (8 pairs), or Hard (12 pairs).',
    ],
    controls: 'Click or tap cards to flip.',
    difficultyLabel: 'Easy · Medium · Hard',
    scoreLabel: 'Best score',
    keywords: ['memory', 'memory match', 'memory game', 'card match', 'matching game', 'flip cards'],
  },
  {
    id: 'rps',
    title: 'Rock Paper Scissors',
    shortTitle: 'RPS',
    category: 'Classic',
    description: 'Fast rounds against AI with Best of 3, Best of 5, or Endless play.',
    rules: [
      'Rock beats Scissors, Scissors beats Paper, and Paper beats Rock.',
      'Pick a match format: Best of 3, Best of 5, or Endless.',
      'Track wins, draws, and your best victory streak.',
    ],
    controls: 'Click or tap Rock, Paper, or Scissors.',
    difficultyLabel: 'Bo3 · Bo5 · Endless',
    scoreLabel: 'Best streak',
    keywords: ['rock paper scissors', 'rps', 'stone paper scissors', 'roshambo'],
  },
  {
    id: 'guess',
    title: 'Number Guessing',
    shortTitle: 'Number Guess',
    category: 'Classic',
    description: 'Decode the hidden number using hot/cold hints before tries run out.',
    rules: [
      'Guess the secret number within the allowed attempts.',
      'After each guess, get a higher/lower direction and proximity hint.',
      'Easier ranges build confidence; Hard mode challenges 1–500.',
    ],
    controls: 'Type a number and press Enter or Submit.',
    difficultyLabel: '1–50 · 1–100 · 1–500',
    scoreLabel: 'Best score',
    keywords: ['number guessing', 'guess the number', 'guessing game', 'number guess', 'guess game'],
  },
];

export const ACHIEVEMENTS: ReadonlyArray<GameAchievement> = [
  {
    id: 'first_win',
    title: 'First Victory',
    description: 'Win any game for the first time.',
  },
  {
    id: 'arcade_explorer',
    title: 'All-Rounder',
    description: 'Play at least 3 different games.',
  },
  {
    id: 'veteran_player',
    title: 'Dedicated Player',
    description: 'Complete 15 total games.',
  },
  {
    id: 'ttt_master',
    title: 'Grid Tactician',
    description: 'Win a match of Tic Tac Toe.',
    gameId: 'tictactoe',
  },
  {
    id: 'snake_charmer',
    title: 'Snake Charmer',
    description: 'Score 100 or more in Snake.',
    gameId: 'snake',
  },
  {
    id: 'puzzle_2048',
    title: 'Merger',
    description: 'Score 1,000 or more in 2048.',
    gameId: '2048',
  },
  {
    id: 'sharp_memory',
    title: 'Sharp Recall',
    description: 'Clear a Memory Match board.',
    gameId: 'memory',
  },
  {
    id: 'rps_champ',
    title: 'Match Winner',
    description: 'Win a Rock Paper Scissors round or series.',
    gameId: 'rps',
  },
  {
    id: 'lucky_guesser',
    title: 'Precision Finder',
    description: 'Guess the hidden number accurately.',
    gameId: 'guess',
  },
];

export function getGameMeta(id: GameId): GameMeta {
  return GAMES_CATALOG.find((g) => g.id === id) || GAMES_CATALOG[0];
}

export function createDefaultGameStats(userId = 'guest'): GameStats {
  return {
    userId,
    totalPlayed: 0,
    totalWins: 0,
    highScores: {},
    playCounts: {},
    favorites: [],
    recentlyPlayed: [],
    achievements: [],
    updatedAtMs: Date.now(),
  };
}

export type GameCommandResult =
  | { type: 'launch'; gameId: GameId }
  | { type: 'suggest' }
  | null;

/**
 * Local zero-latency command detection for launching games inside chat.
 * Avoids triggering on pure informational questions like "how do you play 2048?".
 */
export function detectGameCommand(rawText: string): GameCommandResult {
  const text = rawText.trim().toLowerCase();
  if (!text) return null;

  // Check if user is asking for a recommendation
  if (
    /\b(suggest|recommend|pick|choose|show)\b.*\b(game|games)\b/.test(text) ||
    /\bwhat game(s)? should i play\b/.test(text) ||
    /\b(i'm bored|i am bored|bored)\b.*\b(game|play)\b/.test(text) ||
    /\b(let'?s play a game|play a game|open games)\b/.test(text)
  ) {
    return { type: 'suggest' };
  }

  // Do not hijack pure rules/history questions unless user clearly says start/play/launch
  const isPureQuestion =
    /^(how|what|why|when|who|explain|rules of|strategy for|tips for)\b/.test(text) &&
    !/\b(start|launch|open|let'?s play)\b/.test(text);
  if (isPureQuestion) return null;

  const hasPlayIntent =
    /\b(play|start|launch|open|try|run|begin|challenge|want to play|wanna play|let'?s play|khelna|khelein|khelo|shuru)\b/.test(
      text
    );

  // Match exact short title or keyword
  for (const game of GAMES_CATALOG) {
    const exactMatch =
      text === game.id ||
      text === game.title.toLowerCase() ||
      text === game.shortTitle.toLowerCase() ||
      game.keywords.some((kw) => text === kw);
    if (exactMatch) {
      return { type: 'launch', gameId: game.id };
    }
  }

  if (!hasPlayIntent) return null;

  for (const game of GAMES_CATALOG) {
    if (game.keywords.some((kw) => text.includes(kw))) {
      return { type: 'launch', gameId: game.id };
    }
  }

  // Generic play intent without specifying game -> offer picker
  if (/\b(want to play|wanna play|let'?s play)\b/.test(text) && /\bgame\b/.test(text)) {
    return { type: 'suggest' };
  }

  return null;
}
