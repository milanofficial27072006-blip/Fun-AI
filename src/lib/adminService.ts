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
import { db } from './firebase';
import { parseApiError, resolveApiUrl } from './apiClient';
import { ADMIN_EMAIL, isAdminEmail, SCHEMA_LIMITS } from '../shared/config';
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_PRIVATE_CONFIG,
  DEFAULT_PUBLIC_CONFIG,
  type AdminAnnouncement,
  type AdminAuditLog,
  type AdminPrivateConfig,
  type AdminUserControl,
  type AdminUserRecord,
  type AnnouncementTone,
  type AppPublicConfig,
  type PlanOverride,
  type UserAccountStatus,
  type UserRestriction,
  type UserRole,
} from '../shared/types';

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

const VALID_RESTRICTIONS: readonly UserRestriction[] = [
  'mute_chat',
  'disable_voice',
  'disable_search',
  'disable_games',
  'disable_uploads',
];

function sanitizeControlForSave(
  userId: string,
  input: Omit<AdminUserControl, 'userId' | 'updatedBy' | 'updatedAtMs'>,
  actorEmail: string
): Omit<AdminUserControl, 'updatedAtMs'> {
  const email = clip((input.email || '').trim().toLowerCase(), 254);
  const isProtectedAdmin = isAdminEmail(email);
  const restrictions = isProtectedAdmin
    ? []
    : Array.from(new Set((input.restrictions || []).filter((r): r is UserRestriction => VALID_RESTRICTIONS.includes(r)))).slice(0, 10);

  const status: UserAccountStatus = isProtectedAdmin
    ? 'active'
    : input.status === 'banned' || input.status === 'restricted' || input.status === 'active'
      ? input.status
      : 'active';

  const role: UserRole = isProtectedAdmin
    ? 'admin'
    : input.role === 'admin' || input.role === 'moderator' || input.role === 'vip' || input.role === 'user'
      ? input.role
      : 'user';

  const planOverride: PlanOverride = isProtectedAdmin
    ? 'vip'
    : ['free', 'plus', 'pro', 'business', 'vip'].includes(input.planOverride)
      ? input.planOverride
      : 'free';

  return {
    userId,
    email,
    status,
    banReason: isProtectedAdmin ? '' : clip((input.banReason || '').trim(), 500),
    restrictions,
    role,
    planOverride,
    tokenLimit: Math.max(0, Math.min(100000000, Math.round(Number(input.tokenLimit) || 0))),
    unlimitedTokens: isProtectedAdmin ? true : Boolean(input.unlimitedTokens),
    adminNote: clip((input.adminNote || '').trim(), 1000),
    updatedBy: clip(actorEmail.trim() || ADMIN_EMAIL, 254),
  };
}

function mapControlDoc(id: string, d: Record<string, unknown>): AdminUserControl {
  return {
    userId: typeof d.userId === 'string' ? d.userId : id,
    email: typeof d.email === 'string' ? d.email : '',
    status: (d.status as UserAccountStatus) || 'active',
    banReason: typeof d.banReason === 'string' ? d.banReason : '',
    restrictions: Array.isArray(d.restrictions)
      ? (d.restrictions.filter((r): r is UserRestriction => VALID_RESTRICTIONS.includes(r as UserRestriction)))
      : [],
    role: (d.role as UserRole) || 'user',
    planOverride: (d.planOverride as PlanOverride) || 'free',
    tokenLimit: typeof d.tokenLimit === 'number' ? d.tokenLimit : DEFAULT_PRIVATE_CONFIG.defaultTokenLimits.free,
    unlimitedTokens: Boolean(d.unlimitedTokens),
    adminNote: typeof d.adminNote === 'string' ? d.adminNote : '',
    updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : ADMIN_EMAIL,
    updatedAtMs: toMs(d.updatedAt),
  };
}

export function createDefaultUserControl(uid: string, email: string): AdminUserControl {
  const isProtected = isAdminEmail(email);
  return {
    userId: uid,
    email: email.trim().toLowerCase(),
    status: 'active',
    banReason: '',
    restrictions: [],
    role: isProtected ? 'admin' : 'user',
    planOverride: isProtected ? 'vip' : 'free',
    tokenLimit: DEFAULT_PRIVATE_CONFIG.defaultTokenLimits.free,
    unlimitedTokens: isProtected,
    adminNote: '',
    updatedBy: ADMIN_EMAIL,
    updatedAtMs: Date.now(),
  };
}

