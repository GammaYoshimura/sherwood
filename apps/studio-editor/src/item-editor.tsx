import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ARMOR_SLOTS, CLASSES, itemDocument, ITEM_KINDS, ITEM_RARITIES, ITEM_STATS, ITEM_TRADE, MAX_ITEM_PRICE, WEAPON_SLOTS } from '@sherwood/shared';
import type { AssetPage, Equipment, ItemAsset, ItemDocument, ItemKind, ItemPage, StudioItem } from '@sherwood/shared';
import type { Navigate } from './asset-library.js';
import { studioRequest, StudioError } from './api.js';
import { ItemPreview } from './item-preview.js';
import { assetsPath } from './sprite-preview.js';
import './items.css';

const itemsPath = '/api/studio/items';
const errors = (error: unknown) => error instanceof StudioError ? error.message : 'No se pudo completar la operación del objeto.';
type Icons = AssetPage['assets'];

function changeKind(kind: ItemKind, previous?: ItemDocument): ItemDocument {
  const base = {
    name: previous?.name ?? '', description: previous?.description ?? '',
    rarity: previous?.rarity ?? 'common', icon: previous?.icon ?? null, maxStack: previous?.maxStack ?? 1,
    trade: previous?.trade === 'bound' ? 'bound' as const : 'tradeable' as const,
    buyPrice: previous?.buyPrice ?? null, sellPrice: previous?.sellPrice ?? null,
  };
  const equipped = previous && 'slot' in previous ? previous : undefined;
  const gear = {
    bonuses: equipped?.bonuses ?? { strength: 0, intellect: 0, stamina: 0, armor: 0, attackSpeed: 0 },
    requirements: equipped?.requirements ?? { classId: null, minLevel: 1 },
    appearance: equipped?.appearance ?? null,
  };
  switch (kind) {
    case 'weapon': return { ...base, ...gear, kind, slot: 'mainHand' };
    case 'armor': return { ...base, ...gear, kind, slot: 'chest' };
    case 'consumable': return { ...base, kind, effect: { kind: 'heal', amount: 1, cooldownSeconds: 0 } };
    case 'material': return { ...base, kind };
    case 'quest': return { ...base, kind, trade: 'quest', buyPrice: null, sellPrice: null };
  }
}

