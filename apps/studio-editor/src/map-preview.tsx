import { useEffect, useRef, useState } from 'react';
import { APPEARANCES, WORLD } from '@sherwood/shared';
import type { MapCell, MapDocument } from '@sherwood/shared';
import { createMapLayers, createWorldAvatar, drawTiledMap } from '@sherwood/world-renderer';
import type { TilesetTexture } from '@sherwood/world-renderer';
import type Phaser from 'phaser';

const steps: Record<string, MapCell> = {
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
};

export function MapGamePreview({ map, textures, onClose }: {
  map: MapDocument; textures: ReadonlyMap<string, TilesetTexture>; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const move = useRef<((step: MapCell) => void) | undefined>(undefined);
  const [position, setPosition] = useState<MapCell>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    let active = true;
    let game: Phaser.Game | undefined;
    setError('');
    setLoading(true);
    setPosition(undefined);
    void import('phaser').then(({ default: engine }) => {
      const parent = surface.current;
      if (!active || !parent) return;
      const { width, height, tileSize } = map;
      const isFree = ({ x, y }: MapCell) => x >= 0 && x < width && y >= 0 && y < height && !map.layers.collision[y * width + x];
      game = new engine.Game({
        type: engine.AUTO,
        parent,
        width: width * tileSize,
        height: height * tileSize,
        scale: { mode: engine.Scale.FIT, autoCenter: engine.Scale.CENTER_BOTH },
        render: { pixelArt: true },
        input: { keyboard: false },
        audio: { noAudio: true },
        scene: {
          create(this: Phaser.Scene) {
            if (!active) return;
            const layers = createMapLayers(this);
            drawTiledMap(layers, map, textures);
            const firstFree = map.layers.collision.findIndex((blocked) => !blocked);
            let cell = map.spawns.find(isFree) ?? { x: firstFree % width, y: Math.floor(firstFree / width) };
            const actor = createWorldAvatar(this, 0, 0, Math.min(WORLD.playerRadius, tileSize * 0.32), APPEARANCES.amber.color, true);
            layers.actors.add(actor);
            actor.setVisible(isFree(cell));
            function place(next: MapCell) {
              if (!isFree(next)) return;
              cell = next;
              actor.setPosition((cell.x + 0.5) * tileSize, (cell.y + 0.5) * tileSize);
              if (active) setPosition(cell);
            }
            place(cell);
            this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
              place({ x: Math.floor(pointer.worldX / tileSize), y: Math.floor(pointer.worldY / tileSize) });
            });
            move.current = (step) => place({ x: cell.x + step.x, y: cell.y + step.y });
            if (active) setLoading(false);
          },
        },
      });
    }).catch(() => {
      if (active) { setError('No se pudo abrir la vista de juego.'); setLoading(false); }
    });
    return () => {
      active = false;
      move.current = undefined;
      game?.destroy(true);
    };
  }, [map, textures]);

  return <dialog className="map-game-preview" ref={dialog} onClose={onClose} aria-labelledby="map-game-title">
    <header>
      <div>
        <h3 id="map-game-title">Vista de juego</h3>
        <p>{map.name}</p>
      </div>
      <button type="button" className="quiet" onClick={() => dialog.current?.close()}>Cerrar vista</button>
    </header>
    <div ref={surface} className="map-game-surface" tabIndex={0} aria-label="Mapa en Phaser"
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
