import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { frameRect, gridSize, TILE_LAYERS, tileKey } from '@sherwood/shared';
import type { MapCell, MapDocument, MapPortal, MapWall, MapZone, Tile } from '@sherwood/shared';
import type { TilesetTexture } from '@sherwood/world-renderer';
import { line, rectangle, sameCell, wallLine, winningZone } from './map-tools.js';
import { npcFactionColor } from './npc-placement.js';
import type { NpcOverlay } from './npc-placement.js';

export const ZONE_LABELS = { sanctuary: 'Santuario', pvp: 'PvP', transition: 'Transición' };
export const TOOL_LABELS = {
  brush: 'Pincel', fill: 'Relleno', erase: 'Borrador', select: 'Selección', paste: 'Pegar',
  pan: 'Mover vista', wall: 'Muros', zone: 'Zona', spawn: 'Inicio', portal: 'Portal', npc: 'NPC',
};
export type MapTool = keyof typeof TOOL_LABELS;
type Area = ReturnType<typeof rectangle>;
type Gesture = {
  start: MapCell;
  end: MapCell;
  previous: MapCell;
  cells: MapCell[];
  clientX: number;
  clientY: number;
};

const cellSize = 24;
const wallDirection = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] } as const;
const zoneColors: Record<MapZone['kind'], string> = { sanctuary: '#61e1a1', pvp: '#ff7a8a', transition: '#70c8ff' };

function pointerCell(event: PointerEvent<HTMLCanvasElement>, map: MapDocument): MapCell {
  const bounds = event.currentTarget.getBoundingClientRect();
  const cell = (offset: number, length: number, count: number) =>
    Math.max(0, Math.min(count - 1, Math.floor(offset * count / length)));
  return { x: cell(event.clientX - bounds.left, bounds.width, map.width), y: cell(event.clientY - bounds.top, bounds.height, map.height) };
}

function drawTile(context: CanvasRenderingContext2D, tile: Tile, textures: Map<string, TilesetTexture>, x: number, y: number) {
  const texture = textures.get(tileKey(tile));
  if (!texture) {
    context.fillStyle = '#594451';
    context.fillRect(x + 2, y + 2, cellSize - 4, cellSize - 4);
    return;
  }
  const { asset, image } = texture;
  const { grid } = asset.metadata;
  const { columns } = gridSize(asset.width, asset.height, grid);
  const frame = frameRect(tile.frame, columns, grid);
  context.drawImage(image, frame.x, frame.y, frame.width, frame.height, x, y, cellSize, cellSize);
}

