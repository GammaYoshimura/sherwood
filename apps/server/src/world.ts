import { characterId, destinationIntent, forestGeometry, isWalkable, JUMP_TICKS, keyboardIntent, portalAt, SIMULATION_HZ, STEP_MS, stepPlayer, WORLD } from '@sherwood/shared';
import type { CharacterProfile, ClientEvents, DestinationIntent, KeyboardIntent, NpcPresence, Player, Point, ServerEvents } from '@sherwood/shared';
import type { Server } from 'socket.io';
import { findPath, followPath } from './path.js';
import { playerInterest } from './world-interest.js';
import type { WorldRelease, WorldStage } from './world-maps.js';
import type { createInventory } from './inventory.js';

const MAX_PLAYERS = 100;
const MAX_PENDING_INPUTS = 6;
const MAX_RECENT_POSITIONS = 1000;
const CHECKPOINT_INTERVAL = 5 * SIMULATION_HZ;

export interface WorldSocketData {
  character: CharacterProfile;
  sessionId: string;
  expiresAt: number;
  position: MapPosition;
  world?: WorldRelease;
}

export interface MapPosition extends Point { mapId?: string }

interface Actor {
  player: Player;
  health: number;
  maxHealth: number;
  resource: number;
  maxResource: number;
  resourceName: 'Maná' | 'Energía' | 'Ira';
  resourceKind: 'mana' | 'energy' | 'rage';
  socketId: string;
  expiresAt: number;
  received: number;
  acknowledged: number;
  keys: KeyboardIntent[];
  nextDestination?: DestinationIntent;
  route: Point[];
  rejected: number | null;
  checkpoint: MapPosition;
  stage?: WorldStage;
  nextChatAt: number;
  nextRecoveryAt: number;
  nextRegenerationAt: number;
  lastCombatAt: number;
  nextAttackAt: number;
  protectedUntil: number;
}

function advance(actor: Actor) {
  const geometry = actor.stage?.geometry ?? forestGeometry;
  if (actor.nextDestination) {
    const { sequence, x, y } = actor.nextDestination;
    actor.nextDestination = undefined;
    const route = findPath(actor.player, { x, y }, geometry);
    actor.route = route ?? [];
    actor.rejected = route ? null : sequence;
    actor.acknowledged = sequence;
  } else {
    const input = actor.keys.shift();
    if (input) {
      actor.acknowledged = input.sequence;
      if (input.x || input.y) {
        actor.route = [];
        actor.rejected = null;
        stepPlayer(actor.player, input, geometry);
        return;
      }
    }
  }
  if (actor.route.length) followPath(actor.player, actor.route);
}

