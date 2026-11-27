import { APPEARANCES, interpolatePosition, isWalkable, STEP_MS, stepPlayer, TREELINE, WORLD } from '@sherwood/shared';
import type { ClientEvents, DestinationIntent, KeyboardIntent, MovementState, Player, ServerEvents } from '@sherwood/shared';
import { createMapLayers, createWorldAvatar } from '@sherwood/world-renderer';
import Phaser from 'phaser';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';

interface TimedSnapshot {
  players: Map<string, Player>;
  receivedAt: number;
}

interface WorldFrames {
  current?: TimedSnapshot;
  previous?: TimedSnapshot;
  movement?: MovementState;
}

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
  let frames: WorldFrames = {};
  const feedback = document.querySelector<HTMLElement>('#movement-feedback')!;
  let game: Phaser.Game | undefined;
  let disposed = false;
  let retriedSession = false;
  status.textContent = 'Entrando al claro…';
  feedback.textContent = '';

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
    frames = {};
    if (reason === 'io server disconnect') leave('unavailable');
    else status.textContent = 'Reconectando…';
  });
  socket.on('worldClosed', leave);
  socket.on('movementState', (movement) => { frames.movement = movement; });
  socket.on('world', (world) => {
    frames.previous = frames.current;
    frames.current = {
      players: new Map(world.players.map((player) => [player.id, player])),
      receivedAt: performance.now(),
    };
    status.textContent = world.players.length === 1 ? '1 jugador' : `${world.players.length} jugadores`;
    game ??= createGame(() => frames, socket, characterId, feedback);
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
  frames: () => WorldFrames,
  socket: Socket<ServerEvents, ClientEvents>,
  characterId: string,
  feedback: HTMLElement,
) {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'world',
    width: WORLD.width,
    height: WORLD.height,
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: new Forest(frames, socket, characterId, feedback),
  });
}

class Forest extends Phaser.Scene {
  constructor(
    private frames: () => WorldFrames,
    private socket: Socket<ServerEvents, ClientEvents>,
    private characterId: string,
    private feedback: HTMLElement,
  ) { super(); }

  private actors = new Map<string, Phaser.GameObjects.Container>();
  private keys!: Record<'up' | 'down' | 'left' | 'right' | 'W' | 'A' | 'S' | 'D', Phaser.Input.Keyboard.Key>;
  private targetRing!: Phaser.GameObjects.Arc;
  private remoteActors!: Phaser.GameObjects.Container;
  private localActor!: Phaser.GameObjects.Container;
  private pending: KeyboardIntent[] = [];
  private requested?: DestinationIntent;
  private acknowledged = 0;
  private lastFrames?: WorldFrames;
  private sequence = 0;
  private nextInput = 0;