function drawMarker(context: CanvasRenderingContext2D, point: MapCell, label: string, color: string) {
  const x = (point.x + 0.5) * cellSize, y = (point.y + 0.5) * cellSize;
  context.fillStyle = color;
  context.beginPath();
  context.arc(x, y, 8, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = '#101914';
  context.font = 'bold 11px system-ui';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(label, x, y + 0.5);
}

function drawAvatar(context: CanvasRenderingContext2D, point: MapCell) {
  const x = point.x * cellSize + 5, y = point.y * cellSize + 3;
  context.fillStyle = '#2c292f';
  context.fillRect(x + 3, y, 8, 9);
  context.fillRect(x, y + 8, 14, 8);
  context.fillRect(x + 3, y + 14, 3, 5);
  context.fillRect(x + 8, y + 14, 3, 5);
  context.fillStyle = '#f2c68c';
  context.fillRect(x + 4, y + 2, 6, 6);
  context.fillStyle = '#9d779b';
  context.fillRect(x + 1, y + 9, 12, 5);
  context.fillStyle = '#ffe089';
  context.fillRect(x + 6, y + 10, 2, 3);
}

export function MapCanvas({ map, textures, zoom, grid, collisions, avatar, tool, selection, onDrag, onApply, npcs, focusZone, wallSide, eraseWall }: {
  map: MapDocument;
  textures: Map<string, TilesetTexture>;
  zoom: number;
  grid: boolean;
  collisions: boolean;
  avatar: boolean;
  tool: MapTool;
  selection: Area | undefined;
  focusZone?: MapZone;
  wallSide: MapPortal['facing'];
  eraseWall: boolean;
  npcs: NpcOverlay;
  onDrag: (cells: MapCell[]) => void;
  onApply: (start: MapCell, end: MapCell, cells: MapCell[]) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | undefined>(undefined);
  const [hover, setHover] = useState<MapCell>();
  const [dragArea, setDragArea] = useState<Area>();
  const [dragWall, setDragWall] = useState<{ start: MapCell; end: MapCell }>();
  const width = map.width * cellSize, height = map.height * cellSize;
  const hoveredCell = hover && hover.x < map.width && hover.y < map.height ? hover : undefined;
  const effectiveZone = hoveredCell && winningZone(map.zones, hoveredCell);

  useEffect(() => {
    const view = viewport.current;
    if (!view || !focusZone) return;
    const scale = cellSize * zoom / 100;
    view.scrollTo((focusZone.x + focusZone.width / 2) * scale - view.clientWidth / 2,
      (focusZone.y + focusZone.height / 2) * scale - view.clientHeight / 2);
  }, [focusZone?.id, focusZone?.x, focusZone?.y, focusZone?.width, focusZone?.height, zoom]);

  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.imageSmoothingEnabled = false;
    context.fillStyle = '#17221d';
    context.fillRect(0, 0, width, height);
    for (let y = 0; y < map.height; y += 1) {
      for (let x = (y % 2); x < map.width; x += 2) {
        context.fillStyle = '#1c2a23';
        context.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
      }
    }
    for (const layer of TILE_LAYERS) {
      if (layer === 'upper' && avatar) {
        const point = hoveredCell ?? map.spawns[0] ?? { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) };
        drawAvatar(context, point);
      }
      map.layers[layer].forEach((tile, index) => {
        if (tile) drawTile(context, tile, textures, index % map.width * cellSize, Math.floor(index / map.width) * cellSize);
      });
    }
    if (collisions) {
      map.layers.collision.forEach((blocked, index) => {
        if (!blocked) return;
        const x = index % map.width * cellSize, y = Math.floor(index / map.width) * cellSize;
        context.fillStyle = '#ff776e70';
        context.fillRect(x, y, cellSize, cellSize);
        context.strokeStyle = '#ffd0ab';
        context.beginPath();
        context.moveTo(x + 5, y + 5); context.lineTo(x + 19, y + 19);
        context.moveTo(x + 19, y + 5); context.lineTo(x + 5, y + 19);
        context.stroke();
      });
    }
    for (const zone of [...map.zones].sort((first, second) => first.priority - second.priority)) {
      context.fillStyle = zoneColors[zone.kind] + '20';
      context.strokeStyle = zoneColors[zone.kind];
      context.fillRect(zone.x * cellSize, zone.y * cellSize, zone.width * cellSize, zone.height * cellSize);
      context.strokeRect(zone.x * cellSize + 1, zone.y * cellSize + 1, zone.width * cellSize - 2, zone.height * cellSize - 2);
    }
    if (grid) {
      context.strokeStyle = '#e2f1d934';
      context.beginPath();
      for (let x = cellSize; x < width; x += cellSize) { context.moveTo(x + 0.5, 0); context.lineTo(x + 0.5, height); }
      for (let y = cellSize; y < height; y += cellSize) { context.moveTo(0, y + 0.5); context.lineTo(width, y + 0.5); }
      context.stroke();
    }
    function drawWalls(edges: Iterable<Pick<MapWall, 'x' | 'y' | 'axis'>>, color: string, thickness: number) {
      if (!context) return;
      context.strokeStyle = color;
      context.lineWidth = thickness;
      context.beginPath();
      for (const { x, y, axis } of edges) {
        context.moveTo(x * cellSize, y * cellSize);
        context.lineTo((x + Number(axis === 'x')) * cellSize, (y + Number(axis === 'y')) * cellSize);
      }
      context.stroke();
      context.lineWidth = 1;
    }
    drawWalls(map.walls ?? [], '#d9b694', 4);
    if (tool === 'wall' && hoveredCell) {
      const current = dragWall ?? { start: hoveredCell, end: hoveredCell };
      const color = eraseWall ? '#ff8e82' : '#fff0aa';
      const edges = wallLine(current.start, current.end, wallSide);
      drawWalls(edges, color, 6);
      const [dx, dy] = wallDirection[wallSide];
      const { x, y } = edges[0]!;
      const tipX = (x + Number(dy !== 0) * 0.5) * cellSize - dx * 5;
      const tipY = (y + Number(dx !== 0) * 0.5) * cellSize - dy * 5;
      context.strokeStyle = color;
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(tipX - dx * 8, tipY - dy * 8);
      context.lineTo(tipX, tipY);
      context.moveTo(tipX - dx * 4 + dy * 3, tipY - dy * 4 - dx * 3);
      context.lineTo(tipX, tipY);
      context.lineTo(tipX - dx * 4 - dy * 3, tipY - dy * 4 + dx * 3);
      context.stroke();
      context.lineWidth = 1;
    }
    for (const spawn of map.spawns) drawMarker(context, spawn, 'I', '#d9ffae');
    for (const portal of map.portals) drawMarker(context, portal, 'P', '#a4d6ff');
    const selected = npcs.selected;
    if (tool === 'npc' && selected) {
      const originX = (selected.x + 0.5) * cellSize;
      const originY = (selected.y + 0.5) * cellSize;
      const behavior = npcs.catalog.get(selected.npcId)?.document.behavior;
      if (behavior?.kind === 'aggressive') {
        for (const [radius, color] of [[behavior.perception, '#f7bd80'], [behavior.leash, '#83bde6']] as const) {
          context.strokeStyle = color;
          context.beginPath();
          context.arc(originX, originY, radius * cellSize, 0, Math.PI * 2);
          context.stroke();
        }
      }
      if (selected.patrol.length) {
        context.strokeStyle = '#ffdc92';
        context.beginPath();
        context.moveTo(originX, originY);
        for (const point of selected.patrol) context.lineTo((point.x + 0.5) * cellSize, (point.y + 0.5) * cellSize);
        context.stroke();
        selected.patrol.forEach((point, index) => drawMarker(context, point, String(index + 1), '#ffdc92'));
      }
    }
    for (const spawn of map.npcSpawns ?? []) {
      const npc = npcs.catalog.get(spawn.npcId)?.document;
      const invalid = npcs.ready && (!npc || npc.retired);
      drawMarker(context, spawn, invalid ? '!' : 'N', invalid ? '#ff796c' : npc ? npcFactionColor[npc.faction] : '#dac7f3');
    }
    const area = dragArea ?? selection ?? focusZone ?? (hoveredCell && rectangle(hoveredCell, hoveredCell));
    if (area) {
      context.strokeStyle = '#fff0bc';
      context.strokeRect(area.x * cellSize + 1.5, area.y * cellSize + 1.5, area.width * cellSize - 3, area.height * cellSize - 3);
    }
  }, [map, textures, width, height, grid, collisions, avatar, hoveredCell, dragArea, selection, tool, npcs, focusZone, dragWall, wallSide, eraseWall]);

  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0 || gesture.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const cell = pointerCell(event, map);
    setHover(cell);
    gesture.current = { start: cell, end: cell, previous: cell, cells: [cell], clientX: event.clientX, clientY: event.clientY };
    if (tool === 'brush' || tool === 'erase') onDrag([cell]);
    if (tool === 'select' || tool === 'zone') setDragArea(rectangle(cell, cell));
    if (tool === 'wall') setDragWall({ start: cell, end: cell });
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const active = gesture.current;
    if (active && tool === 'pan' && viewport.current) {
      viewport.current.scrollBy(active.clientX - event.clientX, active.clientY - event.clientY);
      active.clientX = event.clientX;
      active.clientY = event.clientY;
      return;
    }
    const next = pointerCell(event, map);
    setHover((previous) => previous && sameCell(previous, next) ? previous : next);
    if (!active || sameCell(active.previous, next)) return;
    active.end = next;
    if (tool === 'brush' || tool === 'erase') {
      const cells = line(active.previous, next).slice(1);
      active.cells.push(...cells);
      onDrag(cells);
    }
    if (tool === 'select' || tool === 'zone') setDragArea(rectangle(active.start, next));
    if (tool === 'wall') setDragWall({ start: active.start, end: next });
    active.previous = next;
  }

  function finish(event: PointerEvent<HTMLCanvasElement>, canceled = false) {
    const active = gesture.current;
    if (!active) return;
    if (!canceled) move(event);
    gesture.current = undefined;
    setDragArea(undefined);
    setDragWall(undefined);
    onDrag([]);
    if (!canceled && tool !== 'pan') onApply(active.start, active.end, active.cells);
  }

  return <div className="map-workspace">
    <div ref={viewport} className="map-viewport" tabIndex={0} aria-label="Vista desplazable del mapa">
      <canvas ref={canvas} width={width} height={height} aria-label="Lienzo del mapa" data-tool={tool}
        style={{ width: width * zoom / 100, height: height * zoom / 100 }}
        onPointerDown={start} onPointerMove={move} onPointerUp={(event) => finish(event)}
        onPointerCancel={(event) => finish(event, true)} onLostPointerCapture={(event) => finish(event, true)}
        onPointerLeave={() => { if (!gesture.current) setHover(undefined); }} />
    </div>
    <p className="map-coordinates">
      {hoveredCell ? `Celda ${hoveredCell.x}, ${hoveredCell.y}` : 'Pasa por el lienzo para ver las coordenadas.'}
      {effectiveZone && ` · ${ZONE_LABELS[effectiveZone.kind]} (prioridad ${effectiveZone.priority})`}
    </p>
  </div>;
}

