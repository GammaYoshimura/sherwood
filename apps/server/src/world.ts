import { destinationIntent, keyboardIntent, SIMULATION_HZ, SPAWN, STEP_MS, stepPlayer } from '@sherwood/shared';
import type { CharacterProfile, ClientEvents, DestinationIntent, KeyboardIntent, Player, Point, ServerEvents } from '@sherwood/shared';
import type { Server } from 'socket.io';
import { findPath, followPath } from './path.js';

const MAX_PLAYERS = 100;
const MAX_PENDING_INPUTS = 6;
const MAX_RETAINED_POSITIONS = 1000;
const RECONNECT_WINDOW_MS = 5 * 60 * 1000;

export interface WorldSocketData {
  character: CharacterProfile;
  sessionId: string;
  expiresAt: number;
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

export function attachWorld(io: Server<ClientEvents, ServerEvents, Record<string, never>, WorldSocketData>): () => void {
  const actors = new Map<string, Actor>();
  const retained = new Map<string, { position: Point; until: number }>();
  let tick = 0;

  io.on('connection', (socket) => {
    const { character, sessionId, expiresAt } = socket.data;
    const previous = actors.get(character.id);
    if (!previous && actors.size >= MAX_PLAYERS) {
      socket.disconnect();
      return;
    }

    const saved = retained.get(character.id);
    const spawn = saved && saved.until > Date.now() ? saved.position : SPAWN;
    retained.delete(character.id);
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
      retained.set(character.id, { position: { x, y }, until: Date.now() + RECONNECT_WINDOW_MS });
      if (retained.size > MAX_RETAINED_POSITIONS) retained.delete(retained.keys().next().value!);
    });
  });

  const timer = setInterval(() => {
    tick += 1;
    const wallClock = Date.now();
    if (tick % SIMULATION_HZ === 0) {
      for (const [id, saved] of retained) if (saved.until <= wallClock) retained.delete(id);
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
    io.volatile.emit('world', { tick, players });
    for (const player of players) {
      const actor = actors.get(player.id)!;
      io.sockets.sockets.get(actor.socketId)?.emit('movementState', {
        x: player.x,
        y: player.y,
        acknowledged: actor.acknowledged,
        destination: actor.route.at(-1) ?? null,
        rejected: actor.rejected,
      });
    }
  }, STEP_MS);

  return () => clearInterval(timer);
}
