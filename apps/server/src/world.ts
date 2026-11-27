import { movement, SIMULATION_HZ, TREELINE, WORLD } from '@sherwood/shared';
import type { CharacterProfile, ClientEvents, Movement, Player, ServerEvents } from '@sherwood/shared';
import type { Server } from 'socket.io';

const STEP_MS = 1000 / SIMULATION_HZ;
const MAX_PLAYERS = 100;
const IDLE_TIMEOUT_MS = 500;
const STOPPED: Movement = { x: 0, y: 0 };

export interface WorldSocketData {
  character: CharacterProfile;
  sessionId: string;
  expiresAt: number;
}

function isWalkable(x: number, y: number): boolean {
  const radius = WORLD.playerRadius;
  return x >= radius && x <= WORLD.width - radius && y >= radius && y <= WORLD.height - radius &&
    !TREELINE.some((tree) => x + radius > tree.x && x - radius < tree.x + tree.width &&
      y + radius > tree.y && y - radius < tree.y + tree.height);
}

export function stepPlayer(player: Player, input: Movement): void {
  const magnitude = Math.hypot(input.x, input.y);
  if (magnitude === 0) return;

  const speed = WORLD.speed / SIMULATION_HZ / magnitude;
  const nextX = player.x + input.x * speed;
  const nextY = player.y + input.y * speed;
  if (isWalkable(nextX, player.y)) player.x = nextX;
  if (isWalkable(player.x, nextY)) player.y = nextY;
}

export function attachWorld(io: Server<ClientEvents, ServerEvents, Record<string, never>, WorldSocketData>): () => void {
  const actors = new Map<string, {
    player: Player;
    input: Movement;
    lastInput: number;
    socketId: string;
    expiresAt: number;
  }>();
  let tick = 0;

  io.on('connection', (socket) => {
    const { character, sessionId, expiresAt } = socket.data;
    const previous = actors.get(character.id);
    if (!previous && actors.size >= MAX_PLAYERS) {
      socket.disconnect();
      return;
    }

    const actor = {
      player: previous?.player ?? {
        id: character.id,
        name: character.name,
        spriteId: character.spriteId,
        x: WORLD.width / 2,
        y: WORLD.height / 2,
      },
      input: STOPPED,
      lastInput: 0,
      socketId: socket.id,
      expiresAt,
    };
    actors.set(character.id, actor);
    void socket.join([`session:${sessionId}`, `character:${character.id}`]);
    if (previous) {
      const oldSocket = io.sockets.sockets.get(previous.socketId);
      oldSocket?.emit('worldClosed', 'replaced');
      oldSocket?.disconnect();
    }

    socket.on('move', (value) => {
      const input = movement.safeParse(value);
      if (input.success) {
        actor.input = input.data;
        actor.lastInput = performance.now();
      }
    });
    socket.on('disconnect', () => {
      if (actors.get(character.id) === actor) actors.delete(character.id);
    });
  });

  const timer = setInterval(() => {
    tick += 1;
    if (actors.size === 0) return;
    const now = performance.now();
    const wallClock = Date.now();
    const players: Player[] = [];
    for (const actor of actors.values()) {
      if (actor.expiresAt <= wallClock) {
        const socket = io.sockets.sockets.get(actor.socketId);
        socket?.emit('worldClosed', 'session');
        socket?.disconnect();
        continue;
      }
      stepPlayer(actor.player, now - actor.lastInput < IDLE_TIMEOUT_MS ? actor.input : STOPPED);
      players.push(actor.player);
    }
    io.volatile.emit('world', { tick, players });
  }, STEP_MS);

  return () => clearInterval(timer);
}
