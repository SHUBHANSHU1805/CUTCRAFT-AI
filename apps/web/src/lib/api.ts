import type { ApiResponse } from '@cutcraft/shared';

const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';

export function getStoredToken(): string | null {
  return localStorage.getItem('cutcraft_token');
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem('cutcraft_token', token);
  } else {
    localStorage.removeItem('cutcraft_token');
  }
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const payload = (await response.json().catch(() => null)) as ApiResponse<T> | null;

  if (!response.ok || !payload || !payload.success) {
    const code = payload && !payload.success ? payload.error.code : 'REQUEST_FAILED';
    const message =
      payload && !payload.success ? payload.error.message : `Request failed (${response.status})`;
    throw new ApiClientError(response.status, code, message);
  }

  return payload.data;
}
