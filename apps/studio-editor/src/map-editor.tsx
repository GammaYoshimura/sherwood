import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, RefObject } from 'react';
import { MAP_TILE_SIZES, MAX_MAP_SIDE, PORTAL_DIRECTIONS, ZONE_KINDS, mapTiles, tileKey } from '@sherwood/shared';
import type { AssetPage, MapCell, MapDocument, MapLayer, MapNpcSpawn, MapPortal, MapSummary, MapWall, MapZone, StudioAsset, StudioMap, Tile, WorldMapRelease } from '@sherwood/shared';
import type { TilesetTexture } from '@sherwood/world-renderer';
import { studioRequest, StudioError } from './api.js';
import type { Navigate } from './asset-library.js';
import { MapCanvas, TilesetPalette, TOOL_LABELS, ZONE_LABELS } from './map-canvas.js';
import type { MapTool } from './map-canvas.js';
import { MapGamePreview } from './map-preview.js';
import { copyArea, fill, indexOf, paint, paintWalls, pasteArea, rectangle, resizeMap, sameCell, wallLine } from './map-tools.js';
import type { MapClipboard } from './map-tools.js';
import { assetsPath, imagePath, useSprite } from './sprite-preview.js';
import { npcPath, npcRows, useDirectory } from './encounter-data.js';
import { NpcPlacement } from './npc-placement.js';
import './maps.css';

const mapsPath = '/api/studio/maps';
const worldMapPath = '/api/studio/world-map';
const localGame = location.port === '4000' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  ? `${location.protocol}//${location.hostname}:3000/`
  : undefined;
const layerLabels: Record<MapLayer, string> = { ground: 'Suelo', detail: 'Decoración inferior', upper: 'Decoración superior', collision: 'Colisiones' };
const directions = { north: 'Norte', east: 'Este', south: 'Sur', west: 'Oeste' };
const wallArrows = { north: '↑', east: '→', south: '↓', west: '←' };
const maxUndo = 60;
type AssetChoice = AssetPage['assets'][number];
type MapPage = { maps: MapSummary[]; hasMore: boolean };
type DraftHistory = { current: MapDocument; earlier: MapDocument[]; later: MapDocument[] };
type AssetCatalog = { entries: AssetChoice[]; more: boolean };
const messageFor = (error: unknown) => error instanceof StudioError ? error.message : 'No se pudo completar la operación del mapa.';
const jsonRequest = (method: 'POST' | 'PUT', data: unknown) => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
});

async function mapCatalog(signal: AbortSignal) {
  const maps: MapSummary[] = [];
  for (let page = 1; page <= 1000; page += 1) {
    const result = await (await studioRequest(`${mapsPath}?page=${page}`, { signal })).json() as MapPage;
    maps.push(...result.maps);
    if (!result.hasMore) break;
  }
  return maps;
}

function useRevisions(map: MapDocument, active: TilesetTexture | undefined) {
  const [loaded, setLoaded] = useState<Map<string, TilesetTexture>>(() => new Map());
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const loading = useRef(new Set<string>());
  const controller = useMemo(() => new AbortController(), []);
  useEffect(() => () => controller.abort(), [controller]);

  const references = useMemo(() => {
    const keys = new Set<string>();
    for (const tile of mapTiles(map)) keys.add(tileKey(tile));
    return keys;
  }, [map.layers, map.walls]);

  useEffect(() => {
    for (const key of references) {
      if (loaded.has(key) || loading.current.has(key) || failed.has(key)) continue;
      const separator = key.lastIndexOf(':');
      const id = key.slice(0, separator), revision = key.slice(separator + 1);
      if (active && active.asset.id === id && active.asset.revision === Number(revision)) {
        setLoaded((previous) => new Map(previous).set(key, active));
        continue;
      }
      loading.current.add(key);
      const { signal } = controller;
      void studioRequest(`${assetsPath}/${id}/revisions/${revision}`, { signal }).then(async (response) => {
        const asset = await response.json() as StudioAsset;
        const blob = await (await studioRequest(imagePath(id, 'source'), { signal })).blob();
        const url = URL.createObjectURL(blob);
        try {
          const image = new Image();
          image.src = url;
          await image.decode();
          if (!signal.aborted) setLoaded((previous) => new Map(previous).set(key, { asset, image }));
        } finally { URL.revokeObjectURL(url); }
      }).catch(() => {
        if (!signal.aborted) setFailed((previous) => new Set(previous).add(key));
      }).finally(() => loading.current.delete(key));
    }
  }, [active, controller, failed, loaded, references]);

  const textures = useMemo(() => {
    if (!active) return loaded;
    return new Map(loaded).set(tileKey({ assetId: active.asset.id, revision: active.asset.revision }), active);
  }, [active, loaded]);
  return { textures, missing: [...references].some((key) => failed.has(key) && !textures.has(key)) };
}