export async function loadMyUserControl(uid: string): Promise<AdminUserControl | null> {
  try {
    const snap = await getDoc(doc(db, 'adminUserControls', uid));
    if (!snap.exists()) return null;
    return mapControlDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function listAllUsersWithControls(): Promise<AdminUserRecord[]> {
  const [usersSnap, controlsSnap] = await Promise.all([
    getDocs(query(collection(db, 'users'), limit(500))),
    getDocs(query(collection(db, 'adminUserControls'), limit(500))),
  ]);

  const controlMap = new Map<string, AdminUserControl>();
  controlsSnap.forEach((cDoc) => {
    controlMap.set(cDoc.id, mapControlDoc(cDoc.id, cDoc.data() as Record<string, unknown>));
  });

  const records: AdminUserRecord[] = [];
  usersSnap.forEach((uDoc) => {
    const d = uDoc.data() as Record<string, unknown>;
    records.push({
      uid: typeof d.uid === 'string' ? d.uid : uDoc.id,
      displayName: typeof d.displayName === 'string' ? d.displayName : 'FUN AI User',
      email: typeof d.email === 'string' ? d.email : '',
      photoURL: typeof d.photoURL === 'string' ? d.photoURL : '',
      createdAtMs: toMs(d.createdAt),
      updatedAtMs: toMs(d.updatedAt),
      control: controlMap.get(uDoc.id) ?? null,
    });
  });

  records.sort((a, b) => {
    if (isAdminEmail(a.email) && !isAdminEmail(b.email)) return -1;
    if (!isAdminEmail(a.email) && isAdminEmail(b.email)) return 1;
    return b.updatedAtMs - a.updatedAtMs;
  });

  return records;
}

export async function appendAuditLog(
  actorEmail: string,
  action: string,
  target: string,
  details: string
): Promise<void> {
  const id = makeSafeId('log');
  await setDoc(doc(db, 'adminAuditLogs', id), {
    actorEmail: clip(actorEmail || ADMIN_EMAIL, 254),
    action: clip(action, 100),
    target: clip(target, 254),
    details: clip(details, 800),
    createdAt: serverTimestamp(),
  });
}

export async function saveUserControl(
  userId: string,
  input: Omit<AdminUserControl, 'userId' | 'updatedBy' | 'updatedAtMs'>,
  actorEmail: string,
  auditAction: string,
  auditDetails: string
): Promise<AdminUserControl> {
  const sanitized = sanitizeControlForSave(userId, input, actorEmail);
  const ref = doc(db, 'adminUserControls', userId);
  const existingSnap = await getDoc(ref);

  if (existingSnap.exists()) {
    await updateDoc(ref, {
      email: sanitized.email,
      status: sanitized.status,
      banReason: sanitized.banReason,
      restrictions: sanitized.restrictions,
      role: sanitized.role,
      planOverride: sanitized.planOverride,
      tokenLimit: sanitized.tokenLimit,
      unlimitedTokens: sanitized.unlimitedTokens,
      adminNote: sanitized.adminNote,
      updatedBy: sanitized.updatedBy,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      ...sanitized,
      updatedAt: serverTimestamp(),
    });
  }

  await appendAuditLog(actorEmail, auditAction, sanitized.email || userId, auditDetails);

  return {
    ...sanitized,
    updatedAtMs: Date.now(),
  };
}

export async function batchUpdateUserControls(
  records: AdminUserRecord[],
  transform: (base: AdminUserControl) => Omit<AdminUserControl, 'userId' | 'updatedBy' | 'updatedAtMs'>,
  actorEmail: string,
  auditAction: string,
  auditDetails: string
): Promise<AdminUserRecord[]> {
  const batch = writeBatch(db);
  const updatedControls = new Map<string, AdminUserControl>();

  for (const rec of records) {
    const base = rec.control ?? createDefaultUserControl(rec.uid, rec.email);
    const next = sanitizeControlForSave(rec.uid, transform(base), actorEmail);
    const ref = doc(db, 'adminUserControls', rec.uid);
    batch.set(ref, { ...next, updatedAt: serverTimestamp() });
    updatedControls.set(rec.uid, { ...next, updatedAtMs: Date.now() });
  }

  await batch.commit();
  await appendAuditLog(
    actorEmail,
    auditAction,
    `${records.length} account(s)`,
    auditDetails
  );

  return records.map((rec) => ({
    ...rec,
    control: updatedControls.get(rec.uid) ?? rec.control,
  }));
}

export async function loadPublicConfig(): Promise<AppPublicConfig> {
  try {
    const snap = await getDoc(doc(db, 'appConfig', 'public'));
    if (!snap.exists()) return { ...DEFAULT_PUBLIC_CONFIG, features: { ...DEFAULT_FEATURE_FLAGS } };
    const d = snap.data() as Record<string, unknown>;
    const rawFeatures = (d.features as Record<string, unknown>) || {};
    return {
      maintenanceMode: Boolean(d.maintenanceMode),
      maintenanceMessage:
        typeof d.maintenanceMessage === 'string' && d.maintenanceMessage.trim()
          ? d.maintenanceMessage
          : DEFAULT_PUBLIC_CONFIG.maintenanceMessage,
      features: {
        voiceChat: rawFeatures.voiceChat !== false,
        webSearch: rawFeatures.webSearch !== false,
        gamesHub: rawFeatures.gamesHub !== false,
        fileUploads: rawFeatures.fileUploads !== false,
        codingStudio: rawFeatures.codingStudio !== false,
        persistentMemory: rawFeatures.persistentMemory !== false,
        guestMode: rawFeatures.guestMode !== false,
      },
      updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : 'system',
      updatedAtMs: toMs(d.updatedAt),
    };
  } catch {
    return { ...DEFAULT_PUBLIC_CONFIG, features: { ...DEFAULT_FEATURE_FLAGS } };
  }
}

export async function savePublicConfig(
  cfg: Omit<AppPublicConfig, 'updatedBy' | 'updatedAtMs'>,
  actorEmail: string,
  auditDetails = 'Updated platform maintenance mode and feature flags.'
): Promise<AppPublicConfig> {
  const payload = {
    maintenanceMode: Boolean(cfg.maintenanceMode),
    maintenanceMessage: clip(
      cfg.maintenanceMessage.trim() || DEFAULT_PUBLIC_CONFIG.maintenanceMessage,
      500
    ),
    features: {
      voiceChat: Boolean(cfg.features.voiceChat),
      webSearch: Boolean(cfg.features.webSearch),
      gamesHub: Boolean(cfg.features.gamesHub),
      fileUploads: Boolean(cfg.features.fileUploads),
      codingStudio: Boolean(cfg.features.codingStudio),
      persistentMemory: Boolean(cfg.features.persistentMemory),
      guestMode: Boolean(cfg.features.guestMode),
    },
    updatedBy: clip(actorEmail || ADMIN_EMAIL, 254),
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(db, 'appConfig', 'public'), payload);
  await appendAuditLog(actorEmail, 'UPDATE_PUBLIC_CONFIG', 'appConfig/public', auditDetails);

  return {
    ...payload,
    updatedAtMs: Date.now(),
  };
}

export async function loadPrivateConfig(): Promise<AdminPrivateConfig> {
  try {
    const snap = await getDoc(doc(db, 'adminConfig', 'private'));
    if (!snap.exists()) {
      return {
        ...DEFAULT_PRIVATE_CONFIG,
        defaultTokenLimits: { ...DEFAULT_PRIVATE_CONFIG.defaultTokenLimits },
        blockedEmails: [],
      };
    }
    const d = snap.data() as Record<string, unknown>;
    const limits = (d.defaultTokenLimits as Record<string, unknown>) || {};
    return {
      defaultTokenLimits: {
        free: typeof limits.free === 'number' ? limits.free : DEFAULT_PRIVATE_CONFIG.defaultTokenLimits.free,
        plus: typeof limits.plus === 'number' ? limits.plus : DEFAULT_PRIVATE_CONFIG.defaultTokenLimits.plus,
        pro: typeof limits.pro === 'number' ? limits.pro : DEFAULT_PRIVATE_CONFIG.defaultTokenLimits.pro,
        business: typeof limits.business === 'number' ? limits.business : DEFAULT_PRIVATE_CONFIG.defaultTokenLimits.business,
      },
      maxUploadMb: typeof d.maxUploadMb === 'number' ? Math.max(1, Math.min(100, d.maxUploadMb)) : 10,
      blockedEmails: Array.isArray(d.blockedEmails)
        ? d.blockedEmails.filter((e): e is string => typeof e === 'string').slice(0, 500)
        : [],
      updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : 'system',
      updatedAtMs: toMs(d.updatedAt),
    };
  } catch {
    return {
      ...DEFAULT_PRIVATE_CONFIG,
      defaultTokenLimits: { ...DEFAULT_PRIVATE_CONFIG.defaultTokenLimits },
      blockedEmails: [],
    };
  }
}

export async function savePrivateConfig(
  cfg: Omit<AdminPrivateConfig, 'updatedBy' | 'updatedAtMs'>,
  actorEmail: string,
  auditDetails = 'Updated default token quotas, upload limit, or blocklist.'
): Promise<AdminPrivateConfig> {
  const cleanBlocked = Array.from(
    new Set(
      cfg.blockedEmails
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.length > 0 && !isAdminEmail(e))
    )
  ).slice(0, 500);

  const clampQuota = (n: number) => Math.max(0, Math.min(50000000, Math.round(Number(n) || 0)));

  const payload = {
    defaultTokenLimits: {
      free: clampQuota(cfg.defaultTokenLimits.free),
      plus: clampQuota(cfg.defaultTokenLimits.plus),
      pro: clampQuota(cfg.defaultTokenLimits.pro),
      business: clampQuota(cfg.defaultTokenLimits.business),
    },
    maxUploadMb: Math.max(1, Math.min(100, Math.round(Number(cfg.maxUploadMb) || 10))),
    blockedEmails: cleanBlocked,
    updatedBy: clip(actorEmail || ADMIN_EMAIL, 254),
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(db, 'adminConfig', 'private'), payload);
  await appendAuditLog(actorEmail, 'UPDATE_PRIVATE_CONFIG', 'adminConfig/private', auditDetails);

  return {
    ...payload,
    updatedAtMs: Date.now(),
  };
}

export async function listAnnouncements(): Promise<AdminAnnouncement[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'adminAnnouncements'), orderBy('updatedAt', 'desc'), limit(50))
    );
    const items: AdminAnnouncement[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      items.push({
        id: docSnap.id,
        title: typeof d.title === 'string' ? d.title : '',
        message: typeof d.message === 'string' ? d.message : '',
        tone: (['info', 'warning', 'maintenance'].includes(String(d.tone)) ? d.tone : 'info') as AnnouncementTone,
        active: Boolean(d.active),
        createdBy: typeof d.createdBy === 'string' ? d.createdBy : ADMIN_EMAIL,
        createdAtMs: toMs(d.createdAt),
        updatedAtMs: toMs(d.updatedAt),
      });
    });
    return items;
  } catch {
    return [];
  }
}

