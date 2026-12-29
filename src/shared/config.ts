/**
 * Central model, identity, personality, and voice configuration for FUN AI.
 * Shared across server and client so model routing stays in one place.
 */

export const APP_IDENTITY = {
  name: 'FUN AI',
  creator: 'Milan Acharya',
  aiProvider: 'Google Gemini',
} as const;

export type ModelId = 'gemini-helium' | 'gemini-3.5-flash-lite';

export interface ModelConfig {
  id: ModelId;
  label: string;
  tagline: string;
  speed: 'Fast' | 'Balanced';
}

export const FUN_AI_MODELS: readonly ModelConfig[] = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Fast (Auto-route)',
    tagline: 'Lowest latency for everyday chat; auto-upgrades complex code & search',
    speed: 'Fast',
  },
  {
    id: 'gemini-helium',
    label: 'Smart (Helium)',
    tagline: 'Full reasoning depth for every turn, architecture, and analysis',
    speed: 'Balanced',
  },
] as const;

export const FAST_CHAT_MODEL: ModelId = 'gemini-3.5-flash-lite';
export const COMPLEX_TASK_MODEL: ModelId = 'gemini-helium';
export const DEFAULT_MODEL_ID: ModelId = FAST_CHAT_MODEL;
export const LIVE_VOICE_MODEL = 'gemini-4-live';

export const ALLOWED_MODEL_IDS: readonly string[] = FUN_AI_MODELS.map((m) => m.id);

export type PersonalityMode = 'friendly' | 'savage' | 'serious' | 'balanced';
export type LanguagePreference = 'auto' | 'en' | 'hi' | 'hinglish';
export type ChatMode = 'chat' | 'code' | 'search';
export type VoiceName = 'Zephyr' | 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Aoede';

export const PERSONALITY_OPTIONS: ReadonlyArray<{
  id: PersonalityMode;
  label: string;
  description: string;
  sample: string;
}> = [
  {
    id: 'balanced',
    label: 'Professional (Default)',
    description: 'Clear, intelligent, respectful, with light humor when appropriate.',
    sample: 'Here is a clean, practical way to approach it.',
  },
  {
    id: 'friendly',
    label: 'Friendly',
    description: 'Warm, approachable, and encouraging without excessive slang.',
    sample: 'Bilkul, let us work through this step by step.',
  },
  {
    id: 'savage',
    label: 'Playfully Witty',
    description: 'Sharp, light roasting when invited, backed by honest advice.',
    sample: 'Solid idea — now let us give the execution a bit more structure.',
  },
  {
    id: 'serious',
    label: 'Concise & Formal',
    description: 'Strictly structured, technical, and direct.',
    sample: 'Below are the trade-offs, constraints, and recommended steps.',
  },
];

export const LANGUAGE_OPTIONS: ReadonlyArray<{
  id: LanguagePreference;
  label: string;
}> = [
  { id: 'auto', label: 'Auto-match user' },
  { id: 'en', label: 'English' },
  { id: 'hinglish', label: 'Hinglish' },
  { id: 'hi', label: 'Hindi (हिंदी)' },
];

export const VOICE_OPTIONS: ReadonlyArray<{
  id: VoiceName;
  label: string;
  tone: string;
}> = [
  { id: 'Zephyr', label: 'Zephyr', tone: 'Clear & balanced' },
  { id: 'Puck', label: 'Puck', tone: 'Lively & natural' },
  { id: 'Charon', label: 'Charon', tone: 'Calm & steady' },
  { id: 'Kore', label: 'Kore', tone: 'Warm & articulate' },
  { id: 'Fenrir', label: 'Fenrir', tone: 'Crisp & direct' },
  { id: 'Aoede', label: 'Aoede', tone: 'Smooth & expressive' },
];

// Blueprint-synchronized validation constants
export const SCHEMA_LIMITS = {
  idMaxLength: 128,
  idPattern: /^[a-zA-Z0-9_\-]+$/,
  displayNameMaxLength: 120,
  emailMaxLength: 254,
  photoURLMaxLength: 1000,
  conversationTitleMaxLength: 140,
  previewMaxLength: 200,
  messageContentMaxLength: 60000,
  memoryContentMaxLength: 500,
  maxSources: 20,
  maxAttachments: 5,
  maxUploadBytes: 10 * 1024 * 1024, // 10 MB
} as const;

// Primary Admin & Unlimited Token account
export const ADMIN_EMAIL = 'milanofficial27072006@gmail.com';
export const UNLIMITED_TOKEN_EMAILS: readonly string[] = [ADMIN_EMAIL];

export function isAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === ADMIN_EMAIL);
}

export function hasUnlimitedTokensEmail(email?: string | null): boolean {
  return Boolean(email && UNLIMITED_TOKEN_EMAILS.includes(email.trim().toLowerCase()));
}

