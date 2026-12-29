/**
 * Centralized API & WebSocket URL resolution and structured error parsing.
 * Uses same-origin relative URLs by default so both dev and production
 * deployments hit their paired backend without hardcoding localhost.
 * Optionally supports VITE_API_BASE_URL for split-origin deployments.
 */

const rawBase =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
    ? String(import.meta.env.VITE_API_BASE_URL).trim()
    : '';

export const API_BASE_URL = rawBase.replace(/\/+$/, '');

export function resolveApiUrl(pathname: string): string {
  const normalized = pathname.startsWith('/') ? pathname : `/${pathname}`;
  if (!API_BASE_URL) return normalized;
  return `${API_BASE_URL}${normalized}`;
}

export function resolveWsUrl(pathname: string, params?: URLSearchParams): string {
  const normalized = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const query = params && params.toString() ? `?${params.toString()}` : '';

  if (API_BASE_URL) {
    try {
      const parsed = new URL(API_BASE_URL);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}${normalized}${query}`;
    } catch {
      // fall through to window.location
    }
  }

  const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${window.location.host}${normalized}${query}`;
}

export function getStatusFallbackMessage(status: number): string {
  switch (status) {
    case 400:
      return 'The request could not be processed. Please check your message or attachments.';
    case 401:
      return 'Your sign-in session expired or could not be verified. Please refresh or sign in again.';
    case 403:
      return 'Access denied for this request. Check your account permissions or restrictions.';
    case 404:
      return 'The requested AI service endpoint was not found on this server.';
    case 413:
      return 'Your message or attached files are too large. Try smaller or fewer files.';
    case 429:
      return 'Rate limit or daily token quota reached. Please wait a moment and try again.';
    case 502:
    case 504:
      return 'The AI server is temporarily unreachable. Please retry in a few seconds.';
    case 503:
      return 'The AI service is temporarily unavailable or under maintenance.';
    default:
      if (status >= 500) {
        return `Server error (${status}). Please try again in a moment.`;
      }
      return `Request failed with status ${status}.`;
  }
}

export interface ParsedApiError {
  status: number;
  message: string;
  requestId?: string;
}

/**
 * Safely reads an error message from any Response (JSON, plain text, or HTML proxy page)
 * so real HTTP statuses and server reasons are never swallowed as a generic "Request failed.".
 */
export async function parseApiError(res: Response): Promise<ParsedApiError> {
  const requestId = res.headers.get('x-request-id') || undefined;
  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      status: res.status,
      message: getStatusFallbackMessage(res.status),
      requestId,
    };
  }

  if (contentType.includes('application/json') || rawText.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawText) as { error?: string; message?: string; requestId?: string };
      const msg =
        (typeof parsed.error === 'string' && parsed.error.trim()) ||
        (typeof parsed.message === 'string' && parsed.message.trim()) ||
        '';
      if (msg) {
        return {
          status: res.status,
          message: msg,
          requestId: parsed.requestId || requestId,
        };
      }
    } catch {
      // fall through to status fallback
    }
  }

  const trimmed = rawText.trim();
  const isHtml = trimmed.startsWith('<!') || trimmed.toLowerCase().includes('<html');
  if (!isHtml && trimmed.length > 0 && trimmed.length <= 220) {
    return { status: res.status, message: trimmed, requestId };
  }

  return {
    status: res.status,
    message: getStatusFallbackMessage(res.status),
    requestId,
  };
}

/**
 * Fetches an API endpoint with optional Firebase ID token.
 * If the server responds with 401 and a token was sent, automatically forces a single
 * token refresh and retries once to recover stale sessions across devices.
 */
export async function apiFetchWithAuthRetry(params: {
  path: string;
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> };
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
}): Promise<Response> {
  const { path, init, getIdToken } = params;
  const url = resolveApiUrl(path);

  const firstToken = await getIdToken(false);
  const firstHeaders: Record<string, string> = { ...(init.headers || {}) };
  if (firstToken) {
    firstHeaders.Authorization = `Bearer ${firstToken}`;
  }

  const credentialsMode: RequestCredentials = API_BASE_URL ? 'omit' : 'same-origin';

  const runFetch = async (headers: Record<string, string>) => {
    try {
      return await fetch(url, {
        ...init,
        headers,
        credentials: credentialsMode,
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      throw new Error(
        'Could not reach the FUN AI server. Check your internet connection and retry.'
      );
    }
  };

  const firstRes = await runFetch(firstHeaders);

  if (firstRes.status === 401 && firstToken) {
    const refreshedToken = await getIdToken(true);
    if (refreshedToken && refreshedToken !== firstToken) {
      const retryHeaders: Record<string, string> = { ...(init.headers || {}) };
      retryHeaders.Authorization = `Bearer ${refreshedToken}`;
      return runFetch(retryHeaders);
    }
  }

  return firstRes;
}