export function TilesetPalette({ texture, frame, onPick }: {
  texture: TilesetTexture;
  frame: number;
  onPick: (frame: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { asset, image } = texture;
  const { grid } = asset.metadata;
  const { columns, rows } = gridSize(asset.width, asset.height, grid);
  const count = columns * rows;
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, asset.width, asset.height);
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0);
    for (let index = 0; index < count; index += 1) {
      const cell = frameRect(index, columns, grid);
      context.strokeStyle = '#dff4d680';
      context.strokeRect(cell.x + 0.5, cell.y + 0.5, cell.width - 1, cell.height - 1);
    }
    if (count > 0) {
      const selected = frameRect(frame, columns, grid);
      context.strokeStyle = '#fff0a8';
      context.strokeRect(selected.x + 1.5, selected.y + 1.5, selected.width - 3, selected.height - 3);
    }
  }, [asset, image, grid, columns, count, frame]);
  return <>
    <div className="map-palette-sheet">
      <canvas ref={canvas} width={asset.width} height={asset.height} aria-label="Hoja de teselas"
        onClick={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          const x = (event.clientX - bounds.left) * asset.width / bounds.width - grid.margin;
          const y = (event.clientY - bounds.top) * asset.height / bounds.height - grid.margin;
          const dx = grid.width + grid.spacing, dy = grid.height + grid.spacing;
          const column = Math.floor(x / dx), row = Math.floor(y / dy);
          if (column >= 0 && column < columns && row >= 0 && row < rows && x % dx < grid.width && y % dy < grid.height) {
            onPick(row * columns + column);
          }
        }} />
    </div>
    <label>Tesela
      <select value={frame} onChange={(event) => onPick(Number(event.target.value))}>
        {Array.from({ length: count }, (_, index) =>
          <option key={index} value={index}>{index + 1} · {index % columns + 1}, {Math.floor(index / columns) + 1}</option>)}
      </select>
    </label>
  </>;
}
