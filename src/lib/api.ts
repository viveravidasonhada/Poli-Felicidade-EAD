export function getStoredAuthToken(): string | null {
  try {
    return localStorage.getItem('ead_token') || localStorage.getItem('sb_auth_token') || null;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code?: string;

  constructor(message: string, statusCode: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export async function apiFetch<T = any>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredAuthToken();
  const headers = new Headers(options.headers || {});

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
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
    throw new ApiError(errMsg, response.status, errCode);
  }

  return data as T;
}
