import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  Download,
  FileJson,
  Infinity as InfinityIcon,
  Lock,
  Megaphone,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Shield,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { resolveApiUrl } from '../lib/apiClient';
import { ADMIN_EMAIL, isAdminEmail } from '../shared/config';
import {
  DEFAULT_PRIVATE_CONFIG,
  DEFAULT_PUBLIC_CONFIG,
  type AdminAnnouncement,
  type AdminAuditLog,
  type AdminPrivateConfig,
  type AdminUserControl,
  type AdminUserRecord,
  type AnnouncementTone,
  type AppFeatureFlags,
  type AppPublicConfig,
  type PlanOverride,
  type UserAccountStatus,
  type UserRestriction,
  type UserRole,
} from '../shared/types';
import {
  batchUpdateUserControls,
  buildEnforcementPayload,
  createAnnouncement,
  createDefaultUserControl,
  deleteAnnouncement,
  exportAuditLogsCsv,
  exportAuditLogsJson,
  listAllUsersWithControls,
  listAnnouncements,
  listAuditLogs,
  loadPrivateConfig,
  loadPublicConfig,
  savePrivateConfig,
  savePublicConfig,
  saveUserControl,
  syncEnforcementToServer,
  updateAnnouncement,
} from '../lib/adminService';

interface AdminPageProps {
  user: User | null;
  isAdmin: boolean;
  onBackToChat: () => void;
  onPublicConfigChanged?: (cfg: AppPublicConfig) => void;
  onAnnouncementsChanged?: (items: AdminAnnouncement[]) => void;
}

type AdminTab = 'overview' | 'users' | 'system' | 'announcements' | 'audit';

interface ServerHealthInfo {
  ok: boolean;
  geminiConfigured?: boolean;
  authVerificationEnabled?: boolean;
  fastModel?: string;
  complexModel?: string;
  voiceModel?: string;
  maintenanceMode?: boolean;
  enforcementSyncedAt?: string | null;
}

const RESTRICTION_META: ReadonlyArray<{ id: UserRestriction; label: string; desc: string }> = [
  { id: 'mute_chat', label: 'Mute Chat', desc: 'Blocks sending new AI messages' },
  { id: 'disable_voice', label: 'Disable Voice', desc: 'Blocks Gemini Live voice sessions' },
  { id: 'disable_search', label: 'Disable Search', desc: 'Disables Google Search grounding' },
  { id: 'disable_games', label: 'Disable Games', desc: 'Locks Games Hub & in-chat games' },
  { id: 'disable_uploads', label: 'Disable Uploads', desc: 'Blocks file and image attachments' },
];

const FEATURE_FLAG_META: ReadonlyArray<{ key: keyof AppFeatureFlags; label: string; desc: string }> = [
  { key: 'voiceChat', label: 'Voice Chat', desc: 'Allow real-time voice conversations' },
  { key: 'webSearch', label: 'Web Search Grounding', desc: 'Allow live Google Search answers' },
  { key: 'gamesHub', label: 'Games Hub', desc: 'Allow access to all 6 playable games' },
  { key: 'fileUploads', label: 'File Uploads', desc: 'Allow images, PDFs, and code files' },
  { key: 'codingStudio', label: 'Coding Assistant', desc: 'Allow code review/debug actions' },
  { key: 'persistentMemory', label: 'Persistent Memory', desc: 'Allow long-term user memories' },
  { key: 'guestMode', label: 'Guest Mode', desc: 'Allow unauthenticated local chats' },
];

