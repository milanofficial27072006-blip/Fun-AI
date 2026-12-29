import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { performance } from 'perf_hooks';
import express, { type Express, type Request, type Response, type NextFunction } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import {
  ai,
  buildSystemInstruction,
  extractSourcesFromObject,
  selectOptimalModel,
  shouldAutoSearch,
  type GroundedSource,
} from './gemini';
import firebaseAppletConfig from '../firebase-applet-config.json';
import {
  ADMIN_EMAIL,
  ALLOWED_MODEL_IDS,
  APP_IDENTITY,
  COMPLEX_TASK_MODEL,
  DEFAULT_MODEL_ID,
  FAST_CHAT_MODEL,
  hasUnlimitedTokensEmail,
  isAdminEmail,
  LIVE_VOICE_MODEL,
  SCHEMA_LIMITS,
} from '../src/shared/config';
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_PRIVATE_CONFIG,
  DEFAULT_PUBLIC_CONFIG,
  type AppFeatureFlags,
  type UserAccountStatus,
  type UserRestriction,
} from '../src/shared/types';

// Resolve module directory safely across dev, Cloud Run, and Vercel serverless bundles
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));

// Structured server logger (never logs API keys, bearer tokens, or full user prompts)
export function logEvent(
  level: 'info' | 'warn' | 'error',
  event: string,
  meta: Record<string, unknown> = {}
): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...meta,
  };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

// Load Firebase projectId from env, bundled config import, or filesystem fallback (no IAM required for verifyIdToken)
let firebaseProjectId =
  process.env.FIREBASE_PROJECT_ID?.trim() ||
  process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
  process.env.GCLOUD_PROJECT?.trim() ||
  (typeof firebaseAppletConfig?.projectId === 'string' ? firebaseAppletConfig.projectId.trim() : '');

const candidateConfigPaths = [
  path.resolve(process.cwd(), 'firebase-applet-config.json'),
  path.resolve(SERVER_DIR, 'firebase-applet-config.json'),
  path.resolve(SERVER_DIR, '..', 'firebase-applet-config.json'),
  path.resolve(SERVER_DIR, '..', '..', 'firebase-applet-config.json'),
];

for (const cfgPath of candidateConfigPaths) {
  if (firebaseProjectId && firebaseProjectId !== 'remixed-project-id') break;
  if (!fs.existsSync(cfgPath)) continue;
  try {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
    if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
      firebaseProjectId = parsed.projectId.trim();
      break;
    }
  } catch (err) {
    logEvent('warn', 'firebase_config_parse_failed', {
      path: cfgPath,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export const adminApp = Boolean(firebaseProjectId && firebaseProjectId !== 'remixed-project-id');

if (!adminApp) {
  logEvent('warn', 'firebase_admin_not_initialized', {
    reason: 'Missing valid Firebase projectId. Authenticated bearer tokens cannot be verified.',
  });
}

// Native zero-dependency Firebase ID token verifier (avoids firebase-admin v14 ERR_REQUIRE_ESM crashes on Vercel)
const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiresAt = 0;

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 60 ? Math.min(parsed, 86400) : 3600;
}

async function getGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }
  const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public certificates (HTTP ${res.status})`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
  cachedCerts = certs;
  cachedCertsExpiresAt = now + maxAgeSec * 1000;
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf-8');
  return JSON.parse(json) as T;
}

interface FirebaseJwtHeader {
  alg?: string;
  kid?: string;
}

interface FirebaseJwtPayload {
  iss?: string;
  aud?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  auth_time?: number;
  email?: string;
  email_verified?: boolean;
}

export interface AuthenticatedUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

export class AuthVerificationError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'AuthVerificationError';
    this.code = code;
  }
}

export async function verifyBearerToken(
  authHeader?: string,
  requestId?: string
): Promise<AuthenticatedUser | null> {
  if (!authHeader) return null;
  if (!authHeader.startsWith('Bearer ')) {
    throw new AuthVerificationError('malformed_header', 'Authorization header must use Bearer token.');
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new AuthVerificationError('empty_token', 'Empty authentication token.');
  }
  if (!adminApp) {
    logEvent('error', 'auth_verify_unavailable', { requestId, reason: 'missing firebaseProjectId' });
    throw new AuthVerificationError(
      'auth_unavailable',
      'Server authentication verifier is temporarily unavailable.'
    );
  }

  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    logEvent('warn', 'auth_token_verify_failed', { requestId, code: 'auth/argument-error', message: 'Malformed JWT' });
    throw new AuthVerificationError(
      'auth/argument-error',
      'Authentication token could not be verified. Please sign in again.'
    );
  }

  let header: FirebaseJwtHeader;
  let payload: FirebaseJwtPayload;
  try {
    header = decodeBase64UrlJson<FirebaseJwtHeader>(parts[0]);
    payload = decodeBase64UrlJson<FirebaseJwtPayload>(parts[1]);
  } catch {
    logEvent('warn', 'auth_token_verify_failed', { requestId, code: 'auth/argument-error', message: 'Invalid JWT encoding' });
    throw new AuthVerificationError(
      'auth/argument-error',
      'Authentication token could not be verified. Please sign in again.'
    );
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new AuthVerificationError(
      'auth/argument-error',
      'Authentication token could not be verified. Please sign in again.'
    );
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${firebaseProjectId}`;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new AuthVerificationError(
      'auth/id-token-expired',
      'Your sign-in session expired. Please refresh or sign in again.'
    );
  }
  if (
    payload.aud !== firebaseProjectId ||
    payload.iss !== expectedIss ||
    typeof payload.sub !== 'string' ||
    payload.sub.length === 0 ||
    payload.sub.length > 128 ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300 ||
    (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300)
  ) {
    logEvent('warn', 'auth_token_verify_failed', { requestId, code: 'auth/argument-error', message: 'JWT claims mismatch' });
    throw new AuthVerificationError(
      'auth/argument-error',
      'Authentication token could not be verified. Please sign in again.'
    );
  }

  let certs: Record<string, string>;
  try {
    certs = await getGooglePublicCerts(false);
    if (!certs[header.kid]) {
      certs = await getGooglePublicCerts(true);
    }
  } catch (err) {
    logEvent('error', 'auth_token_verify_failed', {
      requestId,
      code: 'auth_unavailable',
      message: err instanceof Error ? err.message : String(err),
    });
    throw new AuthVerificationError(
      'auth_unavailable',
      'Temporarily could not verify your sign-in session. Please retry in a moment.'
    );
  }

  const certPem = certs[header.kid];
  if (!certPem) {
    logEvent('warn', 'auth_token_verify_failed', { requestId, code: 'auth/argument-error', message: 'Unknown signing key' });
    throw new AuthVerificationError(
      'auth/argument-error',
      'Authentication token could not be verified. Please sign in again.'
    );
  }

  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const signature = Buffer.from(parts[2], 'base64url');
    const valid = verifier.verify(certPem, signature);
    if (!valid) {
      throw new Error('Invalid RS256 signature');
    }
  } catch (err) {
    logEvent('warn', 'auth_token_verify_failed', {
      requestId,
      code: 'auth/argument-error',
      message: err instanceof Error ? err.message : 'Signature verification failed',
    });
    throw new AuthVerificationError(
      'auth/argument-error',
      'Authentication token could not be verified. Please sign in again.'
    );
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    emailVerified: Boolean(payload.email_verified),
  };
}

