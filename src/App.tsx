import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowUp,
  Brain,
  Check,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  Gamepad2,
  Globe,
  Infinity as InfinityIcon,
  Lock,
  Megaphone,
  Menu,
  MessageSquare,
  Mic,
  Moon,
  Paperclip,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Sun,
  X,
} from 'lucide-react';
import {
  auth,
  getFirebaseErrorMessage,
  googleProvider,
  testFirestoreConnection,
} from './lib/firebase';
import {
  clearAllMemories,
  createConversation,
  createMemory,
  deleteAllUserData,
  deleteConversation,
  deleteMemory,
  deleteMessage,
  ensureUserProfile,
  listConversations,
  listMemories,
  listMessages,
  loadUserSettings,
  renameConversation,
  saveMessage,
  saveUserSettings,
  updateConversationMeta,
  updateConversationSummary,
  updateMemory,
  updateMessageContent,
} from './lib/firestoreService';
import {
  APP_IDENTITY,
  FUN_AI_MODELS,
  hasUnlimitedTokensEmail,
  isAdminEmail,
  PERSONALITY_OPTIONS,
  SCHEMA_LIMITS,
  type ChatMode,
} from './shared/config';
import {
  DEFAULT_PUBLIC_CONFIG,
  DEFAULT_USER_SETTINGS,
  type AdminAnnouncement,
  type AdminUserControl,
  type AppPublicConfig,
  type AttachmentMeta,
  type ChatMessage,
  type Conversation,
  type MemoryCategory,
  type MemoryItem,
  type MemorySuggestion,
  type PendingAttachment,
  type SearchSource,
  type UserSettings,
} from './shared/types';
import {
  buildEnforcementPayload,
  listAllUsersWithControls,
  listAnnouncements,
  loadMyUserControl,
  loadPrivateConfig,
  loadPublicConfig,
  syncEnforcementToServer,
} from './lib/adminService';
import {
  apiFetchWithAuthRetry,
  parseApiError,
  resolveApiUrl,
} from './lib/apiClient';
import { FunAiLogo, Sidebar } from './components/Sidebar';
import { MarkdownRenderer } from './components/MarkdownRenderer';
import { VoiceModal } from './components/VoiceModal';
import { MemoryDrawer } from './components/MemoryDrawer';
import { SettingsModal } from './components/SettingsModal';
import { CodeStudioPanel } from './components/CodeStudioPanel';
import { GamesHub } from './components/GamesHub';
import { PremiumPage } from './components/PremiumPage';
import { AdminPage } from './components/AdminPage';
import {
  detectGameCommand,
  GAMES_CATALOG,
  getGameMeta,
  type GameId,
  type GameResult,
  type GameStats,
} from './games/gameCatalog';
import { loadMutedPreference, saveMutedPreference } from './games/gameAudio';
import {
  applyGameResult,
  applyRecentGame,
  applyToggleFavorite,
  loadLocalGameStats,
  loadRemoteGameStats,
  saveLocalGameStats,
  saveRemoteGameStats,
} from './games/gameStatsService';
import { GameRenderer } from './games/GameRenderer';

const STARTER_PROMPTS: ReadonlyArray<{
  title: string;
  subtitle: string;
  prompt: string;
  mode: ChatMode;
}> = [
  {
    title: 'Draft a clear project plan',
    subtitle: 'Structure milestones, scope, and priorities',
    prompt: 'Create a focused 4-week plan to learn full-stack TypeScript development with 2 hours per day.',
    mode: 'chat',
  },
  {
    title: 'Write or debug code',
    subtitle: 'TypeScript, React, Python, Node.js, and more',
    prompt: 'Write a clean custom React hook useDebouncedValue<T> in TypeScript with proper cleanup and explain edge cases.',
    mode: 'code',
  },
  {
    title: 'Search current information',
    subtitle: 'Live web results with verified source links',
    prompt: 'What are the latest major AI developer announcements and releases this month?',
    mode: 'search',
  },
  {
    title: 'Chat in English, Hindi, or Hinglish',
    subtitle: 'Ask in whichever language feels natural',
    prompt: 'Hinglish mein batao ki productive routine kaise banayein bina burnout ke.',
    mode: 'chat',
  },
];

const ACCEPTED_FILE_EXTENSIONS =
  'image/png,image/jpeg,image/webp,image/gif,application/pdf,.txt,.md,.json,.js,.jsx,.ts,.tsx,.py,.html,.css,.sql,.yml,.yaml,.xml,.sh,.csv';

function guessMimeType(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    md: 'text/markdown',
    txt: 'text/plain',
    ts: 'application/typescript',
    tsx: 'text/plain',
    js: 'application/javascript',
    jsx: 'text/plain',
    py: 'text/plain',
    html: 'text/html',
    css: 'text/css',
    json: 'application/json',
    sql: 'text/plain',
    yaml: 'application/x-yaml',
    yml: 'application/x-yaml',
    xml: 'application/xml',
    sh: 'text/plain',
    csv: 'text/csv',
    pdf: 'application/pdf',
  };
  return map[ext] || 'application/octet-stream';
}

function isAllowedClientMime(mime: string): boolean {
  const m = mime.toLowerCase();
  if (['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'].includes(m)) {
    return true;
  }
  if (m.startsWith('text/')) return true;
  return [
    'application/json',
    'application/javascript',
    'application/x-javascript',
    'application/typescript',
    'application/xml',
    'application/x-yaml',
  ].includes(m);
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function deriveChatTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New Chat';
  return clean.length > 52 ? `${clean.slice(0, 52)}...` : clean;
}

function formatLatencyLabel(msg: ChatMessage): string | null {
  if (typeof msg.totalMs !== 'number') return null;
  const totalSec = (msg.totalMs / 1000).toFixed(1);
  if (typeof msg.ttftMs === 'number' && msg.ttftMs < msg.totalMs) {
    const ttftSec = (msg.ttftMs / 1000).toFixed(1);
    return `${ttftSec}s first token · ${totalSec}s`;
  }
  return `${totalSec}s`;
}

function getShortModelTag(modelId: string): string {
  if (modelId === 'gemini-3.5-flash-lite') return 'Fast';
  return 'Smart';
}

interface MessageRowProps {
  msg: ChatMessage;
  isEditing: boolean;
  editDraft: string;
  isGenerating: boolean;
  isCopied: boolean;
  gameStats: GameStats;
  gamesMuted: boolean;
  onToggleGamesMute: () => void;
  onGameComplete: (result: GameResult) => void;
  onCloseEmbeddedGame: (msgId: string) => void;
  onReopenEmbeddedGame: (msgId: string) => void;
  onLaunchGameInChat: (gameId: GameId) => void;
  onOpenGameInHub: (gameId: GameId) => void;
  onStartEdit: (id: string, content: string) => void;
  onEditDraftChange: (text: string) => void;
  onCancelEdit: () => void;
  onSaveEdit: (id: string) => void;
  onCopy: (id: string, text: string) => void;
  onRegenerate: (id: string) => void;
  onCodeAction: (action: 'explain' | 'debug' | 'optimize', code: string, language: string) => void;
}

