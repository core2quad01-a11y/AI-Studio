/**
 * Resolves API endpoints and attaches runtime device/admin auth headers.
 * - Admin Bearer tokens live ONLY in JS memory (never localStorage/sessionStorage).
 * - Device tokens for offline field APKs are hydrated in memory from IndexedDB.
 * - Optional runtime Cloud Server URL override allows an installed APK to switch
 *   from a private preview URL to a public Cloud Run / Render / Railway URL without rebuilding.
 */

const CUSTOM_API_BASE_STORAGE_KEY = 'apr_custom_api_base_url';

export function normalizeApiBaseUrl(raw: string | undefined | null): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

/**
 * AI Studio preview URLs (`ais-dev-*.run.app` and `ais-pre-*.run.app`) are behind
 * Google's browser login / `/__cookie_check.html` redirect gateway, which blocks
 * native Android/iOS APK `fetch()` calls with 302 + missing CORS headers.
 */
export function isAiStudioPrivatePreviewUrl(raw: string | undefined | null): boolean {
  const normalized = normalizeApiBaseUrl(raw);
  if (!normalized) return false;
  try {
    const {hostname} = new URL(normalized);
    return /^ais-(dev|pre)-[a-z0-9-]+\.us-west1\.run\.app$/i.test(hostname) ||
      /^ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(hostname);
  } catch {
    return false;
  }
}

const BUILD_API_BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL);
const REQUIRE_ACTIVATION_BUILD = String(import.meta.env.VITE_REQUIRE_ACTIVATION || '').toLowerCase() === 'true';

let runtimeApiBaseOverride: string | null = null;
try {
  if (typeof window !== 'undefined' && window.localStorage) {
    const stored = normalizeApiBaseUrl(window.localStorage.getItem(CUSTOM_API_BASE_STORAGE_KEY));
    if (stored) {
      runtimeApiBaseOverride = stored;
    }
  }
} catch {
  // Storage blocked
}

let runtimeDeviceToken: string | null = null;
let runtimeAdminToken: string | null = null;

export function getApiBaseUrl(): string {
  return runtimeApiBaseOverride || BUILD_API_BASE_URL;
}

export function setRuntimeApiBaseUrl(url: string | null): string {
  const normalized = normalizeApiBaseUrl(url);
  runtimeApiBaseOverride = normalized || null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (normalized) {
        window.localStorage.setItem(CUSTOM_API_BASE_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(CUSTOM_API_BASE_STORAGE_KEY);
      }
    }
  } catch {
    // Storage blocked
  }
  return getApiBaseUrl();
}

export function isActivationBuildRequired(): boolean {
  return REQUIRE_ACTIVATION_BUILD;
}

export function setRuntimeDeviceToken(token: string | null): void {
  runtimeDeviceToken = token && token.trim() ? token.trim() : null;
}

export function getRuntimeDeviceToken(): string | null {
  return runtimeDeviceToken;
}

export function setRuntimeAdminToken(token: string | null): void {
  runtimeAdminToken = token && token.trim() ? token.trim() : null;
}

export function getRuntimeAdminToken(): string | null {
  return runtimeAdminToken;
}

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function buildApiHeaders(extra?: Record<string, string>, includeAdmin = false): Record<string, string> {
  const headers: Record<string, string> = {...(extra || {})};
  if (runtimeDeviceToken) {
    headers['X-Device-Token'] = runtimeDeviceToken;
  }
  if (includeAdmin && runtimeAdminToken) {
    headers.Authorization = `Bearer ${runtimeAdminToken}`;
  }
  return headers;
}
