import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  DEFAULT_USER_SETTINGS,
  type AttachmentMeta,
  type ChatMessage,
  type Conversation,
  type MemoryCategory,
  type MemoryItem,
  type SearchSource,
  type UserSettings,
} from '../shared/types';
import {
  ALLOWED_MODEL_IDS,
  SCHEMA_LIMITS,
  type ChatMode,
  type ModelId,
  type PersonalityMode,
} from '../shared/config';

function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.slice(0, SCHEMA_LIMITS.idMaxLength);
}

function toMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  if (val && typeof val === 'object' && 'seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
    return (val as { seconds: number }).seconds * 1000;
  }
  return Date.now();
}

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

function sanitizeSources(sources?: SearchSource[]): SearchSource[] {
  if (!sources || sources.length === 0) return [];
  const valid: SearchSource[] = [];
  for (const s of sources) {
    if (!s || typeof s.url !== 'string') continue;
    try {
      const parsed = new URL(s.url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      valid.push({
        url: clip(parsed.toString(), 2048),
        title: clip((s.title || parsed.hostname).trim(), 300),
      });
    } catch {
      continue;
    }
    if (valid.length >= SCHEMA_LIMITS.maxSources) break;
  }
  return valid;
}

function sanitizeAttachments(attachments?: AttachmentMeta[]): AttachmentMeta[] {
  if (!attachments || attachments.length === 0) return [];
  return attachments.slice(0, SCHEMA_LIMITS.maxAttachments).map((a) => ({
    name: clip(a.name || 'attachment', 200),
    mimeType: clip(a.mimeType || 'application/octet-stream', 120),
    size: Math.max(0, Math.min(SCHEMA_LIMITS.maxUploadBytes, Math.floor(a.size || 0))),
  }));
}

// ---- User Profile ----
export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = clip((user.displayName || 'FUN AI User').trim() || 'FUN AI User', SCHEMA_LIMITS.displayNameMaxLength);
  const email = clip((user.email || '').trim(), SCHEMA_LIMITS.emailMaxLength);
  const photoURL = clip(user.photoURL || '', SCHEMA_LIMITS.photoURLMaxLength);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        photoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      if (
        existing.displayName !== displayName ||
        existing.photoURL !== photoURL ||
        existing.email !== email
      ) {
        await updateDoc(ref, {
          displayName,
          email,
          photoURL,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---- User Settings ----
export async function loadUserSettings(uid: string): Promise<UserSettings> {
  const path = `users/${uid}/settings/preferences`;
  const ref = doc(db, 'users', uid, 'settings', 'preferences');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const initial: UserSettings = {
        userId: uid,
        ...DEFAULT_USER_SETTINGS,
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, initial);
      return { ...DEFAULT_USER_SETTINGS, userId: uid };
    }
    const data = snap.data();
    const personality = ['friendly', 'savage', 'serious', 'balanced'].includes(data.personality)
      ? data.personality
      : DEFAULT_USER_SETTINGS.personality;
    const language = ['auto', 'en', 'hi', 'hinglish'].includes(data.language)
      ? data.language
      : DEFAULT_USER_SETTINGS.language;
    const theme = data.theme === 'dark' || data.theme === 'light'
      ? data.theme
      : DEFAULT_USER_SETTINGS.theme;
    const voiceName = ['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Aoede'].includes(data.voiceName)
      ? data.voiceName
      : DEFAULT_USER_SETTINGS.voiceName;
    const speechSpeed =
      typeof data.speechSpeed === 'number' && data.speechSpeed >= 0.75 && data.speechSpeed <= 1.5
        ? data.speechSpeed
        : DEFAULT_USER_SETTINGS.speechSpeed;
    const selectedModel: ModelId =
      typeof data.selectedModel === 'string' && ALLOWED_MODEL_IDS.includes(data.selectedModel)
        ? (data.selectedModel as ModelId)
        : DEFAULT_USER_SETTINGS.selectedModel;

    return {
      userId: uid,
      personality,
      language,
      theme,
      voiceName,
      speechSpeed,
      memoryEnabled: typeof data.memoryEnabled === 'boolean' ? data.memoryEnabled : DEFAULT_USER_SETTINGS.memoryEnabled,
      searchAutoEnabled:
        typeof data.searchAutoEnabled === 'boolean'
          ? data.searchAutoEnabled
          : DEFAULT_USER_SETTINGS.searchAutoEnabled,
      selectedModel,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserSettings(uid: string, settings: UserSettings): Promise<void> {
  const path = `users/${uid}/settings/preferences`;
  const ref = doc(db, 'users', uid, 'settings', 'preferences');
  try {
    await setDoc(ref, {
      userId: uid,
      personality: settings.personality,
      language: settings.language,
      theme: settings.theme,
      voiceName: settings.voiceName,
      speechSpeed: Math.max(0.75, Math.min(1.5, Number(settings.speechSpeed) || 1)),
      memoryEnabled: Boolean(settings.memoryEnabled),
      searchAutoEnabled: Boolean(settings.searchAutoEnabled),
      selectedModel: settings.selectedModel,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---- Conversations ----
export async function listConversations(uid: string): Promise<Conversation[]> {
  const path = `users/${uid}/conversations`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversations'),
      orderBy('updatedAt', 'desc'),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        userId: data.userId,
        title: data.title || 'New Chat',
        mode: (data.mode || 'chat') as ChatMode,
        personality: (data.personality || 'balanced') as PersonalityMode,
        lastMessagePreview: data.lastMessagePreview || '',
        messageCount: typeof data.messageCount === 'number' ? data.messageCount : 0,
        createdAtMs: toMs(data.createdAt),
        updatedAtMs: toMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createConversation(
  uid: string,
  title: string,
  mode: ChatMode,
  personality: PersonalityMode
): Promise<Conversation> {
  const id = makeSafeId('conv');
  const path = `users/${uid}/conversations/${id}`;
  const cleanTitle = clip(title.trim() || 'New Chat', SCHEMA_LIMITS.conversationTitleMaxLength);
  try {
    await setDoc(doc(db, 'users', uid, 'conversations', id), {
      userId: uid,
      title: cleanTitle,
      mode,
      personality,
      lastMessagePreview: '',
      messageCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = Date.now();
    return {
      id,
      userId: uid,
      title: cleanTitle,
      mode,
      personality,
      lastMessagePreview: '',
      messageCount: 0,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function renameConversation(uid: string, conversationId: string, title: string): Promise<void> {
  const path = `users/${uid}/conversations/${conversationId}`;
  const cleanTitle = clip(title.trim() || 'Untitled Chat', SCHEMA_LIMITS.conversationTitleMaxLength);
  try {
    await updateDoc(doc(db, 'users', uid, 'conversations', conversationId), {
      title: cleanTitle,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateConversationSummary(
  uid: string,
  conversationId: string,
  preview: string,
  messageCount: number,
  title?: string
): Promise<void> {
  const path = `users/${uid}/conversations/${conversationId}`;
  const payload: Record<string, unknown> = {
    lastMessagePreview: clip(preview.replace(/\s+/g, ' ').trim(), SCHEMA_LIMITS.previewMaxLength),
    messageCount: Math.max(0, Math.min(5000, Math.floor(messageCount))),
    updatedAt: serverTimestamp(),
  };
  if (title) {
    payload.title = clip(title.trim(), SCHEMA_LIMITS.conversationTitleMaxLength);
  }
  try {
    await updateDoc(doc(db, 'users', uid, 'conversations', conversationId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateConversationMeta(
  uid: string,
  conversationId: string,
  mode: ChatMode,
  personality: PersonalityMode
): Promise<void> {
  const path = `users/${uid}/conversations/${conversationId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'conversations', conversationId), {
      mode,
      personality,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteConversation(uid: string, conversationId: string): Promise<void> {
  const path = `users/${uid}/conversations/${conversationId}`;
  try {
    // Delete messages in batches first
    const msgsRef = collection(db, 'users', uid, 'conversations', conversationId, 'messages');
    const snap = await getDocs(query(msgsRef, limit(200)));
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    await deleteDoc(doc(db, 'users', uid, 'conversations', conversationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---- Messages ----
export async function listMessages(uid: string, conversationId: string): Promise<ChatMessage[]> {
  const path = `users/${uid}/conversations/${conversationId}/messages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversations', conversationId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(150)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        userId: data.userId,
        conversationId: data.conversationId,
        role: data.role === 'assistant' ? 'assistant' : 'user',
        content: data.content || '',
        mode: (data.mode || 'chat') as ChatMode,
        model: data.model || 'gemini-helium',
        sources: Array.isArray(data.sources) ? data.sources : [],
        attachments: Array.isArray(data.attachments) ? data.attachments : [],
        createdAtMs: toMs(data.createdAt),
        updatedAtMs: toMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveMessage(
  uid: string,
  conversationId: string,
  params: {
    id?: string;
    role: 'user' | 'assistant';
    content: string;
    mode: ChatMode;
    model: string;
    sources?: SearchSource[];
    attachments?: AttachmentMeta[];
  }
): Promise<ChatMessage> {
  const id = params.id && SCHEMA_LIMITS.idPattern.test(params.id) ? params.id : makeSafeId('msg');
  const path = `users/${uid}/conversations/${conversationId}/messages/${id}`;
  const cleanContent = clip(params.content, SCHEMA_LIMITS.messageContentMaxLength);
  const cleanSources = sanitizeSources(params.sources);
  const cleanAttachments = sanitizeAttachments(params.attachments);
  const cleanModel = clip(params.model || 'gemini-helium', 80);

  const payload: Record<string, unknown> = {
    userId: uid,
    conversationId,
    role: params.role,
    content: cleanContent,
    mode: params.mode,
    model: cleanModel,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanSources.length > 0) {
    payload.sources = cleanSources;
  }
  if (cleanAttachments.length > 0) {
    payload.attachments = cleanAttachments;
  }

  try {
    await setDoc(doc(db, 'users', uid, 'conversations', conversationId, 'messages', id), payload);
    const now = Date.now();
    return {
      id,
      userId: uid,
      conversationId,
      role: params.role,
      content: cleanContent,
      mode: params.mode,
      model: cleanModel,
      sources: cleanSources,
      attachments: cleanAttachments,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMessageContent(
  uid: string,
  conversationId: string,
  messageId: string,
  content: string,
  extra?: { model?: string; sources?: SearchSource[] }
): Promise<void> {
  const path = `users/${uid}/conversations/${conversationId}/messages/${messageId}`;
  const payload: Record<string, unknown> = {
    content: clip(content, SCHEMA_LIMITS.messageContentMaxLength),
    updatedAt: serverTimestamp(),
  };
  if (extra?.model) {
    payload.model = clip(extra.model, 80);
  }
  if (extra?.sources) {
    payload.sources = sanitizeSources(extra.sources);
  }
  try {
    await updateDoc(doc(db, 'users', uid, 'conversations', conversationId, 'messages', messageId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMessage(uid: string, conversationId: string, messageId: string): Promise<void> {
  const path = `users/${uid}/conversations/${conversationId}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'conversations', conversationId, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---- Memories ----
export async function listMemories(uid: string): Promise<MemoryItem[]> {
  const path = `users/${uid}/memories`;
  try {
    const q = query(
      collection(db, 'users', uid, 'memories'),
      orderBy('updatedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        userId: data.userId,
        category: (data.category || 'fact') as MemoryCategory,
        content: data.content || '',
        source: data.source === 'assistant_approved' ? 'assistant_approved' : 'user',
        sensitive: Boolean(data.sensitive),
        createdAtMs: toMs(data.createdAt),
        updatedAtMs: toMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createMemory(
  uid: string,
  params: {
    category: MemoryCategory;
    content: string;
    source: 'user' | 'assistant_approved';
    sensitive: boolean;
  }
): Promise<MemoryItem> {
  const id = makeSafeId('mem');
  const path = `users/${uid}/memories/${id}`;
  const cleanContent = clip(params.content.trim(), SCHEMA_LIMITS.memoryContentMaxLength);
  try {
    await setDoc(doc(db, 'users', uid, 'memories', id), {
      userId: uid,
      category: params.category,
      content: cleanContent,
      source: params.source,
      sensitive: Boolean(params.sensitive),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = Date.now();
    return {
      id,
      userId: uid,
      category: params.category,
      content: cleanContent,
      source: params.source,
      sensitive: Boolean(params.sensitive),
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMemory(
  uid: string,
  memoryId: string,
  updates: { category: MemoryCategory; content: string; sensitive: boolean }
): Promise<void> {
  const path = `users/${uid}/memories/${memoryId}`;
  const cleanContent = clip(updates.content.trim(), SCHEMA_LIMITS.memoryContentMaxLength);
  try {
    await updateDoc(doc(db, 'users', uid, 'memories', memoryId), {
      category: updates.category,
      content: cleanContent,
      sensitive: Boolean(updates.sensitive),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMemory(uid: string, memoryId: string): Promise<void> {
  const path = `users/${uid}/memories/${memoryId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'memories', memoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllMemories(uid: string): Promise<void> {
  const path = `users/${uid}/memories`;
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'memories'), limit(200)));
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteAllUserData(uid: string): Promise<void> {
  const convs = await listConversations(uid);
  for (const conv of convs) {
    await deleteConversation(uid, conv.id);
  }
  await clearAllMemories(uid);
  try {
    await deleteDoc(doc(db, 'users', uid, 'settings', 'preferences'));
  } catch {
    // Settings may not exist yet
  }
  try {
    await deleteDoc(doc(db, 'users', uid, 'gameStats', 'profile'));
  } catch {
    // Game stats may not exist yet
  }
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }
}