// Compute allowed origins for strict CORS (no wildcard credentials)
function buildAllowedOrigins(): Set<string> {
  const allowed = new Set<string>();
  const addOrigin = (raw?: string | null) => {
    if (!raw) return;
    const trimmed = raw.trim().replace(/\/+$/, '');
    if (!trimmed) return;
    const normalized = trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? trimmed
      : `https://${trimmed}`;
    try {
      const u = new URL(normalized);
      allowed.add(u.origin);
    } catch {
      // ignore invalid origin strings
    }
  };
  addOrigin(process.env.APP_URL);
  addOrigin(process.env.VERCEL_URL);
  addOrigin(process.env.VERCEL_BRANCH_URL);
  addOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  if (process.env.ALLOWED_ORIGINS) {
    for (const part of process.env.ALLOWED_ORIGINS.split(',')) {
      addOrigin(part);
    }
  }
  return allowed;
}

const STATIC_ALLOWED_ORIGINS = buildAllowedOrigins();

function isOriginAllowed(origin: string | undefined, hostHeader?: string): boolean {
  if (!origin) return true; // Same-origin/server-to-server requests omit Origin
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (STATIC_ALLOWED_ORIGINS.has(parsed.origin)) return true;
  if (hostHeader && parsed.host === hostHeader) return true;
  // Support AI Studio dev/preview subdomains for this applet (e.g. ais-pre-<id>-<num>.<region>.run.app)
  if (
    parsed.protocol === 'https:' &&
    /^ais-(dev|pre)-7njsoi2r5nnasrg52u36vt-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(parsed.hostname)
  ) {
    return true;
  }
  if (
    process.env.NODE_ENV !== 'production' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
  ) {
    return true;
  }
  return false;
}

// ---- Server-side Enforcement & Token Quota State ----
interface ServerUserControl {
  uid: string;
  email: string;
  status: UserAccountStatus;
  banReason: string;
  restrictions: UserRestriction[];
  tokenLimit: number;
  unlimitedTokens: boolean;
}

interface ServerEnforcementState {
  bannedUserIds: Set<string>;
  bannedEmails: Set<string>;
  blockedEmails: string[];
  userControlsByUid: Map<string, ServerUserControl>;
  userControlsByEmail: Map<string, ServerUserControl>;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  features: AppFeatureFlags;
  defaultTokenLimits: { free: number; plus: number; pro: number; business: number };
  maxUploadMb: number;
  syncedAt: string | null;
}

export const enforcementState: ServerEnforcementState = {
  bannedUserIds: new Set<string>(),
  bannedEmails: new Set<string>(),
  blockedEmails: [],
  userControlsByUid: new Map<string, ServerUserControl>(),
  userControlsByEmail: new Map<string, ServerUserControl>(),
  maintenanceMode: DEFAULT_PUBLIC_CONFIG.maintenanceMode,
  maintenanceMessage: DEFAULT_PUBLIC_CONFIG.maintenanceMessage,
  features: { ...DEFAULT_FEATURE_FLAGS },
  defaultTokenLimits: { ...DEFAULT_PRIVATE_CONFIG.defaultTokenLimits },
  maxUploadMb: DEFAULT_PRIVATE_CONFIG.maxUploadMb,
  syncedAt: null,
};

const dailyTokenUsage = new Map<string, { day: string; used: number }>();

function getUtcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getUsageKey(authedUser: AuthenticatedUser | null, reqIp?: string): string {
  if (authedUser?.uid) return `uid:${authedUser.uid}`;
  return `ip:${reqIp || 'guest'}`;
}

function getTokensUsedToday(key: string): number {
  const entry = dailyTokenUsage.get(key);
  if (!entry || entry.day !== getUtcDay()) return 0;
  return entry.used;
}

function addTokensUsedToday(key: string, tokens: number): void {
  const day = getUtcDay();
  const prev = getTokensUsedToday(key);
  dailyTokenUsage.set(key, { day, used: prev + Math.max(0, Math.round(tokens)) });
  if (dailyTokenUsage.size > 5000) {
    for (const [k, v] of dailyTokenUsage.entries()) {
      if (v.day !== day) dailyTokenUsage.delete(k);
    }
  }
}

