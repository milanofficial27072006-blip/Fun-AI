import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  createDefaultGameStats,
  GAME_IDS,
  type GameId,
  type GameResult,
  type GameStats,
} from './gameCatalog';

const STORAGE_KEY = 'funai_game_stats_v1';

function sanitizeIdList(raw: unknown, max: number): GameId[] {
  if (!Array.isArray(raw)) return [];
  const validSet = new Set<string>(GAME_IDS);
  const out: GameId[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && validSet.has(item) && !out.includes(item as GameId)) {
      out.push(item as GameId);
      if (out.length >= max) break;
    }
  }
  return out;
}

function sanitizeNumberMap(raw: unknown): Partial<Record<GameId, number>> {
  const out: Partial<Record<GameId, number>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const id of GAME_IDS) {
    const val = (raw as Record<string, unknown>)[id];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      out[id] = Math.min(1_000_000, Math.floor(val));
    }
  }
  return out;
}

function sanitizeAchievements(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.length > 0 && item.length <= 64 && !seen.has(item)) {
      seen.add(item);
      out.push(item);
      if (out.length >= 30) break;
    }
  }
  return out;
}

export function loadLocalGameStats(userId = 'guest'): GameStats {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultGameStats(userId);
    const parsed = JSON.parse(raw) as Partial<GameStats>;
    return {
      userId,
      totalPlayed: typeof parsed.totalPlayed === 'number' && parsed.totalPlayed >= 0 ? Math.min(1_000_000, Math.floor(parsed.totalPlayed)) : 0,
      totalWins: typeof parsed.totalWins === 'number' && parsed.totalWins >= 0 ? Math.min(1_000_000, Math.floor(parsed.totalWins)) : 0,
      highScores: sanitizeNumberMap(parsed.highScores),
      playCounts: sanitizeNumberMap(parsed.playCounts),
      favorites: sanitizeIdList(parsed.favorites, 10),
      recentlyPlayed: sanitizeIdList(parsed.recentlyPlayed, 10),
      achievements: sanitizeAchievements(parsed.achievements),
      updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : Date.now(),
    };
  } catch {
    return createDefaultGameStats(userId);
  }
}

export function saveLocalGameStats(stats: GameStats): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
}

export function computeAchievements(stats: GameStats): string[] {
  const unlocked = new Set<string>(stats.achievements);
  const distinctGamesPlayed = Object.values(stats.playCounts).filter((n) => (n ?? 0) > 0).length;

  if (stats.totalWins >= 1) unlocked.add('first_win');
  if (distinctGamesPlayed >= 3) unlocked.add('arcade_explorer');
  if (stats.totalPlayed >= 15) unlocked.add('veteran_player');
  if ((stats.highScores.snake ?? 0) >= 100) unlocked.add('snake_charmer');
  if ((stats.highScores['2048'] ?? 0) >= 1000) unlocked.add('puzzle_2048');

  return Array.from(unlocked).slice(0, 30);
}

export function applyGameResult(prev: GameStats, result: GameResult): GameStats {
  const nextHighScores: Partial<Record<GameId, number>> = { ...prev.highScores };
  const prevBest = nextHighScores[result.gameId] ?? 0;
  const clampedScore = Math.max(0, Math.min(1_000_000, Math.floor(result.score)));
  if (clampedScore > prevBest) {
    nextHighScores[result.gameId] = clampedScore;
  }

  const nextPlayCounts: Partial<Record<GameId, number>> = { ...prev.playCounts };
  nextPlayCounts[result.gameId] = Math.min(1_000_000, (nextPlayCounts[result.gameId] ?? 0) + 1);

  const nextRecent: GameId[] = [
    result.gameId,
    ...prev.recentlyPlayed.filter((id) => id !== result.gameId),
  ].slice(0, 10);

  const nextAchievements = new Set<string>(prev.achievements);
  if (result.won && result.gameId === 'tictactoe') nextAchievements.add('ttt_master');
  if (result.won && result.gameId === 'memory') nextAchievements.add('sharp_memory');
  if (result.won && result.gameId === 'rps') nextAchievements.add('rps_champ');
  if (result.won && result.gameId === 'guess') nextAchievements.add('lucky_guesser');

  const updated: GameStats = {
    ...prev,
    totalPlayed: Math.min(1_000_000, prev.totalPlayed + 1),
    totalWins: Math.min(1_000_000, prev.totalWins + (result.won ? 1 : 0)),
    highScores: nextHighScores,
    playCounts: nextPlayCounts,
    recentlyPlayed: nextRecent,
    achievements: Array.from(nextAchievements),
    updatedAtMs: Date.now(),
  };

  updated.achievements = computeAchievements(updated);
  return updated;
}

export function applyRecentGame(prev: GameStats, gameId: GameId): GameStats {
  if (prev.recentlyPlayed[0] === gameId) return prev;
  return {
    ...prev,
    recentlyPlayed: [gameId, ...prev.recentlyPlayed.filter((id) => id !== gameId)].slice(0, 10),
    updatedAtMs: Date.now(),
  };
}

export function applyToggleFavorite(prev: GameStats, gameId: GameId): GameStats {
  const exists = prev.favorites.includes(gameId);
  const favorites = exists
    ? prev.favorites.filter((id) => id !== gameId)
    : [...prev.favorites, gameId].slice(0, 10);
  return {
    ...prev,
    favorites,
    updatedAtMs: Date.now(),
  };
}

export async function loadRemoteGameStats(uid: string): Promise<GameStats> {
  const path = `users/${uid}/gameStats/profile`;
  const ref = doc(db, 'users', uid, 'gameStats', 'profile');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const localSeed = loadLocalGameStats(uid);
      await saveRemoteGameStats(uid, localSeed);
      return localSeed;
    }
    const data = snap.data();
    return {
      userId: uid,
      totalPlayed: typeof data.totalPlayed === 'number' ? data.totalPlayed : 0,
      totalWins: typeof data.totalWins === 'number' ? data.totalWins : 0,
      highScores: sanitizeNumberMap(data.highScores),
      playCounts: sanitizeNumberMap(data.playCounts),
      favorites: sanitizeIdList(data.favorites, 10),
      recentlyPlayed: sanitizeIdList(data.recentlyPlayed, 10),
      achievements: sanitizeAchievements(data.achievements),
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveRemoteGameStats(uid: string, stats: GameStats): Promise<void> {
  const path = `users/${uid}/gameStats/profile`;
  const ref = doc(db, 'users', uid, 'gameStats', 'profile');
  try {
    await setDoc(ref, {
      userId: uid,
      totalPlayed: Math.max(0, Math.min(1_000_000, Math.floor(stats.totalPlayed))),
      totalWins: Math.max(0, Math.min(1_000_000, Math.floor(stats.totalWins))),
      highScores: sanitizeNumberMap(stats.highScores),
      playCounts: sanitizeNumberMap(stats.playCounts),
      favorites: sanitizeIdList(stats.favorites, 10),
      recentlyPlayed: sanitizeIdList(stats.recentlyPlayed, 10),
      achievements: sanitizeAchievements(stats.achievements),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteRemoteGameStats(uid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'gameStats', 'profile'));
  } catch {
    // Doc may not exist yet
  }
}
