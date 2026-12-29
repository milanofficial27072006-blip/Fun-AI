import type {
  ChatMode,
  LanguagePreference,
  ModelId,
  PersonalityMode,
  VoiceName,
} from './config';
import type { GameId } from '../games/gameCatalog';

export interface SearchSource {
  url: string;
  title: string;
}

export interface AttachmentMeta {
  name: string;
  mimeType: string;
  size: number;
}

export interface PendingAttachment extends AttachmentMeta {
  id: string;
  base64Data: string;
  previewUrl?: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserSettings {
  userId: string;
  personality: PersonalityMode;
  language: LanguagePreference;
  theme: 'dark' | 'light';
  voiceName: VoiceName;
  speechSpeed: number;
  memoryEnabled: boolean;
  searchAutoEnabled: boolean;
  selectedModel: ModelId;
  updatedAt?: unknown;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  mode: ChatMode;
  personality: PersonalityMode;
  lastMessagePreview: string;
  messageCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ChatMessage {
  id: string;
  userId: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  mode: ChatMode;
  model: string;
  sources?: SearchSource[];
  attachments?: AttachmentMeta[];
  createdAtMs: number;
  updatedAtMs: number;
  isStreaming?: boolean;
  isError?: boolean;
  ttftMs?: number;
  totalMs?: number;
  grounded?: boolean;
  /** Client-only embedded interactive game (not persisted in Firestore message schema). */
  embeddedGameId?: GameId;
  gameSuggestions?: boolean;
  gameClosed?: boolean;
}

export type MemoryCategory = 'preference' | 'language' | 'project' | 'fact';

export interface MemoryItem {
  id: string;
  userId: string;
  category: MemoryCategory;
  content: string;
  source: 'user' | 'assistant_approved';
  sensitive: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MemorySuggestion {
  category: MemoryCategory;
  content: string;
  sensitive: boolean;
  reason: string;
}

export const DEFAULT_USER_SETTINGS: Omit<UserSettings, 'userId' | 'updatedAt'> = {
  personality: 'balanced',
  language: 'auto',
  theme: 'light',
  voiceName: 'Zephyr',
  speechSpeed: 1,
  memoryEnabled: true,
  searchAutoEnabled: true,
  selectedModel: 'gemini-3.5-flash-lite',
};

// ---- Admin & Account Governance Types ----
export type UserAccountStatus = 'active' | 'restricted' | 'banned';
export type UserRole = 'user' | 'vip' | 'moderator' | 'admin';
export type UserRestriction =
  | 'mute_chat'
  | 'disable_voice'
  | 'disable_search'
  | 'disable_games'
  | 'disable_uploads';
export type PlanOverride = 'free' | 'plus' | 'pro' | 'business' | 'vip';

export interface AdminUserControl {
  userId: string;
  email: string;
  status: UserAccountStatus;
  banReason: string;
  restrictions: UserRestriction[];
  role: UserRole;
  planOverride: PlanOverride;
  tokenLimit: number;
  unlimitedTokens: boolean;
  adminNote: string;
  updatedBy: string;
  updatedAtMs: number;
}

export interface AdminUserRecord {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  createdAtMs: number;
  updatedAtMs: number;
  control: AdminUserControl | null;
}

export interface AppFeatureFlags {
  voiceChat: boolean;
  webSearch: boolean;
  gamesHub: boolean;
  fileUploads: boolean;
  codingStudio: boolean;
  persistentMemory: boolean;
  guestMode: boolean;
}

export interface AppPublicConfig {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  features: AppFeatureFlags;
  updatedBy: string;
  updatedAtMs: number;
}

export interface AdminPrivateConfig {
  defaultTokenLimits: {
    free: number;
    plus: number;
    pro: number;
    business: number;
  };
  maxUploadMb: number;
  blockedEmails: string[];
  updatedBy: string;
  updatedAtMs: number;
}

export type AnnouncementTone = 'info' | 'warning' | 'maintenance';

export interface AdminAnnouncement {
  id: string;
  title: string;
  message: string;
  tone: AnnouncementTone;
  active: boolean;
  createdBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AdminAuditLog {
  id: string;
  actorEmail: string;
  action: string;
  target: string;
  details: string;
  createdAtMs: number;
}

export const DEFAULT_FEATURE_FLAGS: AppFeatureFlags = {
  voiceChat: true,
  webSearch: true,
  gamesHub: true,
  fileUploads: true,
  codingStudio: true,
  persistentMemory: true,
  guestMode: true,
};

export const DEFAULT_PUBLIC_CONFIG: AppPublicConfig = {
  maintenanceMode: false,
  maintenanceMessage: 'FUN AI is performing brief scheduled maintenance. Please check back shortly.',
  features: DEFAULT_FEATURE_FLAGS,
  updatedBy: 'system',
  updatedAtMs: Date.now(),
};

export const DEFAULT_PRIVATE_CONFIG: AdminPrivateConfig = {
  defaultTokenLimits: {
    free: 25000,
    plus: 250000,
    pro: 1000000,
    business: 3000000,
  },
  maxUploadMb: 10,
  blockedEmails: [],
  updatedBy: 'system',
  updatedAtMs: Date.now(),
};