export function attachWorld(
  io: Server<ClientEvents, ServerEvents, Record<string, never>, WorldSocketData>,
  remember: (id: string, position: MapPosition) => void,
  flush: () => void,
  inventory?: ReturnType<typeof createInventory>,
): () => void {
  const actors = new Map<string, Actor>();
  const npcStates = new Map<string, NpcPresence[]>();
  const npcRespawns = new Map<string, number>();
  const npcTargets = new Map<string, { characterId: string; nextAttackAt: number; chaseStartedAt?: number }>();
  const npcReturning = new Set<string>();
  const npcRoutes = new Map<string, { destination: Point; nextSearch: number; points: Point[] }>();
  function stageNpcs(stage?: WorldStage): NpcPresence[] {
    if (!stage) return [];
    let entries = npcStates.get(stage.id);
    if (!entries) {
      entries = (stage.npcSpawns ?? []).flatMap((spawn) => {
        const npc = stage.npcs?.find((item) => item.id === spawn.npcId);
        if (!npc) return [];
        return [{ npcId: npc.id, spawnX: spawn.x, spawnY: spawn.y,
          x: (spawn.x + 0.5) * WORLD.cell, y: (spawn.y + 0.5) * WORLD.cell,
          health: npc.health, maxHealth: npc.health, alive: true }];
      });
      npcStates.set(stage.id, entries);
    }
    return entries;
  }
  // Keep the latest disconnect available if a reconnect races the database write.
  const recent = new Map<string, MapPosition>();
  let tick = 0;

  function location(actor: Actor): MapPosition {
    const { x, y } = actor.player;
    return actor.stage ? { x, y, mapId: actor.stage.mapId } : { x, y };
  }
  function destinations(stage: WorldStage, world?: WorldRelease) {
    return Object.fromEntries(stage.portals.flatMap(({ targetMapId }) => {
      const target = world?.stages.get(targetMapId);
      return target ? [[targetMapId, target.name]] : [];
    }));
  }

  function checkpoint(actor: Actor) {
    const current = location(actor);
    const { checkpoint } = actor;
    if (checkpoint.x === current.x && checkpoint.y === current.y && checkpoint.mapId === current.mapId) return;
    actor.checkpoint = current;
    remember(actor.player.id, current);
  }

  io.on('connection', (socket) => {
    const { character, sessionId, expiresAt, position, world } = socket.data;
    const previous = actors.get(character.id);
    if (!previous && actors.size >= MAX_PLAYERS) {
      socket.disconnect();
      return;
    }

    const saved = previous ? location(previous) : recent.get(character.id) ?? position;
    const stage = (saved.mapId ? world?.stages.get(saved.mapId) : undefined) ?? world?.entry;
    const geometry = stage?.geometry ?? forestGeometry;
    const spawn = saved.mapId === stage?.mapId && isWalkable(saved, geometry) ? saved : geometry.spawn;
    const classStats = world?.classes?.get(character.classId);
    const resourceKind = classStats?.resource ?? (character.classId === 'warrior' ? 'rage' : character.classId === 'rogue' ? 'energy' : 'mana');
    const maxHealth = classStats?.health ?? 100;
    const maxResource = classStats?.power ?? 100;
    recent.delete(character.id);
    const actor: Actor = {
      player: {
        id: character.id,
        name: character.name,
        spriteId: character.spriteId,
        x: spawn.x, y: spawn.y,
      },
      health: maxHealth,
      maxHealth,
      resource: resourceKind === 'rage' ? 0 : maxResource,
      maxResource,
      resourceKind,
      resourceName: resourceKind === 'rage' ? 'Ira' : resourceKind === 'energy' ? 'Energía' : 'Maná',
      socketId: socket.id,
      expiresAt,
      received: 0,
      acknowledged: 0,
      keys: [],
      route: [],
      rejected: null,
      checkpoint: previous?.checkpoint ?? position,
      stage,
      nextChatAt: 0,
      nextRecoveryAt: 0,
      nextRegenerationAt: Date.now() + 2000,
      lastCombatAt: 0,
      nextAttackAt: 0,
      protectedUntil: 0,
    };
    actors.set(character.id, actor);
    socket.emit('characterAttributes', classStats?.attributes ?? null);
    void socket.join([`session:${sessionId}`, `character:${character.id}`]);
    if (stage) socket.emit('worldMap', stage.id, stage.revision, destinations(stage, world));
    else socket.emit('worldMap', null);
    if (previous) {
      const oldSocket = io.sockets.sockets.get(previous.socketId);
      oldSocket?.emit('worldClosed', 'replaced');
      oldSocket?.disconnect();
    }

    socket.on('move', (value) => {
      const input = keyboardIntent.safeParse(value);
      if (!input.success || input.data.sequence <= actor.received) return;
      actor.received = input.data.sequence;
      if (input.data.x || input.data.y) actor.nextDestination = undefined;
      actor.keys.push(input.data);
      if (actor.keys.length > MAX_PENDING_INPUTS) actor.keys.shift();
    });
    socket.on('moveTo', (value) => {
      const target = destinationIntent.safeParse(value);
      if (!target.success || target.data.sequence <= actor.received) return;
      actor.received = target.data.sequence;
      actor.keys.length = 0;
      actor.nextDestination = target.data;
    });
    socket.on('jump', () => {
      if (actor.player.jump) return;
      actor.player.jump = { kind: Math.random() < 0.5 ? 'hop' : 'flip', tick: tick + 1 };
    });
    socket.on('chatSay', (value) => {
      const now = Date.now();
      if (typeof value !== 'string' || value.length > 200 || now < actor.nextChatAt) return;
      const message = value.replace(/[\x00-\x1f\x7f]/g, ' ').trim();
      if (!message) return;
      actor.nextChatAt = now + 800;
      for (const recipient of actors.values()) {
        if (recipient.stage?.id !== actor.stage?.id) continue;
        if (Math.hypot(recipient.player.x - actor.player.x, recipient.player.y - actor.player.y) > 24 * WORLD.cell) continue;
        io.sockets.sockets.get(recipient.socketId)?.emit('chatSay', { name: actor.player.name, text: message });
      }
    });
    socket.on('chatMap', (value) => {
      const now = Date.now();
      if (typeof value !== 'string' || value.length > 200 || now < actor.nextChatAt) return;
      const message = value.replace(/[\x00-\x1f\x7f]/g, ' ').trim();
      if (!message) return;
      actor.nextChatAt = now + 800;
      for (const recipient of actors.values()) {
        if (recipient.stage?.id !== actor.stage?.id) continue;
        io.sockets.sockets.get(recipient.socketId)?.emit('chatMap', { name: actor.player.name, text: message });
      }
    });
    socket.on('interactNpc', (target) => {
      if (!target || !Number.isInteger(target.x) || !Number.isInteger(target.y)) return;
      const spawn = actor.stage?.npcSpawns.find((entry) => entry.x === target.x && entry.y === target.y);
      const npc = spawn && actor.stage?.npcs.find((entry) => entry.id === spawn.npcId);
      const x = (target.x + 0.5) * WORLD.cell, y = (target.y + 0.5) * WORLD.cell;
      if (!npc || Math.hypot(actor.player.x - x, actor.player.y - y) > 2 * WORLD.cell || npc.faction === 'hostile') {
        socket.emit('npcDialogue', null);
        return;
      }
      socket.emit('npcDialogue', { name: npc.name, title: npc.title, text: npc.greeting || 'Saludos, viajero.' });
    });
    socket.on('useRecovery', () => {
      const now = Date.now();
      if (now < actor.nextRecoveryAt) { socket.emit('recoveryResult', { ok: false, message: 'La recuperación aún se está preparando.' }); return; }
      if (actor.health >= actor.maxHealth) { socket.emit('recoveryResult', { ok: false, message: 'Ya tienes toda la salud.' }); return; }
      const cost = 20;
      if (actor.resource < cost) { socket.emit('recoveryResult', { ok: false, message: `No tienes suficiente ${actor.resourceName.toLowerCase()}.` }); return; }
      actor.resource -= cost;
      const restored = Math.min(25, actor.maxHealth - actor.health);
      actor.health += restored;
      actor.nextRecoveryAt = now + 5000;
      socket.emit('recoveryResult', { ok: true, message: `Recuperas ${restored} de salud.` });
    });
    socket.on('inventoryOpen', () => {
      void inventory?.list(actor.player.id).then((entries) => socket.emit('inventoryUpdate', entries)).catch(() => socket.emit('attackResult', 'No se pudo abrir la mochila.'));
    });
    socket.on('inventoryMove', (request) => {
      if (!inventory || !request || !Number.isInteger(request.from) || !Number.isInteger(request.to) ||
        request.from < 0 || request.from >= 24 || request.to < 0 || request.to >= 24 || typeof request.split !== 'boolean') return;
      void inventory.move(actor.player.id, request.from, request.to, request.split).then(async (message) => {
        if (message) socket.emit('attackResult', message);
        socket.emit('inventoryUpdate', await inventory.list(actor.player.id));
      }).catch(() => socket.emit('attackResult', 'No se pudo organizar la mochila.'));
    });
    socket.on('lootOpen', () => {
      const stage = actor.stage;
      if (!stage || !inventory) { socket.emit('lootUpdate', null, 'No hay botín cercano.'); return; }
      void inventory.nearby(actor.player.id, stage.id, actor.player.x, actor.player.y)
        .then((loot) => socket.emit('lootUpdate', loot, loot ? undefined : 'No hay botín cercano.'))
        .catch(() => socket.emit('lootUpdate', null, 'No se pudo abrir el botín.'));
    });
    socket.on('lootTake', (request) => {
      if (!inventory || !actor.stage || !request || !characterId.safeParse(request.lootId).success || !characterId.safeParse(request.entryId).success) return;
      const stageId = actor.stage.id;
      void inventory.take(actor.player.id, stageId, actor.player.x, actor.player.y, request.lootId, request.entryId).then(async ({ loot, message }) => {
        socket.emit('lootUpdate', loot, message);
        socket.emit('inventoryUpdate', await inventory.list(actor.player.id));
      }).catch(() => socket.emit('lootUpdate', null, 'No se pudo recoger el objeto.'));
    });
    socket.on('attackNpc', (target) => {
      if (!target || !Number.isInteger(target.x) || !Number.isInteger(target.y) || !actor.stage) return;
      const spawn = actor.stage.npcSpawns.find((entry) => entry.x === target.x && entry.y === target.y);
      const definition = spawn && actor.stage.npcs.find((entry) => entry.id === spawn.npcId);
      const npc = stageNpcs(actor.stage).find((entry) => entry.spawnX === target.x && entry.spawnY === target.y);
      if (!spawn || !npc || !definition || definition.faction === 'friendly' || !npc.alive) {
        socket.emit('attackResult', 'Selecciona un enemigo vivo.'); return;
      }
      if (Math.hypot(npc.x - actor.player.x, npc.y - actor.player.y) > 2 * WORLD.cell) {
        socket.emit('attackResult', 'Acércate al enemigo para atacar.'); return;
      }
      const now = Date.now();
      if (now < actor.nextAttackAt) return;
      actor.nextAttackAt = now + 1000;
      actor.lastCombatAt = now;
      const damage = Math.max(1, 10 - Math.floor(definition.armor / 10));
      if (actor.resourceKind === 'rage') actor.resource = Math.min(actor.maxResource, actor.resource + 10);
      npc.health = Math.max(0, npc.health - damage);
      const npcKey = `${actor.stage.id}:${spawn.x},${spawn.y}`;
      if (npc.health === 0) {
        npc.alive = false;
        npcTargets.delete(npcKey);
        npcReturning.delete(npcKey);
        npcRoutes.delete(npcKey);
        if (spawn.respawnSeconds > 0) npcRespawns.set(npcKey, now + spawn.respawnSeconds * 1000);
        socket.emit('attackResult', `${definition.name} ha sido derrotado.`);
        if (definition.loot && inventory) {
          const stageId = actor.stage.id;
          void inventory.createLoot(actor.player.id, stageId, npc.x, npc.y, definition.name, definition.loot)
            .then((loot) => { if (loot && actor.stage?.id === stageId) socket.emit('lootUpdate', loot); })
            .catch(() => socket.emit('attackResult', 'No se pudo generar el botín.'));
        }
      } else {
        if (npcReturning.delete(npcKey)) npcRoutes.delete(npcKey);
        if (!npcTargets.has(npcKey)) npcTargets.set(npcKey, { characterId: actor.player.id, nextAttackAt: now + 1000 });
        socket.emit('attackResult', `Infliges ${damage} de daño a ${definition.name}.`);
      }
    });
    socket.on('usePortal', () => {
      const portal = actor.stage && portalAt(actor.stage.portals, actor.player);
      if (!portal) {
        socket.emit('portalDenied', 'outside');
        return;
      }
      const destination = world?.stages.get(portal.targetMapId);
      const point = { x: (portal.targetX + 0.5) * WORLD.cell, y: (portal.targetY + 0.5) * WORLD.cell };
      if (!destination || !isWalkable(point, destination.geometry)) {
        socket.emit('portalDenied', 'destination');
        return;
      }
      actor.stage = destination;
      actor.player.x = point.x;
      actor.player.y = point.y;
      delete actor.player.jump;
      actor.keys.length = 0;
      actor.route = [];
      actor.nextDestination = undefined;
      actor.acknowledged = actor.received;
      actor.rejected = null;
      socket.emit('worldMap', destination.id, destination.revision, destinations(destination, world));
      checkpoint(actor);
      flush();
    });
    socket.on('disconnect', () => {
      if (actors.get(character.id) !== actor) return;
      actors.delete(character.id);
      recent.set(character.id, location(actor));
      if (recent.size > MAX_RECENT_POSITIONS) recent.delete(recent.keys().next().value!);
      checkpoint(actor);
      flush();
    });
  });

  const timer = setInterval(() => {
    tick += 1;
    const wallClock = Date.now();
    const checkpointDue = tick % CHECKPOINT_INTERVAL === 0;
    if (checkpointDue) {
      for (const actor of actors.values()) checkpoint(actor);
      flush();
    }
    if (actors.size === 0) return;

    const rooms = new Map<string | undefined, Player[]>();
    for (const actor of actors.values()) {
      const socket = io.sockets.sockets.get(actor.socketId);
      if (actor.expiresAt <= wallClock) {
        socket?.emit('worldClosed', 'session');
        socket?.disconnect();
        continue;
      }
      if (actor.player.jump && tick >= actor.player.jump.tick + JUMP_TICKS) delete actor.player.jump;
      if (wallClock >= actor.nextRegenerationAt) {
        actor.nextRegenerationAt = wallClock + 2000;
        const engaged = [...npcTargets.values()].some((target) => target.characterId === actor.player.id);
        if (engaged) actor.lastCombatAt = wallClock;
        const outOfCombat = !engaged && wallClock - actor.lastCombatAt >= 5000;
        if (outOfCombat) actor.health = Math.min(actor.maxHealth, actor.health + Math.max(1, Math.ceil(actor.maxHealth * 0.02)));
        if (actor.resourceKind === 'mana') actor.resource = Math.min(actor.maxResource, actor.resource + Math.max(1, Math.ceil(actor.maxResource * 0.04)));
        else if (actor.resourceKind === 'energy') actor.resource = Math.min(actor.maxResource, actor.resource + 20);
        else if (outOfCombat) actor.resource = Math.max(0, actor.resource - 2);
      }
      advance(actor);
      const room = actor.stage?.id;
      const players = rooms.get(room);
      if (players) players.push(actor.player);
      else rooms.set(room, [actor.player]);
    }
    for (const players of rooms.values()) {
      const stage = actors.get(players[0]!.id)?.stage;
      if (stage) for (const npc of stageNpcs(stage)) {
        const key = `${stage.id}:${npc.spawnX},${npc.spawnY}`;
        const enemy = stage.npcs.find((item) => item.id === npc.npcId);
        if (!enemy || !npc.alive) continue;
        const origin = { x: (npc.spawnX + 0.5) * WORLD.cell, y: (npc.spawnY + 0.5) * WORLD.cell };
        const moveToward = (point: Point, speed: number) => {
          let route = npcRoutes.get(key);
          if (!route || wallClock >= route.nextSearch || Math.hypot(route.destination.x - point.x, route.destination.y - point.y) >= WORLD.cell) {
            route = { destination: { ...point }, nextSearch: wallClock + 1000, points: findPath(npc, point, stage.geometry, 2048) ?? [] };
            npcRoutes.set(key, route);
          }
          let remaining = speed * WORLD.cell / SIMULATION_HZ;
          while (remaining > 0 && route.points.length) {
            const next = route.points[0]!;
            const dx = next.x - npc.x, dy = next.y - npc.y, distance = Math.hypot(dx, dy);
            if (distance <= remaining) { npc.x = next.x; npc.y = next.y; remaining -= distance; route.points.shift(); }
            else { npc.x += dx / distance * remaining; npc.y += dy / distance * remaining; remaining = 0; }
          }
        };
        if (npcReturning.has(key)) {
          moveToward(origin, enemy.returnSpeed);
          if (Math.hypot(npc.x - origin.x, npc.y - origin.y) < 1) {
            npc.x = origin.x; npc.y = origin.y; npc.health = npc.maxHealth; npcReturning.delete(key); npcRoutes.delete(key);
          }
          continue;
        }
        if (!npcTargets.has(key) && enemy.faction === 'hostile' && enemy.behavior.kind === 'aggressive') {
          const perception = enemy.behavior.perception * WORLD.cell;
          const nearest = players.filter((player) => {
            const candidate = actors.get(player.id);
            return candidate && candidate.protectedUntil <= wallClock && Math.hypot(player.x - npc.x, player.y - npc.y) <= perception;
          }).sort((a, b) => Math.hypot(a.x - npc.x, a.y - npc.y) - Math.hypot(b.x - npc.x, b.y - npc.y))[0];
          if (nearest) npcTargets.set(key, { characterId: nearest.id, nextAttackAt: wallClock + 1000 });
        }
        const target = npcTargets.get(key);
        if (!target) continue;
        const victim = actors.get(target.characterId);
        const leash = enemy.behavior.kind === 'aggressive' ? enemy.behavior.leash : 6;
        if (!victim || victim.stage?.id !== stage.id ||
            Math.hypot(victim.player.x - origin.x, victim.player.y - origin.y) > leash * WORLD.cell) {
          npcTargets.delete(key); npcRoutes.delete(key); npcReturning.add(key); continue;
        }
        if (Math.hypot(npc.x - victim.player.x, npc.y - victim.player.y) > enemy.attackRange * WORLD.cell) {
          target.chaseStartedAt ??= wallClock;
          if (wallClock - target.chaseStartedAt >= enemy.chaseSeconds * 1000) {
            npcTargets.delete(key); npcRoutes.delete(key); npcReturning.add(key); continue;
          }
          if (enemy.behavior.kind !== 'stationary') moveToward(victim.player, enemy.behavior.speed);
          continue;
        }
        target.chaseStartedAt = undefined;
        if (enemy.attack <= 0) continue;
        if (wallClock < target.nextAttackAt || wallClock < victim.protectedUntil) continue;
        target.nextAttackAt = wallClock + 1500;
        const damage = enemy.attack;
        victim.lastCombatAt = wallClock;
        if (victim.resourceKind === 'rage') victim.resource = Math.min(victim.maxResource, victim.resource + 5);
        victim.health = Math.max(0, victim.health - damage);
        const victimSocket = io.sockets.sockets.get(victim.socketId);
        if (victim.health === 0) {
          npcTargets.delete(key);
          npcRoutes.delete(key);
          npcReturning.add(key);
          victim.player.x = stage.geometry.spawn.x;
          victim.player.y = stage.geometry.spawn.y;
          victim.keys.length = 0;
          victim.route = [];
          victim.nextDestination = undefined;
          victim.acknowledged = victim.received;
          victim.health = victim.maxHealth;
          victim.resource = victim.resourceKind === 'rage' ? 0 : victim.maxResource;
          victim.protectedUntil = wallClock + 3000;
          checkpoint(victim);
          victimSocket?.emit('attackResult', `${enemy.name} te ha derrotado. Has reaparecido en el punto inicial.`);
        } else victimSocket?.emit('attackResult', `${enemy.name} te inflige ${damage} de daño.`);
      }
      const nearby = playerInterest(players);
      for (const player of players) {
        const actor = actors.get(player.id)!;
        const socket = io.sockets.sockets.get(actor.socketId);
        if (!socket) continue;
        const npcs = stageNpcs(actor.stage).filter((npc) =>
          Math.abs(npc.x - player.x) <= 24 * WORLD.cell && Math.abs(npc.y - player.y) <= 24 * WORLD.cell);
        if (actor.stage) for (const npc of npcs) {
          const key = `${actor.stage.id}:${npc.spawnX},${npc.spawnY}`;
          const respawn = npcRespawns.get(key);
          if (!npc.alive && respawn !== undefined && wallClock >= respawn) {
            npc.alive = true; npc.health = npc.maxHealth; npc.x = (npc.spawnX + 0.5) * WORLD.cell;
            npc.y = (npc.spawnY + 0.5) * WORLD.cell; npcRespawns.delete(key);
          }
        }
        socket.volatile.emit('world', { tick, players: nearby(player), npcs });
        socket.emit('movementState', {
          x: player.x,
          y: player.y,
          acknowledged: actor.acknowledged,
          destination: actor.route.at(-1) ?? null,
          rejected: actor.rejected,
          health: actor.health,
          maxHealth: actor.maxHealth,
          resource: actor.resource,
          maxResource: actor.maxResource,
          resourceName: actor.resourceName,
        });
      }
    }
  }, STEP_MS);

  return () => {
    clearInterval(timer);
    npcStates.clear();
    npcRespawns.clear();
    npcTargets.clear();
    npcReturning.clear();
    npcRoutes.clear();
    for (const actor of actors.values()) checkpoint(actor);
  };
}