function formatDateTime(ms: number): string {
  try {
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const AdminPage: React.FC<AdminPageProps> = ({
  user,
  isAdmin,
  onBackToChat,
  onPublicConfigChanged,
  onAnnouncementsChanged,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [publicConfig, setPublicConfig] = useState<AppPublicConfig>(DEFAULT_PUBLIC_CONFIG);
  const [privateConfig, setPrivateConfig] = useState<AdminPrivateConfig>(DEFAULT_PRIVATE_CONFIG);
  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [health, setHealth] = useState<ServerHealthInfo | null>(null);

  // User Directory Filters & Selection
  const [userSearch, setUserSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | UserAccountStatus>('all');
  const [planFilter, setPlanFilter] = useState<'all' | PlanOverride>('all');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [inspectingUid, setInspectingUid] = useState<string | null>(null);
  const [draftControl, setDraftControl] = useState<AdminUserControl | null>(null);
  const [savingUser, setSavingUser] = useState(false);

  // System Config drafts
  const [newBlockedEmail, setNewBlockedEmail] = useState('');
  const [savingSystem, setSavingSystem] = useState(false);

  // Announcements form
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annTone, setAnnTone] = useState<AnnouncementTone>('info');
  const [annActive, setAnnActive] = useState(true);
  const [savingAnn, setSavingAnn] = useState(false);

  // Audit filter
  const [auditSearch, setAuditSearch] = useState('');

  const actorEmail = user?.email || ADMIN_EMAIL;

  const notify = useCallback((kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  const pushEnforcement = useCallback(
    async (
      nextUsers: AdminUserRecord[],
      nextPublic: AppPublicConfig,
      nextPrivate: AdminPrivateConfig,
      silent = false
    ) => {
      if (!user) return;
      setSyncing(true);
      try {
        const token = await user.getIdToken();
        const payload = buildEnforcementPayload(nextUsers, nextPublic, nextPrivate);
        const res = await syncEnforcementToServer(token, payload);
        if (res.ok) {
          setHealth((prev) => (prev ? { ...prev, enforcementSyncedAt: res.syncedAt ?? null } : prev));
          if (!silent) notify('ok', 'Server enforcement synchronized.');
        } else if (!silent) {
          notify('err', res.error || 'Failed to sync enforcement to server.');
        }
      } finally {
        setSyncing(false);
      }
    },
    [user, notify]
  );

  const loadAll = useCallback(async () => {
    if (!isAdmin || !user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [userRows, pubCfg, privCfg, anns, logs, healthResp] = await Promise.all([
        listAllUsersWithControls(),
        loadPublicConfig(),
        loadPrivateConfig(),
        listAnnouncements(),
        listAuditLogs(200),
        fetch(resolveApiUrl('/api/health'))
          .then((r) => (r.ok ? r.json() : { ok: false }))
          .catch(() => ({ ok: false })),
      ]);
      setUsers(userRows);
      setPublicConfig(pubCfg);
      setPrivateConfig(privCfg);
      setAnnouncements(anns);
      setAuditLogs(logs);
      setHealth(healthResp as ServerHealthInfo);
      await pushEnforcement(userRows, pubCfg, privCfg, true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load admin records.';
      notify('err', msg.includes('permission') ? 'Admin permissions rejected by Firestore rules.' : msg);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, user, notify, pushEnforcement]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const refreshAudit = useCallback(async () => {
    try {
      const logs = await listAuditLogs(200);
      setAuditLogs(logs);
    } catch {
      // ignore
    }
  }, []);

  // Computed metrics
  const metrics = useMemo(() => {
    let active = 0;
    let restricted = 0;
    let banned = 0;
    let overrides = 0;
    for (const u of users) {
      const c = u.control;
      const st = isAdminEmail(u.email) ? 'active' : c?.status || 'active';
      if (st === 'banned') banned++;
      else if (st === 'restricted') restricted++;
      else active++;
      if (c && (c.unlimitedTokens || c.planOverride !== 'free' || c.role !== 'user')) {
        overrides++;
      } else if (isAdminEmail(u.email)) {
        overrides++;
      }
    }
    return { total: users.length, active, restricted, banned, overrides, logs: auditLogs.length };
  }, [users, auditLogs]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      const effStatus: UserAccountStatus = isAdminEmail(u.email)
        ? 'active'
        : u.control?.status || 'active';
      const effPlan: PlanOverride = isAdminEmail(u.email)
        ? 'vip'
        : u.control?.planOverride || 'free';
      if (statusFilter !== 'all' && effStatus !== statusFilter) return false;
      if (planFilter !== 'all' && effPlan !== planFilter) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, statusFilter, planFilter]);

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.target.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q) ||
        l.actorEmail.toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  const inspectedUser = useMemo(
    () => users.find((u) => u.uid === inspectingUid) ?? null,
    [users, inspectingUid]
  );

  const openInspector = (rec: AdminUserRecord) => {
    setInspectingUid(rec.uid);
    const base = rec.control ?? createDefaultUserControl(rec.uid, rec.email);
    setDraftControl({ ...base, restrictions: [...base.restrictions] });
  };

  const handleSaveInspectedUser = async () => {
    if (!inspectedUser || !draftControl) return;
    setSavingUser(true);
    try {
      const saved = await saveUserControl(
        inspectedUser.uid,
        {
          email: inspectedUser.email,
          status: draftControl.status,
          banReason: draftControl.banReason,
          restrictions: draftControl.restrictions,
          role: draftControl.role,
          planOverride: draftControl.planOverride,
          tokenLimit: draftControl.tokenLimit,
          unlimitedTokens: draftControl.unlimitedTokens,
          adminNote: draftControl.adminNote,
        },
        actorEmail,
        draftControl.status === 'banned'
          ? 'BAN_OR_UPDATE_USER'
          : draftControl.status === 'restricted'
            ? 'RESTRICT_USER'
            : 'UPDATE_USER_CONTROL',
        `Status: ${draftControl.status}, Role: ${draftControl.role}, Plan: ${draftControl.planOverride}, Unlimited: ${draftControl.unlimitedTokens}, Restrictions: ${draftControl.restrictions.join(', ') || 'none'}`
      );
      const nextUsers = users.map((u) => (u.uid === inspectedUser.uid ? { ...u, control: saved } : u));
      setUsers(nextUsers);
      setDraftControl(saved);
      await Promise.all([
        pushEnforcement(nextUsers, publicConfig, privateConfig, true),
        refreshAudit(),
      ]);
      notify('ok', `Saved governance controls for ${inspectedUser.email || inspectedUser.uid}.`);
    } catch {
      notify('err', 'Could not save user controls. Check Firestore permissions.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleQuickBanToggle = async (rec: AdminUserRecord) => {
    if (isAdminEmail(rec.email)) return;
    const current = rec.control ?? createDefaultUserControl(rec.uid, rec.email);
    const willBan = current.status !== 'banned';
    setSavingUser(true);
    try {
      const saved = await saveUserControl(
        rec.uid,
        {
          ...current,
          status: willBan ? 'banned' : 'active',
          banReason: willBan ? current.banReason || 'Suspended by administrator.' : '',
        },
        actorEmail,
        willBan ? 'BAN_USER' : 'UNBAN_USER',
        willBan ? 'Quick ban from directory.' : 'Account restored to active.'
      );
      const nextUsers = users.map((u) => (u.uid === rec.uid ? { ...u, control: saved } : u));
      setUsers(nextUsers);
      if (inspectingUid === rec.uid) setDraftControl(saved);
      await Promise.all([
        pushEnforcement(nextUsers, publicConfig, privateConfig, true),
        refreshAudit(),
      ]);
      notify('ok', willBan ? `Banned ${rec.email}.` : `Unbanned ${rec.email}.`);
    } catch {
      notify('err', 'Failed to update account status.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleBulkAction = async (kind: 'ban' | 'unban' | 'clear_restrictions' | 'reset_quota') => {
    const targets = users.filter((u) => selectedUids.includes(u.uid) && !isAdminEmail(u.email));
    if (targets.length === 0) {
      notify('err', 'Select at least one non-admin account.');
      return;
    }
    setSavingUser(true);
    try {
      const actionMap = {
        ban: 'BULK_BAN',
        unban: 'BULK_UNBAN',
        clear_restrictions: 'BULK_CLEAR_RESTRICTIONS',
        reset_quota: 'BULK_RESET_QUOTA',
      } as const;
      const updated = await batchUpdateUserControls(
        targets,
        (base) => {
          if (kind === 'ban') {
            return { ...base, status: 'banned', banReason: base.banReason || 'Bulk suspended by admin.' };
          }
          if (kind === 'unban') {
            return { ...base, status: 'active', banReason: '' };
          }
          if (kind === 'clear_restrictions') {
            return {
              ...base,
              restrictions: [],
              status: base.status === 'restricted' ? 'active' : base.status,
            };
          }
          return {
            ...base,
            unlimitedTokens: false,
            tokenLimit: privateConfig.defaultTokenLimits.free,
          };
        },
        actorEmail,
        actionMap[kind],
        `Applied ${kind} to ${targets.length} account(s).`
      );
      const updatedMap = new Map(updated.map((r) => [r.uid, r]));
      const nextUsers = users.map((u) => updatedMap.get(u.uid) ?? u);
      setUsers(nextUsers);
      setSelectedUids([]);
      await Promise.all([
        pushEnforcement(nextUsers, publicConfig, privateConfig, true),
        refreshAudit(),
      ]);
      notify('ok', `Updated ${targets.length} account(s).`);
    } catch {
      notify('err', 'Bulk update failed.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleSavePublicConfig = async (next: AppPublicConfig, detail?: string) => {
    setSavingSystem(true);
    try {
      const saved = await savePublicConfig(
        {
          maintenanceMode: next.maintenanceMode,
          maintenanceMessage: next.maintenanceMessage,
          features: next.features,
        },
        actorEmail,
        detail
      );
      setPublicConfig(saved);
      onPublicConfigChanged?.(saved);
      await Promise.all([
        pushEnforcement(users, saved, privateConfig, true),
        refreshAudit(),
      ]);
      notify('ok', 'Platform settings saved and synced.');
    } catch {
      notify('err', 'Failed to save platform settings.');
    } finally {
      setSavingSystem(false);
    }
  };

  const handleSavePrivateConfig = async (next: AdminPrivateConfig, detail?: string) => {
    setSavingSystem(true);
    try {
      const saved = await savePrivateConfig(
        {
          defaultTokenLimits: next.defaultTokenLimits,
          maxUploadMb: next.maxUploadMb,
          blockedEmails: next.blockedEmails,
        },
        actorEmail,
        detail
      );
      setPrivateConfig(saved);
      await Promise.all([
        pushEnforcement(users, publicConfig, saved, true),
        refreshAudit(),
      ]);
      notify('ok', 'Quota & blocklist configuration saved.');
    } catch {
      notify('err', 'Failed to save quota or blocklist settings.');
    } finally {
      setSavingSystem(false);
    }
  };

  const handleAddBlockedEmail = async () => {
    const clean = newBlockedEmail.trim().toLowerCase();
    if (!clean) return;
    if (isAdminEmail(clean)) {
      notify('err', 'The root admin account cannot be blocked.');
      return;
    }
    if (privateConfig.blockedEmails.includes(clean)) {
      setNewBlockedEmail('');
      return;
    }
    const next = { ...privateConfig, blockedEmails: [...privateConfig.blockedEmails, clean] };
    setNewBlockedEmail('');
    await handleSavePrivateConfig(next, `Blocked ${clean}`);
  };

  const handleRemoveBlockedEmail = async (entry: string) => {
    const next = {
      ...privateConfig,
      blockedEmails: privateConfig.blockedEmails.filter((e) => e !== entry),
    };
    await handleSavePrivateConfig(next, `Unblocked ${entry}`);
  };

  const handleSubmitAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annMessage.trim()) return;
    setSavingAnn(true);
    try {
      let nextList: AdminAnnouncement[];
      if (editingAnnId) {
        const existing = announcements.find((a) => a.id === editingAnnId);
        if (!existing) return;
        const saved = await updateAnnouncement(
          existing,
          { title: annTitle, message: annMessage, tone: annTone, active: annActive },
          actorEmail
        );
        nextList = announcements.map((a) => (a.id === saved.id ? saved : a));
        notify('ok', 'Announcement updated.');
      } else {
        const created = await createAnnouncement(
          { title: annTitle, message: annMessage, tone: annTone, active: annActive },
          actorEmail
        );
        nextList = [created, ...announcements];
        notify('ok', 'Broadcast announcement published.');
      }
      setAnnouncements(nextList);
      onAnnouncementsChanged?.(nextList);
      setEditingAnnId(null);
      setAnnTitle('');
      setAnnMessage('');
      setAnnTone('info');
      setAnnActive(true);
      await refreshAudit();
    } catch {
      notify('err', 'Could not save announcement.');
    } finally {
      setSavingAnn(false);
    }
  };

  const handleToggleAnnouncement = async (ann: AdminAnnouncement) => {
    try {
      const saved = await updateAnnouncement(ann, { active: !ann.active }, actorEmail);
      const next = announcements.map((a) => (a.id === saved.id ? saved : a));
      setAnnouncements(next);
      onAnnouncementsChanged?.(next);
      await refreshAudit();
    } catch {
      notify('err', 'Could not toggle announcement.');
    }
  };

  const handleDeleteAnnouncement = async (ann: AdminAnnouncement) => {
    try {
      await deleteAnnouncement(ann.id, ann.title, actorEmail);
      const next = announcements.filter((a) => a.id !== ann.id);
      setAnnouncements(next);
      onAnnouncementsChanged?.(next);
      await refreshAudit();
      notify('ok', 'Announcement deleted.');
    } catch {
      notify('err', 'Could not delete announcement.');
    }
  };

  // Hard client-side access restriction (in addition to Firestore rules & server verification)
  if (!isAdmin) {
    return (
      <div className="flex flex-1 items-center justify-center bg-[#FFFFFF] p-6 text-[#000000]">
        <div className="max-w-md rounded-xl border border-[#E5E5E5] bg-[#FFFFFF] p-8 text-center">
          <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-[#E5E5E5] bg-[#FAFAFA]">
            <Lock className="h-5 w-5 text-[#000000]" />
          </div>
          <h1 className="text-lg font-semibold tracking-tight">Administrator Access Required</h1>
          <p className="mt-2 text-xs leading-relaxed text-[#525252]">
            The FUN AI Admin Control Center is strictly restricted to the verified owner account.
          </p>
          <button
            type="button"
            onClick={onBackToChat}
            className="mt-5 inline-flex items-center gap-2 rounded-md bg-[#000000] px-4 py-2 text-xs font-medium text-[#FFFFFF] hover:bg-[#262626]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to Chat
          </button>
        </div>
      </div>
    );
  }

  const tabs: ReadonlyArray<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: Activity },
    { id: 'users', label: 'Users & Access', icon: Users },
    { id: 'system', label: 'System & Features', icon: Settings2 },
    { id: 'announcements', label: 'Announcements', icon: Megaphone },
    { id: 'audit', label: 'Audit & Logs', icon: ShieldAlert },
  ];

  const allFilteredSelected =
    filteredUsers.filter((u) => !isAdminEmail(u.email)).length > 0 &&
    filteredUsers
      .filter((u) => !isAdminEmail(u.email))
      .every((u) => selectedUids.includes(u.uid));

  return (
    <div className="flex-1 overflow-y-auto bg-[#FFFFFF] text-[#000000]">
      <div className="mx-auto max-w-6xl px-5 py-6 sm:px-8 sm:py-8">
        {/* Header */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToChat}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#000000] hover:bg-[#F5F5F5] whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Chat
            </button>
            <div>
              <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight sm:text-xl">
                <Shield className="h-5 w-5" />
                Admin Control Center
              </h1>
              <p className="text-[11px] text-[#525252]">
                Verified Root: <span className="font-medium text-[#000000]">{actorEmail}</span> · Unlimited Tokens Active
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => pushEnforcement(users, publicConfig, privateConfig, false)}
              disabled={syncing || loading}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#000000] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#000000] hover:bg-[#F5F5F5] disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              Sync Enforcement
            </button>
            <button
              type="button"
              onClick={loadAll}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#000000] px-3 py-1.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#262626] disabled:opacity-50 whitespace-nowrap"
            >
              Refresh Data
            </button>
          </div>
        </div>

        {/* Toast / Notice */}
        {notice && (
          <div
            className={`mb-5 flex items-center justify-between rounded-md border px-4 py-2.5 text-xs font-medium ${
              notice.kind === 'ok'
                ? 'border-[#000000] bg-[#FAFAFA] text-[#000000]'
                : 'border-red-300 bg-red-50 text-red-800'
            }`}
          >
            <span className="flex items-center gap-2">
              {notice.kind === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              {notice.text}
            </span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Tab Nav */}
        <div className="mb-6 flex flex-wrap gap-1 border-b border-[#E5E5E5]">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#000000] text-[#000000]'
                    : 'border-transparent text-[#525252] hover:text-[#000000]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="py-16 text-center text-xs text-[#525252]">Loading admin records...</div>
        ) : (
          <>
            {/* ==================== TAB 1: OVERVIEW ==================== */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                {/* 6 KPI Cards */}
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
                  {[
                    { label: 'Total Accounts', value: metrics.total, sub: 'Registered Google profiles' },
                    { label: 'Active Users', value: metrics.active, sub: 'Full permitted access' },
                    { label: 'Restricted Users', value: metrics.restricted, sub: 'Partial feature locks' },
                    { label: 'Banned Accounts', value: metrics.banned, sub: 'Blocked from platform' },
                    { label: 'VIP / Overrides', value: metrics.overrides, sub: 'Custom role, plan, or ∞ quota' },
                    { label: 'Audit Log Events', value: metrics.logs, sub: 'Immutable admin history' },
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="rounded-xl border border-[#E5E5E5] bg-[#FFFFFF] p-5"
                    >
                      <div className="text-[11px] font-medium tracking-wide text-[#525252] uppercase">
                        {kpi.label}
                      </div>
                      <div className="mt-1.5 font-display text-3xl font-semibold tabular-nums text-[#000000]">
                        {kpi.value}
                      </div>
                      <div className="mt-1 text-[11px] text-[#737373]">{kpi.sub}</div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  {/* System Health */}
                  <div className="rounded-xl border border-[#E5E5E5] p-5">
                    <div className="mb-4 flex items-center justify-between">
                      <h2 className="text-sm font-semibold">Platform Health & Runtime</h2>
                      <span className="text-[11px] font-medium text-[#525252]">
                        {health?.ok ? 'Operational' : 'Check status'}
                      </span>
                    </div>
                    <dl className="divide-y divide-[#E5E5E5] text-xs">
                      <div className="flex justify-between py-2.5">
                        <dt className="text-[#525252]">Gemini API Key</dt>
                        <dd className="font-semibold text-[#000000]">
                          {health?.geminiConfigured ? 'Configured' : 'Missing'}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <dt className="text-[#525252]">Server Auth Verification</dt>
                        <dd className="font-semibold text-[#000000]">
                          {health?.authVerificationEnabled ? 'Active' : 'Disabled'}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <dt className="text-[#525252]">Fast / Smart Models</dt>
                        <dd className="font-mono text-[11px] text-[#000000]">
                          {health?.fastModel || '—'} · {health?.complexModel || '—'}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <dt className="text-[#525252]">Live Voice Model</dt>
                        <dd className="font-mono text-[11px] text-[#000000]">
                          {health?.voiceModel || '—'}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <dt className="text-[#525252]">Enforcement Last Synced</dt>
                        <dd className="tabular-nums text-[#000000]">
                          {health?.enforcementSyncedAt
                            ? formatDateTime(new Date(health.enforcementSyncedAt).getTime())
                            : 'Not yet'}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Quick Maintenance & Controls */}
                  <div className="rounded-xl border border-[#E5E5E5] p-5">
                    <h2 className="mb-4 text-sm font-semibold">Quick Governance Controls</h2>
                    <div className="space-y-4">
                      <div className="flex items-center justify-between gap-4 rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] p-4">
                        <div>
                          <div className="text-xs font-semibold text-[#000000]">Maintenance Mode</div>
                          <div className="text-[11px] text-[#525252]">
                            Temporarily pause access for all non-admin accounts.
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={savingSystem}
                          onClick={() =>
                            handleSavePublicConfig(
                              { ...publicConfig, maintenanceMode: !publicConfig.maintenanceMode },
                              publicConfig.maintenanceMode
                                ? 'Disabled maintenance mode.'
                                : 'Enabled maintenance mode.'
                            )
                          }
                          className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                            publicConfig.maintenanceMode
                              ? 'bg-[#000000] text-[#FFFFFF]'
                              : 'border border-[#000000] bg-[#FFFFFF] text-[#000000] hover:bg-[#E5E5E5]'
                          }`}
                        >
                          {publicConfig.maintenanceMode ? 'ON — Turn Off' : 'OFF — Turn On'}
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="rounded-lg border border-[#E5E5E5] p-3">
                          <div className="text-[11px] text-[#525252]">Blocked Entries</div>
                          <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
                            {privateConfig.blockedEmails.length}
                          </div>
                        </div>
                        <div className="rounded-lg border border-[#E5E5E5] p-3">
                          <div className="text-[11px] text-[#525252]">Active Broadcasts</div>
                          <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
                            {announcements.filter((a) => a.active).length}
                          </div>
                        </div>
                      </div>

                      <div className="rounded-lg border border-[#000000] bg-[#000000] p-3.5 text-xs text-[#FFFFFF]">
                        <div className="flex items-center gap-2 font-semibold">
                          <InfinityIcon className="h-4 w-4" />
                          Root Account Safeguard Active
                        </div>
                        <p className="mt-1 text-[11px] text-[#D4D4D4]">
                          {ADMIN_EMAIL} is locked with unlimited tokens and protected from bans or demotion at both API and database levels.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Recent Audit Activity */}
                <div className="rounded-xl border border-[#E5E5E5] p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-semibold">Recent Administrative Activity</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('audit')}
                      className="text-xs font-medium text-[#525252] underline hover:text-[#000000]"
                    >
                      View all logs
                    </button>
                  </div>
                  {auditLogs.length === 0 ? (
                    <p className="py-4 text-xs text-[#737373]">No administrative actions recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-[#E5E5E5]">
                      {auditLogs.slice(0, 6).map((log) => (
                        <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                          <div>
                            <span className="font-mono font-semibold text-[#000000]">{log.action}</span>
                            <span className="mx-2 text-[#A3A3A3]">→</span>
                            <span className="font-medium text-[#262626]">{log.target}</span>
                            <div className="text-[11px] text-[#525252]">{log.details}</div>
                          </div>
                          <div className="text-[11px] tabular-nums text-[#737373]">
                            {formatDateTime(log.createdAtMs)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ==================== TAB 2: USERS & ACCESS ==================== */}
            {activeTab === 'users' && (
              <div className="space-y-4">
                {/* Search & Filters */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative min-w-[220px] flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search by name, email, or UID..."
                      className="w-full rounded-md border border-[#E5E5E5] bg-[#FFFFFF] py-2 pr-3 pl-9 text-xs text-[#000000] focus:border-[#000000] focus:outline-none"
                    />
                  </div>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as 'all' | UserAccountStatus)}
                    className="rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-2 text-xs text-[#000000] focus:border-[#000000] focus:outline-none"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="restricted">Restricted</option>
                    <option value="banned">Banned</option>
                  </select>
                  <select
                    value={planFilter}
                    onChange={(e) => setPlanFilter(e.target.value as 'all' | PlanOverride)}
                    className="rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-2 text-xs text-[#000000] focus:border-[#000000] focus:outline-none"
                  >
                    <option value="all">All Plans</option>
                    <option value="free">Free</option>
                    <option value="plus">Plus (₹399)</option>
                    <option value="pro">Pro (₹699)</option>
                    <option value="business">Business (₹1,099)</option>
                    <option value="vip">VIP</option>
                  </select>
                </div>

                {/* Bulk Actions Bar */}
                {selectedUids.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#000000] bg-[#FAFAFA] px-4 py-2.5 text-xs">
                    <span className="font-semibold tabular-nums">
                      {selectedUids.length} account(s) selected
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={savingUser}
                        onClick={() => handleBulkAction('ban')}
                        className="rounded-md bg-[#000000] px-2.5 py-1 text-[11px] font-medium text-[#FFFFFF] hover:bg-[#262626]"
                      >
                        Batch Ban
                      </button>
                      <button
                        type="button"
                        disabled={savingUser}
                        onClick={() => handleBulkAction('unban')}
                        className="rounded-md border border-[#000000] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#000000] hover:bg-[#E5E5E5]"
                      >
                        Batch Unban
                      </button>
                      <button
                        type="button"
                        disabled={savingUser}
                        onClick={() => handleBulkAction('clear_restrictions')}
                        className="rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#000000] hover:bg-[#E5E5E5]"
                      >
                        Clear Restrictions
                      </button>
                      <button
                        type="button"
                        disabled={savingUser}
                        onClick={() => handleBulkAction('reset_quota')}
                        className="rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#000000] hover:bg-[#E5E5E5]"
                      >
                        Reset Quota
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedUids([])}
                        className="px-2 py-1 text-[11px] text-[#525252] underline"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                )}

                {/* User Directory Table */}
                <div className="overflow-x-auto rounded-xl border border-[#E5E5E5]">
                  <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E5E5] bg-[#FAFAFA] text-[#000000]">
                        <th className="w-10 px-3 py-3">
                          <input
                            type="checkbox"
                            checked={allFilteredSelected}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedUids(
                                  filteredUsers
                                    .filter((u) => !isAdminEmail(u.email))
                                    .map((u) => u.uid)
                                );
                              } else {
                                setSelectedUids([]);
                              }
                            }}
                            aria-label="Select all users"
                          />
                        </th>
                        <th className="px-3 py-3 font-semibold">Account</th>
                        <th className="px-3 py-3 font-semibold">Status</th>
                        <th className="px-3 py-3 font-semibold">Role / Plan</th>
                        <th className="px-3 py-3 font-semibold">Daily Quota</th>
                        <th className="px-3 py-3 font-semibold">Restrictions</th>
                        <th className="px-3 py-3 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E5E5]">
                      {filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-10 text-center text-xs text-[#737373]">
                            No accounts match your filter.
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((rec) => {
                          const rootAdmin = isAdminEmail(rec.email);
                          const c = rec.control;
                          const status: UserAccountStatus = rootAdmin ? 'active' : c?.status || 'active';
                          const role: UserRole = rootAdmin ? 'admin' : c?.role || 'user';
                          const plan: PlanOverride = rootAdmin ? 'vip' : c?.planOverride || 'free';
                          const unlimited = rootAdmin || Boolean(c?.unlimitedTokens);
                          const quota = unlimited
                            ? '∞ Unlimited'
                            : (c?.tokenLimit ?? privateConfig.defaultTokenLimits.free).toLocaleString();
                          const restrictions = rootAdmin ? [] : c?.restrictions || [];

                          return (
                            <tr key={rec.uid} className="hover:bg-[#FAFAFA]">
                              <td className="px-3 py-3">
                                <input
                                  type="checkbox"
                                  disabled={rootAdmin}
                                  checked={selectedUids.includes(rec.uid)}
                                  onChange={(e) =>
                                    setSelectedUids((prev) =>
                                      e.target.checked
                                        ? [...prev, rec.uid]
                                        : prev.filter((id) => id !== rec.uid)
                                    )
                                  }
                                  aria-label={`Select ${rec.email}`}
                                />
                              </td>
                              <td className="px-3 py-3">
                                <div className="flex items-center gap-2.5">
                                  {rec.photoURL ? (
                                    <img
                                      src={rec.photoURL}
                                      alt={rec.displayName}
                                      referrerPolicy="no-referrer"
                                      className="h-7 w-7 rounded-full object-cover"
                                    />
                                  ) : (
                                    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#000000] text-[11px] font-semibold text-[#FFFFFF]">
                                      {(rec.displayName || rec.email || 'U')[0].toUpperCase()}
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <div className="truncate font-semibold text-[#000000]">
                                      {rec.displayName}
                                      {rootAdmin && (
                                        <span className="ml-1.5 rounded border border-[#000000] px-1.5 py-0.5 text-[9px] font-bold uppercase">
                                          Root
                                        </span>
                                      )}
                                    </div>
                                    <div className="truncate text-[11px] text-[#525252]">{rec.email}</div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-3 py-3">
                                <span
                                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                    status === 'banned'
                                      ? 'bg-[#000000] text-[#FFFFFF]'
                                      : status === 'restricted'
                                        ? 'border border-[#000000] bg-[#F5F5F5] text-[#000000]'
                                        : 'border border-[#E5E5E5] bg-[#FFFFFF] text-[#000000]'
                                  }`}
                                >
                                  {status}
                                </span>
                              </td>
                              <td className="px-3 py-3">
                                <div className="font-medium capitalize text-[#000000]">{role}</div>
                                <div className="text-[11px] uppercase text-[#525252]">{plan}</div>
                              </td>
                              <td className="px-3 py-3 font-mono tabular-nums text-[#000000]">
                                {quota}
                              </td>
                              <td className="px-3 py-3 text-[11px] text-[#525252]">
                                {restrictions.length === 0 ? 'None' : `${restrictions.length} active`}
                              </td>
                              <td className="px-3 py-3 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openInspector(rec)}
                                    className="rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#000000] hover:border-[#000000]"
                                  >
                                    Manage
                                  </button>
                                  {!rootAdmin && (
                                    <button
                                      type="button"
                                      disabled={savingUser}
                                      onClick={() => handleQuickBanToggle(rec)}
                                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                                        status === 'banned'
                                          ? 'border border-[#000000] bg-[#FFFFFF] text-[#000000] hover:bg-[#F5F5F5]'
                                          : 'bg-[#000000] text-[#FFFFFF] hover:bg-[#262626]'
                                      }`}
                                    >
                                      {status === 'banned' ? 'Unban' : 'Ban'}
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Inline / Modal Account Inspector */}
                {inspectedUser && draftControl && (
                  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
                    <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#000000] bg-[#FFFFFF] p-6 text-[#000000]">
                      <div className="mb-5 flex items-start justify-between gap-4 border-b border-[#E5E5E5] pb-4">
                        <div>
                          <h3 className="text-base font-semibold">{inspectedUser.displayName}</h3>
                          <p className="text-xs text-[#525252]">
                            {inspectedUser.email} · <span className="font-mono">{inspectedUser.uid}</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setInspectingUid(null)}
                          className="rounded-md p-1 text-[#525252] hover:bg-[#F5F5F5] hover:text-[#000000]"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      {isAdminEmail(inspectedUser.email) && (
                        <div className="mb-4 rounded-md border border-[#000000] bg-[#FAFAFA] px-3.5 py-2.5 text-xs">
                          Root administrator account is permanently protected from bans, restrictions, demotion, or token caps.
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold uppercase text-[#525252]">
                            Account Status
                          </label>
                          <select
                            disabled={isAdminEmail(inspectedUser.email)}
                            value={draftControl.status}
                            onChange={(e) =>
                              setDraftControl({
                                ...draftControl,
                                status: e.target.value as UserAccountStatus,
                              })
                            }
                            className="w-full rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-2.5 py-2 text-xs focus:border-[#000000] focus:outline-none disabled:bg-[#FAFAFA]"
                          >
                            <option value="active">Active</option>
                            <option value="restricted">Restricted</option>
                            <option value="banned">Banned</option>
                          </select>
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold uppercase text-[#525252]">
                            Role
                          </label>
                          <select
                            disabled={isAdminEmail(inspectedUser.email)}
                            value={draftControl.role}
                            onChange={(e) =>
                              setDraftControl({
                                ...draftControl,
                                role: e.target.value as UserRole,
                              })
                            }
                            className="w-full rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-2.5 py-2 text-xs focus:border-[#000000] focus:outline-none disabled:bg-[#FAFAFA]"
                          >
                            <option value="user">User</option>
                            <option value="vip">VIP</option>
                            <option value="moderator">Moderator</option>
                            <option value="admin">Admin</option>
                          </select>
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold uppercase text-[#525252]">
                            Plan Override
                          </label>
                          <select
                            disabled={isAdminEmail(inspectedUser.email)}
                            value={draftControl.planOverride}
                            onChange={(e) =>
                              setDraftControl({
                                ...draftControl,
                                planOverride: e.target.value as PlanOverride,
                              })
                            }
                            className="w-full rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-2.5 py-2 text-xs focus:border-[#000000] focus:outline-none disabled:bg-[#FAFAFA]"
                          >
                            <option value="free">Standard (Free)</option>
                            <option value="plus">Plus (₹399)</option>
                            <option value="pro">Pro (₹699)</option>
                            <option value="business">Business (₹1,099)</option>
                            <option value="vip">VIP Custom</option>
                          </select>
                        </div>
                      </div>

                      {draftControl.status === 'banned' && (
                        <div className="mt-4">
                          <label className="mb-1 block text-[11px] font-semibold uppercase text-[#525252]">
                            Ban Reason (shown to suspended user)
                          </label>
                          <input
                            type="text"
                            value={draftControl.banReason}
                            onChange={(e) =>
                              setDraftControl({ ...draftControl, banReason: e.target.value })
                            }
                            placeholder="e.g., Violation of fair usage guidelines."
                            className="w-full rounded-md border border-[#E5E5E5] px-3 py-2 text-xs focus:border-[#000000] focus:outline-none"
                          />
                        </div>
                      )}

                      {/* Daily Token Quota */}
                      <div className="mt-5 rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="text-xs font-semibold">Daily Token Quota</div>
                            <div className="text-[11px] text-[#525252]">
                              Set exact daily allowance or grant unlimited access.
                            </div>
                          </div>
                          <label className="inline-flex items-center gap-2 text-xs font-semibold">
                            <input
                              type="checkbox"
                              disabled={isAdminEmail(inspectedUser.email)}
                              checked={draftControl.unlimitedTokens || isAdminEmail(inspectedUser.email)}
                              onChange={(e) =>
                                setDraftControl({
                                  ...draftControl,
                                  unlimitedTokens: e.target.checked,
                                })
                              }
                            />
                            Unlimited Tokens (∞)
                          </label>
                        </div>
                        {!draftControl.unlimitedTokens && !isAdminEmail(inspectedUser.email) && (
                          <input
                            type="number"
                            min={0}
                            max={100000000}
                            step={5000}
                            value={draftControl.tokenLimit}
                            onChange={(e) =>
                              setDraftControl({
                                ...draftControl,
                                tokenLimit: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="mt-3 w-full rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-2 font-mono text-xs tabular-nums focus:border-[#000000] focus:outline-none"
                          />
                        )}
                      </div>

                      {/* Granular Restrictions */}
                      <div className="mt-5">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-[11px] font-semibold uppercase text-[#525252]">
                            Targeted Feature Restrictions
                          </span>
                          {!isAdminEmail(inspectedUser.email) && draftControl.restrictions.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setDraftControl({
                                  ...draftControl,
                                  restrictions: [],
                                  status: draftControl.status === 'restricted' ? 'active' : draftControl.status,
                                })
                              }
                              className="text-[11px] font-medium underline"
                            >
                              Lift All
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {RESTRICTION_META.map((item) => {
                            const checked = draftControl.restrictions.includes(item.id);
                            return (
                              <label
                                key={item.id}
                                className="flex cursor-pointer items-start gap-2.5 rounded-md border border-[#E5E5E5] p-2.5 hover:bg-[#FAFAFA]"
                              >
                                <input
                                  type="checkbox"
                                  disabled={isAdminEmail(inspectedUser.email)}
                                  checked={checked}
                                  onChange={(e) => {
                                    const next = e.target.checked
                                      ? [...draftControl.restrictions, item.id]
                                      : draftControl.restrictions.filter((r) => r !== item.id);
                                    const nextStatus =
                                      draftControl.status === 'banned'
                                        ? 'banned'
                                        : next.length > 0
                                          ? 'restricted'
                                          : 'active';
                                    setDraftControl({
                                      ...draftControl,
                                      restrictions: next,
                                      status: nextStatus,
                                    });
                                  }}
                                  className="mt-0.5"
                                />
                                <div>
                                  <div className="text-xs font-medium">{item.label}</div>
                                  <div className="text-[11px] text-[#525252]">{item.desc}</div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      {/* Private Admin Note */}
                      <div className="mt-5">
                        <label className="mb-1 block text-[11px] font-semibold uppercase text-[#525252]">
                          Private Admin Notes
                        </label>
                        <textarea
                          rows={3}
                          value={draftControl.adminNote}
                          onChange={(e) =>
                            setDraftControl({ ...draftControl, adminNote: e.target.value })
                          }
                          placeholder="Internal moderation notes..."
                          className="w-full rounded-md border border-[#E5E5E5] px-3 py-2 text-xs focus:border-[#000000] focus:outline-none"
                        />
                      </div>

                      <div className="mt-6 flex items-center justify-end gap-2 border-t border-[#E5E5E5] pt-4">
                        <button
                          type="button"
                          onClick={() => setInspectingUid(null)}
                          className="rounded-md border border-[#E5E5E5] px-4 py-2 text-xs font-medium hover:bg-[#F5F5F5]"
                        >
                          Close
                        </button>
                        <button
                          type="button"
                          disabled={savingUser}
                          onClick={handleSaveInspectedUser}
                          className="inline-flex items-center gap-1.5 rounded-md bg-[#000000] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#262626] disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" />
                          {savingUser ? 'Saving...' : 'Save Changes'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ==================== TAB 3: SYSTEM & FEATURES ==================== */}
            {activeTab === 'system' && (
              <div className="space-y-6">
                {/* Maintenance Mode */}
                <div className="rounded-xl border border-[#E5E5E5] p-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold">Global Maintenance Mode</h2>
                      <p className="text-xs text-[#525252]">
                        Pause chat, code, and voice requests for non-admin users while keeping admin access active.
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold">
                      <input
                        type="checkbox"
                        checked={publicConfig.maintenanceMode}
                        onChange={(e) =>
                          setPublicConfig({ ...publicConfig, maintenanceMode: e.target.checked })
                        }
                      />
                      {publicConfig.maintenanceMode ? 'Enabled' : 'Disabled'}
                    </label>
                  </div>
                  <input
                    type="text"
                    value={publicConfig.maintenanceMessage}
                    onChange={(e) =>
                      setPublicConfig({ ...publicConfig, maintenanceMessage: e.target.value })
                    }
                    className="w-full rounded-md border border-[#E5E5E5] px-3 py-2 text-xs focus:border-[#000000] focus:outline-none"
                  />
                </div>

                {/* Global Feature Flags */}
                <div className="rounded-xl border border-[#E5E5E5] p-5">
                  <h2 className="mb-4 text-sm font-semibold">Global Feature Flags</h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {FEATURE_FLAG_META.map((item) => (
                      <label
                        key={item.key}
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-[#E5E5E5] px-4 py-3 hover:bg-[#FAFAFA]"
                      >
                        <div>
                          <div className="text-xs font-semibold">{item.label}</div>
                          <div className="text-[11px] text-[#525252]">{item.desc}</div>
                        </div>
                        <input
                          type="checkbox"
                          checked={publicConfig.features[item.key]}
                          onChange={(e) =>
                            setPublicConfig({
                              ...publicConfig,
                              features: { ...publicConfig.features, [item.key]: e.target.checked },
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <div className="mt-4 flex justify-end">
                    <button
                      type="button"
                      disabled={savingSystem}
                      onClick={() => handleSavePublicConfig(publicConfig)}
                      className="rounded-md bg-[#000000] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#262626] disabled:opacity-50"
                    >
                      Save Maintenance & Feature Flags
                    </button>
                  </div>
                </div>

                {/* Default Token Quotas & Max Upload Size */}
                <div className="rounded-xl border border-[#E5E5E5] p-5">
                  <h2 className="mb-4 text-sm font-semibold">Default Daily Token Quotas & Limits</h2>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                    {(['free', 'plus', 'pro', 'business'] as const).map((tier) => (
                      <div key={tier}>
                        <label className="mb-1 block text-[11px] font-semibold uppercase text-[#525252]">
                          {tier} Tokens / Day
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={50000000}
                          step={5000}
                          value={privateConfig.defaultTokenLimits[tier]}
                          onChange={(e) =>
                            setPrivateConfig({
                              ...privateConfig,
                              defaultTokenLimits: {
                                ...privateConfig.defaultTokenLimits,
                                [tier]: Math.max(0, Number(e.target.value) || 0),
                              },
                            })
                          }
                          className="w-full rounded-md border border-[#E5E5E5] px-3 py-2 font-mono text-xs tabular-nums focus:border-[#000000] focus:outline-none"
                        />
                      </div>
                    ))}
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase text-[#525252]">
                        Max Upload (MB)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={privateConfig.maxUploadMb}
                        onChange={(e) =>
                          setPrivateConfig({
                            ...privateConfig,
                            maxUploadMb: Math.max(1, Math.min(100, Number(e.target.value) || 10)),
                          })
                        }
                        className="w-full rounded-md border border-[#E5E5E5] px-3 py-2 font-mono text-xs tabular-nums focus:border-[#000000] focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="mt-4 flex justify-end">
                    <button
                      type="button"
                      disabled={savingSystem}
                      onClick={() => handleSavePrivateConfig(privateConfig)}
                      className="rounded-md bg-[#000000] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#262626] disabled:opacity-50"
                    >
                      Save Quotas & Upload Limit
                    </button>
                  </div>
                </div>

                {/* Blocked Emails & Domains */}
                <div className="rounded-xl border border-[#E5E5E5] p-5">
                  <h2 className="mb-1 text-sm font-semibold">Blocked Emails & Domains</h2>
                  <p className="mb-4 text-xs text-[#525252]">
                    Add an exact email (e.g. spam@example.com) or domain suffix (e.g. @disposable.com). Stored privately — admin-only.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newBlockedEmail}
                      onChange={(e) => setNewBlockedEmail(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddBlockedEmail();
                      }}
                      placeholder="user@domain.com or @blocked-domain.com"
                      className="flex-1 rounded-md border border-[#E5E5E5] px-3 py-2 text-xs focus:border-[#000000] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={savingSystem}
                      onClick={handleAddBlockedEmail}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#000000] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#262626]"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Block
                    </button>
                  </div>

                  {privateConfig.blockedEmails.length === 0 ? (
                    <p className="mt-4 text-xs text-[#737373]">No blocked emails or domains.</p>
                  ) : (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {privateConfig.blockedEmails.map((entry) => (
                        <span
                          key={entry}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-[#FAFAFA] px-3 py-1 font-mono text-[11px] text-[#000000]"
                        >
                          {entry}
                          <button
                            type="button"
                            onClick={() => handleRemoveBlockedEmail(entry)}
                            aria-label={`Unblock ${entry}`}
                            className="text-[#525252] hover:text-[#000000]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ==================== TAB 4: ANNOUNCEMENTS ==================== */}
            {activeTab === 'announcements' && (
              <div className="space-y-6">
                <form
                  onSubmit={handleSubmitAnnouncement}
                  className="rounded-xl border border-[#E5E5E5] p-5"
                >
                  <h2 className="mb-4 text-sm font-semibold">
                    {editingAnnId ? 'Edit Announcement' : 'Create Broadcast Announcement'}
                  </h2>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-semibold uppercase text-[#525252]">
                        Title
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={140}
                        value={annTitle}
                        onChange={(e) => setAnnTitle(e.target.value)}
                        placeholder="Scheduled update or new feature highlight"
                        className="w-full rounded-md border border-[#E5E5E5] px-3 py-2 text-xs focus:border-[#000000] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase text-[#525252]">
                        Tone
                      </label>
                      <select
                        value={annTone}
                        onChange={(e) => setAnnTone(e.target.value as AnnouncementTone)}
                        className="w-full rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-2 text-xs focus:border-[#000000] focus:outline-none"
                      >
                        <option value="info">Info</option>
                        <option value="warning">Warning</option>
                        <option value="maintenance">Maintenance</option>
                      </select>
                    </div>
                  </div>
                  <div className="mt-4">
                    <label className="mb-1 block text-[11px] font-semibold uppercase text-[#525252]">
                      Message
                    </label>
                    <textarea
                      required
                      rows={3}
                      maxLength={600}
                      value={annMessage}
                      onChange={(e) => setAnnMessage(e.target.value)}
                      placeholder="Short message shown across the top of the workspace..."
                      className="w-full rounded-md border border-[#E5E5E5] px-3 py-2 text-xs focus:border-[#000000] focus:outline-none"
                    />
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-xs font-medium">
                      <input
                        type="checkbox"
                        checked={annActive}
                        onChange={(e) => setAnnActive(e.target.checked)}
                      />
                      Publish immediately
                    </label>
                    <div className="flex gap-2">
                      {editingAnnId && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAnnId(null);
                            setAnnTitle('');
                            setAnnMessage('');
                            setAnnTone('info');
                            setAnnActive(true);
                          }}
                          className="rounded-md border border-[#E5E5E5] px-3 py-2 text-xs font-medium hover:bg-[#F5F5F5]"
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={savingAnn}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#000000] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#262626] disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {editingAnnId ? 'Save Changes' : 'Publish'}
                      </button>
                    </div>
                  </div>
                </form>

                <div className="space-y-3">
                  {announcements.length === 0 ? (
                    <div className="rounded-xl border border-[#E5E5E5] p-8 text-center text-xs text-[#737373]">
                      No broadcast announcements yet.
                    </div>
                  ) : (
                    announcements.map((ann) => (
                      <div
                        key={ann.id}
                        className="flex flex-col gap-3 rounded-xl border border-[#E5E5E5] p-4 sm:flex-row sm:items-start sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[#000000]">{ann.title}</span>
                            <span className="rounded-full border border-[#E5E5E5] px-2 py-0.5 text-[10px] font-semibold uppercase">
                              {ann.tone}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                ann.active
                                  ? 'bg-[#000000] text-[#FFFFFF]'
                                  : 'bg-[#F5F5F5] text-[#525252]'
                              }`}
                            >
                              {ann.active ? 'Live' : 'Hidden'}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-[#404040]">{ann.message}</p>
                          <div className="mt-1.5 text-[11px] tabular-nums text-[#737373]">
                            Updated {formatDateTime(ann.updatedAtMs)}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleAnnouncement(ann)}
                            className="rounded-md border border-[#E5E5E5] px-2.5 py-1 text-[11px] font-medium hover:border-[#000000]"
                          >
                            {ann.active ? 'Hide' : 'Show'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAnnId(ann.id);
                              setAnnTitle(ann.title);
                              setAnnMessage(ann.message);
                              setAnnTone(ann.tone);
                              setAnnActive(ann.active);
                            }}
                            className="rounded-md border border-[#E5E5E5] px-2.5 py-1 text-[11px] font-medium hover:border-[#000000]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteAnnouncement(ann)}
                            aria-label="Delete announcement"
                            className="rounded-md border border-[#E5E5E5] p-1.5 text-[#525252] hover:border-red-400 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ==================== TAB 5: AUDIT & LOGS ==================== */}
            {activeTab === 'audit' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="relative min-w-[220px] flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Filter audit action, target, or details..."
                      className="w-full rounded-md border border-[#E5E5E5] bg-[#FFFFFF] py-2 pr-3 pl-9 text-xs focus:border-[#000000] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => exportAuditLogsCsv(filteredLogs)}
                      disabled={filteredLogs.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-2 text-xs font-medium hover:border-[#000000] disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => exportAuditLogsJson(filteredLogs)}
                      disabled={filteredLogs.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#000000] px-3 py-2 text-xs font-medium text-[#FFFFFF] hover:bg-[#262626] disabled:opacity-50"
                    >
                      <FileJson className="h-3.5 w-3.5" />
                      Export JSON
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-[#E5E5E5]">
                  <table className="w-full min-w-[700px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E5E5] bg-[#FAFAFA] text-[#000000]">
                        <th className="px-4 py-3 font-semibold">Timestamp</th>
                        <th className="px-4 py-3 font-semibold">Action</th>
                        <th className="px-4 py-3 font-semibold">Target</th>
                        <th className="px-4 py-3 font-semibold">Details</th>
                        <th className="px-4 py-3 font-semibold">Actor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E5E5]">
                      {filteredLogs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-10 text-center text-xs text-[#737373]">
                            No audit logs recorded yet.
                          </td>
                        </tr>
                      ) : (
                        filteredLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-[#FAFAFA]">
                            <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] tabular-nums text-[#525252]">
                              {formatDateTime(log.createdAtMs)}
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px] font-semibold text-[#000000]">
                              {log.action}
                            </td>
                            <td className="px-4 py-3 font-medium text-[#000000]">{log.target}</td>
                            <td className="px-4 py-3 text-[#404040]">{log.details}</td>
                            <td className="px-4 py-3 text-[11px] text-[#525252]">{log.actorEmail}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
