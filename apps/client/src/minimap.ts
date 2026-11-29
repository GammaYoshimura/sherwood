import { frameRect, gridSize, tileKey, WORLD } from '@sherwood/shared';
import type { Player, Point } from '@sherwood/shared';
import type { WorldContent } from './world-content.js';

/** North is the map's negative Y direction, independent of camera zoom. */
export function createMinimap(canvas: HTMLCanvasElement, content: WorldContent) {
  const context = canvas.getContext('2d')!;
  const background = document.createElement('canvas');
  background.width = canvas.width;
  background.height = canvas.height;
  const image = background.getContext('2d')!;
  image.imageSmoothingEnabled = false;
  const { map, textures } = content;
  const scale = Math.min(canvas.width / map.width, canvas.height / map.height);
  const left = (canvas.width - map.width * scale) / 2;
  const top = (canvas.height - map.height * scale) / 2;
  image.fillStyle = '#111e18';
  image.fillRect(0, 0, canvas.width, canvas.height);
  image.fillStyle = '#283b2b';
  image.fillRect(left, top, map.width * scale, map.height * scale);
  for (const layer of [map.layers.ground, map.layers.detail, map.layers.upper]) {
    layer.forEach((tile, index) => {
      if (!tile) return;
      const texture = textures.get(tileKey(tile));
      if (!texture) return;
      const grid = texture.asset.metadata.grid;
      const { columns, rows } = gridSize(texture.asset.width, texture.asset.height, grid);
      if (!columns || tile.frame >= columns * rows) return;
      const source = frameRect(tile.frame, columns, grid);
      image.drawImage(texture.image, source.x, source.y, source.width, source.height,
        left + index % map.width * scale, top + Math.floor(index / map.width) * scale, scale, scale);
    });
  }
  image.strokeStyle = '#e2c8a0';
  image.lineWidth = Math.max(1, scale / 8);
  for (const wall of map.walls ?? []) {
    image.beginPath();
    image.moveTo(left + wall.x * scale, top + wall.y * scale);
    image.lineTo(left + (wall.x + Number(wall.axis === 'x')) * scale, top + (wall.y + Number(wall.axis === 'y')) * scale);
    image.stroke();
  }
  const point = (x: number, y: number) => ({ x: left + x * scale, y: top + y * scale });
  return (local?: Point, others: Iterable<Player> = [], npcs: Point[] = []) => {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(background, 0, 0);
    for (const portal of map.portals) {
      const pos = point(portal.x + 0.5, portal.y + 0.5);
      context.fillStyle = '#70e5f2';
      context.strokeStyle = '#102c31';
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(pos.x, pos.y - 5); context.lineTo(pos.x + 5, pos.y);
      context.lineTo(pos.x, pos.y + 5); context.lineTo(pos.x - 5, pos.y);
      context.closePath(); context.fill(); context.stroke();
    }
    const dot = (position: Point, color: string, radius: number) => {
      const pos = point(position.x / WORLD.cell, position.y / WORLD.cell);
      context.fillStyle = color; context.strokeStyle = '#142119'; context.lineWidth = 2;
      context.beginPath(); context.arc(pos.x, pos.y, radius, 0, Math.PI * 2); context.fill(); context.stroke();
    };
    for (const player of others) dot(player, '#d9ecdd', 3);
    for (const npc of npcs) dot(npc, '#91cf91', 3);
    if (local) dot(local, '#ffd876', 5);
  };
}
