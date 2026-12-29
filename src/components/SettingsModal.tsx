import React, { useState } from 'react';
import { Moon, Sun, Trash2, X } from 'lucide-react';
import {
  APP_IDENTITY,
  FUN_AI_MODELS,
  LANGUAGE_OPTIONS,
  PERSONALITY_OPTIONS,
  VOICE_OPTIONS,
  type LanguagePreference,
  type ModelId,
  type PersonalityMode,
  type VoiceName,
} from '../shared/config';
import type { UserSettings } from '../shared/types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: UserSettings;
  isGuest: boolean;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onOpenMemory: () => void;
  onDeleteAllData: () => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  isGuest,
  onUpdateSettings,
  onOpenMemory,
  onDeleteAllData,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (!open) return null;

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDeleteAllData();
      setConfirmDelete(false);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] dark:border-[#262626] dark:bg-[#141414]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E5E5] px-6 py-4 dark:border-[#262626]">
          <div>
            <h2 className="text-base font-semibold text-[#171717] dark:text-[#F5F5F5]">
              Settings
            </h2>
            <p className="text-xs text-[#737373]">
              Preferences, model routing, appearance, voice, and privacy
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-md p-1.5 text-[#737373] hover:bg-[#F5F5F5] hover:text-[#171717] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Theme & Language */}
          <section className="grid gap-5 sm:grid-cols-2">
            <div>
              <h3 className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">Appearance</h3>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ theme: 'light' })}
                  className={`flex items-center justify-center gap-2 rounded-md border py-2 text-xs font-medium transition-colors ${
                    settings.theme === 'light'
                      ? 'border-[#171717] bg-[#171717] text-[#FFFFFF] dark:border-[#F5F5F5] dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'border-[#E5E5E5] bg-[#FFFFFF] text-[#525252] hover:bg-[#F5F5F5] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#A3A3A3]'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  Light
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ theme: 'dark' })}
                  className={`flex items-center justify-center gap-2 rounded-md border py-2 text-xs font-medium transition-colors ${
                    settings.theme === 'dark'
                      ? 'border-[#171717] bg-[#171717] text-[#FFFFFF] dark:border-[#F5F5F5] dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'border-[#E5E5E5] bg-[#FFFFFF] text-[#525252] hover:bg-[#F5F5F5] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#A3A3A3]'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  Dark
                </button>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
                Preferred Language
              </h3>
              <select
                value={settings.language}
                onChange={(e) => onUpdateSettings({ language: e.target.value as LanguagePreference })}
                className="mt-2 w-full rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-2 text-xs text-[#171717] focus:border-[#171717] focus:outline-none dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]"
              >
                {LANGUAGE_OPTIONS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          </section>

          {/* Model Routing */}
          <section>
            <h3 className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
              Model Performance
            </h3>
            <p className="mt-0.5 text-xs text-[#737373]">
              Fast mode answers everyday chat quickly and switches to Smart automatically for coding, files, or web search.
            </p>
            <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
              {FUN_AI_MODELS.map((model) => {
                const active = settings.selectedModel === model.id;
                return (
                  <button
                    key={model.id}
                    type="button"
                    onClick={() => onUpdateSettings({ selectedModel: model.id as ModelId })}
                    className={`rounded-md border p-3.5 text-left transition-colors ${
                      active
                        ? 'border-[#171717] bg-[#F5F5F5] dark:border-[#F5F5F5] dark:bg-[#1F1F1F]'
                        : 'border-[#E5E5E5] hover:bg-[#FAFAFA] dark:border-[#262626] dark:hover:bg-[#1A1A1A]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                        {model.label}
                      </span>
                      <span className="text-[11px] text-[#737373]">{model.speed}</span>
                    </div>
                    <div className="mt-1 text-xs text-[#737373]">{model.tagline}</div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Personality */}
          <section>
            <h3 className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">Personality</h3>
            <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
              {PERSONALITY_OPTIONS.map((opt) => {
                const active = settings.personality === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ personality: opt.id as PersonalityMode })}
                    className={`rounded-md border p-3.5 text-left transition-colors ${
                      active
                        ? 'border-[#171717] bg-[#F5F5F5] dark:border-[#F5F5F5] dark:bg-[#1F1F1F]'
                        : 'border-[#E5E5E5] hover:bg-[#FAFAFA] dark:border-[#262626] dark:hover:bg-[#1A1A1A]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                      {opt.label}
                    </div>
                    <div className="mt-1 text-xs text-[#737373]">{opt.description}</div>
                    <div className="mt-1.5 text-[11px] italic text-[#525252] dark:text-[#A3A3A3]">
                      &ldquo;{opt.sample}&rdquo;
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Voice */}
          <section className="grid gap-5 sm:grid-cols-2">
            <div>
              <h3 className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">Voice</h3>
              <select
                value={settings.voiceName}
                onChange={(e) => onUpdateSettings({ voiceName: e.target.value as VoiceName })}
                className="mt-2 w-full rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-2 text-xs text-[#171717] focus:border-[#171717] focus:outline-none dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]"
              >
                {VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label} — {v.tone}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
                  Speech Speed
                </h3>
                <span className="font-mono text-xs tabular-nums text-[#737373]">
                  {settings.speechSpeed.toFixed(2).replace(/\.00$/, '')}x
                </span>
              </div>
              <input
                type="range"
                min={0.75}
                max={1.5}
                step={0.05}
                value={settings.speechSpeed}
                onChange={(e) => onUpdateSettings({ speechSpeed: parseFloat(e.target.value) })}
                className="mt-4 w-full accent-[#171717] dark:accent-[#F5F5F5]"
              />
              <div className="mt-1 flex justify-between text-[11px] text-[#737373]">
                <span>0.75x</span>
                <span>1.0x</span>
                <span>1.5x</span>
              </div>
            </div>
          </section>

          {/* Memory & Search Controls */}
          <section className="divide-y divide-[#E5E5E5] rounded-md border border-[#E5E5E5] dark:divide-[#262626] dark:border-[#262626]">
            <div className="flex items-center justify-between px-4 py-3.5">
              <div>
                <div className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
                  Persistent Memory
                </div>
                <div className="text-xs text-[#737373]">
                  Store user-approved preferences across sessions
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenMemory();
                  }}
                  className="text-xs font-medium text-[#171717] underline underline-offset-2 dark:text-[#F5F5F5] whitespace-nowrap"
                >
                  Manage
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.memoryEnabled}
                  onClick={() => onUpdateSettings({ memoryEnabled: !settings.memoryEnabled })}
                  className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                    settings.memoryEnabled ? 'bg-[#171717] dark:bg-[#F5F5F5]' : 'bg-[#D4D4D4] dark:bg-[#404040]'
                  }`}
                >
                  <span
                    className={`block h-3.5 w-3.5 rounded-full bg-[#FFFFFF] transition-transform dark:bg-[#171717] ${
                      settings.memoryEnabled ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between px-4 py-3.5">
              <div>
                <div className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
                  Automatic Web Search
                </div>
                <div className="text-xs text-[#737373]">
                  Only trigger live search when questions clearly need current info
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.searchAutoEnabled}
                onClick={() => onUpdateSettings({ searchAutoEnabled: !settings.searchAutoEnabled })}
                className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                  settings.searchAutoEnabled ? 'bg-[#171717] dark:bg-[#F5F5F5]' : 'bg-[#D4D4D4] dark:bg-[#404040]'
                }`}
              >
                <span
                  className={`block h-3.5 w-3.5 rounded-full bg-[#FFFFFF] transition-transform dark:bg-[#171717] ${
                    settings.searchAutoEnabled ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </section>

          {/* About Identity */}
          <section className="rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-4 py-3 text-xs text-[#404040] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#A3A3A3]">
            <span className="font-medium text-[#000000] dark:text-[#F5F5F5]">{APP_IDENTITY.name}</span>
            <span aria-hidden="true"> · </span>
            Created by <span className="font-medium text-[#000000] dark:text-[#F5F5F5]">{APP_IDENTITY.creator}</span>
            <span aria-hidden="true"> · </span>
            AI technology by {APP_IDENTITY.aiProvider}
          </section>

          {/* Data Deletion */}
          <section className="rounded-md border border-[#E5E5E5] p-4 dark:border-[#262626]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
                  Delete Account Data
                </div>
                <div className="text-xs text-[#737373]">
                  {isGuest
                    ? 'Clear temporary guest messages from this session.'
                    : 'Permanently delete saved conversations, memories, and preferences.'}
                </div>
              </div>
              {confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="rounded-md px-3 py-1.5 text-xs font-medium text-[#525252] hover:bg-[#F5F5F5] dark:text-[#A3A3A3] dark:hover:bg-[#262626]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleConfirmDelete}
                    className="rounded-md bg-[#171717] px-3 py-1.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#262626] disabled:opacity-50 dark:bg-[#F5F5F5] dark:text-[#171717] whitespace-nowrap"
                  >
                    {deleting ? 'Deleting...' : 'Confirm Delete'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E5] px-3 py-1.5 text-xs font-medium text-[#171717] hover:bg-[#F5F5F5] dark:border-[#262626] dark:text-[#F5F5F5] dark:hover:bg-[#262626] whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete All Data
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
