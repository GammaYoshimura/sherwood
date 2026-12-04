import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { frameRect, gridSize, lootDocument, NPC_BEHAVIORS, NPC_FACTIONS, npcDocument, simulateLoot } from '@sherwood/shared';
import type { AssetPage, EncounterDraft, ItemPage, ItemSummary, LootDocument, LootEntry, NpcDocument, StudioAsset } from '@sherwood/shared';
import type { Navigate } from './asset-library.js';
import { studioRequest } from './api.js';
import { encounterError, encounterRows, lootPath, lootRows, npcPath, useDirectory } from './encounter-data.js';
import type { LootDraft } from './encounter-data.js';
import { assetsPath, useSprite } from './sprite-preview.js';
import './encounters.css';

const npcNew = (): NpcDocument => ({
  name: '', title: '', greeting: 'Saludos, viajero.', sprite: null, faction: 'friendly', level: 1, health: 30, mana: 0, attack: 0, armor: 0,
  attackRange: 1, chaseSeconds: 15, returnSpeed: 3,
  behavior: { kind: 'stationary' }, retired: false, lootId: null,
});
const lootNew = (): LootDocument => ({ name: '', entries: [] });
const assetRows = (data: unknown) => { const { assets, hasMore } = data as AssetPage; return { rows: assets, hasMore }; };
const itemRows = (data: unknown) => { const { items, hasMore } = data as ItemPage; return { rows: items, hasMore }; };
const factionRules = {
  friendly: 'Aliado. Permanece amistoso ante el jugador.',
  neutral: 'Neutral. Puede responder si recibe un ataque.',
  hostile: 'Enemigo. El comportamiento decide cuándo empieza a perseguir.',
};
const options = (values: Record<string, string>) => Object.entries(values).map(([key, name]) => <option key={key} value={key}>{name}</option>);

type EditContent<T> = (value: T, set: (value: T) => void, id?: string) => ReactNode;
type Parse<T> = (value: unknown) => { success: true; data: T } | { success: false; error: { issues: { message: string }[] } };

export function CatalogEditor<T extends { name: string }>({ path, make, parse, render, navigation, label, describe, initialId, onSaved }: {
  path: string; make: () => T; parse: Parse<T>; render: EditContent<T>; navigation: { current: Navigate };
  label: string; describe: (document: T) => string;
  initialId?: string; onSaved?: () => void;
}) {
  const [draft, setDraft] = useState<T>();
  const [current, setCurrent] = useState<EncounterDraft<T>>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState('');
  const catalog = useDirectory(path, encounterRows<T>, refresh);
  const dirty = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(current?.document ?? make()));
  useEffect(() => {
    if (initialId) void request(`${path}/${initialId}`);
  }, [initialId, path]);
  useEffect(() => {
    const guard: Navigate = (action) => {
      if (!busy && (!dirty || window.confirm('¿Descartar los cambios sin guardar?'))) action();
    };
    const unload = (event: BeforeUnloadEvent) => { if (dirty || busy) event.preventDefault(); };
    navigation.current = guard;
    window.addEventListener('beforeunload', unload);
    return () => {
      if (navigation.current === guard) navigation.current = (action) => action();
      window.removeEventListener('beforeunload', unload);
    };
  }, [busy, dirty, navigation]);

  async function request(endpoint: string, init?: RequestInit) {
    setBusy(true); setError(''); setStatus('');
    try {
      const record = await (await studioRequest(endpoint, init)).json() as EncounterDraft<T>;
      setCurrent(record); setDraft(record.document);
      if (init) {
        setRefresh((value) => value + 1); setStatus('Borrador guardado.'); onSaved?.();
      }
    } catch (failure) { setError(encounterError(failure)); }
    finally { setBusy(false); }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validated = parse(draft);
    if (!validated.success) { setError(validated.error.issues[0]?.message ?? 'Revisa el borrador.'); return; }
    const body = current ? { revision: current.revision, document: validated.data } : validated.data;
    void request(current ? `${path}/${current.id}` : path, {
      method: current ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  }
  const matches = catalog.items?.filter(({ document }) => document.name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));

  return <>
    {(error || catalog.error) && <p className="error" role="alert">{error || catalog.error}</p>}
    {status && <p className="asset-notice" role="status">{status}</p>}
    <div className="item-layout">
      <aside className="asset-card item-catalog">
        <button type="button" disabled={busy} onClick={() => navigation.current(() => {
          setCurrent(undefined); setDraft(make()); setError(''); setStatus('');
        })}>Nuevo borrador</button>
        <label>Buscar<input type="search" maxLength={100} value={filter} onChange={(event) => setFilter(event.target.value)} /></label>
        <ul className="asset-results">{matches?.map(({ id, document }) => <li key={id}>
          <button type="button" className="quiet asset-list-item" aria-pressed={id === current?.id} disabled={busy}
            onClick={() => navigation.current(() => { void request(`${path}/${id}`); })}>
            <span><strong>{document.name}</strong><small>{describe(document)}</small></span>
          </button>
        </li>)}</ul>
        {!catalog.items && !catalog.error && <p>Cargando borradores…</p>}
        {matches?.length === 0 && <p>No hay borradores con esta búsqueda.</p>}
      </aside>
      {draft ? <form className="asset-card encounter-form" onSubmit={save}>
        <header className="item-form-heading">
          <div><h3>{current?.document.name ?? label}</h3><p>{current ? `Revisión ${current.revision}` : 'Borrador nuevo'}{dirty && ' · Cambios pendientes'}</p></div>
          <button type="submit" disabled={busy || (Boolean(current) && !dirty)}>Guardar borrador</button>
        </header>
        <fieldset key={current ? `${current.id}:${current.revision}` : 'new'} disabled={busy}>
          {render(draft, (value) => { setDraft(value); setStatus(''); }, current?.id)}
        </fieldset>
      </form> : <p className="empty">Selecciona un borrador o crea uno nuevo.</p>}
    </div>
  </>;
}