const MessageRow: React.FC<MessageRowProps> = React.memo(({
  msg,
  isEditing,
  editDraft,
  isGenerating,
  isCopied,
  gameStats,
  gamesMuted,
  onToggleGamesMute,
  onGameComplete,
  onCloseEmbeddedGame,
  onReopenEmbeddedGame,
  onLaunchGameInChat,
  onOpenGameInHub,
  onStartEdit,
  onEditDraftChange,
  onCancelEdit,
  onSaveEdit,
  onCopy,
  onRegenerate,
  onCodeAction,
}) => {
  if (msg.role === 'user') {
    return (
      <div className="group flex flex-col items-end">
        {msg.attachments && msg.attachments.length > 0 && (
          <div className="mb-1.5 flex flex-wrap justify-end gap-1.5">
            {msg.attachments.map((att, idx) => (
              <span
                key={`${att.name}_${idx}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E5] bg-[#F5F5F5] px-2.5 py-1 text-[11px] text-[#525252] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-[#A3A3A3]"
              >
                <FileText className="h-3 w-3" />
                <span className="max-w-[160px] truncate">{att.name}</span>
              </span>
            ))}
          </div>
        )}

        {isEditing ? (
          <div className="w-full max-w-xl rounded-lg border border-[#171717] bg-[#FFFFFF] p-3 dark:border-[#737373] dark:bg-[#141414]">
            <textarea
              value={editDraft}
              onChange={(e) => onEditDraftChange(e.target.value)}
              rows={3}
              className="w-full resize-none bg-transparent text-sm text-[#171717] focus:outline-none dark:text-[#F5F5F5]"
              autoFocus
            />
            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={onCancelEdit}
                className="rounded-md px-3 py-1 text-xs text-[#737373] hover:bg-[#F5F5F5] dark:hover:bg-[#262626]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => onSaveEdit(msg.id)}
                className="rounded-md bg-[#171717] px-3 py-1 text-xs font-medium text-[#FFFFFF] hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717]"
              >
                Save & Resend
              </button>
            </div>
          </div>
        ) : (
          <div className="max-w-[85%] rounded-lg bg-[#171717] px-4 py-2.5 text-[15px] leading-relaxed text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]">
            <div className="whitespace-pre-wrap break-words">{msg.content}</div>
          </div>
        )}

        {!isEditing && !isGenerating && (
          <button
            type="button"
            onClick={() => onStartEdit(msg.id, msg.content)}
            className="mt-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[#737373] opacity-0 transition-opacity hover:text-[#171717] group-hover:opacity-100 focus-visible:opacity-100 dark:hover:text-[#F5F5F5]"
          >
            <Pencil className="h-3 w-3" />
            Edit
          </button>
        )}
      </div>
    );
  }

  const latencyLabel = formatLatencyLabel(msg);

  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 shrink-0">
        <FunAiLogo size={26} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-1.5 text-xs text-[#737373]">
          <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">FUN AI</span>
          <span aria-hidden="true">·</span>
          <span>{getShortModelTag(msg.model)}</span>
          {msg.grounded && (
            <>
              <span aria-hidden="true">·</span>
              <span>Web</span>
            </>
          )}
        </div>

        {msg.isStreaming && !msg.content ? (
          <div className="flex items-center gap-1.5 py-2.5" aria-label="Generating response">
            <span className="h-1.5 w-1.5 rounded-full bg-[#171717] dark:bg-[#F5F5F5] animate-funai-dot-1" />
            <span className="h-1.5 w-1.5 rounded-full bg-[#171717] dark:bg-[#F5F5F5] animate-funai-dot-2" />
            <span className="h-1.5 w-1.5 rounded-full bg-[#171717] dark:bg-[#F5F5F5] animate-funai-dot-3" />
          </div>
        ) : msg.isError ? (
          <div className="rounded-md border border-[#E5E5E5] bg-[#F5F5F5] px-4 py-3 text-sm text-[#171717] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-[#F5F5F5]">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#525252] dark:text-[#A3A3A3]" />
              <span>{msg.content}</span>
            </div>
          </div>
        ) : (
          <MarkdownRenderer content={msg.content} onCodeAction={onCodeAction} />
        )}

        {/* Embedded Interactive Game Card */}
        {msg.embeddedGameId && (
          <div className="mt-3">
            {msg.gameClosed ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E5E5] bg-[#F5F5F5] px-3.5 py-2.5 text-xs dark:border-[#262626] dark:bg-[#141414]">
                <span className="flex items-center gap-2 text-[#525252] dark:text-[#A3A3A3]">
                  <Gamepad2 className="h-4 w-4 text-[#171717] dark:text-[#F5F5F5]" />
                  {getGameMeta(msg.embeddedGameId).title} closed.
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onReopenEmbeddedGame(msg.id)}
                    className="rounded-md bg-[#171717] px-2.5 py-1 text-[11px] font-medium text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]"
                  >
                    Reopen
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenGameInHub(msg.embeddedGameId!)}
                    className="rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#171717] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]"
                  >
                    Open in Games
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <GameRenderer
                  gameId={msg.embeddedGameId}
                  compact
                  highScore={gameStats.highScores[msg.embeddedGameId] ?? 0}
                  muted={gamesMuted}
                  onToggleMute={onToggleGamesMute}
                  onGameComplete={onGameComplete}
                  onClose={() => onCloseEmbeddedGame(msg.id)}
                />
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => onOpenGameInHub(msg.embeddedGameId!)}
                    className="text-[11px] text-[#737373] underline underline-offset-2 hover:text-[#171717] dark:hover:text-[#F5F5F5]"
                  >
                    Open in full Games Hub
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Interactive Game Suggestions Picker */}
        {msg.gameSuggestions && (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {GAMES_CATALOG.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => onLaunchGameInChat(g.id)}
                className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] px-3.5 py-2.5 text-left transition-colors hover:border-[#171717] hover:bg-[#FFFFFF] dark:border-[#262626] dark:bg-[#141414] dark:hover:border-[#737373] dark:hover:bg-[#1A1A1A]"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                    {g.title}
                  </div>
                  <div className="truncate text-[11px] text-[#737373]">
                    {g.category} · {g.difficultyLabel}
                  </div>
                </div>
                <Play className="h-3.5 w-3.5 shrink-0 fill-current text-[#171717] dark:text-[#F5F5F5]" />
              </button>
            ))}
          </div>
        )}

        {/* Grounded Web Search Sources */}
        {msg.sources && msg.sources.length > 0 && (
          <div className="mt-3 rounded-lg border border-[#E5E5E5] bg-[#F5F5F5]/70 p-3 dark:border-[#262626] dark:bg-[#141414]">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-[#737373]">
              <Globe className="h-3.5 w-3.5" />
              <span>Sources</span>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {msg.sources.map((src, sIdx) => (
                <a
                  key={`${src.url}_${sIdx}`}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-2 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#171717] transition-colors hover:border-[#171717] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5] dark:hover:border-[#737373]"
                >
                  <span className="truncate">{src.title}</span>
                  <ExternalLink className="h-3 w-3 shrink-0 text-[#737373]" />
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Action & Latency Bar */}
        {!msg.isStreaming && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#737373]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onCopy(msg.id, msg.content)}
                className="inline-flex items-center gap-1 rounded px-2 py-1 transition-colors hover:bg-[#F5F5F5] hover:text-[#171717] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
              >
                {isCopied ? (
                  <>
                    <Check className="h-3 w-3" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy
                  </>
                )}
              </button>
              {!isGenerating && (
                <button
                  type="button"
                  onClick={() => onRegenerate(msg.id)}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 transition-colors hover:bg-[#F5F5F5] hover:text-[#171717] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
                >
                  {msg.isError ? (
                    <>
                      <RotateCcw className="h-3 w-3" />
                      Retry
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3 w-3" />
                      Regenerate
                    </>
                  )}
                </button>
              )}
            </div>
            {latencyLabel && (
              <span className="font-mono text-[10px] tabular-nums text-[#737373]">
                {latencyLabel}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isGuest, setIsGuest] = useState(true);
  const [serverReady, setServerReady] = useState<{ checked: boolean; geminiConfigured: boolean }>({
    checked: false,
    geminiConfigured: true,
  });

  // White background + black text default; migrate any legacy saved dark theme to light once
  const [settings, setSettings] = useState<UserSettings>(() => {
    const v2Theme =
      typeof window !== 'undefined' ? (localStorage.getItem('funai_theme_v2') as 'dark' | 'light' | null) : null;
    if (typeof window !== 'undefined' && !v2Theme) {
      try {
        localStorage.removeItem('funai_theme');
        localStorage.setItem('funai_theme_v2', 'light');
      } catch {
        // ignore storage errors
      }
    }
    return {
      userId: 'guest',
      ...DEFAULT_USER_SETTINGS,
      theme: v2Theme === 'dark' ? 'dark' : 'light',
    };
  });

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [activeMode, setActiveMode] = useState<ChatMode>('chat');
  const [activeView, setActiveView] = useState<'chat' | 'games' | 'premium' | 'admin'>('chat');
  const [activeHubGameId, setActiveHubGameId] = useState<GameId | null>(null);
  const [gameStats, setGameStats] = useState<GameStats>(() => loadLocalGameStats('guest'));
  const [gamesMuted, setGamesMuted] = useState<boolean>(() => loadMutedPreference());

  // Governance, announcements & account control state
  const [myControl, setMyControl] = useState<AdminUserControl | null>(null);
  const [publicConfig, setPublicConfig] = useState<AppPublicConfig>(DEFAULT_PUBLIC_CONFIG);
  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [dismissedAnnIds, setDismissedAnnIds] = useState<string[]>([]);

  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editMsgDraft, setEditMsgDraft] = useState('');
  const [pendingMemory, setPendingMemory] = useState<MemorySuggestion | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'error' | 'success' } | null>(null);

  // Panels & modals
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [codeStudioState, setCodeStudioState] = useState<{
    open: boolean;
    code: string;
    language: string;
    action: 'explain' | 'debug' | 'optimize' | null;
  }>({ open: false, code: '', language: 'typescript', action: null });

  const abortRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const settingsSaveTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, tone: 'info' | 'error' | 'success' = 'info') => {
    setToast({ message, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4000);
  }, []);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('funai_theme_v2', settings.theme);
    } catch {
      // ignore storage errors
    }
  }, [settings.theme]);

  // Startup health + Firestore check
  useEffect(() => {
    testFirestoreConnection().then((res) => {
      if (res.offline) {
        showToast('Database connection appears offline. Check your Firebase config.', 'error');
      }
    });
    fetch(resolveApiUrl('/api/health'))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => {
        setServerReady({ checked: true, geminiConfigured: Boolean(data.geminiConfigured) });
      })
      .catch(() => {
        setServerReady({ checked: true, geminiConfigured: true });
      });
  }, [showToast]);

  // Auth listener & hydration (parallelized reads for faster boot)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        setUser(fbUser);
        setIsGuest(false);
        try {
          await ensureUserProfile(fbUser);
          const [
            loadedSettings,
            loadedConvs,
            loadedMems,
            loadedGameStats,
            loadedMyControl,
            loadedPubCfg,
            loadedAnns,
          ] = await Promise.all([
            loadUserSettings(fbUser.uid),
            listConversations(fbUser.uid),
            listMemories(fbUser.uid),
            loadRemoteGameStats(fbUser.uid),
            loadMyUserControl(fbUser.uid),
            loadPublicConfig(),
            listAnnouncements(),
          ]);
          const migratedFlag =
            typeof window !== 'undefined' ? localStorage.getItem('funai_theme_v2_synced') : '1';
          if (!migratedFlag && loadedSettings.theme === 'dark') {
            const whiteSettings: UserSettings = { ...loadedSettings, theme: 'light' };
            setSettings(whiteSettings);
            try {
              localStorage.setItem('funai_theme_v2', 'light');
              localStorage.setItem('funai_theme_v2_synced', '1');
            } catch {
              // ignore storage errors
            }
            saveUserSettings(fbUser.uid, whiteSettings).catch(() => {});
          } else {
            if (!migratedFlag) {
              try {
                localStorage.setItem('funai_theme_v2_synced', '1');
              } catch {
                // ignore storage errors
              }
            }
            setSettings(loadedSettings);
          }
          setConversations(loadedConvs);
          setMemories(loadedMems);
          setGameStats(loadedGameStats);
          saveLocalGameStats(loadedGameStats);
          setMyControl(loadedMyControl);
          setPublicConfig(loadedPubCfg);
          setAnnouncements(loadedAnns);

          // Automatically push Firestore enforcement rules to server memory for verified root admin
          if (fbUser.emailVerified && isAdminEmail(fbUser.email)) {
            Promise.all([
              listAllUsersWithControls(),
              loadPrivateConfig(),
              fbUser.getIdToken(),
            ])
              .then(([allUsers, privCfg, token]) => {
                const payload = buildEnforcementPayload(allUsers, loadedPubCfg, privCfg);
                return syncEnforcementToServer(token, payload);
              })
              .catch(() => {});
          }
        } catch (err) {
          showToast(getFirebaseErrorMessage(err), 'error');
        }
      } else {
        setUser(null);
        setIsGuest(true);
        setConversations([]);
        setMemories([]);
        setActiveConversationId(null);
        setMessages([]);
        setMyControl(null);
        setAnnouncements([]);
        setGameStats(loadLocalGameStats('guest'));
        setActiveView((prev) => (prev === 'admin' ? 'chat' : prev));
      }
      setAuthReady(true);
    });
    return unsub;
  }, [showToast]);

  // Auto-scroll when messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: isGenerating ? 'auto' : 'smooth' });
  }, [messages.length, isGenerating]);

  // Auto-grow textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  const getIdToken = useCallback(async (forceRefresh = false) => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken(forceRefresh);
    } catch {
      return null;
    }
  }, []);

  const handleSignIn = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Signed in. History and memory are now synced.', 'success');
    } catch (err) {
      showToast(getFirebaseErrorMessage(err), 'error');
    }
  }, [showToast]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOut(auth);
      showToast('Signed out.', 'info');
    } catch (err) {
      showToast(getFirebaseErrorMessage(err), 'error');
    }
  }, [showToast]);

  const handleUpdateSettings = useCallback(
    (patch: Partial<UserSettings>) => {
      setSettings((prev) => {
        const next: UserSettings = { ...prev, ...patch };
        if (user && !isGuest) {
          if (settingsSaveTimerRef.current) window.clearTimeout(settingsSaveTimerRef.current);
          settingsSaveTimerRef.current = window.setTimeout(() => {
            saveUserSettings(user.uid, next).catch((err) => {
              showToast(getFirebaseErrorMessage(err), 'error');
            });
          }, 600);
        }
        return next;
      });
    },
    [user, isGuest, showToast]
  );

  const handleNewChat = useCallback((mode?: ChatMode) => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    sendingRef.current = false;
    setIsGenerating(false);
    setActiveConversationId(null);
    setMessages([]);
    setPendingMemory(null);
    setEditingMsgId(null);
    setActiveView('chat');
    if (mode) setActiveMode(mode);
    textareaRef.current?.focus();
  }, []);

  const handleSelectConversation = useCallback(
    async (id: string) => {
      if (!user || id === activeConversationId) return;
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
        sendingRef.current = false;
        setIsGenerating(false);
      }
      setActiveConversationId(id);
      setActiveView('chat');
      setPendingMemory(null);
      setEditingMsgId(null);
      const conv = conversations.find((c) => c.id === id);
      if (conv) setActiveMode(conv.mode);
      try {
        const loaded = await listMessages(user.uid, id);
        setMessages(loaded);
      } catch (err) {
        showToast(getFirebaseErrorMessage(err), 'error');
      }
    },
    [user, activeConversationId, conversations, showToast]
  );

  const handleRenameConversation = useCallback(
    async (id: string, title: string) => {
      if (!user) return;
      try {
        await renameConversation(user.uid, id, title);
        setConversations((prev) =>
          prev.map((c) => (c.id === id ? { ...c, title, updatedAtMs: Date.now() } : c))
        );
      } catch (err) {
        showToast(getFirebaseErrorMessage(err), 'error');
      }
    },
    [user, showToast]
  );

  const handleDeleteConversation = useCallback(
    async (id: string) => {
      if (!user) return;
      try {
        await deleteConversation(user.uid, id);
        setConversations((prev) => prev.filter((c) => c.id !== id));
        if (activeConversationId === id) {
          setActiveConversationId(null);
          setMessages([]);
        }
        showToast('Conversation deleted.', 'info');
      } catch (err) {
        showToast(getFirebaseErrorMessage(err), 'error');
      }
    },
    [user, activeConversationId, showToast]
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = SCHEMA_LIMITS.maxAttachments - attachments.length;
    if (remaining <= 0) {
      showToast(`You can attach up to ${SCHEMA_LIMITS.maxAttachments} files per message.`, 'error');
      return;
    }

    const toProcess = files.slice(0, remaining);
    const added: PendingAttachment[] = [];

    for (const file of toProcess) {
      const mimeType = guessMimeType(file);
      if (!isAllowedClientMime(mimeType)) {
        showToast(`Unsupported file type: ${file.name}`, 'error');
        continue;
      }
      if (file.size > SCHEMA_LIMITS.maxUploadBytes) {
        showToast(`${file.name} exceeds the 10 MB size limit.`, 'error');
        continue;
      }
      try {
        const base64Data = await readFileAsBase64(file);
        const previewUrl = mimeType.startsWith('image/')
          ? URL.createObjectURL(file)
          : undefined;
        added.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          mimeType,
          size: file.size,
          base64Data,
          previewUrl,
        });
      } catch {
        showToast(`Failed to read ${file.name}.`, 'error');
      }
    }

    if (added.length > 0) {
      setAttachments((prev) => [...prev, ...added]);
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((a) => a.id !== id);
    });
  };

  const handleStopGenerating = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    sendingRef.current = false;
    setIsGenerating(false);
    setMessages((prev) =>
      prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m))
    );
  }, []);

  const streamAssistantTurn = useCallback(
    async (params: {
      convId: string | null;
      historyForApi: Array<{ role: 'user' | 'assistant'; content: string }>;
      apiAttachments: PendingAttachment[];
      mode: ChatMode;
      isFirstMessage: boolean;
      firstUserPrompt: string;
      replaceAssistantId?: string;
      baseMessageCount: number;
    }) => {
      const {
        convId,
        historyForApi,
        apiAttachments,
        mode,
        isFirstMessage,
        firstUserPrompt,
        replaceAssistantId,
        baseMessageCount,
      } = params;

      const assistantTempId = replaceAssistantId || `tmp_asst_${Date.now()}`;
      const placeholder: ChatMessage = {
        id: assistantTempId,
        userId: user?.uid || 'guest',
        conversationId: convId || 'guest',
        role: 'assistant',
        content: '',
        mode,
        model: settings.selectedModel,
        sources: [],
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
        isStreaming: true,
      };

      if (replaceAssistantId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === replaceAssistantId
              ? { ...m, content: '', sources: [], isStreaming: true, isError: false, ttftMs: undefined, totalMs: undefined }
              : m
          )
        );
      } else {
        setMessages((prev) => [...prev, placeholder]);
      }

      setIsGenerating(true);
      sendingRef.current = true;
      const controller = new AbortController();
      abortRef.current = controller;

      let accumulated = '';
      let collectedSources: SearchSource[] = [];
      let resolvedModel = settings.selectedModel;
      let isGrounded = false;
      let ttftMs: number | undefined;
      let totalMs: number | undefined;
      let streamErrored = false;

      const clientStart = performance.now();
      let clientTtft: number | null = null;

      try {
        const sanitizedMessages = historyForApi.slice(-16).map((m) => ({
          role: m.role,
          content:
            m.content.length > SCHEMA_LIMITS.messageContentMaxLength
              ? m.content.slice(0, SCHEMA_LIMITS.messageContentMaxLength)
              : m.content,
        }));
        const sanitizedMemories =
          settings.memoryEnabled && user
            ? memories
                .map((m) => m.content.trim().slice(0, SCHEMA_LIMITS.memoryContentMaxLength))
                .filter(Boolean)
                .slice(0, 25)
            : [];

        const res = await apiFetchWithAuthRetry({
          path: '/api/chat/stream',
          getIdToken,
          init: {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              messages: sanitizedMessages,
              model: settings.selectedModel,
              personality: settings.personality,
              language: settings.language,
              mode,
              searchAutoEnabled: settings.searchAutoEnabled,
              memoryEnabled: settings.memoryEnabled && Boolean(user),
              memories: sanitizedMemories,
              attachments: apiAttachments.map((a) => ({
                name: a.name,
                mimeType: a.mimeType,
                size: a.size,
                base64Data: a.base64Data,
              })),
            }),
          },
        });

        if (!res.ok || !res.body) {
          const parsedErr = await parseApiError(res);
          const refSuffix = parsedErr.requestId ? ` (ref: ${parsedErr.requestId})` : '';
          throw new Error(`${parsedErr.message}${refSuffix}`);
        }

        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (!contentType.includes('text/event-stream')) {
          const parsedErr = await parseApiError(res);
          const refSuffix = parsedErr.requestId ? ` (ref: ${parsedErr.requestId})` : '';
          throw new Error(
            contentType.includes('text/html')
              ? `The AI server returned a web page instead of a stream (${res.status}). Reload or republish the app.${refSuffix}`
              : `${parsedErr.message}${refSuffix}`
          );
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';

          for (const chunk of parts) {
            const lines = chunk.split('\n');
            for (const line of lines) {
              if (!line.startsWith('data: ')) continue;
              const jsonStr = line.slice(6).trim();
              if (!jsonStr) continue;
              try {
                const event = JSON.parse(jsonStr);
                if (event.type === 'delta' && typeof event.text === 'string') {
                  if (clientTtft === null) {
                    clientTtft = Math.round(performance.now() - clientStart);
                  }
                  accumulated += event.text;
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === assistantTempId
                        ? { ...m, content: accumulated, model: resolvedModel, grounded: isGrounded, isStreaming: true }
                        : m
                    )
                  );
                } else if (event.type === 'sources' && Array.isArray(event.sources)) {
                  collectedSources = event.sources;
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === assistantTempId ? { ...m, sources: collectedSources } : m
                    )
                  );
                } else if (event.type === 'meta') {
                  if (typeof event.model === 'string') resolvedModel = event.model;
                  if (typeof event.grounded === 'boolean') isGrounded = event.grounded;
                } else if (event.type === 'done') {
                  if (typeof event.model === 'string') resolvedModel = event.model;
                  if (typeof event.grounded === 'boolean') isGrounded = event.grounded;
                  ttftMs = typeof event.ttftMs === 'number' ? event.ttftMs : clientTtft ?? undefined;
                  totalMs =
                    typeof event.totalMs === 'number'
                      ? event.totalMs
                      : Math.round(performance.now() - clientStart);
                } else if (event.type === 'memory_suggestion' && event.suggestion) {
                  setPendingMemory(event.suggestion as MemorySuggestion);
                } else if (event.type === 'error') {
                  streamErrored = true;
                  const refSuffix = typeof event.requestId === 'string' && event.requestId
                    ? ` (ref: ${event.requestId})`
                    : '';
                  throw new Error(`${event.message || 'Streaming error from Gemini.'}${refSuffix}`);
                }
              } catch (parseErr) {
                if (streamErrored) throw parseErr;
              }
            }
          }
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          streamErrored = true;
          const msg = err instanceof Error ? err.message : 'Something went wrong.';
          if (!accumulated) accumulated = msg;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantTempId
                ? { ...m, content: accumulated, isStreaming: false, isError: true }
                : m
            )
          );
          showToast(msg, 'error');
        }
      } finally {
        abortRef.current = null;
        sendingRef.current = false;
        setIsGenerating(false);
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantTempId
            ? {
                ...m,
                content: accumulated || 'Stopped before finishing.',
                model: resolvedModel,
                grounded: isGrounded,
                ttftMs: ttftMs ?? clientTtft ?? undefined,
                totalMs: totalMs ?? Math.round(performance.now() - clientStart),
                isStreaming: false,
              }
            : m
        )
      );

      // Persist assistant response in Firestore for authenticated users
      if (user && convId && accumulated && !streamErrored) {
        try {
          if (replaceAssistantId && !replaceAssistantId.startsWith('tmp_')) {
            await updateMessageContent(user.uid, convId, replaceAssistantId, accumulated, {
              model: resolvedModel,
              sources: collectedSources,
            });
          } else {
            const saved = await saveMessage(user.uid, convId, {
              role: 'assistant',
              content: accumulated,
              mode,
              model: resolvedModel,
              sources: collectedSources,
            });
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantTempId
                  ? {
                      ...saved,
                      grounded: isGrounded,
                      ttftMs: ttftMs ?? clientTtft ?? undefined,
                      totalMs: totalMs ?? Math.round(performance.now() - clientStart),
                    }
                  : m
              )
            );
          }

          const newTitle = isFirstMessage ? deriveChatTitle(firstUserPrompt) : undefined;
          await updateConversationSummary(
            user.uid,
            convId,
            accumulated,
            baseMessageCount,
            newTitle
          );
          setConversations((prev) => {
            if (!prev.some((c) => c.id === convId)) return prev;
            return prev
              .map((c) =>
                c.id === convId
                  ? {
                      ...c,
                      title: newTitle || c.title,
                      lastMessagePreview: accumulated.replace(/\s+/g, ' ').slice(0, 120),
                      messageCount: baseMessageCount,
                      updatedAtMs: Date.now(),
                    }
                  : c
              )
              .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
          });
        } catch (err) {
          showToast(getFirebaseErrorMessage(err), 'error');
        }
      }
    },
    [user, settings, memories, getIdToken, showToast]
  );

  const isAdmin = Boolean(user && user.emailVerified && isAdminEmail(user.email));
  const isUnlimited = Boolean(
    user && user.emailVerified && (hasUnlimitedTokensEmail(user.email) || myControl?.unlimitedTokens)
  );
  const isBanned = Boolean(!isAdmin && myControl?.status === 'banned');
  const isMaintenanceBlocked = Boolean(!isAdmin && publicConfig.maintenanceMode);
  const userRestrictions = isAdmin ? [] : myControl?.restrictions || [];

  const handleSendMessage = async (overridePrompt?: string, overrideMode?: ChatMode) => {
    if (isGenerating || sendingRef.current) return;
    if (isBanned) {
      showToast(myControl?.banReason || 'Your account has been suspended.', 'error');
      return;
    }
    if (isMaintenanceBlocked) {
      showToast(publicConfig.maintenanceMessage, 'error');
      return;
    }
    if (userRestrictions.includes('mute_chat')) {
      showToast('Chat messaging is currently restricted on your account.', 'error');
      return;
    }
    const text = (overridePrompt ?? input).trim();
    const currentAttachments = overridePrompt ? [] : [...attachments];
    if (!text && currentAttachments.length === 0) return;

    if (currentAttachments.length > 0 && !isUnlimited && (!publicConfig.features.fileUploads || userRestrictions.includes('disable_uploads'))) {
      showToast('File uploads are currently disabled.', 'error');
      return;
    }

    sendingRef.current = true;
    const modeToUse = overrideMode ?? activeMode;
    if (overrideMode) setActiveMode(overrideMode);
    if (!overridePrompt) {
      setInput('');
      setAttachments([]);
    }
    setPendingMemory(null);
    setActiveView('chat');

    // Local zero-latency game launcher inside AI chat
    if (currentAttachments.length === 0 && text) {
      const cmd = detectGameCommand(text);
      if (cmd) {
        const now = Date.now();
        const userMsg: ChatMessage = {
          id: `tmp_user_${now}`,
          userId: user?.uid || 'guest',
          conversationId: activeConversationId || 'guest',
          role: 'user',
          content: text,
          mode: modeToUse,
          model: settings.selectedModel,
          createdAtMs: now,
          updatedAtMs: now,
        };
        const assistantMsg: ChatMessage =
          cmd.type === 'launch'
            ? {
                id: `tmp_game_${now + 1}`,
                userId: user?.uid || 'guest',
                conversationId: activeConversationId || 'guest',
                role: 'assistant',
                content: `Starting **${getGameMeta(cmd.gameId).title}**. ${getGameMeta(cmd.gameId).controls}`,
                mode: modeToUse,
                model: 'local',
                createdAtMs: now + 1,
                updatedAtMs: now + 1,
                embeddedGameId: cmd.gameId,
              }
            : {
                id: `tmp_game_suggest_${now + 1}`,
                userId: user?.uid || 'guest',
                conversationId: activeConversationId || 'guest',
                role: 'assistant',
                content: 'Pick a game below to play right here inside our conversation:',
                mode: modeToUse,
                model: 'local',
                createdAtMs: now + 1,
                updatedAtMs: now + 1,
                gameSuggestions: true,
              };

        setMessages((prev) => [...prev, userMsg, assistantMsg]);
        if (cmd.type === 'launch') {
          setGameStats((prev) => {
            const next = applyRecentGame(prev, cmd.gameId);
            saveLocalGameStats(next);
            if (user && !isGuest) {
              saveRemoteGameStats(user.uid, next).catch(() => {});
            }
            return next;
          });
        }
        sendingRef.current = false;
        return;
      }
    }

    const attachmentMeta: AttachmentMeta[] = currentAttachments.map((a) => ({
      name: a.name,
      mimeType: a.mimeType,
      size: a.size,
    }));

    let convId = activeConversationId;
    const isFirstMessage = messages.length === 0;

    if (user && !convId) {
      try {
        const created = await createConversation(
          user.uid,
          deriveChatTitle(text || currentAttachments[0]?.name || 'New Chat'),
          modeToUse,
          settings.personality
        );
        convId = created.id;
        setActiveConversationId(created.id);
        setConversations((prev) => [created, ...prev]);
      } catch (err) {
        sendingRef.current = false;
        showToast(getFirebaseErrorMessage(err), 'error');
        return;
      }
    } else if (user && convId) {
      const existing = conversations.find((c) => c.id === convId);
      if (existing && (existing.mode !== modeToUse || existing.personality !== settings.personality)) {
        updateConversationMeta(user.uid, convId, modeToUse, settings.personality).catch(() => {});
      }
    }

    const userDisplayContent =
      text || `Analyze attached file(s): ${attachmentMeta.map((a) => a.name).join(', ')}`;
    const tempUserMsg: ChatMessage = {
      id: `tmp_user_${Date.now()}`,
      userId: user?.uid || 'guest',
      conversationId: convId || 'guest',
      role: 'user',
      content: userDisplayContent,
      mode: modeToUse,
      model: settings.selectedModel,
      attachments: attachmentMeta,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };

    const nextMessages = [...messages, tempUserMsg];
    setMessages(nextMessages);

    if (user && convId) {
      // Save user message concurrently with initiating stream so TTFT is never blocked on Firestore write
      saveMessage(user.uid, convId, {
        role: 'user',
        content: userDisplayContent,
        mode: modeToUse,
        model: settings.selectedModel,
        attachments: attachmentMeta,
      })
        .then((savedUser) => {
          setMessages((prev) => prev.map((m) => (m.id === tempUserMsg.id ? savedUser : m)));
        })
        .catch((err) => {
          showToast(getFirebaseErrorMessage(err), 'error');
        });
    }

    await streamAssistantTurn({
      convId,
      historyForApi: nextMessages.map((m) => ({ role: m.role, content: m.content })),
      apiAttachments: currentAttachments,
      mode: modeToUse,
      isFirstMessage,
      firstUserPrompt: userDisplayContent,
      baseMessageCount: nextMessages.length + 1,
    });

    currentAttachments.forEach((a) => {
      if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
    });
  };

  const handleRegenerate = useCallback(
    async (assistantMessageId: string) => {
      if (isGenerating || sendingRef.current) return;
      const idx = messages.findIndex((m) => m.id === assistantMessageId);
      if (idx <= 0) return;
      const historyUpToPrev = messages.slice(0, idx);
      await streamAssistantTurn({
        convId: activeConversationId,
        historyForApi: historyUpToPrev.map((m) => ({ role: m.role, content: m.content })),
        apiAttachments: [],
        mode: activeMode,
        isFirstMessage: false,
        firstUserPrompt: '',
        replaceAssistantId: assistantMessageId,
        baseMessageCount: messages.length,
      });
    },
    [isGenerating, messages, activeConversationId, activeMode, streamAssistantTurn]
  );

  const handleStartEdit = useCallback((id: string, content: string) => {
    setEditingMsgId(id);
    setEditMsgDraft(content);
  }, []);

  const handleCancelEdit = useCallback(() => {
    setEditingMsgId(null);
  }, []);

  const handleSaveEditedUserMessage = useCallback(
    async (msgId: string) => {
      const newText = editMsgDraft.trim();
      if (!newText || isGenerating || sendingRef.current) return;
      const idx = messages.findIndex((m) => m.id === msgId);
      if (idx === -1) return;

      setEditingMsgId(null);
      const updatedUserMsg = { ...messages[idx], content: newText, updatedAtMs: Date.now() };
      const trimmedAfter = messages.slice(0, idx);
      const nextHistory = [...trimmedAfter, updatedUserMsg];
      const dropped = messages.slice(idx + 1);
      setMessages(nextHistory);

      if (user && activeConversationId) {
        updateMessageContent(user.uid, activeConversationId, msgId, newText).catch((err) => {
          showToast(getFirebaseErrorMessage(err), 'error');
        });
        for (const d of dropped) {
          if (!d.id.startsWith('tmp_')) {
            deleteMessage(user.uid, activeConversationId, d.id).catch(() => {});
          }
        }
      }

      await streamAssistantTurn({
        convId: activeConversationId,
        historyForApi: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        apiAttachments: [],
        mode: updatedUserMsg.mode,
        isFirstMessage: idx === 0,
        firstUserPrompt: newText,
        baseMessageCount: nextHistory.length + 1,
      });
    },
    [editMsgDraft, isGenerating, messages, user, activeConversationId, streamAssistantTurn, showToast]
  );

  const handleCopyMessage = useCallback(
    async (id: string, text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedMsgId(id);
        setTimeout(() => setCopiedMsgId(null), 1800);
      } catch {
        showToast('Clipboard access was blocked.', 'error');
      }
    },
    [showToast]
  );

  // Memory handlers
  const handleApprovePendingMemory = async () => {
    if (!pendingMemory || !user) return;
    try {
      const saved = await createMemory(user.uid, {
        category: pendingMemory.category,
        content: pendingMemory.content,
        source: 'assistant_approved',
        sensitive: pendingMemory.sensitive,
      });
      setMemories((prev) => [saved, ...prev]);
      setPendingMemory(null);
      showToast('Saved to memory.', 'success');
    } catch (err) {
      showToast(getFirebaseErrorMessage(err), 'error');
    }
  };

  const handleAddMemory = useCallback(
    async (item: { category: MemoryCategory; content: string; sensitive: boolean }) => {
      if (!user) return;
      const saved = await createMemory(user.uid, { ...item, source: 'user' });
      setMemories((prev) => [saved, ...prev]);
      showToast('Memory added.', 'success');
    },
    [user, showToast]
  );

  const handleUpdateMemory = useCallback(
    async (id: string, item: { category: MemoryCategory; content: string; sensitive: boolean }) => {
      if (!user) return;
      await updateMemory(user.uid, id, item);
      setMemories((prev) =>
        prev.map((m) => (m.id === id ? { ...m, ...item, updatedAtMs: Date.now() } : m))
      );
      showToast('Memory updated.', 'success');
    },
    [user, showToast]
  );

  const handleDeleteMemory = useCallback(
    async (id: string) => {
      if (!user) return;
      await deleteMemory(user.uid, id);
      setMemories((prev) => prev.filter((m) => m.id !== id));
    },
    [user]
  );

  const handleClearAllMemories = useCallback(async () => {
    if (!user) return;
    await clearAllMemories(user.uid);
    setMemories([]);
    showToast('All memories cleared.', 'info');
  }, [user, showToast]);

  const handleDeleteAllData = useCallback(async () => {
    if (isGuest || !user) {
      setMessages([]);
      setActiveConversationId(null);
      showToast('Session cleared.', 'info');
      return;
    }
    try {
      await deleteAllUserData(user.uid);
      setConversations([]);
      setMessages([]);
      setMemories([]);
      setActiveConversationId(null);
      await ensureUserProfile(user);
      showToast('All saved data deleted.', 'info');
    } catch (err) {
      showToast(getFirebaseErrorMessage(err), 'error');
    }
  }, [isGuest, user, showToast]);

  const handleCodeAction = useCallback(
    (action: 'explain' | 'debug' | 'optimize', code: string, language: string) => {
      setCodeStudioState({ open: true, code, language, action });
    },
    []
  );

  const currentModelLabel = useMemo(
    () => FUN_AI_MODELS.find((m) => m.id === settings.selectedModel)?.label || 'Fast',
    [settings.selectedModel]
  );
  const currentPersonalityLabel = useMemo(
    () => PERSONALITY_OPTIONS.find((p) => p.id === settings.personality)?.label || 'Professional',
    [settings.personality]
  );
  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId),
    [conversations, activeConversationId]
  );

  const handleToggleGamesMute = useCallback(() => {
    setGamesMuted((prev) => {
      const next = !prev;
      saveMutedPreference(next);
      return next;
    });
  }, []);

  const handleRecordGameResult = useCallback(
    (result: GameResult) => {
      setGameStats((prev) => {
        const next = applyGameResult(prev, result);
        saveLocalGameStats(next);
        if (user && !isGuest) {
          saveRemoteGameStats(user.uid, next).catch((err) => {
            showToast(getFirebaseErrorMessage(err), 'error');
          });
        }
        return next;
      });
    },
    [user, isGuest, showToast]
  );

  const handleToggleFavoriteGame = useCallback(
    (gameId: GameId) => {
      setGameStats((prev) => {
        const next = applyToggleFavorite(prev, gameId);
        saveLocalGameStats(next);
        if (user && !isGuest) {
          saveRemoteGameStats(user.uid, next).catch(() => {});
        }
        return next;
      });
    },
    [user, isGuest]
  );

  const handleSelectHubGame = useCallback(
    (gameId: GameId | null) => {
      setActiveHubGameId(gameId);
      if (gameId) {
        setGameStats((prev) => {
          const next = applyRecentGame(prev, gameId);
          saveLocalGameStats(next);
          if (user && !isGuest) {
            saveRemoteGameStats(user.uid, next).catch(() => {});
          }
          return next;
        });
      }
    },
    [user, isGuest]
  );

  const handleOpenGames = useCallback(() => {
    if (!isAdmin && (!publicConfig.features.gamesHub || userRestrictions.includes('disable_games'))) {
      showToast('Games Hub is currently restricted.', 'error');
      return;
    }
    setActiveView('games');
  }, [isAdmin, publicConfig.features.gamesHub, userRestrictions, showToast]);

  const handleOpenPremium = useCallback(() => {
    setActiveView('premium');
  }, []);

  const handleOpenAdmin = useCallback(() => {
    if (!isAdmin) return;
    setActiveView('admin');
  }, [isAdmin]);

  const handleOpenGameInHub = useCallback(
    (gameId: GameId) => {
      setActiveView('games');
      handleSelectHubGame(gameId);
    },
    [handleSelectHubGame]
  );

  const handleCloseEmbeddedGame = useCallback((msgId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, gameClosed: true } : m))
    );
  }, []);

  const handleReopenEmbeddedGame = useCallback((msgId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, gameClosed: false } : m))
    );
  }, []);

  const handleLaunchGameInChat = useCallback(
    (gameId: GameId) => {
      const meta = getGameMeta(gameId);
      const now = Date.now();
      setActiveView('chat');
      setMessages((prev) => [
        ...prev,
        {
          id: `tmp_game_${now}`,
          userId: user?.uid || 'guest',
          conversationId: activeConversationId || 'guest',
          role: 'assistant',
          content: `Starting **${meta.title}**. ${meta.controls}`,
          mode: activeMode,
          model: 'local',
          createdAtMs: now,
          updatedAtMs: now,
          embeddedGameId: gameId,
        },
      ]);
      setGameStats((prev) => {
        const next = applyRecentGame(prev, gameId);
        saveLocalGameStats(next);
        if (user && !isGuest) {
          saveRemoteGameStats(user.uid, next).catch(() => {});
        }
        return next;
      });
    },
    [user, isGuest, activeConversationId, activeMode]
  );

  const openCodeStudio = useCallback(
    () => setCodeStudioState({ open: true, code: '', language: 'typescript', action: null }),
    []
  );
  const openMemory = useCallback(() => setMemoryOpen(true), []);
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSidebarMobile = useCallback(() => setSidebarOpen(false), []);

  if (!authReady) {
    return (
      <div className="flex h-full items-center justify-center bg-[#FFFFFF] text-[#000000] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]">
        <div className="flex flex-col items-center gap-3">
          <FunAiLogo size={36} />
          <div className="text-sm font-semibold tracking-tight">{APP_IDENTITY.name}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#FFFFFF] text-[#000000] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]">
      {/* Sidebar */}
      <Sidebar
        open={sidebarOpen}
        onCloseMobile={closeSidebarMobile}
        user={user}
        isGuest={isGuest}
        isAdmin={isAdmin}
        isUnlimited={isUnlimited}
        conversations={conversations}
        activeConversationId={activeConversationId}
        activeMode={activeMode}
        activeView={activeView}
        memoryCount={memories.length}
        memoryEnabled={settings.memoryEnabled}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        onOpenGames={handleOpenGames}
        onOpenPremium={handleOpenPremium}
        onOpenAdmin={handleOpenAdmin}
        onOpenCodeStudio={openCodeStudio}
        onOpenMemory={openMemory}
        onOpenSettings={openSettings}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      {/* Main Column */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Clean Header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#E5E5E5] bg-[#FFFFFF] px-4 dark:border-[#262626] dark:bg-[#0A0A0A]">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen((s) => !s)}
              aria-label="Toggle sidebar"
              className="rounded-md p-2 text-[#525252] transition-colors hover:bg-[#F5F5F5] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#1F1F1F] dark:hover:text-[#F5F5F5] shrink-0"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-[#000000] dark:text-[#F5F5F5]">
                {activeView === 'games'
                  ? activeHubGameId
                    ? getGameMeta(activeHubGameId).title
                    : 'Games'
                  : activeView === 'premium'
                    ? 'FUN AI Premium'
                    : activeView === 'admin'
                      ? 'Admin Control Center'
                      : activeConversation
                        ? activeConversation.title
                        : APP_IDENTITY.name}
              </div>
              <div className="hidden items-center gap-1.5 text-[11px] text-[#737373] sm:flex">
                {activeView === 'games' ? (
                  <span>Interactive Hub · {gameStats.totalPlayed} played</span>
                ) : activeView === 'premium' ? (
                  <span>VIP Tiers · Coming Soon</span>
                ) : activeView === 'admin' ? (
                  <span>Governance &amp; Platform Controls</span>
                ) : (
                  <>
                    <span className="truncate">{currentModelLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{currentPersonalityLabel}</span>
                  </>
                )}
                {isGuest && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Guest</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isUnlimited && (
              <span
                title="Unlimited token access active on this verified account"
                className="hidden items-center gap-1 rounded-full border border-[#000000] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#000000] sm:inline-flex dark:border-[#F5F5F5] dark:bg-[#0A0A0A] dark:text-[#F5F5F5] whitespace-nowrap"
              >
                <InfinityIcon className="h-3.5 w-3.5" />
                Unlimited
              </span>
            )}
            <button
              type="button"
              onClick={() => handleUpdateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
              aria-label="Toggle appearance theme"
              title={settings.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="rounded-md p-2 text-[#525252] transition-colors hover:bg-[#F5F5F5] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#1F1F1F] dark:hover:text-[#F5F5F5]"
            >
              {settings.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!isAdmin && (!publicConfig.features.voiceChat || userRestrictions.includes('disable_voice'))) {
                  showToast('Voice chat is currently restricted.', 'error');
                  return;
                }
                setVoiceOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#171717] px-3 py-1.5 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717] dark:hover:bg-[#E5E5E5] whitespace-nowrap shrink-0"
            >
              <Mic className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Voice</span>
            </button>
          </div>
        </header>

        {/* Active Broadcast Announcements */}
        {announcements
          .filter((a) => a.active && !dismissedAnnIds.includes(a.id))
          .slice(0, 2)
          .map((ann) => (
            <div
              key={ann.id}
              className={`flex items-start justify-between gap-3 border-b px-4 py-2 text-xs ${
                ann.tone === 'maintenance'
                  ? 'border-[#000000] bg-[#000000] text-[#FFFFFF]'
                  : ann.tone === 'warning'
                    ? 'border-[#000000] bg-[#F5F5F5] text-[#000000]'
                    : 'border-[#E5E5E5] bg-[#FAFAFA] text-[#000000]'
              }`}
            >
              <div className="flex items-start gap-2">
                <Megaphone className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  <strong className="font-semibold">{ann.title}:</strong> {ann.message}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDismissedAnnIds((prev) => [...prev, ann.id])}
                aria-label="Dismiss announcement"
                className="opacity-70 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}

        {isBanned ? (
          <div className="flex flex-1 items-center justify-center bg-[#FFFFFF] p-6 text-[#000000]">
            <div className="max-w-md rounded-xl border border-[#000000] bg-[#FFFFFF] p-8 text-center">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#000000] text-[#FFFFFF]">
                <Lock className="h-5 w-5" />
              </div>
              <h1 className="text-lg font-semibold tracking-tight">Account Suspended</h1>
              <p className="mt-2 text-xs leading-relaxed text-[#404040]">
                {myControl?.banReason || 'Your FUN AI account has been suspended by an administrator.'}
              </p>
              <button
                type="button"
                onClick={handleSignOut}
                className="mt-5 rounded-md border border-[#000000] px-4 py-2 text-xs font-medium hover:bg-[#F5F5F5]"
              >
                Sign out
              </button>
            </div>
          </div>
        ) : activeView === 'premium' ? (
          <PremiumPage
            userEmail={user?.email}
            isUnlimitedAccount={isUnlimited}
            onBackToChat={() => setActiveView('chat')}
          />
        ) : activeView === 'admin' ? (
          <AdminPage
            user={user}
            isAdmin={isAdmin}
            onBackToChat={() => setActiveView('chat')}
            onPublicConfigChanged={setPublicConfig}
            onAnnouncementsChanged={setAnnouncements}
          />
        ) : activeView === 'games' ? (
          <GamesHub
            stats={gameStats}
            isGuest={isGuest}
            muted={gamesMuted}
            initialGameId={activeHubGameId}
            onToggleMute={handleToggleGamesMute}
            onSelectGame={handleSelectHubGame}
            onToggleFavorite={handleToggleFavoriteGame}
            onGameComplete={handleRecordGameResult}
            onSignIn={handleSignIn}
          />
        ) : (
          <>
            {/* Maintenance Mode Notice (non-admin) */}
            {isMaintenanceBlocked && (
              <div className="flex items-center justify-center gap-2 border-b border-[#000000] bg-[#000000] px-4 py-2.5 text-xs text-[#FFFFFF]">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{publicConfig.maintenanceMessage}</span>
              </div>
            )}

            {/* Server Config Banner */}
            {serverReady.checked && !serverReady.geminiConfigured && (
              <div className="flex items-center justify-center gap-2 border-b border-[#E5E5E5] bg-[#FFFFFF] px-4 py-2 text-xs text-[#000000] dark:border-[#262626] dark:bg-[#141414] dark:text-[#F5F5F5]">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  GEMINI_API_KEY is not configured yet. Add it in <strong>Settings → Secrets</strong> to enable live responses.
                </span>
              </div>
            )}

            {/* Guest Mode Notice */}
            {isGuest && messages.length === 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E5E5] bg-[#FFFFFF] px-4 py-2 text-xs text-[#404040] dark:border-[#262626] dark:bg-[#141414] dark:text-[#A3A3A3]">
                <span>
                  Guest mode: chat works live, while history and memory do not save across reloads.
                </span>
                <button
                  type="button"
                  onClick={handleSignIn}
                  className="font-medium text-[#000000] underline underline-offset-2 dark:text-[#F5F5F5] whitespace-nowrap"
                >
                  Sign in with Google
                </button>
              </div>
            )}

            {/* Messages Viewport */}
            <main className="relative flex-1 overflow-y-auto bg-[#FFFFFF] text-[#000000] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]">
          {messages.length === 0 ? (
            <div className="flex min-h-full flex-col items-center justify-center px-4 py-12">
              <div className="flex w-full max-w-2xl flex-col items-center text-center">
                <FunAiLogo size={42} />
                <h1 className="mt-4 text-2xl font-semibold tracking-tight text-[#000000] sm:text-3xl dark:text-[#F5F5F5]">
                  How can I help today?
                </h1>
                <p className="mt-1.5 text-sm text-[#404040] dark:text-[#A3A3A3]">
                  Created by {APP_IDENTITY.creator} · Powered by {APP_IDENTITY.aiProvider}
                </p>

                <div className="mt-9 grid w-full gap-2.5 text-left sm:grid-cols-2">
                  {STARTER_PROMPTS.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => handleSendMessage(item.prompt, item.mode)}
                      className="rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] p-4 transition-colors hover:border-[#000000] dark:border-[#262626] dark:bg-[#141414] dark:hover:border-[#737373] dark:hover:bg-[#1A1A1A]"
                    >
                      <div className="text-sm font-medium text-[#000000] dark:text-[#F5F5F5]">
                        {item.title}
                      </div>
                      <p className="mt-1 text-xs text-[#404040] dark:text-[#A3A3A3]">{item.subtitle}</p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6">
              {messages.map((msg) => (
                <MessageRow
                  key={msg.id}
                  msg={msg}
                  isEditing={editingMsgId === msg.id}
                  editDraft={editMsgDraft}
                  isGenerating={isGenerating}
                  isCopied={copiedMsgId === msg.id}
                  gameStats={gameStats}
                  gamesMuted={gamesMuted}
                  onToggleGamesMute={handleToggleGamesMute}
                  onGameComplete={handleRecordGameResult}
                  onCloseEmbeddedGame={handleCloseEmbeddedGame}
                  onReopenEmbeddedGame={handleReopenEmbeddedGame}
                  onLaunchGameInChat={handleLaunchGameInChat}
                  onOpenGameInHub={handleOpenGameInHub}
                  onStartEdit={handleStartEdit}
                  onEditDraftChange={setEditMsgDraft}
                  onCancelEdit={handleCancelEdit}
                  onSaveEdit={handleSaveEditedUserMessage}
                  onCopy={handleCopyMessage}
                  onRegenerate={handleRegenerate}
                  onCodeAction={handleCodeAction}
                />
              ))}

              {/* Memory Permission Prompt */}
              {pendingMemory && user && (
                <div className="rounded-lg border border-[#E5E5E5] bg-[#F5F5F5] p-4 dark:border-[#262626] dark:bg-[#141414]">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <Brain className="mt-0.5 h-4 w-4 shrink-0 text-[#171717] dark:text-[#F5F5F5]" />
                      <div>
                        <div className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                          Save to memory?
                          {pendingMemory.sensitive && (
                            <span className="ml-1.5 font-normal text-[#737373]">
                              · Personal detail
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-[#525252] dark:text-[#D4D4D4]">
                          &ldquo;{pendingMemory.content}&rdquo;
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#737373]">{pendingMemory.reason}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPendingMemory(null)}
                        className="rounded-md px-2.5 py-1.5 text-xs font-medium text-[#525252] hover:bg-[#E5E5E5] dark:text-[#A3A3A3] dark:hover:bg-[#262626]"
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={handleApprovePendingMemory}
                        className="rounded-md bg-[#171717] px-3 py-1.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717]"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </main>

        {/* Minimal Composer */}
        <footer className="shrink-0 border-t border-[#E5E5E5] bg-[#FFFFFF] px-4 py-3 dark:border-[#262626] dark:bg-[#0A0A0A]">
          <div className="mx-auto w-full max-w-3xl">
            {/* Mode Switch */}
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-0.5 rounded-md border border-[#E5E5E5] bg-[#F5F5F5] p-0.5 dark:border-[#262626] dark:bg-[#141414]">
                {(
                  [
                    { id: 'chat', label: 'Chat', icon: MessageSquare },
                    { id: 'code', label: 'Code', icon: Code2 },
                    { id: 'search', label: 'Search', icon: Globe },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = activeMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveMode(item.id)}
                      className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#FFFFFF] text-[#171717] dark:bg-[#262626] dark:text-[#F5F5F5]'
                          : 'text-[#737373] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <span className="hidden text-[11px] text-[#737373] sm:inline">
                Enter to send · Shift+Enter newline
              </span>
            </div>

            {/* Pending Attachments */}
            {attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 rounded-md border border-[#E5E5E5] bg-[#F5F5F5] px-2.5 py-1.5 dark:border-[#262626] dark:bg-[#141414]"
                  >
                    {att.previewUrl ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="h-7 w-7 rounded object-cover"
                      />
                    ) : (
                      <FileText className="h-4 w-4 text-[#525252] dark:text-[#A3A3A3]" />
                    )}
                    <div className="max-w-[140px]">
                      <div className="truncate text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5]">
                        {att.name}
                      </div>
                      <div className="font-mono text-[10px] tabular-nums text-[#737373]">
                        {(att.size / 1024).toFixed(0)} KB
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeAttachment(att.id)}
                      aria-label={`Remove ${att.name}`}
                      className="rounded p-0.5 text-[#737373] hover:bg-[#E5E5E5] hover:text-[#171717] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Input Container */}
            <div className="flex items-end gap-2 rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] p-2 transition-colors focus-within:border-[#171717] dark:border-[#262626] dark:bg-[#141414] dark:focus-within:border-[#737373]">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPTED_FILE_EXTENSIONS}
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Attach file"
                title="Attach image, PDF, or code file (max 10 MB)"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#737373] transition-colors hover:bg-[#F5F5F5] hover:text-[#171717] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
              >
                <Paperclip className="h-4 w-4" />
              </button>

              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                rows={1}
                placeholder={
                  activeMode === 'code'
                    ? 'Ask to write, explain, or debug code...'
                    : activeMode === 'search'
                      ? 'Search current information...'
                      : 'Message FUN AI...'
                }
                className="max-h-[180px] min-h-[32px] flex-1 resize-none bg-transparent py-1.5 text-sm text-[#171717] placeholder:text-[#737373] focus:outline-none dark:text-[#F5F5F5]"
              />

              <button
                type="button"
                onClick={() => setVoiceOpen(true)}
                aria-label="Start voice conversation"
                title="Voice"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#737373] transition-colors hover:bg-[#F5F5F5] hover:text-[#171717] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
              >
                <Mic className="h-4 w-4" />
              </button>

              {isGenerating ? (
                <button
                  type="button"
                  onClick={handleStopGenerating}
                  aria-label="Stop generating"
                  title="Stop generating"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#171717] text-[#FFFFFF] transition-colors hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717]"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSendMessage()}
                  disabled={!input.trim() && attachments.length === 0}
                  aria-label="Send message"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#171717] text-[#FFFFFF] transition-opacity hover:bg-[#262626] disabled:opacity-30 dark:bg-[#F5F5F5] dark:text-[#171717]"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </footer>
          </>
        )}
      </div>

      {/* Modals & Drawers */}
      <VoiceModal
        open={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        voiceName={settings.voiceName}
        speechSpeed={settings.speechSpeed}
        personality={settings.personality}
        language={settings.language}
        getIdToken={getIdToken}
      />

      <MemoryDrawer
        open={memoryOpen}
        onClose={() => setMemoryOpen(false)}
        memories={memories}
        memoryEnabled={settings.memoryEnabled}
        isGuest={isGuest}
        onToggleMemoryEnabled={(enabled) => handleUpdateSettings({ memoryEnabled: enabled })}
        onAddMemory={handleAddMemory}
        onUpdateMemory={handleUpdateMemory}
        onDeleteMemory={handleDeleteMemory}
        onClearAll={handleClearAllMemories}
        onSignIn={handleSignIn}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        isGuest={isGuest}
        onUpdateSettings={handleUpdateSettings}
        onOpenMemory={() => setMemoryOpen(true)}
        onDeleteAllData={handleDeleteAllData}
      />

      <CodeStudioPanel
        open={codeStudioState.open}
        onClose={() => setCodeStudioState((prev) => ({ ...prev, open: false, action: null }))}
        initialCode={codeStudioState.code}
        initialLanguage={codeStudioState.language}
        initialAction={codeStudioState.action}
        personality={settings.personality}
        userLanguage={settings.language}
        getIdToken={getIdToken}
      />

      {/* Minimal Toast */}
      {toast && (
        <div
          role="status"
          className="fixed right-4 bottom-20 z-50 flex max-w-sm items-center gap-2 rounded-md border border-[#262626] bg-[#171717] px-3.5 py-2 text-xs font-medium text-[#FFFFFF] dark:border-[#E5E5E5] dark:bg-[#F5F5F5] dark:text-[#171717]"
        >
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="ml-1 opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
