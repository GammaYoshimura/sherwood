import { MAP_CHUNK_CELLS, worldMapChunk } from '@sherwood/shared';
import type { MapChunkDocument, WorldMapMetadata } from '@sherwood/shared';

/** Downloads a limited set of chunks and discards data outside the requested area. */
export class WorldChunks {
  private readonly loaded = new Map<string, MapChunkDocument>();
  private readonly pending = new Map<string, AbortController>();
  private readonly retryAfter = new Map<string, number>();
  private wanted = new Set<string>();
  private closed = false;

  constructor(
    private readonly releaseId: string,
    private readonly metadata: WorldMapMetadata,
    private readonly onChange: () => void,
    private readonly onError: (message: string) => void,
    signal: AbortSignal,
  ) {
    signal.addEventListener('abort', () => this.close(), { once: true });
    if (signal.aborted) this.close();
  }

  get(x: number, y: number) { return this.loaded.get(`${x},${y}`); }

  update(left: number, top: number, right: number, bottom: number, velocityX = 0, velocityY = 0) {
    if (this.closed) return;
    const columns = Math.ceil(this.metadata.width / MAP_CHUNK_CELLS);
    const rows = Math.ceil(this.metadata.height / MAP_CHUNK_CELLS);
    const minX = Math.max(0, Math.floor(left / MAP_CHUNK_CELLS) - 1 - Number(velocityX < 0));
    const minY = Math.max(0, Math.floor(top / MAP_CHUNK_CELLS) - 1 - Number(velocityY < 0));
    const maxX = Math.min(columns - 1, Math.floor(right / MAP_CHUNK_CELLS) + 1 + Number(velocityX > 0));
    const maxY = Math.min(rows - 1, Math.floor(bottom / MAP_CHUNK_CELLS) + 1 + Number(velocityY > 0));
    const wanted = new Set<string>();
    for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) wanted.add(`${x},${y}`);
    this.wanted = wanted;
    let changed = false;
    for (const key of this.loaded.keys()) if (!wanted.has(key)) { this.loaded.delete(key); changed = true; }
    for (const [key, controller] of this.pending) if (!wanted.has(key)) { controller.abort(); this.pending.delete(key); }
    for (const key of this.retryAfter.keys()) if (!wanted.has(key)) this.retryAfter.delete(key);
    if (changed) this.onChange();
    this.pump();
  }

  close() {
    this.closed = true;
    for (const controller of this.pending.values()) controller.abort();
    this.pending.clear();
    this.loaded.clear();
    this.retryAfter.clear();
    this.wanted.clear();
  }

  private pump() {
    if (this.closed) return;
    for (const key of this.wanted) {
      if (this.pending.size >= 6) break;
      if (this.loaded.has(key) || this.pending.has(key) || (this.retryAfter.get(key) ?? 0) > Date.now()) continue;
      const [x, y] = key.split(',').map(Number) as [number, number];
      const controller = new AbortController();
      this.pending.set(key, controller);
      void this.fetchChunk(x, y, controller.signal).then((chunk) => {
        if (this.closed || controller.signal.aborted || !this.wanted.has(key)) return;
        this.retryAfter.delete(key);
        this.loaded.set(key, chunk);
        this.onChange();
      }).catch(() => {
        if (!this.closed && !controller.signal.aborted) {
          this.retryAfter.set(key, Date.now() + 3000);
          this.onError('No se pudo cargar una parte del mapa.');
        }
      }).finally(() => {
        if (this.pending.get(key) === controller) this.pending.delete(key);
        this.pump();
      });
    }
  }

  private async fetchChunk(x: number, y: number, signal: AbortSignal) {
    const url = `/api/world/maps/${encodeURIComponent(this.releaseId)}/chunks/${x}/${y}`;
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error('Chunk no disponible');
    const { document } = worldMapChunk.parse(await response.json());
    const width = Math.min(MAP_CHUNK_CELLS, this.metadata.width - x * MAP_CHUNK_CELLS);
    const height = Math.min(MAP_CHUNK_CELLS, this.metadata.height - y * MAP_CHUNK_CELLS);
    if (document.mapId !== this.metadata.mapId || document.revision !== this.metadata.revision ||
      document.chunkX !== x || document.chunkY !== y || document.width !== width || document.height !== height) {
      throw new Error('Chunk incompatible');
    }
    return document;
  }
}
