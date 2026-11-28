import { z } from 'zod';
import { studioRevision } from './studio.js';

export const QUEST_STATES = { available: 'Disponible', inProgress: 'En curso', ready: 'Entregable' } as const;
export const QUEST_OBJECTIVES = { defeat: 'Derrotar', collect: 'Recolectar', talk: 'Conversar', explore: 'Explorar' } as const;
const id = z.uuid();
const quantity = z.int().min(1).max(10000);
const reward = z.object({ itemId: id, quantity });
const objective = z.discriminatedUnion('kind', [
  z.object({ id, kind: z.literal('defeat'), npcId: id, quantity }),
  z.object({ id, kind: z.literal('collect'), itemId: id, quantity, consume: z.boolean() }),
  z.object({ id, kind: z.literal('talk'), npcId: id, nodeId: id.nullable() }),
  z.object({ id, kind: z.literal('explore'), mapId: id, zoneId: id }),
]);
const dialogNode = z.object({
  id, name: z.string().trim().min(1, 'Introduce un nombre para el nodo.').max(100),
  texts: z.object({
    available: z.string().trim().max(2000),
    inProgress: z.string().trim().max(2000),
    ready: z.string().trim().max(2000),
  }),
  responses: z.array(z.object({ text: z.string().trim().min(1, 'Escribe el texto de la respuesta.').max(220), destination: z.string().max(40) })).max(12),
});

export const questDocument = z.object({
  name: z.string().trim().min(1, 'Introduce el título de la misión.').max(100),
  story: z.string().trim().max(6000),
  minLevel: z.int().min(1, 'El nivel mínimo debe ser de al menos 1.').max(100),
  startNpcId: id.nullable(), endNpcId: id.nullable(),
  prerequisiteIds: z.array(id).max(32),
  objectives: z.array(objective).max(32),
  rewards: z.object({
    xp: z.int().min(0).max(1_000_000),
    copper: z.int().min(0).max(100_000_000),
    fixed: z.array(reward).max(16), choices: z.array(reward).max(16),
  }),
  dialogue: z.object({ entryId: id.nullable(), nodes: z.array(dialogNode).max(32) }),
}).superRefine((quest, context) => {
  const issue = (path: (string | number)[], message: string) => context.addIssue({ code: 'custom', path, message });
  if (new Set(quest.prerequisiteIds).size !== quest.prerequisiteIds.length) {
    issue(['prerequisiteIds'], 'Hay requisitos de misión repetidos.');
  }
  if (new Set(quest.objectives.map(({ id }) => id)).size !== quest.objectives.length) {
    issue(['objectives'], 'Hay identificadores de objetivo repetidos.');
  }
  const { nodes, entryId } = quest.dialogue;
  const ids = new Set(nodes.map(({ id }) => id));
  if (ids.size !== nodes.length) issue(['dialogue', 'nodes'], 'Hay identificadores de diálogo repetidos.');
  if ((nodes.length && !entryId) || (entryId && !ids.has(entryId))) {
    issue(['dialogue', 'entryId'], 'Elige un nodo inicial que exista en el diálogo.');
  }
  nodes.forEach((node, i) => node.responses.forEach(({ destination }, j) => {
    if (destination !== 'close' && !ids.has(destination)) {
      issue(['dialogue', 'nodes', i, 'responses', j, 'destination'],
        `La respuesta ${j + 1} del nodo «${node.name}» necesita un destino válido.`);
    }
  }));
  quest.objectives.forEach((goal, i) => {
    if (goal.kind === 'talk' && goal.nodeId && !ids.has(goal.nodeId)) {
      issue(['objectives', i, 'nodeId'], 'El objetivo de conversación apunta a un nodo que no existe.');
    }
  });
});

export const questSave = z.object({ revision: studioRevision.max(2147483646), document: questDocument });
export type QuestDocument = z.infer<typeof questDocument>;
export type QuestObjective = z.infer<typeof objective>;
export type QuestReward = z.infer<typeof reward>;
export type DialogueNode = z.infer<typeof dialogNode>;
export type QuestState = keyof typeof QUEST_STATES;