function estimateTokensFromText(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function isEmailBlocked(email?: string | null): boolean {
  if (!email) return false;
  const lower = email.trim().toLowerCase();
  if (isAdminEmail(lower)) return false;
  for (const entry of enforcementState.blockedEmails) {
    const clean = entry.trim().toLowerCase();
    if (!clean) continue;
    if (clean.startsWith('@') && lower.endsWith(clean)) return true;
    if (lower === clean) return true;
  }
  return false;
}

export interface ResolvedAccess {
  isAdmin: boolean;
  unlimitedTokens: boolean;
  banned: boolean;
  blocked: boolean;
  banReason: string;
  restrictions: UserRestriction[];
  dailyTokensUsed: number;
  dailyTokenLimit: number | null;
}

export function resolveUserAccess(authedUser: AuthenticatedUser | null, usageKey: string): ResolvedAccess {
  const used = getTokensUsedToday(usageKey);
  const emailLower = authedUser?.email?.trim().toLowerCase() || '';
  const verified = Boolean(authedUser?.emailVerified);
  const isRootAdmin = Boolean(verified && isAdminEmail(emailLower));
  const isEmailUnlimited = Boolean(verified && hasUnlimitedTokensEmail(emailLower));

  if (isRootAdmin || isEmailUnlimited) {
    return {
      isAdmin: isRootAdmin,
      unlimitedTokens: true,
      banned: false,
      blocked: false,
      banReason: '',
      restrictions: [],
      dailyTokensUsed: used,
      dailyTokenLimit: null,
    };
  }

  const control =
    (authedUser ? enforcementState.userControlsByUid.get(authedUser.uid) : undefined) ||
    (emailLower ? enforcementState.userControlsByEmail.get(emailLower) : undefined) ||
    null;

  const banned = Boolean(
    (authedUser && enforcementState.bannedUserIds.has(authedUser.uid)) ||
    (emailLower && enforcementState.bannedEmails.has(emailLower)) ||
    control?.status === 'banned'
  );
  const blocked = isEmailBlocked(emailLower);
  const unlimitedTokens = Boolean(control?.unlimitedTokens);
  const dailyTokenLimit = unlimitedTokens
    ? null
    : typeof control?.tokenLimit === 'number'
      ? control.tokenLimit
      : enforcementState.defaultTokenLimits.free;

  return {
    isAdmin: false,
    unlimitedTokens,
    banned,
    blocked,
    banReason: control?.banReason || (blocked ? 'Your email or domain has been blocked by an administrator.' : ''),
    restrictions: control?.restrictions || [],
    dailyTokensUsed: used,
    dailyTokenLimit,
  };
}

const AdminSyncEnforcementSchema = z.object({
  bannedUserIds: z.array(z.string().max(128)).max(1000).default([]),
  bannedEmails: z.array(z.string().max(254)).max(1000).default([]),
  blockedEmails: z.array(z.string().max(254)).max(500).default([]),
  userControls: z
    .array(
      z.object({
        uid: z.string().min(1).max(128),
        email: z.string().max(254).default(''),
        status: z.enum(['active', 'restricted', 'banned']),
        banReason: z.string().max(500).default(''),
        restrictions: z
          .array(
            z.enum(['mute_chat', 'disable_voice', 'disable_search', 'disable_games', 'disable_uploads'])
          )
          .max(10)
          .default([]),
        tokenLimit: z.number().int().min(0).max(100000000).default(25000),
        unlimitedTokens: z.boolean().default(false),
      })
    )
    .max(1000)
    .default([]),
  maintenanceMode: z.boolean().default(false),
  maintenanceMessage: z.string().max(500).default(DEFAULT_PUBLIC_CONFIG.maintenanceMessage),
  features: z.object({
    voiceChat: z.boolean(),
    webSearch: z.boolean(),
    gamesHub: z.boolean(),
    fileUploads: z.boolean(),
    codingStudio: z.boolean(),
    persistentMemory: z.boolean(),
    guestMode: z.boolean(),
  }),
  defaultTokenLimits: z.object({
    free: z.number().int().min(0).max(50000000),
    plus: z.number().int().min(0).max(50000000),
    pro: z.number().int().min(0).max(50000000),
    business: z.number().int().min(0).max(50000000),
  }),
  maxUploadMb: z.number().int().min(1).max(100).default(10),
});

// Validation schemas
const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
const ALLOWED_DOC_MIMES = new Set(['application/pdf']);
const ALLOWED_TEXT_MIME_PREFIXES = ['text/'];
const ALLOWED_TEXT_MIMES = new Set([
  'application/json',
  'application/javascript',
  'application/x-javascript',
  'application/typescript',
  'application/xml',
  'application/x-python',
  'application/sql',
  'application/x-sh',
  'application/x-yaml',
]);

function isAllowedUploadMime(mime: string): 'image' | 'pdf' | 'text' | null {
  const m = mime.toLowerCase().trim();
  if (ALLOWED_IMAGE_MIMES.has(m)) return 'image';
  if (ALLOWED_DOC_MIMES.has(m)) return 'pdf';
  if (ALLOWED_TEXT_MIMES.has(m) || ALLOWED_TEXT_MIME_PREFIXES.some((p) => m.startsWith(p))) {
    return 'text';
  }
  return null;
}

const AttachmentSchema = z.object({
  name: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(120),
  size: z.number().int().min(0).max(SCHEMA_LIMITS.maxUploadBytes),
  base64Data: z.string().min(1).max(Math.ceil(SCHEMA_LIMITS.maxUploadBytes * 1.4)),
});

const ChatHistoryItemSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().max(SCHEMA_LIMITS.messageContentMaxLength),
});

