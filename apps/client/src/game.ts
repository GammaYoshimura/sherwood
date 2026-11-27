import { APPEARANCES, SIMULATION_HZ, TREELINE, WORLD } from '@sherwood/shared';
import type { ClientEvents, Movement, ServerEvents, Snapshot } from '@sherwood/shared';
import Phaser from 'phaser';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';

export function startWorld(
  characterId: string,
  status: HTMLElement,
  renew: () => Promise<boolean>,
  leave: (reason: 'session' | 'replaced' | 'deleted' | 'unavailable') => void,
) {
  const socket: Socket<ServerEvents, ClientEvents> = io({
    transports: ['websocket'],
    auth: { characterId },
    autoConnect: false,
  });
  let snapshot: Snapshot | undefined;
  let game: Phaser.Game | undefined;
  let disposed = false;
  let retriedSession = false;
  status.textContent = 'Entrando al claro…';

  socket.on('connect', () => { retriedSession = false; });
  socket.on('connect_error', (error) => {
    if (socket.active) {
      status.textContent = 'Reconectando…';
    } else if (error.message === 'session' && !retriedSession) {
      retriedSession = true;
      void renew().then((restored) => {
        if (disposed) return;
        if (restored) socket.connect();
        else leave('session');
      }).catch(() => { if (!disposed) leave('unavailable'); });
    } else {
      leave(error.message === 'session' ? 'session' : error.message === 'character' ? 'deleted' : 'unavailable');
    }
  });
  socket.on('disconnect', (reason) => {
    snapshot = undefined;
    if (reason === 'io server disconnect') leave('unavailable');
    else status.textContent = 'Reconectando…';
  });
  socket.on('worldClosed', leave);
  socket.on('world', (world) => {
    snapshot = world;
    status.textContent = world.players.length === 1 ? '1 jugador' : `${world.players.length} jugadores`;
    game ??= createGame(() => snapshot, socket, characterId);
  });
  socket.connect();

  return () => {
    disposed = true;
    socket.removeAllListeners();
    socket.disconnect();
    game?.destroy(true);
  };
}

const colors = new Map<string, number>(Object.entries(APPEARANCES).map(([id, appearance]) => {
  return [id, appearance.color];
}));

function createGame(
  snapshot: () => Snapshot | undefined,
  socket: Socket<ServerEvents, ClientEvents>,
  characterId: string,
) {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'world',
    width: WORLD.width,
    height: WORLD.height,
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: new Forest(snapshot, socket, characterId),
  });
}

class Forest extends Phaser.Scene {
  constructor(
    private snapshot: () => Snapshot | undefined,
    private socket: Socket<ServerEvents, ClientEvents>,
    private characterId: string,
  ) { super(); }

  private actors = new Map<string, Phaser.GameObjects.Container>();
  private keys!: Record<'up' | 'down' | 'left' | 'right' | 'W' | 'A' | 'S' | 'D', Phaser.Input.Keyboard.Key>;
  private nextInput = 0;

  create() {
    const terrain = this.add.graphics();
    for (let x = 0; x < WORLD.width; x += WORLD.cell) {
      for (let y = 0; y < WORLD.height; y += WORLD.cell) {
        terrain.fillStyle((x / WORLD.cell + y / WORLD.cell) % 2 ? 0x223a2e : 0x243e31);
        terrain.fillRect(x, y, WORLD.cell, WORLD.cell);
      }
    }

    terrain.fillStyle(0x739157, 0.24);
    terrain.fillRect(0, WORLD.height / 2 - 22, WORLD.width, 44);
    for (const tree of TREELINE) {
      terrain.fillStyle(0x172b24);
      terrain.fillRoundedRect(tree.x, tree.y, tree.width, tree.height, 12);
      for (let x = tree.x + 16; x < tree.x + tree.width; x += 32) {
        for (let y = tree.y + 16; y < tree.y + tree.height; y += 32) {
          terrain.fillStyle(0x31543d);
          terrain.fillCircle(x, y - 2, 13);
          terrain.fillStyle(0x426548);
          terrain.fillCircle(x - 3, y - 5, 8);
        }
      }
    }

    this.keys = this.input.keyboard!.addKeys({
      up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', W: 'W', A: 'A', S: 'S', D: 'D',
    }) as typeof this.keys;
    this.input.keyboard!.addCapture(['UP', 'DOWN', 'LEFT', 'RIGHT']);
  }

  update(time: number, delta: number) {
    if (this.socket.connected && time >= this.nextInput) {
      const { up, down, left, right, W, A, S, D } = this.keys;
      const input: Movement = {
        x: right.isDown || D.isDown ? 1 : left.isDown || A.isDown ? -1 : 0,
        y: down.isDown || S.isDown ? 1 : up.isDown || W.isDown ? -1 : 0,
      };
      this.socket.volatile.emit('move', input);
      this.nextInput = time + 1000 / SIMULATION_HZ;
    }

    const players = this.snapshot()?.players ?? [];
    const seen = new Set(players.map(({ id }) => id));
    for (const [id, marker] of this.actors) {
      if (seen.has(id)) continue;
      marker.destroy();
      this.actors.delete(id);
    }

    for (const { id, x, y, name, spriteId } of players) {
      let marker = this.actors.get(id);
      if (!marker) {
        const isLocal = id === this.characterId;
        const dot = this.add.circle(0, 0, WORLD.playerRadius, colors.get(spriteId) ?? 0x94d3cf);
        dot.setStrokeStyle(3, isLocal ? 0xffefbb : 0x25332b);
        const label = this.add.text(0, -19, name, {
          fontSize: '13px', color: '#ffffff', stroke: '#13241b', strokeThickness: 4,
        }).setOrigin(0.5, 1);
        marker = this.add.container(x, y, [dot, label]);
        marker.setDepth(isLocal ? 2 : 1);
        this.actors.set(id, marker);
      }

      const weight = 1 - Math.exp(-delta / 55);
      marker.setPosition(
        Phaser.Math.Linear(marker.x, x, weight),
        Phaser.Math.Linear(marker.y, y, weight),
      );
    }
  }
}