function Options({ entries }: { entries: Record<string, string> }) {
  return <>{Object.entries(entries).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</>;
}

function IconSelect({ label, icons, value, onChange }: {
  label: string; icons: Icons; value: ItemAsset | null; onChange: (value: ItemAsset | null) => void;
}) {
  const current = value?.assetId ?? '';
  return <label>{label}
    <select value={current} onChange={(event) => {
      const selected = icons.find((asset) => asset.id === event.target.value);
      onChange(selected ? { assetId: selected.id, revision: selected.revision } : null);
    }}>
      <option value="">Ninguno</option>
      {current && !icons.some(({ id }) => id === current) && <option value={current}>Recurso vinculado</option>}
      {icons.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
    </select>
  </label>;
}

function IntegerInput({ label, value, onChange, min, max, nullable = false }: {
  label: string; value: number | null; onChange: (value: number | null) => void; min: number; max: number; nullable?: boolean;
}) {
  return <label>{label}
    <input type="number" min={min} max={max} step={1} required={!nullable} value={value ?? ''}
      onChange={(event) => {
        const input = event.target.value;
        onChange(input === '' ? (nullable ? null : 0) : Number(input));
      }} />
  </label>;
}

function EquipmentFields({ item, icons, onChange }: { item: Equipment; icons: Icons; onChange: (item: Equipment) => void }) {
  const { requirements, appearance } = item;
  return <>
    <div className="item-fields">
      <label>Ranura de equipo
        <select value={item.slot} onChange={(event) => {
          const selected = event.target.value;
          if (item.kind === 'armor' && Object.hasOwn(ARMOR_SLOTS, selected)) {
            onChange({ ...item, slot: selected as keyof typeof ARMOR_SLOTS });
          } else if (item.kind === 'weapon' && Object.hasOwn(WEAPON_SLOTS, selected)) {
            onChange({ ...item, slot: selected as keyof typeof WEAPON_SLOTS });
          }
        }}><Options entries={item.kind === 'armor' ? ARMOR_SLOTS : WEAPON_SLOTS} /></select>
      </label>
      <label>Clase requerida
        <select value={requirements.classId ?? ''} onChange={(event) => onChange({
          ...item, requirements: { ...requirements, classId: (event.target.value || null) as Equipment['requirements']['classId'] },
        })}><option value="">Cualquiera</option><Options entries={CLASSES} /></select>
      </label>
      <IntegerInput label="Nivel mínimo" min={1} max={100} value={requirements.minLevel}
        onChange={(minLevel) => onChange({ ...item, requirements: { ...requirements, minLevel: minLevel ?? 0 } })} />
    </div>
    <div className="item-subgroup">
      <h4>Bonificaciones</h4>
      <div className="item-fields">
        {(Object.keys(ITEM_STATS) as (keyof Equipment['bonuses'])[]).map((key) => {
          const stat = ITEM_STATS[key];
          return <IntegerInput key={key} label={`${stat.name} (${stat.unit})`} min={-stat.limit} max={stat.limit}
            value={item.bonuses[key]} onChange={(value) => onChange({ ...item, bonuses: { ...item.bonuses, [key]: value ?? 0 } })} />;
        })}
      </div>
    </div>
    <IconSelect label="Recurso equipado" icons={icons} value={appearance}
      onChange={(asset) => onChange({ ...item, appearance: asset ? { ...asset, offsetX: appearance?.offsetX ?? 0, offsetY: appearance?.offsetY ?? 0 } : null })} />
    {appearance && <div className="item-fields">
      <IntegerInput label="Desplazamiento horizontal (px)" min={-48} max={48} value={appearance.offsetX}
        onChange={(value) => onChange({ ...item, appearance: { ...appearance, offsetX: value ?? 0 } })} />
      <IntegerInput label="Desplazamiento vertical (px)" min={-48} max={48} value={appearance.offsetY}
        onChange={(value) => onChange({ ...item, appearance: { ...appearance, offsetY: value ?? 0 } })} />
    </div>}
  </>;
}

function ItemFields({ item, icons, onChange }: { item: ItemDocument; icons: Icons; onChange: (item: ItemDocument) => void }) {
  return <>
    <label>Nombre<input required maxLength={100} value={item.name} onChange={(event) => onChange({ ...item, name: event.target.value })} /></label>
    <label>Descripción<textarea maxLength={1200} rows={3} value={item.description}
      onChange={(event) => onChange({ ...item, description: event.target.value })} /></label>
    <div className="item-fields">
      <label>Tipo de objeto
        <select value={item.kind} onChange={(event) => onChange(changeKind(event.target.value as ItemKind, item))}>
          <Options entries={ITEM_KINDS} />
        </select>
      </label>
      <label>Rareza
        <select value={item.rarity} onChange={(event) => onChange({ ...item, rarity: event.target.value as ItemDocument['rarity'] })}>
          <Options entries={ITEM_RARITIES} />
        </select>
      </label>
      <IntegerInput label="Apilamiento máximo" min={1} max={999} value={item.maxStack}
        onChange={(value) => onChange({ ...item, maxStack: value ?? 0 })} />
    </div>
    <IconSelect label="Icono" icons={icons} value={item.icon} onChange={(icon) => onChange({ ...item, icon })} />
    {'slot' in item && <EquipmentFields item={item} icons={icons} onChange={onChange} />}
    {item.kind === 'consumable' && <div className="item-subgroup">
      <h4>Curación</h4>
      <div className="item-fields">
        <IntegerInput label="Puntos de salud" min={1} max={100000} value={item.effect.amount}
          onChange={(value) => onChange({ ...item, effect: { ...item.effect, amount: value ?? 0 } })} />
        <IntegerInput label="Reutilización (s)" min={0} max={3600} value={item.effect.cooldownSeconds}
          onChange={(value) => onChange({ ...item, effect: { ...item.effect, cooldownSeconds: value ?? 0 } })} />
      </div>
    </div>}
    {item.kind === 'quest' ? <p>Comercio · Objeto de misión</p> : <div className="item-subgroup">
      <h4>Comercio y precios</h4>
      <div className="item-fields">
        <label>Comercio
          <select value={item.trade} onChange={(event) => onChange({ ...item, trade: event.target.value as 'tradeable' | 'bound' })}>
            <Options entries={{ tradeable: ITEM_TRADE.tradeable, bound: ITEM_TRADE.bound }} />
          </select>
        </label>
        <IntegerInput label="Compra (cobre)" min={0} max={MAX_ITEM_PRICE} value={item.buyPrice}
          nullable onChange={(buyPrice) => onChange({ ...item, buyPrice })} />
        <IntegerInput label="Venta (cobre)" min={0} max={MAX_ITEM_PRICE} value={item.sellPrice}
          nullable onChange={(sellPrice) => onChange({ ...item, sellPrice })} />
      </div>
    </div>}
  </>;
}

export function ItemEditor({ navigation, initialId }: { navigation: { current: Navigate }; initialId?: string }) {
  const [listing, setListing] = useState<ItemPage>();
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [icons, setIcons] = useState<Icons>([]);
  const [iconPage, setIconPage] = useState(1);
  const [moreIcons, setMoreIcons] = useState(false);
  const [original, setOriginal] = useState<StudioItem>();
  const [item, setItem] = useState<ItemDocument>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const dirty = Boolean(item && JSON.stringify(item) !== JSON.stringify(original?.item ?? changeKind('material')));

  useEffect(() => {
    if (initialId) void request(`${itemsPath}/${initialId}`);
  }, [initialId]);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ q: filter, page: String(page) });
    setListing(undefined);
    void studioRequest(`${itemsPath}?${query}`, { signal: controller.signal })
      .then((response) => response.json() as Promise<ItemPage>)
      .then((result) => { if (!controller.signal.aborted) setListing(result); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(errors(failure)); });
    return () => controller.abort();
  }, [filter, page, refresh]);

  useEffect(() => {
    const controller = new AbortController();
    void studioRequest(`${assetsPath}?category=icon&page=${iconPage}`, { signal: controller.signal })
      .then((response) => response.json() as Promise<AssetPage>)
      .then(({ assets, hasMore }) => {
        if (!controller.signal.aborted) { setIcons((old) => [...old, ...assets.filter(({ id }) => !old.some((icon) => icon.id === id))]); setMoreIcons(hasMore); }
      }).catch((failure: unknown) => { if (!controller.signal.aborted) setError(errors(failure)); });
    return () => controller.abort();
  }, [iconPage]);

  useEffect(() => {
    const navigate: Navigate = (action) => {
      if (!busy && (!dirty || window.confirm('¿Descartar los cambios sin guardar de la plantilla?'))) action();
    };
    const beforeUnload = (event: BeforeUnloadEvent) => { if (dirty || busy) event.preventDefault(); };
    navigation.current = navigate;
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      if (navigation.current === navigate) navigation.current = (action) => action();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [busy, dirty, navigation]);

  async function request(path: string, options?: RequestInit, notice = '') {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const response = await studioRequest(path, options);
      const loaded = await response.json() as StudioItem;
      setOriginal(loaded);
      setItem(loaded.item);
      if (options?.method) {
        setFilter('');
        setPage(1);
        setRefresh((value) => value + 1);
      }
      setStatus(notice);
    } catch (failure) { setError(errors(failure)); }
    finally { setBusy(false); }
  }

  const json = (method: 'POST' | 'PUT', body: unknown): RequestInit => ({
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = itemDocument.safeParse(item);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Revisa los datos de la plantilla.'); return; }
    if (original) {
      void request(`${itemsPath}/${original.id}`, json('PUT', { revision: original.revision, item: parsed.data }), 'Plantilla guardada.');
    } else {
      void request(itemsPath, json('POST', parsed.data), 'Plantilla creada.');
    }
  }

  return <div className="item-editor">
    {error && <p className="error" role="alert">{error}</p>}
    {status && <p className="asset-notice" role="status">{status}</p>}
    <div className="item-layout">
      <aside className="asset-card item-catalog">
        <button type="button" disabled={busy} onClick={() => navigation.current(() => {
          setOriginal(undefined); setItem(changeKind('material')); setError(''); setStatus('');
        })}>Nueva plantilla</button>
        <label>Buscar objetos<input type="search" value={filter} maxLength={100}
          onChange={(event) => { setFilter(event.target.value); setPage(1); }} /></label>
        {listing ? <ul className="asset-results">
          {listing.items.map((entry) => <li key={entry.id}>
            <button type="button" className="quiet asset-list-item" aria-pressed={entry.id === original?.id} disabled={busy}
              onClick={() => navigation.current(() => { void request(`${itemsPath}/${entry.id}`); })}>
              <span><strong>{entry.name}</strong><small>{ITEM_KINDS[entry.kind]} · {ITEM_RARITIES[entry.rarity]}</small></span>
            </button>
          </li>)}
        </ul> : <p>{error ? 'No se pudo cargar la lista.' : 'Cargando objetos…'}</p>}
        {listing && !listing.items.length && <p>No hay plantillas con esta búsqueda.</p>}
        {(page > 1 || listing?.hasMore) && <div className="asset-row">
          <button type="button" className="quiet" disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</button>
          <button type="button" className="quiet" disabled={!listing?.hasMore} onClick={() => setPage(page + 1)}>Siguiente</button>
        </div>}
      </aside>
      {item ? <div className="item-workspace">
        <form className="asset-card item-form" onSubmit={save}>
          <header className="item-form-heading">
            <div><h3>{original?.item.name ?? 'Nueva plantilla'}</h3>
              <p>{original ? `Revisión ${original.revision}` : 'Plantilla sin guardar'}{dirty && ' · Cambios pendientes'}</p>
            </div>
            <div className="asset-row">
              {original && <button type="button" className="quiet" disabled={busy || dirty}
                onClick={() => { void request(`${itemsPath}/${original.id}/duplicate`, json('POST', { revision: original.revision }), 'Copia creada.'); }}>
                Duplicar plantilla
              </button>}
              <button type="submit" disabled={busy || (Boolean(original) && !dirty)}>{busy ? 'Procesando…' : 'Guardar plantilla'}</button>
            </div>
          </header>
          <fieldset disabled={busy}>
            <ItemFields item={item} icons={icons} onChange={(value) => { setItem(value); setStatus(''); }} />
            {moreIcons && <button type="button" className="quiet item-more" onClick={() => setIconPage((value) => value + 1)}>Cargar más iconos</button>}
          </fieldset>
        </form>
        <ItemPreview item={item} />
      </div> : <p className="empty">Selecciona una plantilla o crea una nueva para editar su ficha.</p>}
    </div>
  </div>;
}
