import { destinationIntent, isWalkable, keyboardIntent, SIMULATION_HZ, SPAWN, STEP_MS, stepPlayer } from '@sherwood/shared';
import type { CharacterProfile, ClientEvents, DestinationIntent, KeyboardIntent, Player, Point, ServerEvents } from '@sherwood/shared';
import type { Server } from 'socket.io';
import { findPath, followPath } from './path.js';
import { playerInterest } from './world-interest.js';

const MAX_PLAYERS = 100;
const MAX_PENDING_INPUTS = 6;
const MAX_RECENT_POSITIONS = 1000;
const CHECKPOINT_INTERVAL = 5 * SIMULATION_HZ;

export interface WorldSocketData {
  character: CharacterProfile;
  sessionId: string;
  expiresAt: number;
  position: Point;
}

interface Actor {
  player: Player;
  socketId: string;
  expiresAt: number;
  received: number;
  acknowledged: number;
  keys: KeyboardIntent[];
  nextDestination?: DestinationIntent;
  route: Point[];
  rejected: number | null;
  checkpoint: Point;
}

function advance(actor: Actor) {
  if (actor.nextDestination) {
    const { sequence, x, y } = actor.nextDestination;
    actor.nextDestination = undefined;
    const route = findPath(actor.player, { x, y });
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
        stepPlayer(actor.player, input);
        return;
      }
    }
  }
  if (actor.route.length) followPath(actor.player, actor.route);
}

export function attachWorld(
  io: Server<ClientEvents, ServerEvents, Record<string, never>, WorldSocketData>,
  remember: (id: string, position: Point) => void,
  flush: () => void,
): () => void {
  const actors = new Map<string, Actor>();
  // Keep the latest disconnect available if a reconnect races the database write.
  const recent = new Map<string, Point>();
  let tick = 0;

  function checkpoint(actor: Actor) {
    const { id, x, y } = actor.player;
    if (actor.checkpoint.x === x && actor.checkpoint.y === y) return;
    actor.checkpoint = { x, y };
    remember(id, actor.checkpoint);
  }

  io.on('connection', (socket) => {
    const { character, sessionId, expiresAt, position } = socket.data;
    const previous = actors.get(character.id);
    if (!previous && actors.size >= MAX_PLAYERS) {
      socket.disconnect();
      return;
    }

    const saved = recent.get(character.id) ?? position;
    const spawn = isWalkable(saved) ? saved : SPAWN;
    recent.delete(character.id);
    const actor: Actor = {
      player: previous?.player ?? {
        id: character.id,
        name: character.name,
        spriteId: character.spriteId,
        ...spawn,
      },
      socketId: socket.id,
      expiresAt,
      received: 0,
      acknowledged: 0,
      keys: [],
      route: [],
      rejected: null,
      checkpoint: previous?.checkpoint ?? position,
    };
    actors.set(character.id, actor);
    void socket.join([`session:${sessionId}`, `character:${character.id}`]);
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
    socket.on('disconnect', () => {
      if (actors.get(character.id) !== actor) return;
      actors.delete(character.id);
      const { x, y } = actor.player;
      recent.set(character.id, { x, y });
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

    const players: Player[] = [];
    for (const actor of actors.values()) {
      const socket = io.sockets.sockets.get(actor.socketId);
      if (actor.expiresAt <= wallClock) {
        socket?.emit('worldClosed', 'session');
        socket?.disconnect();
        continue;
      }
      advance(actor);
      players.push(actor.player);
    }
    const nearby = playerInterest(players);
    for (const player of players) {
      const actor = actors.get(player.id)!;
      const socket = io.sockets.sockets.get(actor.socketId);
      if (!socket) continue;
      socket.volatile.emit('world', { tick, players: nearby(player) });
      socket.emit('movementState', {
        x: player.x,
        y: player.y,
        acknowledged: actor.acknowledged,
        destination: actor.route.at(-1) ?? null,
        rejected: actor.rejected,
      });
    }
  }, STEP_MS);

  return () => {
    clearInterval(timer);
    for (const actor of actors.values()) checkpoint(actor);
  };
}