export async function createAnnouncement(
  input: { title: string; message: string; tone: AnnouncementTone; active: boolean },
  actorEmail: string
): Promise<AdminAnnouncement> {
  const id = makeSafeId('ann');
  const title = clip(input.title.trim(), 140);
  const message = clip(input.message.trim(), 600);
  const createdBy = clip(actorEmail || ADMIN_EMAIL, 254);

  await setDoc(doc(db, 'adminAnnouncements', id), {
    title,
    message,
    tone: input.tone,
    active: input.active,
    createdBy,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await appendAuditLog(actorEmail, 'CREATE_ANNOUNCEMENT', title, `Created ${input.tone} announcement (${input.active ? 'active' : 'draft'}).`);

  const now = Date.now();
  return {
    id,
    title,
    message,
    tone: input.tone,
    active: input.active,
    createdBy,
    createdAtMs: now,
    updatedAtMs: now,
  };
}

export async function updateAnnouncement(
  existing: AdminAnnouncement,
  patch: { title?: string; message?: string; tone?: AnnouncementTone; active?: boolean },
  actorEmail: string
): Promise<AdminAnnouncement> {
  const title = clip((patch.title ?? existing.title).trim(), 140);
  const message = clip((patch.message ?? existing.message).trim(), 600);
  const tone = patch.tone ?? existing.tone;
  const active = patch.active ?? existing.active;

  await updateDoc(doc(db, 'adminAnnouncements', existing.id), {
    title,
    message,
    tone,
    active,
    updatedAt: serverTimestamp(),
  });
  await appendAuditLog(
    actorEmail,
    'UPDATE_ANNOUNCEMENT',
    title,
    `Updated announcement (${active ? 'active' : 'inactive'}, tone: ${tone}).`
  );

  return {
    ...existing,
    title,
    message,
    tone,
    active,
    updatedAtMs: Date.now(),
  };
}

export async function deleteAnnouncement(id: string, title: string, actorEmail: string): Promise<void> {
  await deleteDoc(doc(db, 'adminAnnouncements', id));
  await appendAuditLog(actorEmail, 'DELETE_ANNOUNCEMENT', title || id, 'Deleted broadcast announcement.');
}

export async function listAuditLogs(maxCount = 200): Promise<AdminAuditLog[]> {
  const snap = await getDocs(
    query(collection(db, 'adminAuditLogs'), orderBy('createdAt', 'desc'), limit(maxCount))
  );
  const items: AdminAuditLog[] = [];
  snap.forEach((docSnap) => {
    const d = docSnap.data() as Record<string, unknown>;
    items.push({
      id: docSnap.id,
      actorEmail: typeof d.actorEmail === 'string' ? d.actorEmail : ADMIN_EMAIL,
      action: typeof d.action === 'string' ? d.action : 'UNKNOWN',
      target: typeof d.target === 'string' ? d.target : '',
      details: typeof d.details === 'string' ? d.details : '',
      createdAtMs: toMs(d.createdAt),
    });
  });
  return items;
}

function downloadBlob(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportAuditLogsJson(logs: AdminAuditLog[]): void {
  const data = logs.map((l) => ({
    id: l.id,
    timestamp: new Date(l.createdAtMs).toISOString(),
    actorEmail: l.actorEmail,
    action: l.action,
    target: l.target,
    details: l.details,
  }));
  downloadBlob(
    JSON.stringify(data, null, 2),
    `fun-ai-audit-logs-${new Date().toISOString().slice(0, 10)}.json`,
    'application/json'
  );
}

export function exportAuditLogsCsv(logs: AdminAuditLog[]): void {
  const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const rows = [
    ['ID', 'Timestamp', 'Actor', 'Action', 'Target', 'Details'].join(','),
    ...logs.map((l) =>
      [
        escapeCsv(l.id),
        escapeCsv(new Date(l.createdAtMs).toISOString()),
        escapeCsv(l.actorEmail),
        escapeCsv(l.action),
        escapeCsv(l.target),
        escapeCsv(l.details),
      ].join(',')
    ),
  ];
  downloadBlob(
    rows.join('\n'),
    `fun-ai-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`,
    'text/csv;charset=utf-8'
  );
}

export interface EnforcementSyncPayload {
  bannedUserIds: string[];
  bannedEmails: string[];
  blockedEmails: string[];
  userControls: Array<{
    uid: string;
    email: string;
    status: UserAccountStatus;
    banReason: string;
    restrictions: UserRestriction[];
    tokenLimit: number;
    unlimitedTokens: boolean;
  }>;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  features: AppPublicConfig['features'];
  defaultTokenLimits: AdminPrivateConfig['defaultTokenLimits'];
  maxUploadMb: number;
}

export function buildEnforcementPayload(
  users: AdminUserRecord[],
  publicConfig: AppPublicConfig,
  privateConfig: AdminPrivateConfig
): EnforcementSyncPayload {
  const bannedUserIds: string[] = [];
  const bannedEmails: string[] = [];
  const userControls: EnforcementSyncPayload['userControls'] = [];

  for (const u of users) {
    const c = u.control;
    if (!c) continue;
    if (c.status === 'banned' && !isAdminEmail(u.email)) {
      bannedUserIds.push(u.uid);
      if (u.email) bannedEmails.push(u.email.toLowerCase());
    }
    userControls.push({
      uid: u.uid,
      email: (c.email || u.email || '').toLowerCase(),
      status: isAdminEmail(u.email) ? 'active' : c.status,
      banReason: isAdminEmail(u.email) ? '' : c.banReason,
      restrictions: isAdminEmail(u.email) ? [] : c.restrictions,
      tokenLimit: c.tokenLimit,
      unlimitedTokens: isAdminEmail(u.email) ? true : c.unlimitedTokens,
    });
  }

  return {
    bannedUserIds,
    bannedEmails,
    blockedEmails: privateConfig.blockedEmails.filter((e) => !isAdminEmail(e)),
    userControls,
    maintenanceMode: publicConfig.maintenanceMode,
    maintenanceMessage: publicConfig.maintenanceMessage,
    features: publicConfig.features,
    defaultTokenLimits: privateConfig.defaultTokenLimits,
    maxUploadMb: privateConfig.maxUploadMb,
  };
}

export async function syncEnforcementToServer(
  idToken: string,
  payload: EnforcementSyncPayload
): Promise<{ ok: boolean; syncedAt?: string; error?: string }> {
  try {
    const resp = await fetch(resolveApiUrl('/api/admin/sync-enforcement'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      const parsedErr = await parseApiError(resp);
      return { ok: false, error: parsedErr.message };
    }
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      syncedAt?: string;
    };
    return { ok: true, syncedAt: data.syncedAt };
  } catch {
    return { ok: false, error: 'Network error while syncing enforcement rules.' };
  }
}