export function NumberField({ label, value, min, max, step = 1, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (value: number) => void;
}) {
  return <label>{label}<input type="number" required value={value} min={min} max={max} step={step}
    onChange={(event) => onChange(Number(event.target.value))} /></label>;
}

function NpcPortrait({ reference }: { reference: NpcDocument['sprite'] }) {
  const [asset, setAsset] = useState<StudioAsset>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const id = reference?.assetId;
  const revision = reference?.revision;
  const { sprite } = useSprite(id);
  useEffect(() => {
    const controller = new AbortController();
    setAsset(undefined);
    if (id && revision) void studioRequest(`${assetsPath}/${id}/revisions/${revision}`, { signal: controller.signal })
      .then((response) => response.json() as Promise<StudioAsset>)
      .then((result) => { if (!controller.signal.aborted) setAsset(result); }).catch(() => {});
    return () => controller.abort();
  }, [id, revision]);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, 72, 72);
    if (!sprite || !asset) return;
    const grid = asset.metadata.grid;
    const { columns } = gridSize(asset.width, asset.height, grid);
    if (!columns) return;
    const rect = frameRect(asset.metadata.animations.idle?.frames[0] ?? 0, columns, grid);
    const scale = 64 / Math.max(rect.width, rect.height);
    const width = rect.width * scale, height = rect.height * scale;
    context.imageSmoothingEnabled = false;
    context.drawImage(sprite, rect.x, rect.y, rect.width, rect.height, (72 - width) / 2, (72 - height) / 2, width, height);
  }, [asset, sprite]);
  return <canvas className="npc-portrait" ref={canvas} width={72} height={72} aria-label="Sprite del NPC" />;
}

