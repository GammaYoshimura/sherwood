import type { PrismaClient } from '@prisma/client';
import type { MapPosition } from './world.js';

const BATCH_SIZE = 25;

export function createPositionStore(database: PrismaClient) {
  const pending = new Map<string, MapPosition>();
  let writing: Promise<void> | undefined;

  function remember(id: string, position: MapPosition) {
    pending.set(id, position);
  }

  async function writePending() {
    while (pending.size) {
      const batch = [...pending].slice(0, BATCH_SIZE);
      await database.$transaction(batch.map(([id, { x, y, mapId }]) => database.character.updateMany({
        where: { id },
        data: { positionX: x, positionY: y, positionMapId: mapId ?? null },
      })));
      for (const [id, position] of batch) {
        if (pending.get(id) === position) pending.delete(id);
      }
    }
  }

  function flush() {
    if (!pending.size && !writing) return Promise.resolve();
    writing ??= writePending().finally(() => { writing = undefined; });
    return writing;
  }

  return { remember, flush };
}
