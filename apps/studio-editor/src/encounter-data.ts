import { useEffect, useState } from 'react';
import type { EncounterDraft, EncounterPage, LootDocument, NpcDocument, QuestDocument } from '@sherwood/shared';
import { studioRequest, StudioError } from './api.js';

export const npcPath = '/api/studio/npcs';
export const lootPath = '/api/studio/loot-tables';
export const questPath = '/api/studio/quests';
export const encounterError = (error: unknown) => error instanceof StudioError ? error.message : 'No se pudo completar la operación.';

export function useDirectory<T>(path: string, itemsOf: (data: unknown) => { rows: T[]; hasMore: boolean }, refresh = 0) {
  const [items, setItems] = useState<T[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const result: T[] = [];
      for (let page = 1; page <= 1000; page += 1) {
        const separator = path.includes('?') ? '&' : '?';
        const response = await studioRequest(`${path}${separator}page=${page}`, { signal: controller.signal });
        const batch = itemsOf(await response.json());
        result.push(...batch.rows);
        if (!batch.hasMore) break;
      }
      if (!controller.signal.aborted) setItems(result);
    }
    setError('');
    void load().catch((failure: unknown) => { if (!controller.signal.aborted) setError(encounterError(failure)); });
    return () => controller.abort();
  }, [itemsOf, path, refresh]);
  return { items, error };
}

export function encounterRows<T>(data: unknown) {
  const { entries, hasMore } = data as EncounterPage<T>;
  return { rows: entries, hasMore };
}

export const npcRows = encounterRows<NpcDocument>;
export const lootRows = encounterRows<LootDocument>;
export const questRows = encounterRows<QuestDocument>;
export type NpcDraft = EncounterDraft<NpcDocument>;
export type LootDraft = EncounterDraft<LootDocument>;
export type QuestDraft = EncounterDraft<QuestDocument>;