const ChatStreamSchema = z.object({
  messages: z.array(ChatHistoryItemSchema).min(1).max(40),
  model: z.string().refine((m) => ALLOWED_MODEL_IDS.includes(m), 'Unsupported model').default(DEFAULT_MODEL_ID),
  personality: z.enum(['friendly', 'savage', 'serious', 'balanced']).default('balanced'),
  language: z.enum(['auto', 'en', 'hi', 'hinglish']).default('auto'),
  mode: z.enum(['chat', 'code', 'search']).default('chat'),
  searchAutoEnabled: z.boolean().default(true),
  memoryEnabled: z.boolean().default(true),
  memories: z.array(z.string().max(500)).max(100).default([]),
  attachments: z.array(AttachmentSchema).max(SCHEMA_LIMITS.maxAttachments).default([]),
});

const CodeActionSchema = z.object({
  action: z.enum(['explain', 'debug', 'optimize', 'review']),
  language: z.string().min(1).max(40).default('text'),
  code: z.string().min(1).max(30000),
  personality: z.enum(['friendly', 'savage', 'serious', 'balanced']).default('balanced'),
  userLanguage: z.enum(['auto', 'en', 'hi', 'hinglish']).default('auto'),
});

export const VoiceNameSchema = z.enum(['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Aoede']);

export function formatGeminiError(error: unknown): { status: number; code: string; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  const explicitStatus =
    error && typeof error === 'object' && 'status' in error && typeof error.status === 'number'
      ? error.status
      : undefined;

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 503,
      code: 'missing_api_key',
      message: 'GEMINI_API_KEY is not configured on the server. Add it in your environment variables.',
    };
  }
  if (
    explicitStatus === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return {
      status: 429,
      code: 'rate_limited',
      message: 'Gemini API quota or rate limit reached. Please wait a moment and retry.',
    };
  }
  if (
    explicitStatus === 401 ||
    lower.includes('401') ||
    lower.includes('unauthenticated')
  ) {
    return {
      status: 401,
      code: 'gemini_unauthenticated',
      message: 'Gemini API authentication failed on the server. Please verify GEMINI_API_KEY.',
    };
  }
  if (
    explicitStatus === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return {
      status: 403,
      code: 'gemini_forbidden',
      message: 'Gemini API key was rejected or lacks permission. Verify GEMINI_API_KEY on the server.',
    };
  }
  if (explicitStatus === 404 || lower.includes('404') || lower.includes('not_found')) {
    return {
      status: 404,
      code: 'model_not_found',
      message: 'The selected Gemini model is currently unavailable. Switch models in Settings.',
    };
  }
  if (lower.includes('timeout') || lower.includes('etimedout') || lower.includes('econnreset')) {
    return {
      status: 504,
      code: 'upstream_timeout',
      message: 'The AI service timed out while responding. Please retry.',
    };
  }
  return {
    status: 500,
    code: 'gemini_internal',
    message: raw.length > 220 ? 'FUN AI hit a temporary issue talking to Gemini. Please retry.' : raw,
  };
}

function writeSse(res: Response, payload: Record<string, unknown>): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

// Context trimming to reduce latency and token usage while preserving recent conversation quality
const MAX_CONTEXT_MESSAGES = 16;
const MAX_OLDER_MSG_CHARS = 3500;
const MAX_LATEST_MSG_CHARS = 30000;

function trimConversationContext(messages: Array<{ role: 'user' | 'assistant'; content: string }>) {
  const sliced = messages.slice(-MAX_CONTEXT_MESSAGES);
  return sliced.map((msg, idx) => {
    const isLatest = idx === sliced.length - 1;
    const cap = isLatest ? MAX_LATEST_MSG_CHARS : MAX_OLDER_MSG_CHARS;
    if (msg.content.length <= cap) return msg;
    return {
      role: msg.role,
      content: `${msg.content.slice(0, cap)}\n\n[trimmed for context speed]`,
    };
  });
}

function buildInputSteps(
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
  attachments: z.infer<typeof AttachmentSchema>[]
): Array<Record<string, unknown>> {
  const trimmed = trimConversationContext(messages);
  const steps: Array<Record<string, unknown>> = [];

  for (let i = 0; i < trimmed.length; i++) {
    const msg = trimmed[i];
    const isLastUser = i === trimmed.length - 1 && msg.role === 'user';

    if (msg.role === 'user') {
      const contentBlocks: Array<Record<string, unknown>> = [];

      if (isLastUser && attachments.length > 0) {
        for (const att of attachments) {
          const kind = isAllowedUploadMime(att.mimeType);
          if (kind === 'image') {
            contentBlocks.push({
              type: 'image',
              data: att.base64Data,
              mime_type: att.mimeType,
            });
          } else if (kind === 'pdf') {
            contentBlocks.push({
              type: 'document',
              data: att.base64Data,
              mime_type: 'application/pdf',
            });
          } else if (kind === 'text') {
            const decoded = Buffer.from(att.base64Data, 'base64').toString('utf-8').slice(0, 60000);
            contentBlocks.push({
              type: 'text',
              text: `\n[Attached file: ${att.name}]\n\`\`\`\n${decoded}\n\`\`\`\n`,
            });
          }
        }
      }

      contentBlocks.push({
        type: 'text',
        text: msg.content || 'Please analyze the attached file(s).',
      });

      steps.push({
        type: 'user_input',
        content: contentBlocks,
      });
    } else {
      steps.push({
        type: 'model_output',
        content: [{ type: 'text', text: msg.content }],
      });
    }
  }

  return steps;
}

