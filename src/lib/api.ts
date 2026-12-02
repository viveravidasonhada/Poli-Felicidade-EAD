import { supabase, isSupabaseConfigured } from './supabase';

let activeAccessToken: string | null = null;

export function setActiveAuthToken(token: string | null) {
  activeAccessToken = token || null;
}

export function getStoredAuthToken(): string | null {
  return activeAccessToken;
}

async function resolveBearerToken(): Promise<string | null> {
  if (activeAccessToken) return activeAccessToken;
  if (isSupabaseConfigured) {
    try {
      const { data } = await supabase.auth.getSession();
      const sessionToken = data?.session?.access_token || null;
      if (sessionToken) {
        activeAccessToken = sessionToken;
        return sessionToken;
      }
    } catch {
      // ignore session lookup failure
    }
  }
  return null;
}

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code?: string;
  public readonly details?: Record<string, any>;

  constructor(message: string, statusCode: number, code?: string, details?: Record<string, any>) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export async function apiFetch<T = any>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});

  if (!headers.has('Authorization')) {
    const token = await resolveBearerToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json().catch(() => ({}))
    : await response.text().catch(() => '');

  if (!response.ok) {
    const errMsg =
      typeof data === 'object' && data !== null
        ? data.error || data.message || `Erro na requisição (${response.status})`
        : `Erro na requisição (${response.status})`;
    const errCode = typeof data === 'object' && data !== null ? data.code : undefined;
    const errDetails =
      typeof data === 'object' && data !== null && typeof data.details === 'object' && data.details !== null
        ? data.details
        : undefined;
    throw new ApiError(errMsg, response.status, errCode, errDetails);
  }

  return data as T;
}
