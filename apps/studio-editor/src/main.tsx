import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { getWorkspace, signIn, signOut, StudioError } from './api.js';
import type { Workspace } from './api.js';
import { AssetLibrary } from './asset-library.js';
import type { Navigate } from './asset-library.js';
import { MapEditor } from './map-editor.js';
import { ItemEditor } from './item-editor.js';
import { EncounterEditor } from './encounter-editor.js';
import { QuestEditor } from './quest-editor.js';
import { ClassEditor } from './class-editor.js';
import { PeoplesEditor } from './peoples-editor.js';
import './style.css';

function errorMessage(error: unknown) {
  return error instanceof StudioError ? error.message : 'No se pudo conectar con el Studio.';
}

function Login({ message, onLogin }: { message: string; onLogin: (workspace: Workspace) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    setBusy(true);
    try { onLogin(await signIn(String(form.get('email')), String(form.get('password')))); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  return (
    <main className="login">
      <header className="login-heading">
        <h1>Sherwood Studio</h1>
        <p>Acceso para el equipo de contenido.</p>
      </header>
      <section className="login-card" aria-labelledby="access-heading">
        <h2 id="access-heading">Iniciar sesión</h2>
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <label>Correo electrónico
              <input name="email" type="email" autoComplete="email" maxLength={254} required />
            </label>
            <label>Contraseña
              <input name="password" type="password" autoComplete="current-password" maxLength={128} required />
            </label>
            <button type="submit">{busy ? 'Comprobando…' : 'Entrar al Studio'}</button>
          </fieldset>
        </form>
        {(error || message) && <p className="error" role="status">{error || message}</p>}
      </section>
    </main>
  );
}

function Editor({ workspace, onLogout }: { workspace: Workspace; onLogout: () => void }) {
  const navigation = useRef<Navigate>((action) => action());
  const [section, setSection] = useState(location.hash.slice(1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [moduleId, entryId, detailId] = section.split('/');
  const current = workspace.modules.find((module) => module.id === moduleId) ?? workspace.modules[0];

  useEffect(() => {
    const update = () => setSection(location.hash.slice(1));
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  async function logout() {
    setBusy(true);
    setError('');
    try { await signOut(); onLogout(); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  return (
    <div className="editor">
      <aside className="sidebar">
        <h1>Sherwood Studio</h1>
        <nav aria-label="Módulos del editor">
          {workspace.modules.map((module) => (
            <a key={module.id} href={`#${module.id}`} aria-current={module.id === current?.id ? 'page' : undefined}
              onClick={(event) => {
                if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                if (module.id !== current?.id || entryId) navigation.current(() => {
                  history.replaceState(null, '', `#${module.id}`);
                  setSection(module.id);
                });
              }}>
              {module.title}
            </a>
          ))}
        </nav>
      </aside>
      <main className="content">
        <header className="toolbar">
          <p>{workspace.account.email} <span className="role">{workspace.account.role}</span></p>
          <button type="button" className="quiet" disabled={busy}
            onClick={() => navigation.current(() => { void logout(); })}>Cerrar sesión</button>
        </header>
        {error && <p className="error" role="status">{error}</p>}
        {current && (
          <section aria-labelledby="module-heading">
            <h2 id="module-heading">{current.title}</h2>
            <p>{current.description}</p>
            {current.id === 'assets' ? <AssetLibrary navigation={navigation} />
              : current.id === 'maps' ? <MapEditor key={section} navigation={navigation} initialId={entryId} initialZoneId={detailId}
                canPublish={workspace.account.capabilities.includes('publish')} />
              : current.id === 'items' ? <ItemEditor key={entryId ?? 'items'} navigation={navigation} initialId={entryId} />
              : current.id === 'npcs' ? <EncounterEditor key={entryId ?? 'npcs'} navigation={navigation} initialId={entryId} />
              : current.id === 'quests' ? <QuestEditor key={entryId ?? 'quests'} navigation={navigation} initialId={entryId} />
              : current.id === 'classes' ? <ClassEditor key={entryId ?? 'classes'} navigation={navigation} initialId={entryId} />
              : current.id === 'peoples' ? <PeoplesEditor navigation={navigation} />
              : <p className="empty">Las herramientas de este módulo se incorporarán en las siguientes entregas.</p>}
          </section>
        )}
      </main>
    </div>
  );
}

function Studio() {
  const [workspace, setWorkspace] = useState<Workspace>();
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void getWorkspace(controller.signal).then((value) => {
      if (!controller.signal.aborted) setWorkspace(value);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted && (!(error instanceof StudioError) || error.status !== 401)) {
        setMessage(errorMessage(error));
      }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  const authenticated = Boolean(workspace);
  useEffect(() => {
    if (!authenticated) return;
    const controller = new AbortController();
    const verify = () => {
      if (document.visibilityState !== 'visible') return;
      void getWorkspace(controller.signal).then((value) => {
        if (!controller.signal.aborted) setWorkspace(value);
      }).catch((error: unknown) => {
        if (!controller.signal.aborted && error instanceof StudioError && [401, 403].includes(error.status)) {
          setWorkspace(undefined);
          setMessage(error.message);
        }
      });
    };
    document.addEventListener('visibilitychange', verify);
    return () => {
      controller.abort();
      document.removeEventListener('visibilitychange', verify);
    };
  }, [authenticated]);

  if (loading) return <main className="loading" role="status">Comprobando tu sesión…</main>;
  if (!workspace) return <Login message={message} onLogin={setWorkspace} />;
  return <Editor workspace={workspace} onLogout={() => { setMessage('Has cerrado sesión.'); setWorkspace(undefined); }} />;
}

createRoot(document.getElementById('root')!).render(<Studio />);
