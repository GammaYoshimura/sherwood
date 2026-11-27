import { movement, SIMULATION_HZ, TREELINE, WORLD } from '@sherwood/shared';
import type { ClientEvents, Movement, Player, ServerEvents } from '@sherwood/shared';
import type { Server } from 'socket.io';

const STEP_MS = 1000 / SIMULATION_HZ;
const MAX_PLAYERS = 100;
const IDLE_TIMEOUT_MS = 500;
const STOPPED: Movement = { x: 0, y: 0 };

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

export function attachWorld(io: Server<ClientEvents, ServerEvents>): () => void {
  const actors = new Map<string, { player: Player; input: Movement; lastInput: number }>();
  let tick = 0;

  io.on('connection', (socket) => {
    if (actors.size >= MAX_PLAYERS) {
      socket.disconnect(true);
      return;
    }

    const actor = {
      player: { id: socket.id, x: WORLD.width / 2, y: WORLD.height / 2 },
      input: STOPPED,
      lastInput: 0,
    };
    actors.set(socket.id, actor);

    socket.on('move', (value) => {
      const input = movement.safeParse(value);
      if (input.success) {
        actor.input = input.data;
        actor.lastInput = performance.now();
      }
    });
    socket.on('disconnect', () => actors.delete(socket.id));
  });

  const timer = setInterval(() => {
    tick += 1;
    if (actors.size === 0) return;
    const now = performance.now();
    const players = Array.from(actors.values(), ({ player, input, lastInput }) => {
      stepPlayer(player, now - lastInput < IDLE_TIMEOUT_MS ? input : STOPPED);
      return player;
    });
    io.volatile.emit('world', { tick, players });
  }, STEP_MS);

  return () => clearInterval(timer);
}
