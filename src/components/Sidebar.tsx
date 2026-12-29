import React, { useMemo, useState } from 'react';
import {
  Brain,
  Check,
  Code2,
  Crown,
  Gamepad2,
  Globe,
  Infinity as InfinityIcon,
  LogIn,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Settings,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { Conversation } from '../shared/types';
import type { ChatMode } from '../shared/config';

interface SidebarProps {
  open: boolean;
  onCloseMobile: () => void;
  user: User | null;
  isGuest: boolean;
  isAdmin: boolean;
  isUnlimited: boolean;
  conversations: Conversation[];
  activeConversationId: string | null;
  activeMode: ChatMode;
  activeView: 'chat' | 'games' | 'premium' | 'admin';
  memoryCount: number;
  memoryEnabled: boolean;
  onNewChat: (mode?: ChatMode) => void;
  onSelectConversation: (id: string) => void;
  onRenameConversation: (id: string, title: string) => Promise<void>;
  onDeleteConversation: (id: string) => Promise<void>;
  onOpenGames: () => void;
  onOpenPremium: () => void;
  onOpenAdmin: () => void;
  onOpenCodeStudio: () => void;
  onOpenMemory: () => void;
  onOpenSettings: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

/** Minimal geometric FUN AI brand mark (monochrome, crisp at any size). */
export function FunAiLogo({ size = 28 }: { size?: number }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-md bg-[#171717] text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]"
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.56)}
        height={Math.round(size * 0.56)}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M5 5H19V8.5H9V11.25H16.5V14.75H9V19.5H5V5Z"
          fill="currentColor"
        />
      </svg>
    </div>
  );
}

function groupConversationsByDate(items: Conversation[]) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;

  const groups: Array<{ label: string; items: Conversation[] }> = [
    { label: 'Today', items: [] },
    { label: 'Yesterday', items: [] },
    { label: 'Previous', items: [] },
  ];

  for (const c of items) {
    if (c.updatedAtMs >= startOfToday) {
      groups[0].items.push(c);
    } else if (c.updatedAtMs >= startOfYesterday) {
      groups[1].items.push(c);
    } else {
      groups[2].items.push(c);
    }
  }
  return groups.filter((g) => g.items.length > 0);
}