  create() {
    const layers = createMapLayers(this);
    const terrain = this.make.graphics({}, false);
    for (let x = 0; x < WORLD.width; x += WORLD.cell) {
      for (let y = 0; y < WORLD.height; y += WORLD.cell) {
        terrain.fillStyle((x / WORLD.cell + y / WORLD.cell) % 2 ? 0x223a2e : 0x243e31);
        terrain.fillRect(x, y, WORLD.cell, WORLD.cell);
      }
    }

    terrain.fillStyle(0x739157, 0.24);
    terrain.fillRect(0, WORLD.height / 2 - 22, WORLD.width, 44);
    const forestFloor = this.make.graphics({}, false);
    const canopy = this.make.graphics({}, false);
    for (const tree of TREELINE) {
      forestFloor.fillStyle(0x172b24);
      forestFloor.fillRoundedRect(tree.x, tree.y, tree.width, tree.height, 12);
      for (let x = tree.x + 16; x < tree.x + tree.width; x += 32) {
        for (let y = tree.y + 16; y < tree.y + tree.height; y += 32) {
          canopy.fillStyle(0x31543d);
          canopy.fillCircle(x, y - 2, 13);
          canopy.fillStyle(0x426548);
          canopy.fillCircle(x - 3, y - 5, 8);
        }
      }
    }
    layers.ground.add(terrain);
    layers.detail.add(forestFloor);
    layers.upper.add(canopy);

    this.keys = this.input.keyboard!.addKeys({
      up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', W: 'W', A: 'A', S: 'S', D: 'D',
    }) as typeof this.keys;
    this.input.keyboard!.addCapture(['UP', 'DOWN', 'LEFT', 'RIGHT']);
    this.targetRing = this.add.circle(0, 0, 8).setStrokeStyle(2, 0xf6c776).setVisible(false);
    this.remoteActors = this.add.container();
    this.localActor = this.add.container();
    layers.actors.add([this.targetRing, this.remoteActors, this.localActor]);
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!this.socket.connected || !this.frames().movement || pointer.rightButtonDown() || pointer.middleButtonDown()) return;
      this.feedback.textContent = '';
      this.pending = [];
      this.requested = { x: pointer.worldX, y: pointer.worldY, sequence: ++this.sequence };
      this.socket.emit('moveTo', this.requested);
    });
  }

  update(time: number, delta: number) {
    const frames = this.frames();
    const { current, previous, movement } = frames;
    if (this.lastFrames !== frames) {
      this.lastFrames = frames;
      this.pending = [];
      this.requested = undefined;
      this.acknowledged = 0;
      this.feedback.textContent = '';
    }
    if (movement && movement.acknowledged > this.acknowledged) {
      this.acknowledged = movement.acknowledged;
      this.pending = this.pending.filter((input) => input.sequence > this.acknowledged);
      if (this.requested && this.requested.sequence <= this.acknowledged) {
        if (movement.rejected === this.requested.sequence) this.feedback.textContent = 'No puedes llegar a ese punto.';
        this.requested = undefined;
      }
    }

    const { up, down, left, right, W, A, S, D } = this.keys;
    const x = right.isDown || D.isDown ? 1 : left.isDown || A.isDown ? -1 : 0;
    const y = down.isDown || S.isDown ? 1 : up.isDown || W.isDown ? -1 : 0;
    const walking = Boolean(x || y) && this.socket.connected && Boolean(movement);
    if (!walking) this.nextInput = time;
    else if (time >= this.nextInput) {
      const input: KeyboardIntent = { x, y, sequence: ++this.sequence };
      this.requested = undefined;
      this.feedback.textContent = '';
      this.pending.push(input);
      if (this.pending.length > 8) this.pending.shift();
      this.socket.emit('move', input);
      this.nextInput = this.nextInput + STEP_MS >= time ? this.nextInput + STEP_MS : time + STEP_MS;
    }

    const target = walking || this.pending.length ? null : this.requested ?? movement?.destination;
    this.targetRing.setVisible(Boolean(target));
    if (target) this.targetRing.setPosition(target.x, target.y);

    const players = current?.players;
    for (const [id, marker] of this.actors) {
      if (players?.has(id)) continue;
      marker.destroy();
      this.actors.delete(id);
    }

    const fraction = current && previous
      ? (performance.now() - STEP_MS - previous.receivedAt) / Math.max(1, current.receivedAt - previous.receivedAt)
      : 1;
    for (const player of players?.values() ?? []) {
      const { id, x, y, name, spriteId } = player;
      const isLocal = id === this.characterId;
      let marker = this.actors.get(id);
      if (!marker) {
        marker = createWorldAvatar(this, x, y, WORLD.playerRadius, colors.get(spriteId) ?? 0x94d3cf, isLocal, name);
        const actors = isLocal ? this.localActor : this.remoteActors;
        actors.add(marker);
        this.actors.set(id, marker);
      }

      let position = interpolatePosition(previous?.players.get(id) ?? player, player, fraction);
      if (isLocal && movement) {
        const predicted = { x: movement.x, y: movement.y };
        for (const input of this.pending) stepPlayer(predicted, input);
        const eased = interpolatePosition(marker, predicted, 1 - Math.exp(-delta / 28));
        position = isWalkable(eased) ? eased : predicted;
      }
      marker.setPosition(position.x, position.y);
    }
  }
}
