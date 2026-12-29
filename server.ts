import 'dotenv/config';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { performance } from 'perf_hooks';
import express, { type Request, type Response, type NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { Modality, type LiveServerMessage } from '@google/genai';
import {
  ai,
  buildSystemInstruction,
  extractSourcesFromObject,
  isCreatorIdentityQuery,
  liveAi,
  selectOptimalModel,
  shouldAutoSearch,
  type GroundedSource,
} from './server/gemini';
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
} from './src/shared/config';
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_PRIVATE_CONFIG,
  DEFAULT_PUBLIC_CONFIG,
  type AppFeatureFlags,
  type UserAccountStatus,
  type UserRestriction,
} from './src/shared/types';

// Resolve module directory safely across dev and bundled/compiled production runs
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));

// Structured server logger (never logs API keys, bearer tokens, or full user prompts)
function logEvent(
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

// Load Firebase projectId from env or firebase-applet-config.json (no IAM required for verifyIdToken)
let firebaseProjectId =
  process.env.FIREBASE_PROJECT_ID?.trim() ||
  process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
  process.env.GCLOUD_PROJECT?.trim() ||
  '';

const candidateConfigPaths = [
  path.resolve(process.cwd(), 'firebase-applet-config.json'),
  path.resolve(SERVER_DIR, 'firebase-applet-config.json'),
  path.resolve(SERVER_DIR, '..', 'firebase-applet-config.json'),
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

const adminApp =
  firebaseProjectId && firebaseProjectId !== 'remixed-project-id'
    ? getApps().length
      ? getApp()
      : initializeApp({ projectId: firebaseProjectId })
    : null;

if (!adminApp) {
  logEvent('warn', 'firebase_admin_not_initialized', {
    reason: 'Missing valid Firebase projectId. Authenticated bearer tokens cannot be verified.',
  });
}

interface AuthenticatedUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

class AuthVerificationError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'AuthVerificationError';
    this.code = code;
  }
}

async function verifyBearerToken(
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
    logEvent('error', 'auth_verify_unavailable', { requestId, reason: 'adminApp is null' });
    throw new AuthVerificationError(
      'auth_unavailable',
      'Server authentication verifier is temporarily unavailable.'
    );
  }
  try {
    const decoded = await getAdminAuth(adminApp).verifyIdToken(token);
    return {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: Boolean(decoded.email_verified),
    };
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        ? err.code
        : 'auth/invalid-token';
    const message = err instanceof Error ? err.message : 'Token verification failed';
    logEvent('warn', 'auth_token_verify_failed', { requestId, code, message });
    throw new AuthVerificationError(
      code,
      code === 'auth/id-token-expired'
        ? 'Your sign-in session expired. Please refresh or sign in again.'
        : 'Authentication token could not be verified. Please sign in again.'
    );
  }
}

