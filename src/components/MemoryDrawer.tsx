import React, { useMemo, useState } from 'react';
import { Brain, Check, Lock, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { MemoryCategory, MemoryItem } from '../shared/types';
import { APP_IDENTITY, SCHEMA_LIMITS } from '../shared/config';

interface MemoryDrawerProps {
  open: boolean;
  onClose: () => void;
  memories: MemoryItem[];
  memoryEnabled: boolean;
  isGuest: boolean;
  onToggleMemoryEnabled: (enabled: boolean) => void;
  onAddMemory: (item: { category: MemoryCategory; content: string; sensitive: boolean }) => Promise<void>;
  onUpdateMemory: (id: string, item: { category: MemoryCategory; content: string; sensitive: boolean }) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onClearAll: () => Promise<void>;
  onSignIn: () => void;
}

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: 'Preference',
  language: 'Language',
  project: 'Project',
  fact: 'Fact',
};

export const MemoryDrawer: React.FC<MemoryDrawerProps> = ({
  open,
  onClose,
  memories,
  memoryEnabled,
  isGuest,
  onToggleMemoryEnabled,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onClearAll,
  onSignIn,
}) => {
  const [filterCat, setFilterCat] = useState<'all' | MemoryCategory>('all');
  const [search, setSearch] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('preference');
  const [newSensitive, setNewSensitive] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('fact');
  const [editSensitive, setEditSensitive] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memories.filter((m) => {
      if (filterCat !== 'all' && m.category !== filterCat) return false;
      if (q && !m.content.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [memories, filterCat, search]);

  if (!open) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = newContent.trim();
    if (!content || saving) return;
    setSaving(true);
    try {
      await onAddMemory({ category: newCategory, content, sensitive: newSensitive });
      setNewContent('');
      setNewSensitive(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingId || !editContent.trim() || saving) return;
    setSaving(true);
    try {
      await onUpdateMemory(editingId, {
        category: editCategory,
        content: editContent.trim(),
        sensitive: editSensitive,
      });
      setEditingId(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#E5E5E5] bg-[#FFFFFF] dark:border-[#262626] dark:bg-[#141414]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E5E5] px-5 py-4 dark:border-[#262626]">
          <div className="flex items-center gap-2.5">
            <Brain className="h-4 w-4 text-[#171717] dark:text-[#F5F5F5]" />
            <div>
              <h2 className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">Memory</h2>
              <p className="text-xs text-[#737373] tabular-nums">
                {memories.length} saved · Private to your account
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close memory panel"
            className="rounded-md p-1.5 text-[#737373] hover:bg-[#F5F5F5] hover:text-[#171717] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Core Identity Reference */}
        <div className="border-b border-[#E5E5E5] bg-[#FFFFFF] px-5 py-2.5 text-[11px] text-[#404040] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#A3A3A3]">
          {APP_IDENTITY.name} · Created by <span className="font-medium text-[#000000] dark:text-[#F5F5F5]">{APP_IDENTITY.creator}</span> · Powered by {APP_IDENTITY.aiProvider}
        </div>

        {/* Enable Toggle */}
        <div className="flex items-center justify-between border-b border-[#E5E5E5] px-5 py-3.5 dark:border-[#262626]">
          <div>
            <div className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">Use saved memory</div>
            <div className="text-xs text-[#737373]">
              Remember approved preferences and projects
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={memoryEnabled}
            onClick={() => onToggleMemoryEnabled(!memoryEnabled)}
            className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
              memoryEnabled ? 'bg-[#171717] dark:bg-[#F5F5F5]' : 'bg-[#D4D4D4] dark:bg-[#404040]'
            }`}
          >
            <span
              className={`block h-3.5 w-3.5 rounded-full bg-[#FFFFFF] transition-transform dark:bg-[#171717] ${
                memoryEnabled ? 'translate-x-4.5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {isGuest ? (
          <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
            <Lock className="mb-3 h-7 w-7 text-[#737373]" />
            <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
              Sign in for persistent memory
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#737373]">
              Guest mode does not persist memories across reloads. Sign in with Google to save
              private memories scoped exclusively to your account.
            </p>
            <button
              type="button"
              onClick={onSignIn}
              className="mt-5 rounded-md bg-[#171717] px-4 py-2 text-xs font-medium text-[#FFFFFF] hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717]"
            >
              Sign in with Google
            </button>
          </div>
        ) : (
          <>
            {/* Add Form */}
            <form onSubmit={handleAdd} className="border-b border-[#E5E5E5] px-5 py-4 dark:border-[#262626]">
              <textarea
                value={newContent}
                onChange={(e) => setNewContent(e.target.value.slice(0, SCHEMA_LIMITS.memoryContentMaxLength))}
                rows={2}
                placeholder="Add a preference, project detail, or language choice..."
                className="w-full resize-none rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-2 text-xs text-[#171717] placeholder:text-[#737373] focus:border-[#171717] focus:outline-none dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5] dark:focus:border-[#737373]"
              />
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                    className="rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#171717] focus:border-[#171717] focus:outline-none dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]"
                  >
                    <option value="preference">Preference</option>
                    <option value="language">Language</option>
                    <option value="project">Project</option>
                    <option value="fact">Fact</option>
                  </select>
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#737373]">
                    <input
                      type="checkbox"
                      checked={newSensitive}
                      onChange={(e) => setNewSensitive(e.target.checked)}
                      className="rounded border-[#D4D4D4] accent-[#171717] dark:accent-[#F5F5F5]"
                    />
                    Sensitive
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={!newContent.trim() || saving}
                  className="inline-flex items-center gap-1 rounded-md bg-[#171717] px-3 py-1.5 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#262626] disabled:opacity-40 dark:bg-[#F5F5F5] dark:text-[#171717] dark:hover:bg-[#E5E5E5] whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Save
                </button>
              </div>
            </form>

            {/* Filter & Search */}
            <div className="space-y-2.5 border-b border-[#E5E5E5] px-5 py-3 dark:border-[#262626]">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter memories"
                  className="w-full rounded-md border border-[#E5E5E5] bg-[#FFFFFF] py-1.5 pr-3 pl-8 text-xs text-[#171717] placeholder:text-[#737373] focus:border-[#171717] focus:outline-none dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]"
                />
              </div>
              <div className="flex items-center gap-1 overflow-x-auto">
                {(['all', 'preference', 'language', 'project', 'fact'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFilterCat(cat)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      filterCat === cat
                        ? 'bg-[#171717] text-[#FFFFFF] dark:bg-[#F5F5F5] dark:text-[#171717]'
                        : 'text-[#525252] hover:bg-[#F5F5F5] dark:text-[#A3A3A3] dark:hover:bg-[#262626]'
                    }`}
                  >
                    {cat === 'all' ? 'All' : CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto px-5 py-3">
              {filtered.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#737373]">
                  {memories.length === 0
                    ? 'No memories saved yet. Add one above or approve suggestions during chat.'
                    : 'No memories match this filter.'}
                </div>
              ) : (
                <div className="divide-y divide-[#E5E5E5] dark:divide-[#262626]">
                  {filtered.map((mem) => (
                    <div key={mem.id} className="py-3">
                      {editingId === mem.id ? (
                        <div className="space-y-2">
                          <textarea
                            value={editContent}
                            onChange={(e) =>
                              setEditContent(e.target.value.slice(0, SCHEMA_LIMITS.memoryContentMaxLength))
                            }
                            rows={2}
                            className="w-full rounded-md border border-[#171717] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#171717] focus:outline-none dark:border-[#737373] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <select
                                value={editCategory}
                                onChange={(e) => setEditCategory(e.target.value as MemoryCategory)}
                                className="rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-2 py-1 text-[11px] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]"
                              >
                                <option value="preference">Preference</option>
                                <option value="language">Language</option>
                                <option value="project">Project</option>
                                <option value="fact">Fact</option>
                              </select>
                              <label className="flex items-center gap-1 text-[11px] text-[#737373]">
                                <input
                                  type="checkbox"
                                  checked={editSensitive}
                                  onChange={(e) => setEditSensitive(e.target.checked)}
                                  className="accent-[#171717] dark:accent-[#F5F5F5]"
                                />
                                Sensitive
                              </label>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={handleSaveEdit}
                                className="inline-flex items-center gap-1 rounded-md bg-[#171717] px-2.5 py-1 text-[11px] font-medium text-[#FFFFFF] hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717]"
                              >
                                <Check className="h-3 w-3" />
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="rounded-md px-2 py-1 text-[11px] text-[#737373] hover:bg-[#F5F5F5] dark:hover:bg-[#262626]"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs leading-relaxed text-[#171717] dark:text-[#F5F5F5]">
                              {mem.content}
                            </p>
                            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#737373]">
                              <span>{CATEGORY_LABELS[mem.category]}</span>
                              <span aria-hidden="true">·</span>
                              <span>{mem.source === 'assistant_approved' ? 'Approved' : 'Manual'}</span>
                              {mem.sensitive && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Sensitive</span>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(mem.id);
                                setEditContent(mem.content);
                                setEditCategory(mem.category);
                                setEditSensitive(mem.sensitive);
                              }}
                              aria-label="Edit memory"
                              className="rounded p-1 text-[#737373] hover:bg-[#F5F5F5] hover:text-[#171717] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteMemory(mem.id)}
                              aria-label="Delete memory"
                              className="rounded p-1 text-[#737373] hover:bg-[#F5F5F5] hover:text-red-700 dark:hover:bg-[#262626] dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer */}
            {memories.length > 0 && (
              <div className="border-t border-[#E5E5E5] px-5 py-3.5 dark:border-[#262626]">
                {confirmClear ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[#171717] dark:text-[#F5F5F5]">
                      Clear all {memories.length} memories?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="rounded-md px-2.5 py-1 text-xs text-[#737373] hover:bg-[#F5F5F5] dark:hover:bg-[#262626]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await onClearAll();
                          setConfirmClear(false);
                        }}
                        className="rounded-md bg-[#171717] px-3 py-1 text-xs font-medium text-[#FFFFFF] hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717]"
                      >
                        Clear All
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#737373] hover:text-[#171717] dark:hover:text-[#F5F5F5]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear all memories
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
