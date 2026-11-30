/**
 * Resolves API endpoints and attaches runtime device/admin auth headers.
 * - Admin Bearer tokens live ONLY in JS memory (never localStorage/sessionStorage).
 * - Device tokens for offline field APKs are hydrated in memory from IndexedDB.
 */

function normalizeApiBaseUrl(raw: string | undefined): string {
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

const API_BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL);
const REQUIRE_ACTIVATION_BUILD = String(import.meta.env.VITE_REQUIRE_ACTIVATION || '').toLowerCase() === 'true';

let runtimeDeviceToken: string | null = null;
let runtimeAdminToken: string | null = null;

export function getApiBaseUrl(): string {
  return API_BASE_URL;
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
  return API_BASE_URL ? `${API_BASE_URL}${normalizedPath}` : normalizedPath;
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
