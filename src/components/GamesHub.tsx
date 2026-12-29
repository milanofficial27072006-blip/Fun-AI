import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  Clock,
  Gamepad2,
  Play,
  Search,
  Star,
  Trophy,
} from 'lucide-react';
import {
  ACHIEVEMENTS,
  GAME_CATEGORIES,
  GAMES_CATALOG,
  getGameMeta,
  type GameCategory,
  type GameId,
  type GameMeta,
  type GameResult,
  type GameStats,
} from '../games/gameCatalog';
import { GameThumbnail } from '../games/gameThumbnails';
import { GameRenderer } from '../games/GameRenderer';

type HubTab = 'all' | 'favorites' | 'recent' | 'stats';

interface GamesHubProps {
  stats: GameStats;
  isGuest: boolean;
  muted: boolean;
  initialGameId: GameId | null;
  onToggleMute: () => void;
  onSelectGame: (gameId: GameId | null) => void;
  onToggleFavorite: (gameId: GameId) => void;
  onGameComplete: (result: GameResult) => void;
  onSignIn: () => void;
}

export const GamesHub: React.FC<GamesHubProps> = ({
  stats,
  isGuest,
  muted,
  initialGameId,
  onToggleMute,
  onSelectGame,
  onToggleFavorite,
  onGameComplete,
  onSignIn,
}) => {
  const [activeTab, setActiveTab] = useState<HubTab>('all');
  const [selectedCategory, setSelectedCategory] = useState<'All' | GameCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list: GameMeta[] = [...GAMES_CATALOG];

    if (activeTab === 'favorites') {
      list = list.filter((g) => stats.favorites.includes(g.id));
    } else if (activeTab === 'recent') {
      const order = stats.recentlyPlayed;
      list = order
        .map((id) => GAMES_CATALOG.find((g) => g.id === id))
        .filter((g): g is GameMeta => Boolean(g));
    }

    if (selectedCategory !== 'All' && activeTab !== 'recent') {
      list = list.filter((g) => g.category === selectedCategory);
    }

    if (q) {
      list = list.filter(
        (g) =>
          g.title.toLowerCase().includes(q) ||
          g.description.toLowerCase().includes(q) ||
          g.category.toLowerCase().includes(q) ||
          g.keywords.some((k) => k.includes(q))
      );
    }

    return list;
  }, [activeTab, selectedCategory, searchQuery, stats.favorites, stats.recentlyPlayed]);

  const winRate =
    stats.totalPlayed > 0 ? Math.round((stats.totalWins / stats.totalPlayed) * 100) : 0;

  // Active Game Player View
  if (initialGameId) {
    const meta = getGameMeta(initialGameId);
    const isFav = stats.favorites.includes(initialGameId);

    return (
      <div className="flex-1 overflow-y-auto bg-[#FFFFFF] px-4 py-6 text-[#000000] sm:px-6 dark:bg-[#0A0A0A] dark:text-[#F5F5F5]">
        <div className="mx-auto w-full max-w-2xl">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelectGame(null)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#000000] transition-colors hover:bg-[#F5F5F5] dark:border-[#262626] dark:bg-[#141414] dark:text-[#F5F5F5] dark:hover:bg-[#1E1E1E]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Games Hub
            </button>

            <button
              type="button"
              onClick={() => onToggleFavorite(initialGameId)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                isFav
                  ? 'border-[#000000] bg-[#000000] text-[#FFFFFF] dark:border-[#F5F5F5] dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'border-[#E5E5E5] bg-[#FFFFFF] text-[#404040] hover:text-[#000000] dark:border-[#262626] dark:bg-[#141414] dark:text-[#A3A3A3] dark:hover:text-[#F5F5F5]'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
              {isFav ? 'Favourited' : 'Favourite'}
            </button>
          </div>

          <GameRenderer
            gameId={initialGameId}
            highScore={stats.highScores[initialGameId] ?? 0}
            muted={muted}
            onToggleMute={onToggleMute}
            onGameComplete={onGameComplete}
            onClose={() => onSelectGame(null)}
          />

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#404040] dark:text-[#A3A3A3]">
            <span>{meta.description}</span>
            <span className="font-mono tabular-nums">
              Played: {stats.playCounts[initialGameId] ?? 0} · Best:{' '}
              {stats.highScores[initialGameId] ?? 0}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // Hub Dashboard View
  return (
    <div className="flex-1 overflow-y-auto bg-[#FFFFFF] px-4 py-6 text-[#000000] sm:px-6 lg:px-8 dark:bg-[#0A0A0A] dark:text-[#F5F5F5]">
      <div className="mx-auto w-full max-w-5xl space-y-6">
        {/* Heading + Stats Summary Strip */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E5E5] pb-5 dark:border-[#262626]">
          <div>
            <div className="flex items-center gap-2">
              <Gamepad2 className="h-5 w-5 text-[#000000] dark:text-[#F5F5F5]" />
              <h1 className="text-xl font-semibold tracking-tight text-[#000000] sm:text-2xl dark:text-[#F5F5F5]">
                Games
              </h1>
            </div>
            <p className="mt-1 text-xs text-[#404040] sm:text-sm dark:text-[#A3A3A3]">
              Play directly here or ask FUN AI in chat to launch any game.
            </p>
          </div>

          {isGuest && (
            <button
              type="button"
              onClick={onSignIn}
              className="rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#000000] transition-colors hover:bg-[#F5F5F5] dark:border-[#262626] dark:bg-[#141414] dark:text-[#F5F5F5] dark:hover:bg-[#1E1E1E] whitespace-nowrap"
            >
              Sign in to sync stats
            </button>
          )}
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] px-4 py-3 dark:border-[#262626] dark:bg-[#141414]">
            <div className="text-[11px] font-medium text-[#404040] dark:text-[#A3A3A3]">Games Played</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#000000] dark:text-[#F5F5F5]">
              {stats.totalPlayed}
            </div>
          </div>
          <div className="rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] px-4 py-3 dark:border-[#262626] dark:bg-[#141414]">
            <div className="text-[11px] font-medium text-[#404040] dark:text-[#A3A3A3]">Total Wins</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#000000] dark:text-[#F5F5F5]">
              {stats.totalWins}
            </div>
          </div>
          <div className="rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] px-4 py-3 dark:border-[#262626] dark:bg-[#141414]">
            <div className="text-[11px] font-medium text-[#404040] dark:text-[#A3A3A3]">Win Rate</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#000000] dark:text-[#F5F5F5]">
              {winRate}%
            </div>
          </div>
          <div className="rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] px-4 py-3 dark:border-[#262626] dark:bg-[#141414]">
            <div className="text-[11px] font-medium text-[#404040] dark:text-[#A3A3A3]">Achievements</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#000000] dark:text-[#F5F5F5]">
              {stats.achievements.length}/{ACHIEVEMENTS.length}
            </div>
          </div>
        </div>

        {/* Navigation Tabs & Search */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex w-fit items-center gap-0.5 rounded-md border border-[#E5E5E5] bg-[#F5F5F5] p-0.5 dark:border-[#262626] dark:bg-[#141414]">
            {(
              [
                { id: 'all', label: 'All Games', Icon: Gamepad2 },
                { id: 'favorites', label: 'Favourites', Icon: Star },
                { id: 'recent', label: 'Recent', Icon: Clock },
                { id: 'stats', label: 'Profile & Stats', Icon: Trophy },
              ] as const
            ).map((tab) => {
              const Icon = tab.Icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#FFFFFF] text-[#171717] dark:bg-[#262626] dark:text-[#F5F5F5]'
                      : 'text-[#737373] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{tab.label}</span>
                  <span className="sm:hidden">
                    {tab.id === 'stats' ? 'Stats' : tab.id === 'favorites' ? 'Saved' : tab.label.split(' ')[0]}
                  </span>
                </button>
              );
            })}
          </div>

          {activeTab !== 'stats' && (
            <div className="relative w-full sm:w-60">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search games"
                className="w-full rounded-md border border-[#E5E5E5] bg-[#FFFFFF] py-1.5 pr-3 pl-8 text-xs text-[#171717] placeholder:text-[#737373] focus:border-[#171717] focus:outline-none dark:border-[#262626] dark:bg-[#141414] dark:text-[#F5F5F5] dark:focus:border-[#737373]"
              />
            </div>
          )}
        </div>

        {/* Category Filter */}
        {activeTab === 'all' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {GAME_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  selectedCategory === cat
                    ? 'border-[#171717] bg-[#171717] text-[#FFFFFF] dark:border-[#F5F5F5] dark:bg-[#F5F5F5] dark:text-[#171717]'
                    : 'border-[#E5E5E5] bg-[#FFFFFF] text-[#525252] hover:border-[#171717] dark:border-[#262626] dark:bg-[#141414] dark:text-[#A3A3A3] dark:hover:border-[#737373]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {/* Main Content Area */}
        {activeTab === 'stats' ? (
          <div className="space-y-6">
            {/* Per-game High Scores Table */}
            <div className="overflow-hidden rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] dark:border-[#262626] dark:bg-[#141414]">
              <div className="border-b border-[#E5E5E5] bg-[#F5F5F5] px-4 py-2.5 text-xs font-semibold text-[#171717] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-[#F5F5F5]">
                Personal Records
              </div>
              <div className="divide-y divide-[#E5E5E5] dark:divide-[#262626]">
                {GAMES_CATALOG.map((game) => {
                  const plays = stats.playCounts[game.id] ?? 0;
                  const best = stats.highScores[game.id] ?? 0;
                  return (
                    <div
                      key={game.id}
                      className="flex items-center justify-between gap-4 px-4 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#171717] dark:text-[#F5F5F5]">
                          {game.title}
                        </div>
                        <div className="text-[11px] text-[#737373]">
                          {game.category} · {game.scoreLabel}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-6">
                        <div className="text-right">
                          <div className="text-[10px] text-[#737373]">Played</div>
                          <div className="font-mono font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                            {plays}
                          </div>
                        </div>
                        <div className="w-16 text-right">
                          <div className="text-[10px] text-[#737373]">Best</div>
                          <div className="font-mono font-semibold tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                            {best}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectGame(game.id)}
                          className="rounded-md border border-[#E5E5E5] px-2.5 py-1 text-[11px] font-medium text-[#171717] hover:bg-[#F5F5F5] dark:border-[#262626] dark:text-[#F5F5F5] dark:hover:bg-[#262626]"
                        >
                          Play
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Achievements Grid */}
            <div>
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
                <Award className="h-4 w-4" />
                Achievements
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {ACHIEVEMENTS.map((ach) => {
                  const unlocked = stats.achievements.includes(ach.id);
                  return (
                    <div
                      key={ach.id}
                      className={`flex items-start gap-3 rounded-lg border p-3.5 ${
                        unlocked
                          ? 'border-[#171717] bg-[#FFFFFF] dark:border-[#F5F5F5] dark:bg-[#141414]'
                          : 'border-[#E5E5E5] bg-[#FAFAFA] opacity-65 dark:border-[#262626] dark:bg-[#111111]'
                      }`}
                    >
                      <div
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                          unlocked
                            ? 'bg-[#171717] text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]'
                            : 'bg-[#E5E5E5] text-[#737373] dark:bg-[#262626] dark:text-[#737373]'
                        }`}
                      >
                        {unlocked ? <Check className="h-3.5 w-3.5" /> : <Trophy className="h-3.5 w-3.5" />}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                          {ach.title}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#737373]">{ach.description}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : filteredGames.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#E5E5E5] py-16 text-center dark:border-[#262626]">
            <div className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
              {activeTab === 'favorites'
                ? 'No favourite games yet.'
                : activeTab === 'recent'
                  ? 'No recently played games yet.'
                  : 'No games match your search.'}
            </div>
            <p className="mt-1 text-xs text-[#737373]">
              {activeTab === 'favorites'
                ? 'Star any game card to keep it here for quick access.'
                : 'Launch any game from All Games to get started.'}
            </p>
            {activeTab !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('all');
                  setSearchQuery('');
                  setSelectedCategory('All');
                }}
                className="mt-4 rounded-md bg-[#171717] px-4 py-2 text-xs font-medium text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]"
              >
                Browse All Games
              </button>
            )}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredGames.map((game) => {
              const isFav = stats.favorites.includes(game.id);
              const best = stats.highScores[game.id] ?? 0;
              const plays = stats.playCounts[game.id] ?? 0;

              return (
                <div
                  key={game.id}
                  className="group flex flex-col overflow-hidden rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] transition-colors hover:border-[#171717] dark:border-[#262626] dark:bg-[#141414] dark:hover:border-[#737373]"
                >
                  <div className="relative aspect-[15/8] w-full overflow-hidden border-b border-[#E5E5E5] dark:border-[#262626]">
                    <GameThumbnail gameId={game.id} />
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(game.id)}
                      aria-label={isFav ? `Remove ${game.title} from favourites` : `Add ${game.title} to favourites`}
                      className={`absolute top-2.5 right-2.5 flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
                        isFav
                          ? 'border-[#171717] bg-[#171717] text-[#FFFFFF] dark:border-[#F5F5F5] dark:bg-[#F5F5F5] dark:text-[#171717]'
                          : 'border-[#E5E5E5] bg-[#FFFFFF]/90 text-[#737373] hover:text-[#171717] dark:border-[#262626] dark:bg-[#0A0A0A]/90 dark:hover:text-[#F5F5F5]'
                      }`}
                    >
                      <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
                        {game.title}
                      </h2>
                      <span className="text-[11px] text-[#737373]">{game.category}</span>
                    </div>
                    <p className="mt-1.5 flex-1 text-xs leading-relaxed text-[#737373]">
                      {game.description}
                    </p>

                    <div className="mt-3 flex items-center justify-between border-t border-[#E5E5E5] pt-3 text-[11px] text-[#737373] dark:border-[#262626]">
                      <span className="font-mono tabular-nums">
                        Best: {best} · {plays} {plays === 1 ? 'play' : 'plays'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectGame(game.id)}
                        className="inline-flex items-center gap-1 rounded-md bg-[#171717] px-3 py-1.5 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717] dark:hover:bg-[#E5E5E5]"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        Play Now
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