function Palette({ onTexture, onTile }: { onTexture: (texture: TilesetTexture | undefined) => void; onTile: (tile: Tile | undefined) => void }) {
  const [catalog, setCatalog] = useState<AssetCatalog>({ entries: [], more: false });
  const [sheet, setSheet] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [page, setPage] = useState(1);
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError('');
    void studioRequest(`${assetsPath}?category=tileset&page=${page}`, { signal: controller.signal })
      .then((response) => response.json() as Promise<AssetPage>)
      .then(({ assets, hasMore }) => {
        if (controller.signal.aborted) return;
        setCatalog((old) => ({ entries: page === 1 ? assets : [...old.entries, ...assets], more: hasMore }));
        setSheet((selected) => selected || assets[0]?.id || '');
      }).catch((failure: unknown) => { if (!controller.signal.aborted) setError(messageFor(failure)); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [page]);

  return <div className="map-panel">
    <h3>Paleta de teselas</h3>
    {catalog.entries.length > 0 && <label>Tileset
      <select value={sheet} onChange={(event) => setSheet(event.target.value)}>
        {catalog.entries.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>}
    {catalog.more && <button type="button" className="quiet" disabled={busy} onClick={() => setPage(page + 1)}>Más tilesets</button>}
    {sheet && <PaletteSheet key={sheet} id={sheet} onTexture={onTexture} onTile={onTile} />}
    {busy && <p>Buscando tilesets…</p>}
    {!busy && !error && !catalog.entries.length && <p>Sube un PNG como tileset en Recursos para empezar a pintar.</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

function PaletteSheet({ id, onTexture, onTile }: { id: string; onTexture: (texture: TilesetTexture | undefined) => void; onTile: (tile: Tile | undefined) => void }) {
  const [asset, setAsset] = useState<StudioAsset>();
  const [frame, setFrame] = useState(0);
  const [error, setError] = useState('');
  const { sprite, error: spriteError } = useSprite(id);
  const texture = useMemo(() => asset && sprite ? { asset, image: sprite } : undefined, [asset, sprite]);
  useEffect(() => {
    const controller = new AbortController();
    void studioRequest(`${assetsPath}/${id}`, { signal: controller.signal })
      .then((response) => response.json() as Promise<StudioAsset>)
      .then((result) => { if (!controller.signal.aborted) setAsset(result); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(messageFor(failure)); });
    return () => controller.abort();
  }, [id]);
  useEffect(() => { onTexture(texture); }, [onTexture, texture]);
  useEffect(() => { onTile(texture && { assetId: id, revision: texture.asset.revision, frame }); }, [onTile, texture, id, frame]);
  if (error || spriteError) return <p role="alert">{error || spriteError}</p>;
  if (!texture) return <p>Abriendo el tileset…</p>;
  return <TilesetPalette texture={texture} frame={frame} onPick={setFrame} />;
}

export function MapEditor({ navigation, initialId, initialZoneId, canPublish }: {
  navigation: RefObject<Navigate>; initialId?: string; initialZoneId?: string; canPublish: boolean;
}) {
  const [catalog, setCatalog] = useState<MapSummary[]>([]);
  const [opened, setOpened] = useState<StudioMap>();
  const [openKey, setOpenKey] = useState(0);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listing, setListing] = useState(true);
  const [error, setError] = useState('');
  const [active, setActive] = useState<WorldMapRelease | null>();

  useEffect(() => {
    if (initialId) void open(initialId);
  }, [initialId]);

  useEffect(() => {
    const controller = new AbortController();
    void mapCatalog(controller.signal).then((maps) => {
      if (!controller.signal.aborted) setCatalog(maps);
    }).catch((failure: unknown) => { if (!controller.signal.aborted) setError(messageFor(failure)); })
      .finally(() => { if (!controller.signal.aborted) setListing(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void studioRequest(worldMapPath, { signal: controller.signal }).then((response) => response.json())
      .then(({ active: current }: { active: WorldMapRelease | null }) => {
        if (!controller.signal.aborted) setActive((known) => known === undefined ? current : known);
      })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(messageFor(failure)); });
    return () => controller.abort();
  }, []);

  function updateCatalog({ id, revision, map }: StudioMap) {
    const { name, width, height, tileSize } = map;
    setCatalog((items) => [{ id, revision, name, width, height, tileSize }, ...items.filter((item) => item.id !== id)]);
  }

  async function open(id: string) {
    setBusy(true);
    setError('');
    try {
      const record = await (await studioRequest(`${mapsPath}/${id}`)).json() as StudioMap;
      setOpened(record);
      setOpenKey((key) => key + 1);
      updateCatalog(record);
      setCreating(false);
    } catch (failure) { setError(messageFor(failure)); }
    finally { setBusy(false); }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const response = await studioRequest(mapsPath, jsonRequest('POST', {
        name: form.get('name'), width: Number(form.get('width')), height: Number(form.get('height')), tileSize: Number(form.get('tileSize')),
      }));
      const record = await response.json() as StudioMap;
      setOpened(record);
      setOpenKey((key) => key + 1);
      updateCatalog(record);
      setCreating(false);
    } catch (failure) { setError(messageFor(failure)); }
    finally { setBusy(false); }
  }

  return <div className="map-editor">
    {!opened && active !== undefined && <p className="map-notice">
      {active ? <>En juego <strong>{active.name}</strong> · Revisión {active.revision}</> : 'En juego está el claro de prueba.'}
    </p>}
    <div className="map-library">
      <label>Borradores de mapas
        <select disabled={busy || listing} value={opened?.id ?? ''}
          onChange={(event) => { const id = event.target.value; if (id) navigation.current(() => { void open(id); }); }}>
          <option value="" disabled>{listing ? 'Cargando mapas…' : 'Selecciona un mapa'}</option>
          {catalog.map((map) => <option key={map.id} value={map.id}>{map.name} · {map.width} × {map.height}</option>)}
        </select>
      </label>
      {opened && <button type="button" className="quiet" disabled={busy}
        onClick={() => navigation.current(() => { void open(opened.id); })}>Reabrir mapa</button>}
      <button type="button" disabled={busy || listing} onClick={() => setCreating(!creating)}>{creating ? 'Cerrar formulario' : 'Nuevo mapa'}</button>
    </div>
    {creating && <form className="map-create map-panel" onSubmit={(event) => {
      event.preventDefault();
      const form = event;
      navigation.current(() => { void create(form); });
    }}>
      <fieldset disabled={busy}>
        <label>Nombre del mapa<input name="name" required maxLength={100} /></label>
        <label>Ancho (máx. {MAX_MAP_SIDE})<input name="width" type="number" min={1} max={MAX_MAP_SIDE} defaultValue={20} required /></label>
        <label>Alto (máx. {MAX_MAP_SIDE})<input name="height" type="number" min={1} max={MAX_MAP_SIDE} defaultValue={14} required /></label>
        <label>Tamaño de baldosa
          <select name="tileSize" defaultValue={32}>{MAP_TILE_SIZES.map((size) => <option key={size} value={size}>{size} px</option>)}</select>
        </label>
        <button type="submit">Crear borrador</button>
      </fieldset>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
    {opened && <MapDraft key={openKey} record={opened} catalog={catalog} navigation={navigation} onSave={updateCatalog} switching={busy}
      canPublish={canPublish} active={active} onPublish={setActive}
      initialZoneId={opened.id === initialId ? initialZoneId : undefined} />}
    {!opened && !creating && !listing && !catalog.length && <p className="empty">Crea el primer mapa para abrir el lienzo.</p>}
  </div>;
}

function MapDraft({ record, catalog, navigation, onSave, switching, initialZoneId, canPublish, active, onPublish }: {
  record: StudioMap; catalog: MapSummary[]; navigation: RefObject<Navigate>; onSave: (map: StudioMap) => void; switching: boolean;
  initialZoneId?: string; canPublish: boolean; active?: WorldMapRelease | null; onPublish: (release: WorldMapRelease) => void;
}) {
  const [history, setHistory] = useState<DraftHistory>({ current: record.map, earlier: [], later: [] });
  const [saved, setSaved] = useState(record);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [layer, setLayer] = useState<MapLayer>('ground');
  const [tool, setTool] = useState<MapTool>(initialZoneId ? 'zone' : 'brush');
  const [locatedZone, setLocatedZone] = useState(initialZoneId);
  const [tile, setTile] = useState<Tile>();
  const [texture, setTexture] = useState<TilesetTexture>();
  const [zoom, setZoom] = useState(100);
  const [showGrid, setShowGrid] = useState(true);
  const [showCollisions, setShowCollisions] = useState(true);
  const [showAvatar, setShowAvatar] = useState(false);
  const [wallSide, setWallSide] = useState<MapPortal['facing']>('north');
  const [wallHeight, setWallHeight] = useState<MapWall['height']>(2);
  const [eraseWall, setEraseWall] = useState(false);
  const [useWallTile, setUseWallTile] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [selection, setSelection] = useState<ReturnType<typeof rectangle>>();
  const [clipboard, setClipboard] = useState<MapClipboard>();
  const [dragPreview, setDragPreview] = useState<MapDocument>();
  const [zoneKind, setZoneKind] = useState<MapZone['kind']>('sanctuary');
  const [priority, setPriority] = useState(0);
  const [portal, setPortal] = useState<Omit<MapPortal, 'x' | 'y'>>({ targetMapId: record.id, targetX: 0, targetY: 0, facing: 'south' });
  const [npcTemplate, setNpcTemplate] = useState('');
  const [npcCell, setNpcCell] = useState<MapCell>();
  const [patrolMode, setPatrolMode] = useState(false);
  const npcDirectory = useDirectory(npcPath, npcRows);
  const npcCatalog = useMemo(() => new Map(npcDirectory.items?.map((entry) => [entry.id, entry])), [npcDirectory.items]);
  const draft = history.current;
  const focusedZone = tool === 'zone' && locatedZone ? draft.zones.find(({ id }) => id === locatedZone) : undefined;
  const selectedNpc = draft.npcSpawns?.find((spawn) => npcCell && sameCell(spawn, npcCell));
  const npcOverlay = useMemo(() => ({ catalog: npcCatalog, ready: Boolean(npcDirectory.items), selected: selectedNpc }),
    [npcCatalog, npcDirectory.items, selectedNpc]);
  const dirty = saved.map !== draft;
  const isPublished = active?.mapId === saved.id && active.revision === saved.revision;
  const { textures, missing } = useRevisions(draft, texture);
  const target = portal.targetMapId === record.id ? draft : catalog.find((entry) => entry.id === portal.targetMapId);
  const targetX = Math.min(portal.targetX, (target?.width ?? 1) - 1);
  const targetY = Math.min(portal.targetY, (target?.height ?? 1) - 1);
  const locked = busy || switching;

  useEffect(() => {
    const navigate: Navigate = (action) => {
      if (!locked && (!dirty || window.confirm('¿Descartar los cambios sin guardar del mapa?'))) action();
    };
    navigation.current = navigate;
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty || busy) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      if (navigation.current === navigate) navigation.current = (action) => action();
      window.removeEventListener('beforeunload', warn);
    };
  }, [busy, dirty, locked, navigation]);

  function commit(update: (map: MapDocument) => MapDocument) {
    setError('');
    setStatus('');
    setHistory((previous) => {
      const current = update(previous.current);
      if (current === previous.current) return previous;
      return { current, earlier: [...previous.earlier, previous.current].slice(-maxUndo), later: [] };
    });
  }

  function undo() {
    setError('');
    setStatus('');
    setSelection(undefined);
    setHistory((previous) => {
      const { earlier, later, current } = previous;
      const undoMap = earlier.at(-1);
      return undoMap ? { current: undoMap, earlier: earlier.slice(0, -1), later: [current, ...later] } : previous;
    });
  }

  function redo() {
    setError('');
    setStatus('');
    setSelection(undefined);
    setHistory((previous) => {
      const { earlier, later, current } = previous;
      const [redoMap, ...remaining] = later;
      return redoMap ? { current: redoMap, earlier: [...earlier, current], later: remaining } : previous;
    });
  }

  function resize(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = resizeMap(draft, record.id, Number(form.get('width')), Number(form.get('height')));
    if (!result.map) {
      setError(result.message);
      return;
    }
    const resized = result.map;
    commit(() => resized);
    setSelection(undefined);
    setDragPreview(undefined);
    setResizing(false);
  }

  function updateNpc(value: MapNpcSpawn) {
    commit((map) => ({ ...map, npcSpawns: (map.npcSpawns ?? []).map((spawn) => sameCell(spawn, value) ? value : spawn) }));
  }

  function placeNpc(cell: MapCell) {
    if (patrolMode && selectedNpc) {
      if (draft.layers.collision[indexOf(draft, cell)]) {
        setError(`El punto de patrulla (${cell.x}, ${cell.y}) tiene una colisión.`);
      } else if (selectedNpc.patrol.length < 32) {
        updateNpc({ ...selectedNpc, patrol: [...selectedNpc.patrol, cell] });
      }
      return;
    }
    const existing = draft.npcSpawns?.find((spawn) => sameCell(spawn, cell));
    if (existing) { setNpcCell(cell); setError(''); return; }
    if (!npcTemplate || npcCatalog.get(npcTemplate)?.document.retired) {
      setError('Elige una plantilla activa de NPC.');
    } else if (draft.layers.collision[indexOf(draft, cell)]) {
      setError(`La celda (${cell.x}, ${cell.y}) tiene una colisión.`);
    } else if ((draft.npcSpawns?.length ?? 0) < 128) {
      const spawn = { ...cell, npcId: npcTemplate, respawnSeconds: 30, maxAlive: 1, patrol: [] };
      commit((map) => ({ ...map, npcSpawns: [...(map.npcSpawns ?? []), spawn] }));
      setNpcCell(cell);
    }
  }

  async function save(toGame = false) {
    setBusy(true);
    setPublishing(toGame);
    setError('');
    setStatus('');
    let persisted = saved;
    try {
      if (dirty) {
        const response = await studioRequest(`${mapsPath}/${saved.id}`, jsonRequest('PUT', { revision: saved.revision, map: draft }));
        const updated = await response.json() as StudioMap;
        persisted = updated;
        setHistory((previous) => ({ ...previous, current: updated.map }));
        setSaved(updated);
        onSave(updated);
      }
      if (toGame) {
        const response = await studioRequest(`${worldMapPath}/${persisted.id}`, jsonRequest('POST', { revision: persisted.revision }));
        const release = await response.json() as WorldMapRelease;
        onPublish(release);
        setStatus(`Revisión ${release.revision} publicada. Entra con tu personaje para cargarla.`);
      } else {
        setStatus('Borrador guardado.');
      }
    } catch (failure) {
      const savedBeforeFailure = toGame && (persisted !== saved || !dirty);
      setError(savedBeforeFailure
        ? `La revisión ${persisted.revision} está guardada. No se confirmó la publicación. ${messageFor(failure)}`
        : messageFor(failure));
    } finally {
      setPublishing(false);
      setBusy(false);
    }
  }

  async function download() {
    setError('');
    try {
      const response = await studioRequest(`/api/studio/map-revisions/${saved.revision}/maps/${record.id}.json`);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `${record.id}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) { setError(messageFor(failure)); }
  }

  const brush = layer === 'collision' ? tool !== 'erase' : tool === 'erase' ? null : tile;

  function apply(start: MapCell, end: MapCell, cells: MapCell[]) {
    if (locked) return;
    switch (tool) {
      case 'brush':
      case 'erase':
        if (brush !== undefined) commit((map) => paint(map, layer, cells, brush));
        break;
      case 'fill':
        if (brush !== undefined) commit((map) => fill(map, layer, start, brush));
        break;
      case 'select':
        setSelection(rectangle(start, end));
        break;
      case 'paste':
        if (clipboard?.layer === layer) commit((map) => pasteArea(map, start, clipboard));
        break;
      case 'zone':
        if (draft.zones.length < 128) {
          const id = crypto.randomUUID();
          commit((map) => ({ ...map, zones: [...map.zones, { ...rectangle(start, end), kind: zoneKind, priority, id }] }));
        }
        break;
      case 'wall':
        commit((map) => paintWalls(map, wallLine(start, end, wallSide), eraseWall
          ? undefined : { height: wallHeight, tile: useWallTile ? tile ?? null : null }));
        break;
      case 'spawn': {
        const existing = draft.spawns.find((point) => sameCell(start, point));
        if (existing) commit((map) => ({ ...map, spawns: map.spawns.filter((point) => !sameCell(start, point)) }));
        else if (draft.layers.collision[indexOf(draft, start)]) setError(`La celda (${start.x}, ${start.y}) tiene una colisión.`);
        else if (draft.spawns.length < 128) commit((map) => ({ ...map, spawns: [...map.spawns, start] }));
        break;
      }
      case 'portal': {
        const existing = draft.portals.some((item) => sameCell(start, item));
        if (!existing && draft.portals.length >= 128) break;
        commit((map) => ({
          ...map, portals: [...map.portals.filter((item) => !sameCell(start, item)), { ...start, ...portal, targetX, targetY }],
        }));
        break;
      }
      case 'npc':
        placeNpc(start);
        break;
    }
  }

  return <div className="map-draft">
    <div className="map-draft-heading">
      <div>
        <h3>{saved.map.name}</h3>
        <p>{draft.width} × {draft.height} · {draft.tileSize} px</p>
      </div>
      <div className="map-actions">
        <button type="button" className="quiet" disabled={locked} onClick={() => setPreviewing(true)}>Vista de juego</button>
        <button type="button" className="quiet" disabled={locked} aria-expanded={resizing}
          onClick={() => { setResizing(!resizing); setError(''); }}>Redimensionar mapa</button>
        <button type="button" className="quiet" disabled={locked || !history.earlier.length} onClick={undo}>Deshacer</button>
        <button type="button" className="quiet" disabled={locked || !history.later.length} onClick={redo}>Rehacer</button>
        <button type="button" className="quiet" disabled={locked} onClick={() => { void download(); }}>Descargar JSON guardado</button>
      </div>
    </div>
    <div className="map-publication" role="group" aria-label="Publicación del mapa">
      <div className="map-publication-state">
        <p><strong>En juego</strong> {active ? `${active.name} · Revisión ${active.revision}`
          : active === null ? 'Claro inicial' : 'Versión sin confirmar'}</p>
        <p><strong>Borrador</strong> Revisión {saved.revision}{dirty ? ' · Cambios sin guardar'
          : isPublished ? ' · Publicado' : active !== undefined ? ' · Pendiente de publicar' : ''}</p>
      </div>
      <div className="map-actions">
        <button type="button" className={canPublish ? 'quiet' : undefined} disabled={locked || !dirty}
          onClick={() => { void save(); }}>{busy && !publishing ? 'Guardando…' : 'Guardar borrador'}</button>
        {canPublish && <button type="button" disabled={locked}
          onClick={() => { void save(true); }}>{publishing ? 'Publicando…' : 'Publicar versión'}</button>}
        {localGame && <a href={localGame} target="_blank" rel="noopener">Abrir juego</a>}
      </div>
      {canPublish && <p className="map-publication-help">La revisión publicada será el mapa de entrada para las nuevas conexiones.</p>}
      {status && <p className="map-notice" role="status">{status}</p>}
      {error && <p className="map-notice error" role="alert">{error}</p>}
    </div>
    {previewing && <MapGamePreview map={draft} textures={textures} onClose={() => setPreviewing(false)} />}
    {resizing && <form className="map-panel map-resize" onSubmit={resize}>
      <p>Las celdas conservan sus coordenadas. Puedes añadir o recortar bordes vacíos a la derecha y abajo.</p>
      <fieldset disabled={locked}>
        <label>Nuevo ancho (máx. {MAX_MAP_SIDE})<input type="number" name="width" min={1} max={MAX_MAP_SIDE} required defaultValue={draft.width} /></label>
        <label>Nuevo alto (máx. {MAX_MAP_SIDE})<input type="number" name="height" min={1} max={MAX_MAP_SIDE} required defaultValue={draft.height} /></label>
        <button type="submit">Aplicar tamaño</button>
        <button type="button" className="quiet" onClick={() => { setResizing(false); setError(''); }}>Cancelar</button>
      </fieldset>
    </form>}
    {missing && <p className="map-notice error" role="alert">No se pudieron cargar todas las revisiones de los tilesets.</p>}
    <details className="map-layer-guide">
      <summary>Guía rápida de las capas 2.5D</summary>
      <dl>
        <div><dt>Suelo</dt><dd>Se dibuja plano. Úsalo para hierba, caminos, charcos y marcas del terreno.</dd></div>
        <div><dt>Decoración inferior</dt><dd>Se levanta un poco sobre el suelo. Úsala para arbustos, cajas y piedras.</dd></div>
        <div><dt>Decoración superior</dt><dd>Se dibuja más alta. Úsala para árboles y postes.</dd></div>
        <div><dt>Muros</dt><dd>Une bordes de la cuadrícula y bloquea el paso. Cambia de borde para formar las esquinas.</dd></div>
        <div><dt>Colisiones</dt><dd>Bloquean el paso. Píntalas aparte en la base de los objetos que deban detener al personaje.</dd></div>
      </dl>
      <p>Abre <strong>Vista de juego</strong> y elige <strong>2.5D con relieve</strong> para revisar el resultado antes de publicar.</p>
    </details>
    <fieldset className="map-options" disabled={locked}>
      <label>Capa activa
        <select value={layer} onChange={(event) => {
          const next = event.target.value as MapLayer;
          setLayer(next);
          setSelection(undefined);
          if (tool === 'paste' && clipboard?.layer !== next) setTool('brush');
          if (next === 'collision') setShowCollisions(true);
        }}>
          {(Object.entries(layerLabels) as [MapLayer, string][]).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <label>Zoom
        <select value={zoom} onChange={(event) => setZoom(Number(event.target.value))}>
          {[50, 75, 100, 125, 150, 200, 250].map((value) => <option key={value} value={value}>{value}%</option>)}
        </select>
      </label>
      <label className="map-check"><input type="checkbox" checked={showGrid} onChange={(event) => setShowGrid(event.target.checked)} /> Cuadrícula</label>
      <label className="map-check"><input type="checkbox" checked={showCollisions} onChange={(event) => setShowCollisions(event.target.checked)} /> Mostrar colisiones</label>
      <label className="map-check"><input type="checkbox" checked={showAvatar} onChange={(event) => setShowAvatar(event.target.checked)} /> Personaje de prueba</label>
    </fieldset>
    <div className="map-actions map-tools" role="group" aria-label="Herramientas del mapa">
      {(Object.keys(TOOL_LABELS) as MapTool[]).map((id) =>
        <button key={id} type="button" className="quiet" aria-pressed={id === tool}
          disabled={locked || (id === 'paste' && clipboard?.layer !== layer)}
          onClick={() => { setTool(id); if (id !== 'select') setSelection(undefined); if (id !== 'npc') setPatrolMode(false); }}>{TOOL_LABELS[id]}</button>)}
      {tool === 'select' && <button type="button" className="quiet" disabled={locked || !selection} onClick={() => {
        if (!selection) return;
        setClipboard(copyArea(draft, layer, selection));
        setSelection(undefined);
        setTool('paste');
      }}>Copiar selección</button>}
    </div>
    <div className="map-layout">
      <div className={locked ? 'map-locked' : undefined}>
        <MapCanvas map={dragPreview ?? draft} textures={textures} zoom={zoom} grid={showGrid} collisions={showCollisions}
          avatar={showAvatar} tool={tool} selection={selection} focusZone={focusedZone} npcs={npcOverlay}
          wallSide={wallSide} eraseWall={eraseWall} onApply={apply} onDrag={(cells) => {
            if (!cells.length || locked || brush === undefined) setDragPreview(undefined);
            else setDragPreview((preview) => paint(preview ?? draft, layer, cells, brush));
          }} />
      </div>
      <aside className="map-inspector" aria-label="Paleta y propiedades">
        {tool === 'wall' && <fieldset className="map-panel map-wall-options" disabled={locked}>
          <legend>Muros</legend>
          <label>Borde de la celda
            <select value={wallSide} onChange={(event) => setWallSide(event.target.value as MapPortal['facing'])}>
              {PORTAL_DIRECTIONS.map((side) => <option key={side} value={side}>{wallArrows[side]} {directions[side]}</option>)}
            </select>
          </label>
          <label>Altura
            <select value={wallHeight} disabled={eraseWall} onChange={(event) => setWallHeight(Number(event.target.value) as MapWall['height'])}>
              <option value={1}>Baja</option><option value={2}>Media</option><option value={3}>Alta</option>
            </select>
          </label>
          <label className="map-check"><input type="checkbox" checked={useWallTile} disabled={eraseWall}
            onChange={(event) => setUseWallTile(event.target.checked)} /> Usar tesela de la paleta</label>
          <label className="map-check"><input type="checkbox" checked={eraseWall}
            onChange={(event) => setEraseWall(event.target.checked)} /> Borrar tramos</label>
          <p>Arrastra a lo largo del borde elegido. Los muros bloquean el paso automáticamente.</p>
        </fieldset>}
        {tool === 'npc' && <NpcPlacement catalog={npcCatalog} spawns={draft.npcSpawns ?? []} selected={selectedNpc}
          template={npcTemplate} patrol={patrolMode} error={npcDirectory.error} locked={locked}
          onTemplate={(value) => { setNpcTemplate(value); setPatrolMode(false); }}
          onSelect={(cell) => { setNpcCell(cell); setPatrolMode(false); }}
          onPatrol={setPatrolMode} onUpdate={updateNpc} onRemove={() => {
            if (!selectedNpc) return;
            commit((map) => ({ ...map, npcSpawns: (map.npcSpawns ?? []).filter((spawn) => !sameCell(spawn, selectedNpc)) }));
            setNpcCell(undefined); setPatrolMode(false);
          }} />}
        {tool === 'zone' && <div className="map-panel">
          <h3>Zonas</h3>
          <label>Tipo de zona
            <select value={zoneKind} onChange={(event) => setZoneKind(event.target.value as MapZone['kind'])}>
              {ZONE_KINDS.map((kind) => <option key={kind} value={kind}>{ZONE_LABELS[kind]}</option>)}
            </select>
          </label>
          <label>Prioridad<input type="number" value={priority} min={0} max={99}
            onChange={(event) => setPriority(Math.min(99, Math.max(0, Number(event.target.value) || 0)))} /></label>
          <p>Arrastra sobre el lienzo para dibujar una zona. En un solapamiento gana la prioridad más alta.</p>
          {draft.zones.map((zone, index) => <div className="map-zone-row" key={zone.id ?? index}
            data-located={Boolean(zone.id && zone.id === focusedZone?.id)}>
            <span>{ZONE_LABELS[zone.kind]} · {zone.x}, {zone.y} · P{zone.priority}</span>
            {zone.id ? <label>Nombre de zona<input value={zone.name ?? ''} maxLength={100} disabled={locked}
              onChange={(event) => {
                const name = event.target.value;
                commit((map) => ({ ...map, zones: map.zones.map((entry, position) => position === index ? { ...entry, name } : entry) }));
              }} /></label> : null}
            <div className="map-entry">
              <button type="button" className="quiet" disabled={locked} onClick={() => {
                if (zone.id) setLocatedZone(zone.id);
                else {
                  const id = crypto.randomUUID();
                  commit((map) => ({ ...map, zones: map.zones.map((entry, position) => position === index ? { ...entry, id } : entry) }));
                  setLocatedZone(id);
                }
              }}>{zone.id ? 'Localizar' : 'Habilitar para misiones'}</button>
              <button type="button" className="quiet" disabled={locked} aria-label={`Quitar zona ${index + 1}`}
                onClick={() => commit((map) => ({ ...map, zones: map.zones.filter((_, position) => position !== index) }))}>Quitar</button>
            </div>
          </div>)}
        </div>}
        {tool === 'portal' && <div className="map-panel">
          <h3>Destino del portal</h3>
          <p>Colócalo en una celda libre. En el juego se cruza con E. Para volver, coloca otro portal en el mapa de destino.</p>
          <label>Mapa de destino
            <select value={portal.targetMapId} onChange={(event) => setPortal({ ...portal, targetMapId: event.target.value, targetX: 0, targetY: 0 })}>
              {catalog.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <div className="map-destination">
            <label>Columna<input type="number" value={targetX} min={0} max={(target?.width ?? 1) - 1}
              onChange={(event) => setPortal({ ...portal, targetX: Math.min((target?.width ?? 1) - 1, Math.max(0, Number(event.target.value) || 0)) })} /></label>
            <label>Fila<input type="number" value={targetY} min={0} max={(target?.height ?? 1) - 1}
              onChange={(event) => setPortal({ ...portal, targetY: Math.min((target?.height ?? 1) - 1, Math.max(0, Number(event.target.value) || 0)) })} /></label>
          </div>
          <label>Orientación
            <select value={portal.facing} onChange={(event) => setPortal({ ...portal, facing: event.target.value as MapPortal['facing'] })}>
              {PORTAL_DIRECTIONS.map((direction) => <option key={direction} value={direction}>{directions[direction]}</option>)}
            </select>
          </label>
          <p>Pulsa una celda para colocar o actualizar el portal.</p>
          {draft.portals.map((item) => <div className="map-entry" key={`${item.x}:${item.y}`}>
            <button type="button" className="quiet" disabled={locked} aria-label={`Cargar destino del portal en ${item.x}, ${item.y}`}
              onClick={() => {
                const { targetMapId, targetX, targetY, facing } = item;
                setPortal({ targetMapId, targetX, targetY, facing });
              }}>{item.x}, {item.y}</button>
            <button type="button" className="quiet" disabled={locked} aria-label={`Quitar portal en ${item.x}, ${item.y}`}
              onClick={() => commit((map) => ({ ...map, portals: map.portals.filter((entry) => !sameCell(item, entry)) }))}>Quitar</button>
          </div>)}
        </div>}
        {tool === 'spawn' && <div className="map-panel"><h3>Puntos de inicio</h3><p>Pulsa una celda libre para añadir un inicio. Vuelve a pulsarla para quitarlo.</p></div>}
        <Palette onTexture={setTexture} onTile={setTile} />
      </aside>
    </div>
  </div>;
}
