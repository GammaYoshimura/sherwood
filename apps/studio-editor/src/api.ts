import type { StudioAccount, StudioModule } from '@sherwood/shared';

export interface Workspace {
  account: StudioAccount;
  modules: StudioModule[];
}

export class StudioError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const WORKSPACE = '/api/studio/workspace';
const AUTH = '/api/studio/auth';

async function ensureOk(response: Response) {
  if (response.ok) return response;
  const data = await response.json().catch(() => undefined) as { message?: string } | undefined;
  throw new StudioError(response.status, response.status < 500 && data?.message
    ? data.message
    : 'No se pudo completar la solicitud.');
}

export async function getWorkspace(signal?: AbortSignal): Promise<Workspace> {
  async function load() {
    let response = await fetch(WORKSPACE, { signal });
    if (response.status === 401) {
      await ensureOk(await fetch(`${AUTH}/refresh`, { method: 'POST', signal }));
      response = await fetch(WORKSPACE, { signal });
    }
    return (await ensureOk(response)).json() as Promise<Workspace>;
  }
  if (!navigator.locks) return load();
  return await navigator.locks.request('sherwood:studio-session', load);
}

export async function signIn(email: string, password: string) {
  await ensureOk(await fetch(`${AUTH}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  }));
  return getWorkspace();
}

export async function signOut() {
  await ensureOk(await fetch(`${AUTH}/logout`, { method: 'POST' }));
}

export async function studioRequest(path: string, init?: RequestInit): Promise<Response> {
  let response = await fetch(path, init);
  if (response.status === 401) {
    await getWorkspace(init?.signal ?? undefined);
    response = await fetch(path, init);
  }
  return ensureOk(response);
}
