import { APPEARANCES, interpolatePosition, isWalkable, STEP_MS, stepPlayer, WORLD } from '@sherwood/shared';
import type { ClientEvents, DestinationIntent, KeyboardIntent, MovementState, Player, Point, ServerEvents } from '@sherwood/shared';
import { createIsometricAvatar, drawIsometricTerrain, isometricMovement } from '@sherwood/world-renderer';
import Phaser from 'phaser';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import forestImage from '../../../assets/examples/studio-claro.png';
import { forestMap, forestProjection, forestSheet, forestTilesetKey } from './forest-map.js';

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
  const parent = document.querySelector<HTMLElement>('#world')!;
  parent.style.aspectRatio = `${forestProjection.width} / ${forestProjection.height}`;
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: forestProjection.width,
    height: forestProjection.height,
    backgroundColor: '#0b1510',
    render: { pixelArt: true },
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

  private actors = new Map<string, { sprite: Phaser.GameObjects.Container; position: Point }>();
  private actorLayer!: Phaser.GameObjects.Layer;
  private keys!: Record<'up' | 'down' | 'left' | 'right' | 'W' | 'A' | 'S' | 'D', Phaser.Input.Keyboard.Key>;
  private targetRing!: Phaser.GameObjects.Ellipse;
  private pending: KeyboardIntent[] = [];
  private requested?: DestinationIntent;
  private acknowledged = 0;
  private lastFrames?: WorldFrames;
  private sequence = 0;
  private nextInput = 0;

  preload() {
    this.load.image(forestTilesetKey, forestImage);
  }

  create() {
    const image = this.textures.exists(forestTilesetKey) ? this.textures.get(forestTilesetKey).getSourceImage() : undefined;
    const textures = image instanceof HTMLImageElement ? new Map([[forestTilesetKey, { asset: forestSheet, image }]]) : new Map();
    this.actorLayer = drawIsometricTerrain(this, forestMap(), textures, forestProjection, true);
    this.keys = this.input.keyboard!.addKeys({
      up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', W: 'W', A: 'A', S: 'S', D: 'D',
    }) as typeof this.keys;
    this.input.keyboard!.addCapture(['UP', 'DOWN', 'LEFT', 'RIGHT']);
    this.targetRing = this.add.ellipse(0, 0, 18, 9).setStrokeStyle(2, 0xf6c776).setDepth(0.5).setVisible(false);
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!this.socket.connected || !this.frames().movement || pointer.rightButtonDown() || pointer.middleButtonDown()) return;
      const cell = forestProjection.unproject({ x: pointer.worldX, y: pointer.worldY });
      const x = cell.x * WORLD.cell, y = cell.y * WORLD.cell;
      if (x < 0 || y < 0 || x > WORLD.width || y > WORLD.height) return;
      this.feedback.textContent = '';
      this.pending = [];
      this.requested = { x, y, sequence: ++this.sequence };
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
    const horizontal = right.isDown || D.isDown ? 1 : left.isDown || A.isDown ? -1 : 0;
    const vertical = down.isDown || S.isDown ? 1 : up.isDown || W.isDown ? -1 : 0;
    const { x, y } = isometricMovement(horizontal, vertical);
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
    if (target) {
      const point = forestProjection.project(target.x / WORLD.cell, target.y / WORLD.cell);
      this.targetRing.setPosition(point.x, point.y);
    }

    const players = current?.players;
    for (const [id, marker] of this.actors) {
      if (players?.has(id)) continue;
      marker.sprite.destroy();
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
        marker = {
          sprite: createIsometricAvatar(this, this.actorLayer, forestProjection, colors.get(spriteId) ?? 0x94d3cf, name),
          position: { x, y },
        };
        this.actors.set(id, marker);
      }

      let position = interpolatePosition(previous?.players.get(id) ?? player, player, fraction);
      if (isLocal && movement) {
        const predicted = { x: movement.x, y: movement.y };
        for (const input of this.pending) stepPlayer(predicted, input);
        const eased = interpolatePosition(marker.position, predicted, 1 - Math.exp(-delta / 28));
        position = isWalkable(eased) ? eased : predicted;
      }
      marker.position = position;
      const point = forestProjection.project(position.x / WORLD.cell, position.y / WORLD.cell);
      const depth = point.y * 4 + (isLocal ? 1.1 : 1);
      marker.sprite.setPosition(point.x, point.y);
      if (marker.sprite.depth !== depth) marker.sprite.setDepth(depth);
    }
  }
}