async function detectMemorySuggestion(
  userMessage: string,
  existingMemories: string[]
): Promise<{
  category: 'preference' | 'language' | 'project' | 'fact';
  content: string;
  sensitive: boolean;
  reason: string;
} | null> {
  const trimmed = userMessage.trim();
  if (trimmed.length < 18 || trimmed.length > 800) return null;

  const memoryHints = [
    'remember',
    'yaad rakh',
    'prefer',
    'my name',
    'mera naam',
    'i am working on',
    'my project',
    'i like',
    'i love',
    'i live',
    'i work',
    'always reply',
    'speak in',
    'talk in',
    'favorite',
    'favourite',
  ];
  const lower = trimmed.toLowerCase();
  if (!memoryHints.some((h) => lower.includes(h))) return null;

  try {
    const extraction = await ai.interactions.create({
      model: FAST_CHAT_MODEL,
      system_instruction:
        'Extract AT MOST ONE concise long-term memory candidate from the user message (preferences, preferred language, ongoing project, or important personal fact). Skip anything already in existing memories or transient questions. Mark sensitive=true for personal identifiers, health, location, finances, relationships, email, phone, or private info. Return {"suggest": false} if nothing should be remembered.',
      input: `Existing memories:\n${existingMemories.slice(0, 20).join('\n') || '(none)'}\n\nUser message:\n${trimmed}`,
      store: false,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            suggest: { type: 'boolean' },
            category: { type: 'string', enum: ['preference', 'language', 'project', 'fact'] },
            content: { type: 'string' },
            sensitive: { type: 'boolean' },
            reason: { type: 'string' },
          },
          required: ['suggest'],
        },
      },
    });

    const parsed = JSON.parse(extraction.output_text?.trim() || '{}');
    if (
      parsed.suggest === true &&
      typeof parsed.content === 'string' &&
      parsed.content.trim().length > 4 &&
      parsed.content.trim().length <= SCHEMA_LIMITS.memoryContentMaxLength
    ) {
      const cat = ['preference', 'language', 'project', 'fact'].includes(parsed.category)
        ? parsed.category
        : 'fact';
      return {
        category: cat,
        content: parsed.content.trim(),
        sensitive: Boolean(parsed.sensitive),
        reason: typeof parsed.reason === 'string' ? parsed.reason.slice(0, 140) : 'Useful context for future chats',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  // Restore original /api/* path if a serverless rewrite passes ?__path=...
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.url.startsWith('/api/index')) {
      const parsed = new URL(req.url, 'http://internal');
      const rewritten = parsed.searchParams.get('__path');
      if (rewritten !== null) {
        parsed.searchParams.delete('__path');
        const cleanPath = rewritten.replace(/^\/+/, '');
        const qs = parsed.searchParams.toString();
        req.url = `/api/${cleanPath}${qs ? `?${qs}` : ''}`;
      }
    }
    next();
  });

  // Assign a request ID and log every /api request outcome
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId =
      typeof req.headers['x-request-id'] === 'string' && req.headers['x-request-id'].trim()
        ? req.headers['x-request-id'].trim().slice(0, 64)
        : crypto.randomUUID().slice(0, 12);
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    if (req.path.startsWith('/api')) {
      const started = performance.now();
      res.on('finish', () => {
        const durationMs = Math.round(performance.now() - started);
        const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
        if (req.path === '/api/health' && res.statusCode < 400) return;
        logEvent(level, 'api_request', {
          requestId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs,
          origin: req.headers.origin || 'same-origin',
          hasAuth: Boolean(req.headers.authorization),
        });
      });
    }
    next();
  });

  // Strict allowlist CORS middleware for dev, preview, Vercel, and configured production domains
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const rawForwardedHost = req.headers['x-forwarded-host'];
    const forwardedHost = Array.isArray(rawForwardedHost)
      ? rawForwardedHost[0]
      : typeof rawForwardedHost === 'string'
        ? rawForwardedHost.split(',')[0].trim()
        : undefined;
    const hostHeader = typeof req.headers.host === 'string' ? req.headers.host : undefined;
    const allowedByHost =
      isOriginAllowed(origin, hostHeader) || (forwardedHost ? isOriginAllowed(origin, forwardedHost) : false);

    if (origin && allowedByHost) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Request-Id');
      res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id');
    } else if (origin && req.method === 'OPTIONS') {
      logEvent('warn', 'cors_rejected', {
        requestId: res.locals.requestId,
        origin,
        host: hostHeader,
        forwardedHost,
      });
      res.status(403).json({
        error: 'Origin is not permitted by CORS policy.',
        requestId: res.locals.requestId,
      });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Skip body-parser when a serverless runtime (e.g. Vercel) has already parsed JSON body
  const jsonParser = express.json({ limit: '24mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    const contentType = typeof req.headers['content-type'] === 'string'
      ? req.headers['content-type'].toLowerCase()
      : '';
    if (
      contentType.includes('application/json') &&
      req.body !== undefined &&
      (req.readableEnded || req.complete)
    ) {
      next();
      return;
    }
    jsonParser(req, res, next);
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { xForwardedForHeader: false, trustProxy: false },
    keyGenerator: (req) => {
      const authHeader = req.headers.authorization;
      if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ') && authHeader.length > 20) {
        return `tok:${crypto.createHash('sha256').update(authHeader).digest('hex').slice(0, 16)}`;
      }
      return `ip:${ipKeyGenerator(req.ip || req.socket.remoteAddress || '0.0.0.0')}`;
    },
    skip: (req) => req.path === '/health' || req.path === '/account/status',
    handler: (_req, res) => {
      res.status(429).json({
        error: 'Too many requests in a short window. Please wait a minute and try again.',
        requestId: res.locals.requestId,
      });
    },
  });

  app.use('/api', apiLimiter);

  // Health / config status endpoint (never exposes secrets or blocklist)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      name: APP_IDENTITY.name,
      creator: APP_IDENTITY.creator,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      authVerificationEnabled: Boolean(adminApp),
      firebaseProjectIdConfigured: Boolean(firebaseProjectId),
      fastModel: FAST_CHAT_MODEL,
      complexModel: COMPLEX_TASK_MODEL,
      voiceModel: LIVE_VOICE_MODEL,
      maintenanceMode: enforcementState.maintenanceMode,
      enforcementSyncedAt: enforcementState.syncedAt,
    });
  });

  // Account access & quota status (verified server-side; never leaks private admin config)
  app.get('/api/account/status', async (req: Request, res: Response) => {
    const requestId = String(res.locals.requestId || '');
    let authedUser: AuthenticatedUser | null = null;
    if (req.headers.authorization) {
      try {
        authedUser = await verifyBearerToken(req.headers.authorization, requestId);
      } catch (err) {
        const isUnavailable = err instanceof AuthVerificationError && err.code === 'auth_unavailable';
        res.status(isUnavailable ? 503 : 401).json({
          error: err instanceof Error ? err.message : 'Invalid authentication token.',
          requestId,
        });
        return;
      }
    }
    const usageKey = getUsageKey(authedUser, req.ip);
    const access = resolveUserAccess(authedUser, usageKey);
    res.json({
      isAdmin: access.isAdmin,
      unlimitedTokens: access.unlimitedTokens,
      banned: access.banned,
      blocked: access.blocked,
      banReason: access.banReason,
      restrictions: access.restrictions,
      dailyTokensUsed: access.dailyTokensUsed,
      dailyTokenLimit: access.dailyTokenLimit,
      maintenanceMode: enforcementState.maintenanceMode,
      maintenanceMessage: enforcementState.maintenanceMessage,
      features: enforcementState.features,
      maxUploadMb: enforcementState.maxUploadMb,
    });
  });

  // Admin-only endpoint to push active Firestore enforcement rules into server memory
  app.post('/api/admin/sync-enforcement', async (req: Request, res: Response) => {
    const requestId = String(res.locals.requestId || '');
    let authedUser: AuthenticatedUser | null = null;
    try {
      authedUser = await verifyBearerToken(req.headers.authorization, requestId);
    } catch (err) {
      const isUnavailable = err instanceof AuthVerificationError && err.code === 'auth_unavailable';
      res.status(isUnavailable ? 503 : 401).json({
        error: err instanceof Error ? err.message : 'Authentication expired or invalid.',
        requestId,
      });
      return;
    }

    if (
      !authedUser ||
      !authedUser.emailVerified ||
      !isAdminEmail(authedUser.email)
    ) {
      res.status(403).json({ error: 'Administrator verification required.', requestId });
      return;
    }

    const parsed = AdminSyncEnforcementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid enforcement payload.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const d = parsed.data;
    enforcementState.bannedUserIds = new Set(d.bannedUserIds);
    enforcementState.bannedEmails = new Set(
      d.bannedEmails.map((e) => e.trim().toLowerCase()).filter((e) => e && !isAdminEmail(e))
    );
    enforcementState.blockedEmails = d.blockedEmails
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e && !isAdminEmail(e));

    const nextByUid = new Map<string, ServerUserControl>();
    const nextByEmail = new Map<string, ServerUserControl>();
    for (const c of d.userControls) {
      const emailLower = c.email.trim().toLowerCase();
      const safeControl: ServerUserControl = isAdminEmail(emailLower)
        ? {
            uid: c.uid,
            email: ADMIN_EMAIL,
            status: 'active',
            banReason: '',
            restrictions: [],
            tokenLimit: c.tokenLimit,
            unlimitedTokens: true,
          }
        : {
            uid: c.uid,
            email: emailLower,
            status: c.status,
            banReason: c.banReason,
            restrictions: c.restrictions,
            tokenLimit: c.tokenLimit,
            unlimitedTokens: c.unlimitedTokens,
          };
      nextByUid.set(safeControl.uid, safeControl);
      if (safeControl.email) nextByEmail.set(safeControl.email, safeControl);
    }

    enforcementState.userControlsByUid = nextByUid;
    enforcementState.userControlsByEmail = nextByEmail;
    enforcementState.maintenanceMode = d.maintenanceMode;
    enforcementState.maintenanceMessage = d.maintenanceMessage || DEFAULT_PUBLIC_CONFIG.maintenanceMessage;
    enforcementState.features = { ...d.features };
    enforcementState.defaultTokenLimits = { ...d.defaultTokenLimits };
    enforcementState.maxUploadMb = d.maxUploadMb;
    enforcementState.syncedAt = new Date().toISOString();

    res.json({
      ok: true,
      syncedAt: enforcementState.syncedAt,
      counts: {
        bannedUsers: enforcementState.bannedUserIds.size,
        blockedEmails: enforcementState.blockedEmails.length,
        trackedControls: enforcementState.userControlsByUid.size,
      },
    });
  });

  // Main streaming chat endpoint with real TTFT & total latency measurement
  app.post('/api/chat/stream', async (req: Request, res: Response) => {
    const requestStartedAt = performance.now();
    const requestId = String(res.locals.requestId || '');

    let authedUser: AuthenticatedUser | null = null;
    if (req.headers.authorization) {
      try {
        authedUser = await verifyBearerToken(req.headers.authorization, requestId);
      } catch (err) {
        const isUnavailable = err instanceof AuthVerificationError && err.code === 'auth_unavailable';
        res.status(isUnavailable ? 503 : 401).json({
          error:
            err instanceof Error
              ? err.message
              : 'Authentication expired or invalid. Please sign in again.',
          code: err instanceof AuthVerificationError ? err.code : 'auth_failed',
          requestId,
        });
        return;
      }
    }

    const parsedBody = ChatStreamSchema.safeParse(req.body);
    if (!parsedBody.success) {
      const fieldErrors = parsedBody.error.flatten().fieldErrors;
      logEvent('warn', 'chat_validation_failed', {
        requestId,
        userId: authedUser?.uid || 'guest',
        fields: Object.keys(fieldErrors),
      });
      res.status(400).json({
        error: 'Invalid chat request payload. Please try shortening your message or clearing extra attachments.',
        details: fieldErrors,
        requestId,
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      logEvent('error', 'chat_missing_api_key', { requestId });
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Add it in your server environment variables.',
        requestId,
      });
      return;
    }

    const {
      messages,
      model: requestedModel,
      personality,
      language,
      mode,
      searchAutoEnabled,
      memoryEnabled,
      memories,
      attachments,
    } = parsedBody.data;

    for (const att of attachments) {
      if (!isAllowedUploadMime(att.mimeType)) {
        res.status(400).json({
          error: `Unsupported file type: ${att.mimeType}. Allowed: images, PDF, text, and source code files.`,
          requestId,
        });
        return;
      }
    }

    const usageKey = getUsageKey(authedUser, req.ip);
    const access = resolveUserAccess(authedUser, usageKey);

    if (access.banned || access.blocked) {
      res.status(403).json({
        error: access.banReason || 'Your account has been suspended by an administrator.',
        requestId,
      });
      return;
    }

    if (enforcementState.maintenanceMode && !access.isAdmin) {
      res.status(503).json({
        error: enforcementState.maintenanceMessage || 'FUN AI is temporarily under maintenance.',
        requestId,
      });
      return;
    }

    if (!access.unlimitedTokens) {
      if (access.restrictions.includes('mute_chat')) {
        res.status(403).json({
          error: 'Chat messaging is currently restricted on your account.',
          requestId,
        });
        return;
      }
      if (access.dailyTokenLimit !== null && access.dailyTokensUsed >= access.dailyTokenLimit) {
        res.status(429).json({
          error: `Daily token allowance reached (${access.dailyTokenLimit.toLocaleString()} tokens).`,
          requestId,
        });
        return;
      }
    }

    if (attachments.length > 0 && !access.unlimitedTokens) {
      if (!enforcementState.features.fileUploads || access.restrictions.includes('disable_uploads')) {
        res.status(403).json({
          error: 'File uploads are currently disabled for your account.',
          requestId,
        });
        return;
      }
    }

    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
    const searchAllowed =
      access.unlimitedTokens ||
      (enforcementState.features.webSearch && !access.restrictions.includes('disable_search'));
    const needsSearch =
      searchAllowed &&
      (mode === 'search' || (searchAutoEnabled && mode !== 'code' && shouldAutoSearch(lastUserMessage)));

    const routing = selectOptimalModel({
      requestedModel,
      mode,
      userText: lastUserMessage,
      hasAttachments: attachments.length > 0,
      needsSearch,
    });

    const systemInstruction = buildSystemInstruction({
      personality,
      language,
      mode,
      memories: memoryEnabled && authedUser && (access.unlimitedTokens || enforcementState.features.persistentMemory)
        ? memories
        : [],
    });

    const inputSteps = buildInputSteps(messages, attachments);

    // Prepare SSE headers
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let clientDisconnected = false;
    // Listen on res.close (not req.close, which fires early once the POST body finishes reading in Node 22)
    res.on('close', () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
      }
    });

    writeSse(res, {
      type: 'meta',
      model: routing.model,
      routedReason: routing.routedReason,
      grounded: needsSearch,
      unlimitedTokens: access.unlimitedTokens,
      requestId,
    });

    try {
      const stream = await ai.interactions.create({
        model: routing.model,
        input: inputSteps as Parameters<typeof ai.interactions.create>[0]['input'],
        system_instruction: systemInstruction,
        tools: needsSearch ? [{ type: 'google_search' }] : undefined,
        generation_config: {
          thinking_level: routing.thinkingLevel,
          max_output_tokens: access.unlimitedTokens
            ? mode === 'code'
              ? 16384
              : 8192
            : mode === 'code'
              ? 8192
              : 4096,
        },
        stream: true,
        store: false,
      });

      const seenSources = new Set<string>();
      const sources: GroundedSource[] = [];
      let streamedChars = 0;
      let ttftMs: number | null = null;

      for await (const event of stream) {
        if (clientDisconnected) break;

        if (needsSearch) {
          extractSourcesFromObject(event, seenSources, sources);
        }

        if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
          if (ttftMs === null) {
            ttftMs = Math.round(performance.now() - requestStartedAt);
          }
          streamedChars += event.delta.text.length;
          writeSse(res, { type: 'delta', text: event.delta.text });
        } else if (event.event_type === 'interaction.completed') {
          if (streamedChars === 0 && event.interaction) {
            const inter = event.interaction as {
              output_text?: string;
              steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
            };
            let fallbackText = typeof inter.output_text === 'string' ? inter.output_text : '';
            if (!fallbackText && Array.isArray(inter.steps)) {
              fallbackText = inter.steps
                .filter((s) => s.type === 'model_output')
                .flatMap((s) => (Array.isArray(s.content) ? s.content : []))
                .filter((b) => b.type === 'text' && typeof b.text === 'string')
                .map((b) => b.text as string)
                .join('');
            }
            if (fallbackText) {
              if (ttftMs === null) {
                ttftMs = Math.round(performance.now() - requestStartedAt);
              }
              writeSse(res, { type: 'delta', text: fallbackText });
            }
          }
        }
      }

      if (!clientDisconnected) {
        if (sources.length > 0) {
          writeSse(res, { type: 'sources', sources });
        }

        const totalMs = Math.round(performance.now() - requestStartedAt);
        const estimatedTurnTokens =
          estimateTokensFromText(messages.map((m) => m.content).join(' ')) +
          Math.max(1, Math.ceil(streamedChars / 4));
        if (!access.unlimitedTokens) {
          addTokensUsedToday(usageKey, estimatedTurnTokens);
        }

        writeSse(res, {
          type: 'done',
          model: routing.model,
          grounded: needsSearch,
          ttftMs: ttftMs ?? totalMs,
          totalMs,
          unlimitedTokens: access.unlimitedTokens,
          tokensUsedToday: access.unlimitedTokens ? null : getTokensUsedToday(usageKey),
        });

        // Run optional memory suggestion after sending `done` so perceived latency is untouched
        if (memoryEnabled && authedUser && lastUserMessage) {
          const suggestion = await detectMemorySuggestion(lastUserMessage, memories);
          if (suggestion && !clientDisconnected) {
            writeSse(res, { type: 'memory_suggestion', suggestion });
          }
        }
      }
    } catch (error) {
      const formatted = formatGeminiError(error);
      logEvent('error', 'chat_stream_gemini_error', {
        requestId,
        userId: authedUser?.uid || 'guest',
        model: routing.model,
        status: formatted.status,
        code: formatted.code,
        error: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300),
      });
      if (!clientDisconnected) {
        writeSse(res, {
          type: 'error',
          message: formatted.message,
          status: formatted.status,
          code: formatted.code,
          requestId,
        });
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Dedicated coding studio quick action endpoint (never executes user code)
  app.post('/api/code/action', async (req: Request, res: Response) => {
    const startedAt = performance.now();
    const requestId = String(res.locals.requestId || '');
    let authedUser: AuthenticatedUser | null = null;
    if (req.headers.authorization) {
      try {
        authedUser = await verifyBearerToken(req.headers.authorization, requestId);
      } catch (err) {
        const isUnavailable = err instanceof AuthVerificationError && err.code === 'auth_unavailable';
        res.status(isUnavailable ? 503 : 401).json({
          error:
            err instanceof Error
              ? err.message
              : 'Authentication expired. Please sign in again.',
          requestId,
        });
        return;
      }
    }

    const usageKey = getUsageKey(authedUser, req.ip);
    const access = resolveUserAccess(authedUser, usageKey);
    if (access.banned || access.blocked) {
      res.status(403).json({
        error: access.banReason || 'Your account has been suspended by an administrator.',
      });
      return;
    }
    if (enforcementState.maintenanceMode && !access.isAdmin) {
      res.status(503).json({ error: enforcementState.maintenanceMessage });
      return;
    }
    if (!access.unlimitedTokens) {
      if (!enforcementState.features.codingStudio) {
        res.status(403).json({ error: 'Coding Studio is temporarily disabled by an administrator.' });
        return;
      }
      if (access.dailyTokenLimit !== null && access.dailyTokensUsed >= access.dailyTokenLimit) {
        res.status(429).json({
          error: `Daily token allowance reached (${access.dailyTokenLimit.toLocaleString()} tokens).`,
        });
        return;
      }
    }

    const parsed = CodeActionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid code analysis request.' });
      return;
    }

    const { action, language, code, personality, userLanguage } = parsed.data;
    const prompts: Record<typeof action, string> = {
      explain: `Explain this ${language} code clearly step by step. Highlight key patterns and data flow.`,
      debug: `Carefully inspect this ${language} code for bugs, runtime crashes, edge cases, and security issues. Provide the fixed version and explain each fix.`,
      optimize: `Optimize this ${language} code for readability, performance, and maintainability. Provide the improved code and summarize what changed.`,
      review: `Do a thorough senior-level code review on this ${language} snippet covering correctness, security, readability, and best practices.`,
    };

    try {
      const interaction = await ai.interactions.create({
        model: COMPLEX_TASK_MODEL,
        system_instruction: buildSystemInstruction({
          personality,
          language: userLanguage,
          mode: 'code',
        }),
        input: `${prompts[action]}\n\n\`\`\`${language}\n${code}\n\`\`\``,
        generation_config: {
          thinking_level: 'low',
          max_output_tokens: access.unlimitedTokens ? 16384 : 6144,
        },
        store: false,
      });

      const resultText = interaction.output_text || 'No analysis returned.';
      if (!access.unlimitedTokens) {
        addTokensUsedToday(usageKey, estimateTokensFromText(code) + estimateTokensFromText(resultText));
      }

      res.json({
        result: resultText,
        model: COMPLEX_TASK_MODEL,
        totalMs: Math.round(performance.now() - startedAt),
        unlimitedTokens: access.unlimitedTokens,
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      logEvent('error', 'code_action_gemini_error', {
        requestId,
        userId: authedUser?.uid || 'guest',
        action,
        status: formatted.status,
        code: formatted.code,
        error: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300),
      });
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code, requestId });
    }
  });

  // Explicit JSON 404 for unknown /api routes (never falls through to HTML index.html)
  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.path}`,
      requestId: res.locals.requestId,
    });
  });

  app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, _next: NextFunction) => {
    const requestId = String(res.locals.requestId || '');
    const isTooLarge = err.type === 'entity.too.large' || err.status === 413;
    const isBadJson = err instanceof SyntaxError && err.status === 400;
    const status = isTooLarge ? 413 : isBadJson ? 400 : err.status && err.status >= 400 ? err.status : 500;
    logEvent(status >= 500 ? 'error' : 'warn', 'express_error', {
      requestId,
      method: req.method,
      path: req.path,
      status,
      type: err.type,
      error: err.message.slice(0, 300),
    });
    if (!res.headersSent) {
      res.status(status).json({
        error: isTooLarge
          ? 'Attached files or request payload exceeded the server limit (24 MB total).'
          : isBadJson
            ? 'Malformed JSON request body.'
            : 'Unexpected server error. Please retry.',
        requestId,
      });
    }
  });

  return app;
}
