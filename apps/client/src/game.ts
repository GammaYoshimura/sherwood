import { APPEARANCES, interpolatePosition, isWalkable, STEP_MS, stepPlayer, WORLD } from '@sherwood/shared';
import type { ClientEvents, DestinationIntent, KeyboardIntent, MovementState, Player, Point, ServerEvents } from '@sherwood/shared';
import { createIsometricAvatar, drawIsometricTerrain, isometricMovement } from '@sherwood/world-renderer';
import Phaser from 'phaser';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { enableCameraZoom } from './camera-zoom.js';
import { loadWorldContent } from './world-content.js';
import type { WorldContent } from './world-content.js';

const viewport = { width: 960, height: 540 };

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
  const retry = document.querySelector<HTMLButtonElement>('#retry-world')!;
  const surface = document.querySelector<HTMLElement>('#world')!;
  let game: Phaser.Game | undefined;
  let mount: HTMLDivElement | undefined;
  let release: string | null | undefined;
  let loading: AbortController | undefined;
  let mapName = '';
  let disposed = false;
  let retriedSession = false;
  const controls = new AbortController();
  status.textContent = 'Entrando al mundo…';
  feedback.textContent = '';
  retry.hidden = true;

  function teardown() {
    loading?.abort();
    game?.destroy(true);
    game = undefined;
    mount?.remove();
    mount = undefined;
    mapName = '';
  }

  function load(releaseId: string | null) {
    teardown();
    release = releaseId;
    const controller = new AbortController();
    loading = controller;
    retry.hidden = true;
    feedback.textContent = '';
    status.textContent = 'Cargando el mapa…';
    void loadWorldContent(releaseId, controller.signal).then((content) => {
      if (controller.signal.aborted) return;
      mount = document.createElement('div');
      surface.append(mount);
      game = createGame(mount, content, () => frames, socket, characterId, feedback, controller.signal);
      mapName = content.map.name;
      status.textContent = mapName;
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      status.textContent = 'Mapa no disponible';
      feedback.textContent = error instanceof Error ? error.message : 'No se pudo cargar el mapa.';
      retry.hidden = false;
    });
  }

  retry.addEventListener('click', () => { if (release !== undefined) load(release); }, { signal: controls.signal });
  socket.on('worldMap', (releaseId) => { if (releaseId !== release) load(releaseId); });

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
    if (mapName) {
      const people = world.players.length === 1 ? '1 jugador en la zona' : `${world.players.length} jugadores en la zona`;
      const message = `${mapName} · ${people}`;
      if (status.textContent !== message) status.textContent = message;
    }
  });
  socket.connect();

  return () => {
    disposed = true;
    controls.abort();
    socket.removeAllListeners();
    socket.disconnect();
    teardown();
    retry.hidden = true;
  };
}

const colors = new Map<string, number>(Object.entries(APPEARANCES).map(([id, appearance]) => {
  return [id, appearance.color];
}));

function createGame(
  parent: HTMLElement,
  content: WorldContent,
  frames: () => WorldFrames,
  socket: Socket<ServerEvents, ClientEvents>,
  characterId: string,
  feedback: HTMLElement,
  signal: AbortSignal,
) {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    ...viewport,
    backgroundColor: '#0b1510',
    render: { pixelArt: true },
    input: { mouse: { preventDefaultWheel: true } },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: new WorldScene(content, frames, socket, characterId, feedback, signal),
  });
}

class WorldScene extends Phaser.Scene {
  constructor(
    private content: WorldContent,
    private frames: () => WorldFrames,
    private socket: Socket<ServerEvents, ClientEvents>,
    private characterId: string,
    private feedback: HTMLElement,
    private controls: AbortSignal,
  ) { super(); }

  private actors = new Map<string, { sprite: Phaser.GameObjects.Container; position: Point }>();
  private terrain!: ReturnType<typeof drawIsometricTerrain>;
  private keys!: Record<'up' | 'down' | 'left' | 'right' | 'W' | 'A' | 'S' | 'D', Phaser.Input.Keyboard.Key>;
  private targetRing!: Phaser.GameObjects.Ellipse;
  private pending: KeyboardIntent[] = [];
  private requested?: DestinationIntent;
  private acknowledged = 0;
  private lastFrames?: WorldFrames;
  private sequence = 0;
  private nextInput = 0;

  private toView({ x, y }: Point) {
    return this.content.projection.project(x / WORLD.cell, y / WORLD.cell);
  }

  create() {
    const { map, textures, geometry, projection } = this.content;
    this.terrain = drawIsometricTerrain(this, map, textures, projection, true);
    const camera = this.cameras.main;
    const center = this.toView(this.frames().current?.players.get(this.characterId) ?? geometry.spawn);
    camera.setBounds(0, 0, projection.width, projection.height);
    enableCameraZoom(this, this.controls);
    camera.centerOn(center.x, center.y);
    this.keys = this.input.keyboard!.addKeys({
      up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', W: 'W', A: 'A', S: 'S', D: 'D',
    }) as typeof this.keys;
    this.input.keyboard!.addCapture(['UP', 'DOWN', 'LEFT', 'RIGHT']);
    this.targetRing = this.add.ellipse(0, 0, 18, 9).setStrokeStyle(2, 0xf6c776).setDepth(0.5).setVisible(false);
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!this.socket.connected || !this.frames().movement || pointer.rightButtonDown() || pointer.middleButtonDown()) return;
      const projected = camera.getWorldPoint(pointer.x, pointer.y);
      const cell = projection.unproject(projected);
      const x = cell.x * WORLD.cell, y = cell.y * WORLD.cell;
      if (x < 0 || y < 0 || x > geometry.width || y > geometry.height) return;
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
      const point = this.toView(target);
      this.targetRing.setPosition(point.x, point.y);
    }

    const players = current?.players;
    for (const [id, marker] of this.actors) {
      if (players?.has(id)) continue;
      if (id === this.characterId) this.cameras.main.stopFollow();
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
      const firstAppearance = !marker;
      if (!marker) {
        marker = {
          sprite: createIsometricAvatar(this, this.terrain.actors, this.content.projection, colors.get(spriteId) ?? 0x94d3cf, name),
          position: { x, y },
        };
        this.actors.set(id, marker);
      }

      let position = interpolatePosition(previous?.players.get(id) ?? player, player, fraction);
      if (isLocal && movement) {
        const predicted = { x: movement.x, y: movement.y };
        for (const input of this.pending) stepPlayer(predicted, input, this.content.geometry);
        const eased = interpolatePosition(marker.position, predicted, 1 - Math.exp(-delta / 28));
        position = isWalkable(eased, this.content.geometry) ? eased : predicted;
      }
      marker.position = position;
      const point = this.toView(position);
      const depth = point.y * 4 + (isLocal ? 1.1 : 1);
      marker.sprite.setPosition(point.x, point.y);
      if (marker.sprite.depth !== depth) marker.sprite.setDepth(depth);
      if (firstAppearance && isLocal) this.cameras.main.startFollow(marker.sprite, true, 0.15, 0.15);
    }
    this.terrain.cull(this.cameras.main.worldView);
  }
}
