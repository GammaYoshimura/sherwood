import { useEffect, useRef, useState } from 'react';
import { APPEARANCES, isWalkable, mapGeometry, WORLD } from '@sherwood/shared';
import type { MapCell, MapDocument } from '@sherwood/shared';
import { createMapLayers, createWorldAvatar, drawIsometricMap, drawTiledMap, isometricProjection } from '@sherwood/world-renderer';
import type { TilesetTexture } from '@sherwood/world-renderer';
import type Phaser from 'phaser';

const steps: Record<string, MapCell> = {
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
};

const views = {
  top: { label: 'Cenital 2D', description: 'Vista desde arriba con el arte actual.' },
  isometric: { label: 'Isométrica', description: 'El suelo se ve en rombos y las teselas quedan sobre el plano.' },
  relief: { label: '2.5D con relieve', description: 'La decoración se levanta sobre el suelo y puede tapar al personaje según su posición.' },
} as const;
type View = keyof typeof views;

export function MapGamePreview({ map, textures, onClose }: {
  map: MapDocument; textures: ReadonlyMap<string, TilesetTexture>; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const move = useRef<((step: MapCell) => void) | undefined>(undefined);
  const lastCell = useRef<MapCell | undefined>(undefined);
  const [view, setView] = useState<View>('top');
  const [position, setPosition] = useState<MapCell>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    let active = true;
    let game: Phaser.Game | undefined;
    const host = document.createElement('div');
    host.className = 'map-game-host';
    setError('');
    setLoading(true);
    function fail() {
      if (active) { setError('No se pudo abrir esta vista.'); setLoading(false); }
    }
    void import('phaser').then(({ default: engine }) => {
      const parent = surface.current;
      if (!active || !parent) return;
      parent.append(host);
      const { width, height, tileSize } = map;
      const projection = view === 'top' ? undefined : isometricProjection(map);
      const geometry = mapGeometry(map);
      const isFree = ({ x, y }: MapCell) => x >= 0 && x < width && y >= 0 && y < height && !map.layers.collision[y * width + x];
      game = new engine.Game({
        type: engine.AUTO,
        parent: host,
        width: projection?.width ?? width * tileSize,
        height: projection?.height ?? height * tileSize,
        backgroundColor: '#0b1510',
        scale: { mode: engine.Scale.FIT, autoCenter: engine.Scale.CENTER_BOTH },
        render: { pixelArt: true },
        input: { keyboard: false },
        audio: { noAudio: true },
        scene: {
          create(this: Phaser.Scene) {
            if (!active) return;
            try {
              const display = projection
                ? drawIsometricMap(this, map, textures, projection, view === 'relief')
                : drawTopView(this, map, textures);
              const remembered = lastCell.current;
              const firstFree = map.layers.collision.findIndex((blocked) => !blocked);
              const first = remembered && isFree(remembered) ? remembered : map.spawns.find(isFree) ??
                (firstFree >= 0 ? { x: firstFree % width, y: Math.floor(firstFree / width) } : undefined);
              function place(next: MapCell) {
                if (!isFree(next)) return;
                lastCell.current = next;
                display.place(next);
                if (active) setPosition(next);
              }
              if (first) place(first);
              else { lastCell.current = undefined; setPosition(undefined); display.place(); }
              this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
                const { worldX: x, worldY: y } = pointer;
                place(projection?.cellAt({ x, y }) ?? { x: Math.floor(x / tileSize), y: Math.floor(y / tileSize) });
              });
              move.current = (step) => {
                const cell = lastCell.current;
                if (!cell) return;
                const midpoint = { x: (cell.x + 0.5 + step.x * 0.5) * WORLD.cell, y: (cell.y + 0.5 + step.y * 0.5) * WORLD.cell };
                if (isWalkable(midpoint, geometry)) place({ x: cell.x + step.x, y: cell.y + step.y });
              };
              setLoading(false);
            } catch {
              fail();
            }
          },
        },
      });
    }).catch(fail);
    return () => {
      active = false;
      move.current = undefined;
      game?.destroy(true);
      host.remove();
    };
  }, [map, textures, view]);

  return <dialog className="map-game-preview" ref={dialog} onClose={onClose} aria-labelledby="map-game-title">
    <header>
      <div>
        <h3 id="map-game-title">Vista de juego</h3>
        <p>{map.name}</p>
      </div>
      <button type="button" className="quiet" onClick={() => dialog.current?.close()}>Cerrar vista</button>
    </header>
    <div className="map-view-options" role="group" aria-label="Perspectiva del mapa">
      {(Object.keys(views) as View[]).map((mode) => <button type="button" key={mode} className="quiet"
        aria-pressed={view === mode} onClick={() => setView(mode)}>{views[mode].label}</button>)}
    </div>
    <p className="map-view-description">{views[view].description}</p>
    <div ref={surface} className="map-game-surface" tabIndex={0} aria-label="Mapa en Phaser" data-view={view}
      onPointerDown={() => surface.current?.focus({ preventScroll: true })}
      onKeyDown={(event) => {
        const step = steps[event.key];
        if (step) { event.preventDefault(); move.current?.(step); }
      }} />
    {error ? <p className="error" role="alert">{error}</p> : <p role="status">
      {loading ? 'Cargando la vista…' : position
        ? `Celda ${position.x}, ${position.y} · Pulsa una celda libre o usa las flechas.`
        : 'El borrador no tiene celdas transitables.'}
    </p>}
  </dialog>;
}

function drawTopView(scene: Phaser.Scene, map: MapDocument, textures: ReadonlyMap<string, TilesetTexture>) {
  const { tileSize } = map;
  const layers = createMapLayers(scene);
  drawTiledMap(layers, map, textures);
  const actor = createWorldAvatar(scene, 0, 0, Math.min(WORLD.playerRadius, tileSize * 0.32), APPEARANCES.amber.color, true);
  layers.actors.add(actor);
  return {
    place(cell?: MapCell) {
      actor.setVisible(Boolean(cell));
      if (cell) actor.setPosition((cell.x + 0.5) * tileSize, (cell.y + 0.5) * tileSize);
    },
  };
}
