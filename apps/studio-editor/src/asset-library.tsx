import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ANIMATION_ACTIONS, ASSET_CATEGORIES, gridSize, MAX_PNG_BYTES, MAX_PNG_EDGE } from '@sherwood/shared';
import type { AnimationAction, AssetCategory, AssetMetadata, AssetPage, StudioAsset } from '@sherwood/shared';
import { StudioError, studioRequest } from './api.js';
import { AnimationPreview, assetsPath, imagePath, SpriteSheet, useSprite } from './sprite-preview.js';
import './assets.css';

export type Navigate = (action: () => void) => void;
const categories = Object.entries(ASSET_CATEGORIES);
const failureMessage = (error: unknown) => error instanceof Error ? error.message : 'No se pudo completar la operación.';

export function AssetLibrary({ navigation }: { navigation: { current: Navigate } }) {
  const [results, setResults] = useState<AssetPage>();
  const [filter, setFilter] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [original, setOriginal] = useState<StudioAsset>();
  const [draft, setDraft] = useState<StudioAsset>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const dirty = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(original));

  useEffect(() => {
    const controller = new AbortController();
    const search = new URLSearchParams({ q: filter, page: String(page) });
    if (category) search.set('category', category);
    setResults(undefined);
    void studioRequest(`${assetsPath}?${search}`, { signal: controller.signal }).then(async (response) => {
      const data = await response.json() as AssetPage;
      if (!controller.signal.aborted) setResults(data);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failureMessage(failure));
    });
    return () => controller.abort();
  }, [filter, category, page, refresh]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); };
    navigation.current = (action) => {
      if (busy) return;
      if (dirty) setPending(() => action);
      else action();
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      navigation.current = (action) => action();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [busy, dirty, navigation]);

  useEffect(() => {
    if (pending && !dialog.current?.open) dialog.current?.showModal();
    if (!pending) dialog.current?.close();
  }, [pending]);

  function display(asset: StudioAsset) {
    setOriginal(asset);
    setDraft(asset);
    setConflict(false);
  }

  async function open(id: string) {
    setBusy(true); setError(''); setNotice('');
    try { display(await (await studioRequest(`${assetsPath}/${id}`)).json() as StudioAsset); }
    catch (failure) { setError(failureMessage(failure)); }
    finally { setBusy(false); }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const file = values.get('image');
    if (!(file instanceof File) || !file.size) { setError('Selecciona un archivo PNG.'); return; }
    if (file.size > MAX_PNG_BYTES) { setError('El archivo puede ocupar hasta 4 MiB.'); return; }
    const params = new URLSearchParams({
      name: String(values.get('name')).trim() || file.name.replace(/\.png$/i, '').slice(0, 100),
      category: String(values.get('category')),
    });
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await studioRequest(`${assetsPath}/upload?${params}`, {
        method: 'POST', headers: { 'Content-Type': 'image/png' }, body: file,
      });
      display(await response.json() as StudioAsset);
      form.reset();
      setFilter(''); setCategory(''); setPage(1); setRefresh((value) => value + 1);
      setNotice('PNG incorporado a la biblioteca.');
    } catch (failure) { setError(failureMessage(failure)); }
    finally { setBusy(false); }
  }

  async function save() {
    if (!draft) return false;
    setError(''); setNotice(''); setBusy(true);
    try {
      const response = await studioRequest(`${assetsPath}/${draft.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: draft.name, category: draft.category, revision: draft.revision, metadata: draft.metadata }),
      });
      const saved = await response.json() as StudioAsset;
      display(saved);
      setNotice(`Revisión ${saved.revision} guardada.`);
      setRefresh((value) => value + 1);
      return true;
    } catch (failure) {
      setConflict(failure instanceof StudioError && failure.status === 409);
      setError(failureMessage(failure));
      return false;
    } finally { setBusy(false); }
  }

  function leave(saveChanges: boolean) {
    const action = pending;
    if (!action) return;
    if (!saveChanges) {
      setDraft(original);
      setPending(null);
      action();
      return;
    }
    void save().then((saved) => {
      setPending(null);
      if (saved) action();
    });
  }

  return (
    <div className="asset-library">
      {notice && <p className="asset-notice" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="asset-layout">
        <div className="asset-browser">
          <form onSubmit={upload} className="asset-card">
            <fieldset disabled={busy || dirty}>
              <legend>Subir PNG</legend>
              <label>Archivo <input type="file" name="image" accept=".png,image/png" required /></label>
              <label>Nombre opcional <input name="name" maxLength={100} placeholder="Nombre del archivo por defecto" /></label>
              <label>Categoría <select name="category" defaultValue="character">
                {categories.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
              </select></label>
              <small>Hasta 4 MiB y {MAX_PNG_EDGE} píxeles por lado.</small>
              <button type="submit">Subir recurso</button>
            </fieldset>
          </form>
          <div className="asset-card">
            <label>Buscar por nombre <input value={filter} maxLength={100} onChange={(event) => {
              setFilter(event.target.value); setPage(1);
            }} /></label>
            <label>Filtrar por categoría <select value={category} onChange={(event) => {
              setCategory(event.target.value); setPage(1);
            }}>
              <option value="">Todas las categorías</option>
              {categories.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
            </select></label>
            {!results ? <p role="status">Cargando recursos…</p> : results.assets.length ? (
              <ul className="asset-results">
                {results.assets.map((item) => <li key={item.id}>
                  <button type="button" className="asset-list-item quiet" aria-pressed={draft?.id === item.id} disabled={busy}
                    onClick={() => navigation.current(() => { void open(item.id); })}>
                    <img src={imagePath(item.id, 'thumbnail')} alt="" loading="lazy" />
                    <span><strong>{item.name}</strong><small>{item.width} × {item.height} · {ASSET_CATEGORIES[item.category]}</small></span>
                  </button>
                </li>)}
              </ul>
            ) : <p>No hay recursos con estos filtros.</p>}
            {(page > 1 || results?.hasMore) && <div className="asset-row">
              <button type="button" className="quiet" disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</button>
              <button type="button" className="quiet" disabled={!results?.hasMore || page === 1000} onClick={() => setPage(page + 1)}>Siguiente</button>
            </div>}
          </div>
        </div>
        {draft ? <AssetDetail key={draft.id} asset={draft} update={setDraft} busy={busy} dirty={dirty}
          conflict={conflict} save={() => { void save(); }} reload={() => navigation.current(() => { void open(draft.id); })} />
          : <p className="asset-card">Selecciona un recurso para editar su cuadrícula y animaciones.</p>}
      </div>
      <dialog ref={dialog} className="asset-dialog" onCancel={(event) => { event.preventDefault(); setPending(null); }}>
        <h3>Cambios pendientes</h3>
        <p>Guarda la ficha antes de continuar o descarta los cambios.</p>
        <div className="asset-row">
          <button type="button" className="quiet" disabled={busy} onClick={() => setPending(null)}>Permanecer</button>
          <button type="button" className="quiet" disabled={busy} onClick={() => leave(false)}>Descartar</button>
          <button type="button" disabled={busy || conflict} onClick={() => leave(true)}>Guardar y continuar</button>
        </div>
      </dialog>
    </div>
  );
}

function AssetDetail({ asset, update, busy, dirty, conflict, save, reload }: {
  asset: StudioAsset; update: (asset: StudioAsset) => void; busy: boolean; dirty: boolean; conflict: boolean;
  save: () => void; reload: () => void;
}) {
  const { sprite, error } = useSprite(asset.id);
  const [action, setAction] = useState<AnimationAction>('idle');
  const [frameInput, setFrameInput] = useState(1);
  const metadata = asset.metadata;
  const { grid, anchor, provenance } = metadata;
  const animation = metadata.animations[action];
  const frames = animation?.frames ?? [];
  const size = gridSize(asset.width, asset.height, grid);
  const count = size.columns * size.rows;
  const frameChoice = Math.max(1, Math.min(frameInput, Math.max(1, count)));
  const validGrid = count > 0 && count <= 4096;
  const validFrames = Object.values(metadata.animations).every((item) => item?.frames.every((frame) => frame < count));

  function change(patch: Partial<AssetMetadata>) {
    update({ ...asset, metadata: { ...metadata, ...patch } });
  }

  function setAnimation(next: number[], fps = animation?.fps ?? 8, loop = animation?.loop ?? true) {
    const animations = { ...metadata.animations };
    if (next.length) animations[action] = { frames: next, fps, loop };
    else delete animations[action];
    change({ animations });
  }

  function append(frame: number) {
    if (!busy && validGrid && frame >= 0 && frame < count && frames.length < 128) setAnimation([...frames, frame]);
  }

  return (
    <form className="asset-card asset-detail" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <div className="asset-detail-header">
        <div><h3>{asset.name}</h3><p>{asset.width} × {asset.height} px · Revisión {asset.revision}{dirty ? ' · Cambios pendientes' : ''}</p></div>
        <div className="asset-row">
          {conflict && <button className="quiet" type="button" disabled={busy} onClick={reload}>Cargar revisión actual</button>}
          <button type="submit" disabled={!dirty || busy || conflict || !validGrid || !validFrames}>Guardar ficha</button>
        </div>
      </div>
      <fieldset disabled={busy}>
        <div className="asset-fields two">
          <label>Nombre <input value={asset.name} required maxLength={100}
            onChange={(event) => update({ ...asset, name: event.target.value })} /></label>
          <label>Categoría <select value={asset.category}
            onChange={(event) => update({ ...asset, category: event.target.value as AssetCategory })}>
            {categories.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select></label>
        </div>
        <div className="asset-fields">
          <h4>Cuadrícula</h4>
          <div className="asset-row">
            {[16, 32, 64].map((cell) => <button key={cell} className="quiet" type="button"
              onClick={() => change({ grid: { ...grid, width: cell, height: cell } })}>{cell} × {cell}</button>)}
          </div>
          <div className="asset-fields four">
            {([['width', 'Ancho', 1], ['height', 'Alto', 1], ['margin', 'Margen', 0], ['spacing', 'Separación', 0]] as const)
              .map(([key, label, min]) => <label key={key}>{label} <input type="number" min={min} max={MAX_PNG_EDGE}
                value={grid[key]} onChange={(event) => change({
                  grid: { ...grid, [key]: Math.max(min, Math.min(MAX_PNG_EDGE, Number(event.target.value) || min)) },
                })} /></label>)}
          </div>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {!validGrid && <p className="error" role="status">Usa una cuadrícula con entre 1 y 4096 celdas completas.</p>}
        {!validFrames && <p className="error" role="status">Quita de las animaciones los fotogramas que queden fuera de esta cuadrícula.</p>}
        <SpriteSheet asset={asset} sprite={sprite} action={action} onFrame={append} />
        <div className="asset-animation">
          <div className="asset-fields">
            <h4>Animación y anclaje</h4>
            <label>Acción <select value={action} onChange={(event) => setAction(event.target.value as AnimationAction)}>
              {ANIMATION_ACTIONS.map((item) => <option key={item}>{item}</option>)}
            </select></label>
            <div className="asset-row">
              <label>Fotograma <input type="number" min={1} max={Math.max(1, count)} value={frameChoice}
                onChange={(event) => setFrameInput(Math.floor(Number(event.target.value)) || 1)} /></label>
              <button type="button" className="quiet" disabled={!validGrid || frames.length >= 128}
                onClick={() => append(frameChoice - 1)}>Añadir fotograma</button>
            </div>
            <ol className="asset-frames" aria-label="Secuencia de fotogramas">
              {frames.map((frame, index) => <li key={index}><button type="button" className="quiet"
                aria-label={`Quitar fotograma ${frame + 1} de la posición ${index + 1}`}
                onClick={() => setAnimation(frames.filter((_, position) => position !== index))}>{frame + 1} ×</button></li>)}
            </ol>
            <div className="asset-fields two">
              <label>Fotogramas por segundo <input type="number" min={1} max={30} step="any" value={animation?.fps ?? 8}
                disabled={!frames.length} onChange={(event) => setAnimation(frames, Math.max(1, Math.min(30, Number(event.target.value) || 1)))} /></label>
              <label>Repetición <select value={animation?.loop === false ? 'once' : 'loop'}
                disabled={!frames.length} onChange={(event) => setAnimation(frames, undefined, event.target.value === 'loop')}>
                <option value="loop">En bucle</option><option value="once">Una vez</option>
              </select></label>
              {(['x', 'y'] as const).map((axis) => <label key={axis}>Anclaje {axis.toUpperCase()}
                <input type="number" step="any" min={0} max={1} value={anchor[axis]}
                  onChange={(event) => change({ anchor: { ...anchor, [axis]: Math.max(0, Math.min(1, Number(event.target.value) || 0)) } })} />
              </label>)}
            </div>
          </div>
          <AnimationPreview key={action} asset={asset} sprite={sprite} animation={animation} />
        </div>
        <h4>Procedencia</h4>
        <div className="asset-fields two">
          {([['author', 'Autor', 120], ['license', 'Licencia', 120], ['source', 'Fuente', 300]] as const)
            .map(([key, label, max]) => <label key={key}>{label} <input value={provenance[key]} maxLength={max}
              onChange={(event) => change({ provenance: { ...provenance, [key]: event.target.value } })} /></label>)}
        </div>
      </fieldset>
    </form>
  );
}