// Compute allowed origins for strict CORS (no wildcard credentials)
function buildAllowedOrigins(): Set<string> {
  const allowed = new Set<string>();
  const addOrigin = (raw?: string | null) => {
    if (!raw) return;
    const trimmed = raw.trim().replace(/\/+$/, '');
    if (!trimmed) return;
    try {
      const u = new URL(trimmed);
      allowed.add(u.origin);
    } catch {
      // ignore invalid origin strings
    }
  };
  addOrigin(process.env.APP_URL);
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

const enforcementState: ServerEnforcementState = {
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

function getUsageKey(authedUser: AuthenticatedUser | null, reqIp?: string): string {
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
  // Opportunistic cleanup so map stays small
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

interface ResolvedAccess {
  isAdmin: boolean;
  unlimitedTokens: boolean;
  banned: boolean;
  blocked: boolean;
  banReason: string;
  restrictions: UserRestriction[];
  dailyTokensUsed: number;
  dailyTokenLimit: number | null;
}

function resolveUserAccess(authedUser: AuthenticatedUser | null, usageKey: string): ResolvedAccess {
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

const VoiceNameSchema = z.enum(['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Aoede']);

function formatGeminiError(error: unknown): { status: number; code: string; message: string } {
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
      message: 'GEMINI_API_KEY is not configured on the server. Add it in Settings → Secrets.',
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
      message: 'Gemini API key was rejected or lacks permission. Verify GEMINI_API_KEY in Settings → Secrets.',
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
          if (!kind) continue;
          const cleanBase64 = att.base64Data.includes(',')
            ? att.base64Data.split(',')[1]
            : att.base64Data;

          const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
          if (approxBytes > SCHEMA_LIMITS.maxUploadBytes) continue;

          if (kind === 'image') {
            contentBlocks.push({
              type: 'image',
              mime_type: att.mimeType,
              data: cleanBase64,
            });
          } else if (kind === 'pdf') {
            contentBlocks.push({
              type: 'document',
              mime_type: 'application/pdf',
              data: cleanBase64,
            });
          } else {
            const decodedText = Buffer.from(cleanBase64, 'base64').toString('utf-8').slice(0, 32000);
            contentBlocks.push({
              type: 'text',
              text: `\n\n--- Attached file: ${att.name} (${att.mimeType}) ---\n\`\`\`\n${decodedText}\n\`\`\`\n`,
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

async function detectMemorySuggestion(userText: string, existingMemories: string[]) {
  const trimmed = userText.trim();
  if (trimmed.length < 18 || trimmed.length > 1500) return null;
  if (isCreatorIdentityQuery(trimmed)) return null;

  const memoryHints = [
    'my name is',
    'mera naam',
    'i am building',
    'i work on',
    'my project',
    'i prefer',
    'always respond',
    'always reply',
    'remember that',
    'yaad rakh',
    'mein rehta',
    'i live in',
    'i study',
    'favorite',
    'favourite',
    'birthday',
    'phone number',
    'my email',
    'my goal is',
    'tech stack',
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

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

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

  // Strict allowlist CORS middleware for dev, preview, and configured production domains
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const hostHeader = typeof req.headers.host === 'string' ? req.headers.host : undefined;
    if (origin && isOriginAllowed(origin, hostHeader)) {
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
      });
      res.status(403).json({ error: 'Origin is not permitted by CORS policy.' });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '24mb' }));

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { xForwardedForHeader: false, trustProxy: false },
    keyGenerator: (req) => {
      // Hash auth header token tail so multiple accounts behind one NAT/Wi-Fi never collide
      const authHeader = req.headers.authorization;
      if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ') && authHeader.length > 20) {
        return `tok:${crypto.createHash('sha256').update(authHeader).digest('hex').slice(0, 16)}`;
      }
      return `ip:${req.ip || req.socket.remoteAddress || 'unknown'}`;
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
        error: 'GEMINI_API_KEY is not configured. Add it in Settings → Secrets.',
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
      res.status(503).json({
        error: enforcementState.maintenanceMessage || 'FUN AI is temporarily under maintenance.',
      });
      return;
    }

    if (!access.unlimitedTokens) {
      if (access.restrictions.includes('mute_chat')) {
        res.status(403).json({
          error: 'Chat messaging is currently restricted on your account.',
        });
        return;
      }
      if (access.dailyTokenLimit !== null && access.dailyTokensUsed >= access.dailyTokenLimit) {
        res.status(429).json({
          error: `Daily token allowance reached (${access.dailyTokenLimit.toLocaleString()} tokens).`,
        });
        return;
      }
    }

    if (attachments.length > 0 && !access.unlimitedTokens) {
      if (!enforcementState.features.fileUploads || access.restrictions.includes('disable_uploads')) {
        res.status(403).json({ error: 'File uploads are currently disabled for your account.' });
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

  // HTTP server & independent WebSocket bridge for Gemini Live API voice
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const reqUrl = new URL(req.url || '/ws/live', 'http://localhost');
    const token = reqUrl.searchParams.get('token') || '';
    const requestedVoice = reqUrl.searchParams.get('voice') || 'Zephyr';
    const personality = (reqUrl.searchParams.get('personality') || 'balanced') as
      | 'friendly'
      | 'savage'
      | 'serious'
      | 'balanced';
    const language = (reqUrl.searchParams.get('language') || 'auto') as
      | 'auto'
      | 'en'
      | 'hi'
      | 'hinglish';

    let wsUser: AuthenticatedUser | null = null;
    if (token) {
      try {
        wsUser = await verifyBearerToken(`Bearer ${token}`, 'ws_live');
      } catch (err) {
        logEvent('warn', 'ws_auth_failed', {
          code: err instanceof AuthVerificationError ? err.code : 'unknown',
          error: err instanceof Error ? err.message : String(err),
        });
        clientWs.send(
          JSON.stringify({
            type: 'error',
            message:
              err instanceof Error
                ? err.message
                : 'Invalid or expired session token. Please sign in again.',
          })
        );
        clientWs.close(1008, 'Unauthorized');
        return;
      }
    }

    const wsAccess = resolveUserAccess(wsUser, getUsageKey(wsUser, req.socket.remoteAddress));
    if (wsAccess.banned || wsAccess.blocked) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          message: wsAccess.banReason || 'Your account has been suspended by an administrator.',
        })
      );
      clientWs.close(1008, 'Account suspended');
      return;
    }
    if (enforcementState.maintenanceMode && !wsAccess.isAdmin) {
      clientWs.send(JSON.stringify({ type: 'error', message: enforcementState.maintenanceMessage }));
      clientWs.close(1013, 'Maintenance mode');
      return;
    }
    if (!wsAccess.unlimitedTokens) {
      if (!enforcementState.features.voiceChat || wsAccess.restrictions.includes('disable_voice')) {
        clientWs.send(
          JSON.stringify({ type: 'error', message: 'Voice chat is currently restricted.' })
        );
        clientWs.close(1008, 'Voice disabled');
        return;
      }
    }

    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          message: 'GEMINI_API_KEY is not configured on the server. Add it in Settings → Secrets.',
        })
      );
      clientWs.close(1011, 'Missing API key');
      return;
    }

    const safeVoice = VoiceNameSchema.safeParse(requestedVoice).success
      ? requestedVoice
      : 'Zephyr';
    const safePersonality = ['friendly', 'savage', 'serious', 'balanced'].includes(personality)
      ? personality
      : 'balanced';
    const safeLanguage = ['auto', 'en', 'hi', 'hinglish'].includes(language) ? language : 'auto';

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosed = false;

    const sendSafe = (payload: Record<string, unknown>) => {
      if (!isClosed && clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
      sendSafe({ type: 'status', status: 'connecting' });

      session = await liveAi.live.connect({
        model: LIVE_VOICE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: buildSystemInstruction({
            personality: safePersonality,
            language: safeLanguage,
            mode: 'chat',
            isVoice: true,
          }),
        },
        callbacks: {
          onopen: () => {
            sendSafe({ type: 'status', status: 'connected', voice: safeVoice });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              sendSafe({ type: 'inputTranscript', text: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              sendSafe({ type: 'outputTranscript', text: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendSafe({ type: 'audio', data: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              sendSafe({ type: 'interrupted' });
            }
            if (content?.turnComplete) {
              sendSafe({ type: 'turnComplete' });
            }
          },
          onerror: (err: unknown) => {
            const msg = err instanceof Error ? err.message : 'Live voice session error.';
            sendSafe({ type: 'error', message: msg });
          },
          onclose: () => {
            sendSafe({ type: 'status', status: 'closed' });
          },
        },
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      sendSafe({ type: 'error', message: formatted.message });
      clientWs.close(1011, 'Live connection failed');
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session || isClosed) return;
      try {
        const data = JSON.parse(raw.toString()) as { type?: string; audio?: string; text?: string };
        if (data.type === 'audio' && typeof data.audio === 'string') {
          session.sendRealtimeInput({
            audio: { data: data.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (data.type === 'text' && typeof data.text === 'string' && data.text.trim()) {
          session.sendRealtimeInput({ text: data.text.slice(0, 1000) });
        }
      } catch {
        // Ignore malformed frames
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      try {
        session?.close();
      } catch {
        // Already closed
      }
    });

    clientWs.on('error', () => {
      isClosed = true;
      try {
        session?.close();
      } catch {
        // Already closed
      }
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`FUN AI server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FUN AI server:', err);
  process.exit(1);
});
