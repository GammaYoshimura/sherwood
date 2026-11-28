import { CHUNK_CELLS, WORLD } from '@sherwood/shared';
import type { Player, Point } from '@sherwood/shared';

const chunkSize = CHUNK_CELLS * WORLD.cell;
// Three chunks of padding cover the widest current camera and leave room for camera follow lag.
const radius = 3 * chunkSize;
const chunkAt = (value: number) => Math.floor(value / chunkSize);
const indexKey = (x: number, y: number) => `${x},${y}`;

export function playerInterest(players: Player[]) {
  const chunks = new Map<string, Player[]>();
  for (const player of players) {
    const key = indexKey(chunkAt(player.x), chunkAt(player.y));
    const nearby = chunks.get(key);
    if (nearby) nearby.push(player);
    else chunks.set(key, [player]);
  }

  return ({ x, y }: Point) => {
    const nearby: Player[] = [];
    const limitX = chunkAt(x + radius);
    const limitY = chunkAt(y + radius);
    for (let cy = chunkAt(y - radius); cy <= limitY; cy += 1) {
      for (let cx = chunkAt(x - radius); cx <= limitX; cx += 1) {
        for (const player of chunks.get(indexKey(cx, cy)) ?? []) {
          if (Math.abs(player.x - x) <= radius && Math.abs(player.y - y) <= radius) nearby.push(player);
        }
      }
    }
    return nearby;
  };
}