export const Sidebar: React.FC<SidebarProps> = React.memo(({
  open,
  onCloseMobile,
  user,
  isGuest,
  isAdmin,
  isUnlimited,
  conversations,
  activeConversationId,
  activeMode,
  activeView,
  memoryCount,
  memoryEnabled,
  onNewChat,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  onOpenGames,
  onOpenPremium,
  onOpenAdmin,
  onOpenCodeStudio,
  onOpenMemory,
  onOpenSettings,
  onSignIn,
  onSignOut,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.lastMessagePreview.toLowerCase().includes(q)
    );
  }, [conversations, searchQuery]);

  const groups = useMemo(() => groupConversationsByDate(filtered), [filtered]);

  const startEdit = (conv: Conversation) => {
    setEditingId(conv.id);
    setDraftTitle(conv.title);
    setConfirmDeleteId(null);
  };

  const commitEdit = async () => {
    if (!editingId) return;
    const trimmed = draftTitle.trim();
    if (trimmed) {
      await onRenameConversation(editingId, trimmed);
    }
    setEditingId(null);
    setDraftTitle('');
  };

  const sidebarContent = (
    <div className="flex h-full w-[264px] flex-col border-r border-[#E5E5E5] bg-[#FFFFFF] text-[#000000] dark:border-[#262626] dark:bg-[#141414] dark:text-[#F5F5F5]">
      {/* Brand Row */}
      <div className="flex items-center justify-between px-4 py-3.5">
        <button
          type="button"
          onClick={() => {
            onNewChat('chat');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#000000] dark:focus-visible:ring-[#F5F5F5]"
        >
          <FunAiLogo size={28} />
          <span className="text-[15px] font-semibold tracking-tight text-[#000000] dark:text-[#F5F5F5] whitespace-nowrap">
            FUN AI
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close sidebar"
          className="rounded-md p-1.5 text-[#737373] hover:bg-[#E5E5E5]/70 hover:text-[#171717] lg:hidden dark:text-[#A3A3A3] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Action */}
      <div className="px-3 pb-2.5">
        <button
          type="button"
          onClick={() => {
            onNewChat('chat');
            onCloseMobile();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-[#FFFFFF] transition-colors hover:bg-[#262626] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#171717] focus-visible:ring-offset-1 dark:bg-[#F5F5F5] dark:text-[#171717] dark:hover:bg-[#E5E5E5] whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          New Chat
        </button>
      </div>

      {/* Search */}
      <div className="px-3 pb-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conversations"
            className="w-full rounded-md border border-[#E5E5E5] bg-[#FFFFFF] py-1.5 pr-3 pl-8 text-xs text-[#171717] placeholder:text-[#737373] focus:border-[#171717] focus:outline-none dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5] dark:placeholder:text-[#737373] dark:focus:border-[#737373]"
          />
        </div>
      </div>

      {/* Workspace Shortcuts */}
      <div className="space-y-0.5 border-b border-[#E5E5E5] px-3 pb-3 dark:border-[#262626]">
        <button
          type="button"
          onClick={() => {
            onNewChat('search');
            onCloseMobile();
          }}
          className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            activeView === 'chat' && activeMode === 'search' && !activeConversationId
              ? 'bg-[#E5E5E5]/80 text-[#171717] dark:bg-[#262626] dark:text-[#F5F5F5]'
              : 'text-[#525252] hover:bg-[#E5E5E5]/60 hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626]/70 dark:hover:text-[#F5F5F5]'
          }`}
        >
          <Globe className="h-3.5 w-3.5 shrink-0" />
          Web Search
        </button>
        <button
          type="button"
          onClick={() => {
            onOpenGames();
            onCloseMobile();
          }}
          className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            activeView === 'games'
              ? 'bg-[#E5E5E5]/80 text-[#171717] dark:bg-[#262626] dark:text-[#F5F5F5]'
              : 'text-[#525252] hover:bg-[#E5E5E5]/60 hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626]/70 dark:hover:text-[#F5F5F5]'
          }`}
        >
          <Gamepad2 className="h-3.5 w-3.5 shrink-0" />
          Games
        </button>
        <button
          type="button"
          onClick={() => {
            onOpenCodeStudio();
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-[#525252] transition-colors hover:bg-[#E5E5E5]/60 hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626]/70 dark:hover:text-[#F5F5F5] whitespace-nowrap"
        >
          <Code2 className="h-3.5 w-3.5 shrink-0" />
          Coding Assistant
        </button>
        <button
          type="button"
          onClick={() => {
            onOpenMemory();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-[#525252] transition-colors hover:bg-[#E5E5E5]/60 hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626]/70 dark:hover:text-[#F5F5F5] whitespace-nowrap"
        >
          <span className="flex items-center gap-2.5">
            <Brain className="h-3.5 w-3.5 shrink-0" />
            Memory
          </span>
          <span className="font-mono text-[11px] tabular-nums text-[#737373]">
            {memoryEnabled ? memoryCount : 'Off'}
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            onOpenPremium();
            onCloseMobile();
          }}
          className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            activeView === 'premium'
              ? 'bg-[#000000] text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#000000]'
              : 'text-[#525252] hover:bg-[#E5E5E5]/60 hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626]/70 dark:hover:text-[#F5F5F5]'
          }`}
        >
          <span className="flex items-center gap-2.5">
            <Crown className="h-3.5 w-3.5 shrink-0" />
            FUN AI Premium
          </span>
          <span
            className={`text-[10px] font-semibold uppercase ${
              activeView === 'premium' ? 'text-[#D4D4D4] dark:text-[#525252]' : 'text-[#737373]'
            }`}
          >
            VIP
          </span>
        </button>
        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              onOpenAdmin();
              onCloseMobile();
            }}
            className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              activeView === 'admin'
                ? 'bg-[#000000] text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#000000]'
                : 'text-[#000000] hover:bg-[#E5E5E5]/60 dark:text-[#F5F5F5] dark:hover:bg-[#262626]/70'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Shield className="h-3.5 w-3.5 shrink-0" />
              Admin Panel
            </span>
            <span
              className={`text-[10px] font-semibold uppercase ${
                activeView === 'admin' ? 'text-[#D4D4D4] dark:text-[#525252]' : 'text-[#525252]'
              }`}
            >
              Root
            </span>
          </button>
        )}
      </div>

      {/* History List */}
      <div className="flex-1 overflow-y-auto px-3 py-3">
        {groups.length === 0 ? (
          <div className="px-2 py-8 text-center text-xs text-[#737373]">
            {searchQuery
              ? 'No matching conversations.'
              : isGuest
                ? 'Guest chats stay local to this session.'
                : 'Your conversations will appear here.'}
          </div>
        ) : (
          <div className="space-y-4">
            {groups.map((group) => (
              <div key={group.label}>
                <div className="mb-1 px-2 text-[11px] font-medium text-[#737373]">
                  {group.label}
                </div>
                <div className="space-y-0.5">
                  {group.items.map((conv) => {
                    const isActive = conv.id === activeConversationId;
                    const isEditing = editingId === conv.id;
                    const isConfirming = confirmDeleteId === conv.id;

                    if (isEditing) {
                      return (
                        <div
                          key={conv.id}
                          className="flex items-center gap-1 rounded-md border border-[#171717] bg-[#FFFFFF] px-2 py-1 dark:border-[#737373] dark:bg-[#0A0A0A]"
                        >
                          <input
                            type="text"
                            value={draftTitle}
                            onChange={(e) => setDraftTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitEdit();
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            autoFocus
                            className="min-w-0 flex-1 bg-transparent text-xs text-[#171717] focus:outline-none dark:text-[#F5F5F5]"
                          />
                          <button
                            type="button"
                            onClick={commitEdit}
                            aria-label="Save title"
                            className="rounded p-1 text-[#171717] hover:bg-[#F5F5F5] dark:text-[#F5F5F5] dark:hover:bg-[#262626]"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            aria-label="Cancel rename"
                            className="rounded p-1 text-[#737373] hover:bg-[#F5F5F5] dark:hover:bg-[#262626]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={conv.id}
                        className={`group flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors ${
                          isActive
                            ? 'bg-[#E5E5E5] text-[#171717] dark:bg-[#262626] dark:text-[#F5F5F5]'
                            : 'text-[#525252] hover:bg-[#E5E5E5]/60 hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626]/60 dark:hover:text-[#F5F5F5]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectConversation(conv.id);
                            onCloseMobile();
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          {conv.mode === 'code' ? (
                            <Code2 className="h-3.5 w-3.5 shrink-0 opacity-60" />
                          ) : conv.mode === 'search' ? (
                            <Globe className="h-3.5 w-3.5 shrink-0 opacity-60" />
                          ) : (
                            <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-60" />
                          )}
                          <span className="truncate font-medium">{conv.title}</span>
                        </button>

                        {isConfirming ? (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteConversation(conv.id);
                                setConfirmDeleteId(null);
                              }}
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded p-0.5 text-[#737373] hover:bg-[#E5E5E5] dark:hover:bg-[#262626]"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                            <button
                              type="button"
                              onClick={() => startEdit(conv)}
                              aria-label="Rename chat"
                              className="rounded p-1 text-[#737373] hover:bg-[#FFFFFF] hover:text-[#171717] dark:hover:bg-[#171717] dark:hover:text-[#F5F5F5]"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(conv.id)}
                              aria-label="Delete chat"
                              className="rounded p-1 text-[#737373] hover:bg-[#FFFFFF] hover:text-red-700 dark:hover:bg-[#171717] dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer Profile & Settings */}
      <div className="border-t border-[#E5E5E5] p-3 dark:border-[#262626]">
        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile();
          }}
          className="mb-2 flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-[#525252] transition-colors hover:bg-[#E5E5E5]/60 hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626]/70 dark:hover:text-[#F5F5F5] whitespace-nowrap"
        >
          <Settings className="h-3.5 w-3.5 shrink-0" />
          Settings
        </button>

        {user ? (
          <div className="flex items-center gap-2.5 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-2.5 py-2 dark:border-[#262626] dark:bg-[#0A0A0A]">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'User'}
                referrerPolicy="no-referrer"
                className="h-7 w-7 shrink-0 rounded-full object-cover"
              />
            ) : (
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#171717] text-xs font-semibold text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]">
                {(user.displayName || user.email || 'U')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-[#171717] dark:text-[#F5F5F5]">
                {user.displayName || 'FUN AI User'}
              </div>
              <div className="truncate text-[11px] text-[#737373]">
                {isUnlimited ? (
                  <span className="inline-flex items-center gap-1 font-medium text-[#000000] dark:text-[#F5F5F5]">
                    <InfinityIcon className="h-3 w-3" />
                    Unlimited Tokens
                  </span>
                ) : (
                  user.email
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out"
              title="Sign out"
              className="rounded-md p-1.5 text-[#737373] transition-colors hover:bg-[#F5F5F5] hover:text-[#171717] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#171717] transition-colors hover:bg-[#FAFAFA] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5] dark:hover:bg-[#1F1F1F] whitespace-nowrap"
          >
            <LogIn className="h-3.5 w-3.5" />
            Sign in with Google
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className={`hidden h-full shrink-0 lg:block ${open ? 'w-[264px]' : 'w-0 overflow-hidden'}`}>
        {sidebarContent}
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-50 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
});