export type PremiumTierId = 'free' | 'plus' | 'pro' | 'business';

export interface PremiumPlan {
  id: PremiumTierId;
  name: string;
  badge?: string;
  priceInr: number;
  billingLabel: string;
  tagline: string;
  tokenAllowance: string;
  highlighted?: boolean;
  features: string[];
  ctaLabel: string;
}

export const PREMIUM_PLANS: readonly PremiumPlan[] = [
  {
    id: 'free',
    name: 'Standard',
    priceInr: 0,
    billingLabel: 'Free forever',
    tagline: 'Essential everyday conversations, coding help, and classic games.',
    tokenAllowance: '25,000 tokens / day',
    features: [
      'Fast AI chat in English, Hindi & Hinglish',
      'Standard web search grounding',
      'Basic Coding Assistant actions',
      '6 playable games & local progress',
      'Limited persistent memory entries',
      'Standard response priority',
    ],
    ctaLabel: 'Current Plan',
  },
  {
    id: 'plus',
    name: 'Plus',
    badge: 'Essential VIP',
    priceInr: 399,
    billingLabel: 'per month',
    tagline: 'Expanded daily power, faster routing, and deeper memory for individuals.',
    tokenAllowance: '250,000 tokens / day',
    features: [
      '10× higher daily token allowance',
      'Priority Fast & Smart model routing',
      'Extended conversation memory (100+ items)',
      'Up to 25 MB document & code uploads',
      'Full Coding Assistant review suite',
      'Early access to new arcade games',
      'Cloud-synced stats & achievements',
    ],
    ctaLabel: 'Coming Soon',
  },
  {
    id: 'pro',
    name: 'Pro',
    badge: 'Most Popular',
    priceInr: 699,
    billingLabel: 'per month',
    tagline: 'Full creative & engineering velocity with real-time voice and deep search.',
    tokenAllowance: '1,000,000 tokens / day',
    highlighted: true,
    features: [
      'Everything in Plus, plus 4× more tokens',
      'Unrestricted Smart (Helium) deep reasoning',
      'Extended live voice sessions (all voices)',
      'Deep multi-source real-time web research',
      'Priority zero-queue response speed',
      'Unlimited persistent memory vault',
      'Custom personality & system instructions',
      'Export chats as PDF, Markdown & JSON',
    ],
    ctaLabel: 'Coming Soon',
  },
  {
    id: 'business',
    name: 'Business',
    badge: 'Executive VIP',
    priceInr: 1099,
    billingLabel: 'per month',
    tagline: 'Maximum intelligence, team governance, and dedicated VIP concierge support.',
    tokenAllowance: '3,000,000 tokens / day',
    features: [
      'Everything in Pro with enterprise capacity',
      'Dedicated VIP throughput & peak uptime',
      'Shared team workspaces & role controls',
      'Advanced audit logs & data governance',
      'Bulk file & repository-scale code review',
      'Custom branding & API access (preview)',
      'Priority human concierge support',
      'Early access to beta AI capabilities',
    ],
    ctaLabel: 'Coming Soon',
  },
] as const;

export const PREMIUM_COMPARISON_ROWS: ReadonlyArray<{
  feature: string;
  free: string;
  plus: string;
  pro: string;
  business: string;
}> = [
  { feature: 'Daily Token Allowance', free: '25K', plus: '250K', pro: '1M', business: '3M' },
  { feature: 'Smart Reasoning Model', free: 'Auto only', plus: 'Priority', pro: 'Full Access', business: 'Dedicated' },
  { feature: 'Live Voice Sessions', free: 'Standard', plus: 'Extended', pro: 'Priority HD', business: 'Unlimited Team' },
  { feature: 'Web Search Grounding', free: 'Basic', plus: 'Enhanced', pro: 'Deep Research', business: 'Enterprise' },
  { feature: 'File & PDF Uploads', free: '10 MB', plus: '25 MB', pro: '50 MB', business: '100 MB' },
  { feature: 'Persistent Memory Vault', free: '25 items', plus: '100 items', pro: 'Unlimited', business: 'Shared Vault' },
  { feature: 'Custom Instructions', free: '—', plus: 'Included', pro: 'Multiple Profiles', business: 'Org Templates' },
  { feature: 'Response Speed Tier', free: 'Standard', plus: 'Fast Lane', pro: 'Zero-Queue', business: 'Dedicated VIP' },
  { feature: 'Data Export (MD/PDF/JSON)', free: '—', plus: 'Markdown', pro: 'All Formats', business: 'Bulk + Audit' },
  { feature: 'Support Level', free: 'Community', plus: 'Email', pro: 'Priority', business: 'VIP Concierge' },
];

