import type { Account } from '@sherwood/shared';

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

let renewal: Promise<boolean> | undefined;

export function renewSession(): Promise<boolean> {
  async function renew() {
    const current = await fetch('/api/auth/session');
    if (current.ok) return true;
    if (current.status !== 401) throw new ApiError(current.status, 'No se pudo comprobar la sesión.');
    const result = await fetch('/api/auth/refresh', { method: 'POST' });
    if (result.ok) return true;
    if (result.status === 401) return false;
    throw new ApiError(result.status, 'No se pudo renovar la sesión.');
  }
  async function renewAcrossTabs() {
    if (!navigator.locks) return renew();
    return await navigator.locks.request('sherwood:session-refresh', renew);
  }
  renewal ??= renewAcrossTabs().finally(() => { renewal = undefined; });
  return renewal;
}

export async function request<T>(path: string, method = 'GET', body?: object, authenticated = false): Promise<T> {
  const options = { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) };
  let response = await fetch(path, options);
  if (response.status === 401 && authenticated && await renewSession()) {
    response = await fetch(path, options);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => undefined) as { message?: string } | undefined;
    const fallback = response.status === 401 ? 'Tu sesión ha caducado. Vuelve a entrar.' : 'No se pudo completar la solicitud.';
    throw new ApiError(response.status, response.status < 500 ? data?.message ?? fallback : fallback);
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export const currentAccount = () => request<Account>('/api/auth/session', 'GET', undefined, true);
