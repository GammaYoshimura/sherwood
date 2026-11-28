import type { Prisma } from '@prisma/client';
import { npcDocument } from '@sherwood/shared';
import type { MapDocument, MapZoneSummary, QuestDocument } from '@sherwood/shared';

const questListing = { id: true, name: true, document: true } as const;
type QuestLink = { id: string; name: string; prerequisiteIds: string[] };

function circularChain(document: QuestDocument, id: string, quests: Map<string, QuestLink>) {
  const parent = new Map<string, string>();
  const pending: string[] = [];
  for (const next of document.prerequisiteIds) {
    parent.set(next, id);
    pending.push(next);
  }
  while (pending.length) {
    const candidate = pending.pop();
    if (!candidate) continue;
    if (candidate === id) {
      const chain = [document.name];
      let step = parent.get(candidate);
      while (step && step !== id) {
        chain.push(quests.get(step)?.name ?? step);
        step = parent.get(step);
      }
      chain.push(document.name);
      return `Cadena circular de misiones. ${chain.reverse().join(' → ')}.`;
    }
    for (const next of quests.get(candidate)?.prerequisiteIds ?? []) {
      if (parent.has(next)) continue;
      parent.set(next, candidate);
      pending.push(next);
    }
  }
}

export async function questReferenceError(database: Prisma.TransactionClient, document: QuestDocument, id?: string) {
  const npcIds = new Set<string>();
  if (document.startNpcId) npcIds.add(document.startNpcId);
  if (document.endNpcId) npcIds.add(document.endNpcId);
  const enemyIds = new Set<string>();
  const itemIds = new Set([...document.rewards.fixed, ...document.rewards.choices].map(({ itemId }) => itemId));
  const explored = document.objectives.filter((goal) => goal.kind === 'explore');
  for (const objective of document.objectives) {
    if (objective.kind === 'talk' || objective.kind === 'defeat') npcIds.add(objective.npcId);
    if (objective.kind === 'defeat') enemyIds.add(objective.npcId);
    if (objective.kind === 'collect') itemIds.add(objective.itemId);
  }
  const [npcs, itemCount, maps, saved] = await Promise.all([
    npcIds.size ? database.studioEncounter.findMany({
      where: { kind: 'npc', id: { in: [...npcIds] } }, select: questListing,
    }) : [],
    itemIds.size ? database.studioItem.count({ where: { id: { in: [...itemIds] } } }) : 0,
    explored.length ? database.studioMap.findMany({
      where: { id: { in: [...new Set(explored.map((objective) => objective.mapId))] } }, select: questListing,
    }) : [],
    document.prerequisiteIds.length ? database.studioEncounter.findMany({
      where: { kind: 'quest', ...(id ? {} : { id: { in: document.prerequisiteIds } }) }, select: questListing,
    }) : [],
  ]);
  if (npcs.length !== npcIds.size) return 'Hay un NPC vinculado que ya no existe.';
  for (const entry of npcs) {
    const npc = npcDocument.safeParse(entry.document);
    if (!npc.success || npc.data.retired) return `El NPC «${entry.name}» está retirado.`;
    if (enemyIds.has(entry.id) && npc.data.faction !== 'hostile') {
      return `El objetivo de derrotar debe apuntar a un enemigo hostil. Revisa «${entry.name}».`;
    }
  }
  if (itemCount !== itemIds.size) return 'Un objetivo o recompensa apunta a un objeto que ya no existe.';
  const zones = new Map(maps.map((map) => [map.id, zoneSummary(map)]));
  for (const objective of explored) {
    const map = zones.get(objective.mapId);
    if (!map?.zones.some((zone) => zone.id === objective.zoneId)) {
      return `El objetivo de exploración apunta a una zona inexistente${map ? ` en «${map.name}»` : ''}.`;
    }
  }
  const quests = new Map(saved.map((quest) => [quest.id, {
    id: quest.id, name: quest.name, prerequisiteIds: (quest.document as QuestDocument).prerequisiteIds,
  }]));
  if (document.prerequisiteIds.some((required) => required !== id && !quests.has(required))) {
    return 'Una misión requerida ya no existe.';
  }
  return id ? circularChain(document, id, quests) : undefined;
}

export function zoneSummary({ id, name, document }: { id: string; name: string; document: unknown }): MapZoneSummary {
  const zones = (document as MapDocument).zones.flatMap((zone) => zone.id ? [{ ...zone, id: zone.id }] : []);
  return { id, name, zones };
}

export async function questZoneRemovalError(database: Prisma.TransactionClient, mapId: string, map: MapDocument) {
  const ids = new Set(map.zones.map(({ id }) => id));
  const quests = await database.studioEncounter.findMany({
    where: { kind: 'quest', document: { path: ['objectives'], array_contains: [{ kind: 'explore', mapId }] } },
    select: { name: true, document: true },
  });
  for (const quest of quests) {
    if ((quest.document as QuestDocument).objectives.some((goal) => goal.kind === 'explore' && goal.mapId === mapId && !ids.has(goal.zoneId))) {
      return `La misión «${quest.name}» usa una zona que estás quitando. Actualiza su objetivo de exploración primero.`;
    }
  }
}