function NpcFields({ draft, set, loot, items, navigate }: {
  draft: NpcDocument; set: (value: NpcDocument) => void; loot: LootDraft[]; items: ItemSummary[];
  navigate: Navigate;
}) {
  const sprites = useDirectory(`${assetsPath}?category=character`, assetRows);
  const behavior = draft.behavior;
  const chosenLoot = loot.find(({ id }) => id === draft.lootId);
  const fields = [
    ['level', 'Nivel', 1, 100], ['health', 'Salud', 1, 1_000_000], ['mana', 'Maná', 0, 1_000_000],
    ['attack', 'Ataque', 0, 100_000], ['armor', 'Armadura', 0, 100_000],
  ] as const;
  return <>
    <div className="item-fields">
      <label>Nombre<input required maxLength={100} value={draft.name} onChange={(event) => set({ ...draft, name: event.target.value })} /></label>
      <label>Título<input maxLength={100} value={draft.title} onChange={(event) => set({ ...draft, title: event.target.value })} /></label>
      <label>Facción<select value={draft.faction} onChange={(event) => set({ ...draft, faction: event.target.value as NpcDocument['faction'] })}>
        {options(NPC_FACTIONS)}</select></label>
      <label>Sprite<select value={draft.sprite?.assetId ?? ''} onChange={(event) => {
        const match = sprites.items?.find(({ id }) => id === event.target.value);
        set({ ...draft, sprite: match ? { assetId: match.id, revision: match.revision } : null });
      }}>
        <option value="">Ninguno</option>
        {draft.sprite && !sprites.items?.some(({ id }) => id === draft.sprite?.assetId) && <option value={draft.sprite.assetId}>Sprite vinculado</option>}
        {sprites.items?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
    </div>
    {sprites.error && <p className="error" role="alert">{sprites.error}</p>}
    <div className="npc-card">
      {draft.sprite && <NpcPortrait reference={draft.sprite} />}
      <div><strong>{draft.name || 'NPC sin nombre'}</strong>{draft.title && <p>{draft.title}</p>}
        <p data-faction={draft.faction}>{factionRules[draft.faction]}</p>
      </div>
    </div>
    <label>Saludo al hablar<textarea value={draft.greeting} maxLength={1000} rows={3}
      onChange={(event) => set({ ...draft, greeting: event.target.value })} /></label>
    <div className="item-fields">{fields.map(([key, label, min, max]) => <NumberField key={key}
      label={label} value={draft[key]} min={min} max={max} onChange={(value) => set({ ...draft, [key]: value })} />)}</div>
    <div className="item-subgroup">
      <h4>Comportamiento</h4>
      <div className="item-fields">
        <NumberField label="Alcance de ataque (celdas)" value={draft.attackRange} min={0.25} max={64} step={0.25}
          onChange={(attackRange) => set({ ...draft, attackRange })} />
        <NumberField label="Persecución continua fuera de alcance (s)" value={draft.chaseSeconds} min={1} max={3600}
          onChange={(chaseSeconds) => set({ ...draft, chaseSeconds })} />
        <NumberField label="Velocidad de retorno (celdas/s)" value={draft.returnSpeed} min={0.25} max={12} step={0.25}
          onChange={(returnSpeed) => set({ ...draft, returnSpeed })} />
        <label>Comportamiento<select value={behavior.kind} onChange={(event) => {
          const kind = event.target.value;
          if (kind === 'patrol') set({ ...draft, behavior: { kind, speed: 2, waitSeconds: 1 } });
          else if (kind === 'aggressive') set({ ...draft, behavior: { kind, speed: 3, perception: 3, leash: 6 } });
          else set({ ...draft, behavior: { kind: 'stationary' } });
        }}>{options(NPC_BEHAVIORS)}</select></label>
        {behavior.kind !== 'stationary' && <NumberField label="Velocidad (celdas/s)" value={behavior.speed} min={0.25} max={12} step={0.25}
          onChange={(speed) => set({ ...draft, behavior: { ...behavior, speed } })} />}
        {behavior.kind === 'patrol' && <NumberField label="Espera por punto (s)" value={behavior.waitSeconds} min={0} max={3600}
          onChange={(waitSeconds) => set({ ...draft, behavior: { ...behavior, waitSeconds } })} />}
        {behavior.kind === 'aggressive' && <>
          <NumberField label="Percepción (celdas)" value={behavior.perception} min={0.25} max={64} step={0.25}
            onChange={(perception) => set({ ...draft, behavior: { ...behavior, perception } })} />
          <NumberField label="Retorno (celdas)" value={behavior.leash} min={0.25} max={64} step={0.25}
            onChange={(leash) => set({ ...draft, behavior: { ...behavior, leash } })} />
        </>}
      </div>
    </div>
    <label>Tabla de botín<select value={draft.lootId ?? ''} onChange={(event) => set({ ...draft, lootId: event.target.value || null })}>
      <option value="">Ninguna</option>
      {draft.lootId && !chosenLoot && <option value={draft.lootId}>Tabla vinculada</option>}
      {loot.map(({ id, document }) => <option key={id} value={id}>{document.name}</option>)}
    </select></label>
    {chosenLoot && <ul className="npc-reference-list">
      {[...new Set(chosenLoot.document.entries.map(({ itemId }) => itemId))].map((id) =>
        <li key={id}><a href={`#items/${id}`} onClick={(event) => {
          event.preventDefault(); navigate(() => { location.hash = `items/${id}`; });
        }}>{items.find((item) => item.id === id)?.name ?? 'Abrir objeto vinculado'}</a></li>)}
    </ul>}
    <label className="npc-check"><input type="checkbox" checked={draft.retired} onChange={(event) => set({ ...draft, retired: event.target.checked })} /> Plantilla retirada</label>
  </>;
}

function LootFields({ draft, set, items }: { draft: LootDocument; set: (value: LootDocument) => void; items: ItemSummary[] }) {
  const [sample, setSample] = useState<ReturnType<typeof simulateLoot>>();
  const change = (entries: LootEntry[]) => { setSample(undefined); set({ ...draft, entries }); };
  const firstItem = items[0];
  return <>
    <label>Nombre de la tabla<input required maxLength={100} value={draft.name} onChange={(event) => set({ ...draft, name: event.target.value })} /></label>
    <p>Las tiradas independientes se evalúan por separado. Cada grupo puede entregar una sola de sus entradas.</p>
    {draft.entries.map((entry, index) => {
      const edit = (next: LootEntry) => change(draft.entries.map((row, position) => position === index ? next : row));
      return <div className="loot-row" key={index}>
        <div className="item-fields">
          <label>Objeto<select value={entry.itemId} onChange={(event) => edit({ ...entry, itemId: event.target.value })}>
            {!items.some(({ id }) => id === entry.itemId) && <option value={entry.itemId}>Objeto vinculado</option>}
            {items.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select></label>
          <NumberField label="Probabilidad (%)" value={entry.chance / 100} min={0.01} max={100} step={0.01}
            onChange={(value) => edit({ ...entry, chance: Math.round(value * 100) })} />
          <NumberField label="Cantidad mínima" value={entry.min} min={1} max={999} onChange={(min) => edit({ ...entry, min })} />
          <NumberField label="Cantidad máxima" value={entry.max} min={1} max={999} onChange={(max) => edit({ ...entry, max })} />
          <label>Tirada<select value={entry.group === null ? 'solo' : 'group'} onChange={(event) => edit({
            ...entry, group: event.target.value === 'solo' ? null : 'A',
          })}><option value="solo">Independiente</option><option value="group">Grupo de elección</option></select></label>
          {entry.group !== null && <label>Grupo<input required maxLength={40} value={entry.group}
            onChange={(event) => edit({ ...entry, group: event.target.value })} /></label>}
        </div>
        <button type="button" className="quiet" aria-label={`Quitar entrada ${index + 1}`}
          onClick={() => change(draft.entries.filter((_, position) => index !== position))}>Quitar entrada</button>
      </div>;
    })}
    <div className="asset-row">
      <button type="button" className="quiet" disabled={!firstItem || draft.entries.length >= 128} onClick={() => {
        if (firstItem) change([...draft.entries, { itemId: firstItem.id, chance: 10000, min: 1, max: 1, group: null }]);
      }}>Añadir objeto</button>
      <button type="button" className="quiet" disabled={!lootDocument.safeParse(draft).success}
        onClick={() => setSample(simulateLoot(draft))}>Simular tirada</button>
    </div>
    {!firstItem && <p>Crea primero un objeto para añadirlo al botín.</p>}
    {sample && <p role="status">{sample.length
      ? sample.map(({ itemId, quantity }) => `${quantity} × ${items.find(({ id }) => id === itemId)?.name ?? 'Objeto vinculado'}`).join(' · ')
      : 'Esta tirada no entregó objetos.'}</p>}
  </>;
}

export function EncounterEditor({ navigation, initialId }: { navigation: { current: Navigate }; initialId?: string }) {
  const [panel, setPanel] = useState<'npc' | 'loot'>('npc');
  const [version, setVersion] = useState(0);
  const loot = useDirectory(lootPath, lootRows, version);
  const items = useDirectory('/api/studio/items', itemRows);
  return <div className="encounter-editor">
    <div className="asset-row encounter-tabs" role="group" aria-label="Contenido de NPC">
      <button type="button" className="quiet" aria-pressed={panel === 'npc'}
        onClick={() => navigation.current(() => { setPanel('npc'); setVersion((n) => n + 1); })}>Plantillas de NPC</button>
      <button type="button" className="quiet" aria-pressed={panel === 'loot'}
        onClick={() => navigation.current(() => setPanel('loot'))}>Tablas de botín</button>
    </div>
    {(loot.error || items.error) && <p className="error" role="alert">{loot.error || items.error}</p>}
    {panel === 'npc' ? <CatalogEditor<NpcDocument> key="npcs" path={npcPath} make={npcNew} parse={(value) => npcDocument.safeParse(value)}
      navigation={navigation} label="Nueva plantilla de NPC" initialId={initialId}
      describe={(doc) => doc.retired ? 'Retirado' : `${NPC_FACTIONS[doc.faction]} · Nivel ${doc.level}`}
      render={(draft, set) => <NpcFields draft={draft} set={set} loot={loot.items ?? []} items={items.items ?? []}
        navigate={(action) => navigation.current(action)} />} />
      : <CatalogEditor<LootDocument> key="loot" path={lootPath} make={lootNew} parse={(value) => lootDocument.safeParse(value)}
        navigation={navigation} label="Nueva tabla de botín" describe={(doc) => `${doc.entries.length} entradas`}
        render={(draft, set) => <LootFields draft={draft} set={set} items={items.items ?? []} />} />}
  </div>;
}
