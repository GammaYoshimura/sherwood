import { APPEARANCES, frameRect, gridSize, interpolatePosition, isWalkable, JUMP_TICKS, portalAt, STEP_MS, stepPlayer, tileKey, WORLD } from '@sherwood/shared';
import type { ClientEvents, DestinationIntent, KeyboardIntent, MovementState, NpcPresence, Player, Point, ServerEvents } from '@sherwood/shared';
import { createIsometricAvatar, drawIsometricTerrain, isometricMovement } from '@sherwood/world-renderer';
import Phaser from 'phaser';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { enableCameraZoom, initialZoom } from './camera-zoom.js';
import { createMinimap } from './minimap.js';
import { loadWorldContent } from './world-content.js';
import type { WorldContent } from './world-content.js';

interface TimedSnapshot {
  tick: number;
  players: Map<string, Player>;
  npcs: NpcPresence[];
  receivedAt: number;
}

interface WorldFrames {
  current?: TimedSnapshot;
  previous?: TimedSnapshot;
  movement?: MovementState;
  crossing?: boolean;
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
  // Sequence numbers belong to the connection, not to an individual map scene.
  const sequence = { value: 0 };
  const zoomState = { index: initialZoom };
  const minimapZoom = { level: 1 };
  const feedback = document.querySelector<HTMLElement>('#movement-feedback')!;
  const healthValue = document.querySelector<HTMLOutputElement>('#health-value')!;
  const healthFill = document.querySelector<HTMLElement>('#health-fill')!;
  const resourceValue = document.querySelector<HTMLElement>('#resource-value')!;
  const resourceFill = document.querySelector<HTMLElement>('#resource-fill')!;
  const resourceLabel = document.querySelector<HTMLElement>('#resource-label')!;
  const portalHint = document.querySelector<HTMLElement>('#portal-hint')!;
  const retry = document.querySelector<HTMLButtonElement>('#retry-world')!;
  const surface = document.querySelector<HTMLElement>('#world')!;
  const minimap = document.querySelector<HTMLCanvasElement>('#minimap')!;
  const minimapContent = document.querySelector<HTMLElement>('#minimap-content')!;
  const targetFrame = document.querySelector<HTMLElement>('#target-frame')!;
  const minimapToggle = document.querySelector<HTMLButtonElement>('#minimap-toggle')!;
  const chatForm = document.querySelector<HTMLFormElement>('#chat-form')!;
  const chatInput = document.querySelector<HTMLInputElement>('#chat-input')!;
  const chatChannel = document.querySelector<HTMLSelectElement>('#chat-channel')!;
  const chatMessages = document.querySelector<HTMLElement>('#chat-messages')!;
  const npcDialogue = document.querySelector<HTMLElement>('#npc-dialogue')!;
  const closeNpcDialogue = () => { npcDialogue.hidden = true; };
  let game: Phaser.Game | undefined;
  let mount: HTMLDivElement | undefined;
  let release: { id: string | null; revision?: number; destinations?: Record<string, string> } | undefined;
  let loading: AbortController | undefined;
  const zoneName = document.querySelector<HTMLElement>('#zone-name')!;
  let disposed = false;
  let retriedSession = false;
  const controls = new AbortController();
  const inventoryPanel = document.querySelector<HTMLElement>('#inventory-panel')!;
  const inventoryToggle = document.querySelector<HTMLButtonElement>('#inventory-toggle')!;
  const lootPanel = document.querySelector<HTMLElement>('#loot-panel')!;
  const showInventory = (show: boolean) => {
    inventoryPanel.hidden = !show;
    inventoryToggle.setAttribute('aria-expanded', String(show));
    if (show && socket.connected) socket.emit('inventoryOpen');
  };
  showInventory(false);
  lootPanel.hidden = true;
  inventoryToggle.addEventListener('click', () => showInventory(inventoryPanel.hidden), { signal: controls.signal });
  document.querySelector<HTMLButtonElement>('#inventory-close')!.addEventListener('click', () => showInventory(false), { signal: controls.signal });
  document.querySelector<HTMLButtonElement>('#loot-close')!.addEventListener('click', () => { lootPanel.hidden = true; }, { signal: controls.signal });
  document.querySelector<HTMLButtonElement>('#loot-open')!.addEventListener('click', () => { if (socket.connected) socket.emit('lootOpen'); }, { signal: controls.signal });
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyB' || event.repeat || event.defaultPrevented ||
      event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable], button')) return;
    event.preventDefault(); showInventory(inventoryPanel.hidden);
  }, { signal: controls.signal });
  socket.on('inventoryUpdate', (entries) => {
    const slots = document.querySelector<HTMLElement>('#inventory-slots')!;
    slots.replaceChildren();
    for (let index = 0; index < 24; index += 1) {
      const item = entries.find((entry) => entry.slot === index);
      const slot = document.createElement('div'); slot.className = 'inventory-slot';
      slot.title = item ? `${item.name} × ${item.quantity}` : 'Espacio vacío';
      slot.setAttribute('aria-label', slot.title);
      if (item) {
        slot.textContent = item.name.slice(0, 3).toUpperCase();
        slot.draggable = true;
        slot.addEventListener('dragstart', (event) => { event.dataTransfer?.setData('text/plain', String(index)); });
        const count = document.createElement('span'); count.textContent = String(item.quantity); slot.append(count);
      }
      slot.addEventListener('dragover', (event) => event.preventDefault());
      slot.addEventListener('drop', (event) => {
        event.preventDefault();
        const raw = event.dataTransfer?.getData('text/plain');
        if (raw === undefined || !/^\d+$/.test(raw)) return;
        socket.emit('inventoryMove', { from: Number(raw), to: index, split: event.shiftKey });
      });
      slots.append(slot);
    }
  });
  socket.on('lootUpdate', (loot, message) => {
    if (message) feedback.textContent = message;
    lootPanel.hidden = !loot;
    if (!loot) return;
    document.querySelector<HTMLElement>('#loot-title')!.textContent = `Botín · ${loot.name}`;
    const entries = document.querySelector<HTMLElement>('#loot-entries')!; entries.replaceChildren();
    for (const item of loot.entries) {
      const button = document.createElement('button'); button.type = 'button';
      button.textContent = `${item.name} × ${item.quantity}`;
      button.addEventListener('click', () => socket.emit('lootTake', { lootId: loot.id, entryId: item.id }), { signal: controls.signal });
      entries.append(button);
    }
  });
  const chatToggle = document.querySelector<HTMLButtonElement>('#chat-toggle')!;
  const chatContent = document.querySelector<HTMLElement>('#chat-content')!;
  chatToggle.addEventListener('click', () => {
    chatContent.hidden = !chatContent.hidden;
    chatToggle.setAttribute('aria-expanded', String(!chatContent.hidden));
    chatToggle.setAttribute('aria-label', chatContent.hidden ? 'Mostrar chat' : 'Minimizar chat');
    chatToggle.textContent = chatContent.hidden ? '+' : '−';
    if (chatContent.hidden) chatInput.blur();
  }, { signal: controls.signal });
  const dragHandle = document.querySelector<HTMLElement>('#npc-dialogue-drag')!;
  let drag: { pointerId: number; x: number; y: number; left: number; top: number } | undefined;
  const moveDialogue = (left: number, top: number) => {
    const parent = npcDialogue.offsetParent as HTMLElement | null;
    if (!parent) return;
    npcDialogue.style.left = `${Math.max(0, Math.min(left, Math.max(0, parent.clientWidth - npcDialogue.offsetWidth)))}px`;
    npcDialogue.style.top = `${Math.max(0, Math.min(top, Math.max(0, parent.clientHeight - npcDialogue.offsetHeight)))}px`;
  };
  dragHandle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target instanceof Element && event.target.closest('button')) return;
    const parent = npcDialogue.offsetParent as HTMLElement | null;
    if (!parent) return;
    const rect = npcDialogue.getBoundingClientRect(), container = parent.getBoundingClientRect();
    drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left - container.left, top: rect.top - container.top };
    dragHandle.setPointerCapture(event.pointerId);
    event.preventDefault();
  }, { signal: controls.signal });
  dragHandle.addEventListener('pointermove', (event) => {
    if (drag?.pointerId === event.pointerId) moveDialogue(drag.left + event.clientX - drag.x, drag.top + event.clientY - drag.y);
  }, { signal: controls.signal });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) dragHandle.addEventListener(type, () => { drag = undefined; }, { signal: controls.signal });
  dragHandle.addEventListener('keydown', (event) => {
    if (event.target !== dragHandle) return;
    const directions: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault(); event.stopPropagation();
    moveDialogue(npcDialogue.offsetLeft + direction[0] * 10, npcDialogue.offsetTop + direction[1] * 10);
  }, { signal: controls.signal });
  window.addEventListener('resize', () => { if (!npcDialogue.hidden) moveDialogue(npcDialogue.offsetLeft, npcDialogue.offsetTop); }, { signal: controls.signal });
  const attributesPanel = document.querySelector<HTMLElement>('#character-attributes')!;
  const attributesToggle = document.querySelector<HTMLButtonElement>('#attributes-toggle')!;
  const showAttributes = (show: boolean) => { attributesPanel.hidden = !show; attributesToggle.setAttribute('aria-expanded', String(show)); };
  showAttributes(false);
  attributesToggle.addEventListener('click', () => showAttributes(attributesPanel.hidden), { signal: controls.signal });
  document.querySelector<HTMLButtonElement>('#attributes-close')!.addEventListener('click', () => showAttributes(false), { signal: controls.signal });
  socket.on('characterAttributes', (attributes) => {
    for (const key of ['stamina', 'strength', 'agility', 'intellect'] as const) {
      document.querySelector<HTMLElement>(`#stat-${key}`)!.textContent = attributes ? String(attributes[key]) : '—';
    }
  });
  const recovery = () => { if (socket.connected && frames.movement && !frames.crossing) socket.emit('useRecovery'); };
  document.querySelector<HTMLButtonElement>('#action-recovery')!.addEventListener('click', recovery, { signal: controls.signal });
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'Digit1' || event.repeat || event.defaultPrevented ||
      event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable], button')) return;
    event.preventDefault();
    recovery();
  }, { signal: controls.signal });
  socket.on('recoveryResult', ({ message }) => { feedback.textContent = message; });
  socket.on('attackResult', (message) => { feedback.textContent = message; });
  document.querySelector<HTMLButtonElement>('#npc-dialogue-close')!.addEventListener('click', closeNpcDialogue, { signal: controls.signal });
  document.querySelector<HTMLButtonElement>('#npc-dialogue-goodbye')!.addEventListener('click', closeNpcDialogue, { signal: controls.signal });
  socket.on('npcDialogue', (message) => {
    if (!message) { feedback.textContent = 'Acércate a un personaje amistoso para hablar.'; return; }
    document.querySelector<HTMLElement>('#npc-dialogue-name')!.textContent = message.name;
    document.querySelector<HTMLElement>('#npc-dialogue-title')!.textContent = message.title;
    document.querySelector<HTMLElement>('#npc-dialogue-text')!.textContent = message.text;
    npcDialogue.hidden = false;
  });
  chatMessages.replaceChildren();
  chatInput.value = '';
  let nextChatSend = 0;
  chatForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const message = chatInput.value.trim();
    chatInput.blur();
    if (document.activeElement instanceof HTMLElement && chatForm.contains(document.activeElement)) document.activeElement.blur();
    if (!message || !socket.connected) return;
    if (Date.now() < nextChatSend) { feedback.textContent = 'Espera un momento antes de enviar otro mensaje.'; return; }
    nextChatSend = Date.now() + 1000;
    if (chatChannel.value === 'map') socket.emit('chatMap', message);
    else socket.emit('chatSay', message);
    chatInput.value = '';
  }, { signal: controls.signal });
  for (const type of ['keydown', 'keyup'] as const) chatInput.addEventListener(type, (event) => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); chatInput.blur(); }
  }, { signal: controls.signal });
  const showChat = (channel: string, { name, text }: { name: string; text: string }) => {
    const line = document.createElement('p');
    const tag = document.createElement('span');
    tag.className = 'chat-channel';
    tag.textContent = `[${channel}] `;
    const author = document.createElement('strong');
    author.textContent = `${name}: `;
    line.append(tag, author, document.createTextNode(text));
    chatMessages.append(line);
    while (chatMessages.childElementCount > 100) chatMessages.firstElementChild?.remove();
    chatMessages.scrollTop = chatMessages.scrollHeight;
  };
  socket.on('chatSay', (message) => showChat('Decir', message));
  socket.on('chatMap', (message) => showChat('General', message));
  status.textContent = 'Entrando al mundo…';
  feedback.textContent = '';
  retry.hidden = true;
  // A mouse click on a HUD control should return keyboard controls to the game.
  // Keyboard activation keeps focus so the buttons remain accessible.
  document.querySelector<HTMLElement>('#game')!.addEventListener('click', (event) => {
    if (event.detail > 0 && event.target instanceof Element) event.target.closest('button')?.blur();
  }, { signal: controls.signal });
  minimapToggle.addEventListener('click', () => {
    minimapContent.hidden = !minimapContent.hidden;
    minimapToggle.setAttribute('aria-expanded', String(!minimapContent.hidden));
    minimapToggle.setAttribute('aria-label', minimapContent.hidden ? 'Mostrar minimapa' : 'Ocultar minimapa');
    minimapToggle.textContent = minimapContent.hidden ? '+' : '−';
  }, { signal: controls.signal });
  const minimapLevels = [1, 1.5, 2, 3, 4];
  const zoomOut = document.querySelector<HTMLButtonElement>('#minimap-zoom-out')!;
  const zoomIn = document.querySelector<HTMLButtonElement>('#minimap-zoom-in')!;
  let minimapLevel = 0;
  const setMinimapZoom = (change: number) => {
    minimapLevel = Math.max(0, Math.min(minimapLevels.length - 1, minimapLevel + change));
    minimapZoom.level = minimapLevels[minimapLevel]!;
    zoomOut.disabled = minimapLevel === 0;
    zoomIn.disabled = minimapLevel === minimapLevels.length - 1;
  };
  setMinimapZoom(0);
  zoomOut.addEventListener('click', () => setMinimapZoom(-1), { signal: controls.signal });
  zoomIn.addEventListener('click', () => setMinimapZoom(1), { signal: controls.signal });
  document.querySelector<HTMLButtonElement>('#logout-game')!.addEventListener('click', () => document.querySelector<HTMLButtonElement>('#logout')!.click(), { signal: controls.signal });

  function teardown() {
    loading?.abort();
    closeNpcDialogue();
    targetFrame.hidden = true;
    game?.destroy(true);
    game = undefined;
    mount?.remove();
    mount = undefined;
    portalHint.hidden = true;
    minimap.getContext('2d')?.clearRect(0, 0, minimap.width, minimap.height);
  }

  function load(id: string | null, revision?: number, destinations?: Record<string, string>) {
    teardown();
    release = { id, revision, destinations };
    const controller = new AbortController();
    loading = controller;
    retry.hidden = true;
    feedback.textContent = '';
    status.textContent = 'Cargando el mapa…';
    void loadWorldContent(id, controller.signal).then((content) => {
      if (controller.signal.aborted) return;
      mount = document.createElement('div');
      surface.append(mount);
      game = createGame(mount, content, destinations ?? {}, () => frames, socket, characterId, feedback, portalHint, sequence, zoomState, minimapZoom, controller.signal);
      zoneName.textContent = content.map.name;
      status.textContent = '';
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      status.textContent = 'Mapa no disponible';
      feedback.textContent = error instanceof Error ? error.message : 'No se pudo cargar el mapa.';
      retry.hidden = false;
    });
  }

  retry.addEventListener('click', () => { if (release) load(release.id, release.revision, release.destinations); }, { signal: controls.signal });
  socket.on('worldMap', (id, revision, destinations) => {
    frames = {};
    if (id !== release?.id) load(id, revision, destinations);
  });
  socket.on('portalDenied', (reason) => {
    frames.crossing = false;
    feedback.textContent = reason === 'outside' ? 'Ponte sobre la marca azul para cruzar.' : 'Este portal necesita un destino publicado.';
  });

  socket.on('connect', () => { retriedSession = false; sequence.value = 0; status.textContent = ''; });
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
  socket.on('movementState', (movement) => {
    frames.movement = movement;
    const healthPercent = movement.health / movement.maxHealth * 100;
    const resourcePercent = movement.maxResource ? movement.resource / movement.maxResource * 100 : 0;
    healthValue.value = `${movement.health} / ${movement.maxHealth}`;
    healthFill.style.width = `${healthPercent}%`;
    document.querySelector('.health-meter')!.setAttribute('aria-valuenow', String(movement.health));
    document.querySelector('.health-meter')!.setAttribute('aria-valuemax', String(movement.maxHealth));
    resourceLabel.textContent = movement.resourceName;
    resourceValue.textContent = `${movement.resource} / ${movement.maxResource}`;
    resourceFill.style.width = `${resourcePercent}%`;
    document.querySelector('.resource-meter')!.setAttribute('aria-label', movement.resourceName);
    (document.querySelector<HTMLElement>('.resource-meter')!).dataset.resource = movement.resourceName;
    document.querySelector('.resource-meter')!.setAttribute('aria-valuenow', String(movement.resource));
  });
  socket.on('world', (world) => {
    frames.previous = frames.current;
    frames.current = {
      tick: world.tick,
      players: new Map(world.players.map((player) => [player.id, player])),
      npcs: world.npcs ?? [],
      receivedAt: performance.now(),
    };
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
  destinations: Record<string, string>,
  frames: () => WorldFrames,
  socket: Socket<ServerEvents, ClientEvents>,
  characterId: string,
  feedback: HTMLElement,
  portalHint: HTMLElement,
  sequence: { value: number },
  zoomState: { index: number },
  minimapZoom: { level: number },
  signal: AbortSignal,
) {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: Math.max(1, parent.clientWidth),
    height: Math.max(1, parent.clientHeight),
    backgroundColor: '#0b1510',
    render: { pixelArt: true },
    input: { mouse: { preventDefaultWheel: true } },
    scale: { mode: Phaser.Scale.RESIZE },
    scene: new WorldScene(content, destinations, frames, socket, characterId, feedback, portalHint, sequence, zoomState, minimapZoom, signal),
  });
}

class WorldScene extends Phaser.Scene {
  constructor(
    private content: WorldContent,
    private destinations: Record<string, string>,
    private frames: () => WorldFrames,
    private socket: Socket<ServerEvents, ClientEvents>,
    private characterId: string,
    private feedback: HTMLElement,
    private portalHint: HTMLElement,
    private sequence: { value: number },
    private zoomState: { index: number },
    private minimapZoom: { level: number },
    private controls: AbortSignal,
  ) { super(); }

  private actors = new Map<string, { avatar: ReturnType<typeof createIsometricAvatar>; position: Point }>();
  private portalLabels = new Map<string, Phaser.GameObjects.Container>();
  private npcMarkers: { id: string; x: number; y: number; bounds: Phaser.Geom.Rectangle; name: string; title: string; faction: string; point: Point; visuals: (Phaser.GameObjects.Sprite | Phaser.GameObjects.Text | Phaser.GameObjects.Ellipse | Phaser.GameObjects.Container)[] }[] = [];
  private selectedNpc?: { x: number; y: number };
  private npcSelectionRing?: Phaser.GameObjects.Ellipse;
  private terrain!: ReturnType<typeof drawIsometricTerrain>;
  private keys!: Record<'up' | 'down' | 'left' | 'right' | 'W' | 'A' | 'S' | 'D', Phaser.Input.Keyboard.Key>;
  private targetRing!: Phaser.GameObjects.Ellipse;
  private pending: KeyboardIntent[] = [];
  private requested?: DestinationIntent;
  private acknowledged = 0;
  private lastFrames?: WorldFrames;
  private nextInput = 0;
  private drawMinimap?: ReturnType<typeof createMinimap>;
  private nextMinimap = 0;

  private toView({ x, y }: Point) {
    return this.content.projection.project(x / WORLD.cell, y / WORLD.cell);
  }

  preload() {
    this.load.spritesheet('player-adventurer', '/adventurer-walk.png', { frameWidth: 543, frameHeight: 724 });
    this.load.spritesheet('player-directions', '/adventurer-directions.png', { frameWidth: 543, frameHeight: 724 });
  }

  create() {
    const { map, textures, geometry, projection } = this.content;
    const targetFrame = document.querySelector<HTMLElement>('#target-frame')!;
    const targetName = document.querySelector<HTMLElement>('#target-name')!;
    const targetTitle = document.querySelector<HTMLElement>('#target-title')!;
    const targetFaction = document.querySelector<HTMLElement>('#target-faction')!;
    targetFrame.hidden = true;
    this.drawMinimap = createMinimap(document.querySelector<HTMLCanvasElement>('#minimap')!, this.content, this.minimapZoom);
    this.terrain = drawIsometricTerrain(this, map, textures, projection, true);
    for (const portal of map.portals) {
      const point = projection.center(portal);
      const unit = projection.halfWidth;
      const glow = this.add.graphics().setPosition(point.x, point.y).setDepth(0.4);
      glow.fillStyle(0x3e91ae, 0.08).fillEllipse(0, 0, unit * 2.5, unit * 1.05);
      glow.fillStyle(0x72e8e2, 0.14).fillEllipse(0, 0, unit * 1.8, unit * 0.7);
      glow.lineStyle(1.5, 0xb9f8e9, 0.65).strokeEllipse(0, 0, unit * 1.5, unit * 0.55);
      glow.lineStyle(1, 0x85e8e3, 0.35).strokeEllipse(0, 0, unit * 2, unit * 0.8);
      glow.fillStyle(0x98fff0, 0.07);
      glow.fillTriangle(-unit * 0.55, 0, -unit * 0.3, -unit * 2.1, unit * 0.3, -unit * 2.1);
      glow.fillTriangle(-unit * 0.55, 0, unit * 0.3, -unit * 2.1, unit * 0.55, 0);
      this.tweens.add({ targets: glow, alpha: { from: 0.65, to: 1 }, duration: 1800, yoyo: true, repeat: -1 });
      for (let i = 0; i < 5; i += 1) {
        const spark = this.add.circle(point.x + (i - 2) * unit * 0.18, point.y - unit * (0.2 + i * 0.25),
          Math.max(0.7, unit * 0.035), 0xc8fff0, 0.7).setDepth(2);
        this.tweens.add({ targets: spark, y: spark.y - unit * 0.75, alpha: 0, duration: 1500 + i * 170,
          delay: i * 230, repeat: -1 });
      }
      const title = this.add.text(0, 0, `Portal a ${this.destinations[portal.targetMapId] ?? 'destino'}`, {
        fontFamily: 'Georgia, serif', fontSize: '15px', color: '#e5fff5',
        stroke: '#132e2c', strokeThickness: 4, shadow: { offsetY: 2, color: '#071a1a', blur: 5, fill: true },
      }).setOrigin(0.5, 1);
      const hint = this.add.text(0, 5, 'E  ·  CRUZAR', {
        fontFamily: 'Arial, sans-serif', fontSize: '9px', color: '#b5e4d6', stroke: '#132e2c', strokeThickness: 3,
      }).setOrigin(0.5, 0);
      const label = this.add.container(point.x, point.y - unit * 2.35, [title, hint]).setDepth(100000).setVisible(false);
      this.tweens.add({ targets: label, y: label.y - unit * 0.14, duration: 1300, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.portalLabels.set(`${portal.x},${portal.y}`, label);
    }
    const npcById = new Map(this.content.npcs.map((npc) => [npc.id, npc] as const));
    for (const spawn of map.npcSpawns ?? []) {
      const npc = npcById.get(spawn.npcId);
      if (!npc) continue;
      const point = projection.center(spawn);
      const color = npc.faction === 'hostile' ? 0xc45b50 : npc.faction === 'neutral' ? 0xc6ad68 : 0x75bd86;
      const sprite = npc.sprite ? this.content.npcSprites.get(tileKey(npc.sprite)) : undefined;
      let width = 24, height = 38;
      let left = point.x - 12, top = point.y - 38;
      const visuals: (Phaser.GameObjects.Sprite | Phaser.GameObjects.Text | Phaser.GameObjects.Ellipse | Phaser.GameObjects.Container)[] = [];
      if (sprite) {
        const { asset, image } = sprite;
        const key = `npc-${asset.assetId}-${asset.revision}`;
        if (!this.textures.exists(key)) this.textures.addSpriteSheet(key, image, {
          frameWidth: asset.metadata.grid.width, frameHeight: asset.metadata.grid.height,
          margin: asset.metadata.grid.margin, spacing: asset.metadata.grid.spacing,
        });
        const { columns } = gridSize(asset.width, asset.height, asset.metadata.grid);
        const idle = asset.metadata.animations.idle;
        const frames = idle?.frames ?? [0];
        const frame = frames[0] ?? 0;
        const idleKey = `${key}-idle`;
        if (frames.length > 1 && !this.anims.exists(idleKey)) this.anims.create({
          key: idleKey, frames: frames.map((number: number) => ({ key, frame: number })),
          frameRate: idle?.fps ?? 4, repeat: idle?.loop === false ? 0 : -1,
        });
        const source = frameRect(frame, columns, asset.metadata.grid);
        const scale = projection.halfWidth / 24 * Math.min(1, 64 / Math.max(source.width, source.height));
        width = source.width * scale;
        height = source.height * scale;
        // The configured anchor is the point where the sprite touches the ground.
        const figureY = point.y;
        const shadow = this.add.ellipse(point.x, point.y, Math.max(14, width * 0.62), Math.max(7, width * 0.25), 0x07110b, 0.55)
          .setDepth(point.y * 4);
        const figure = this.add.sprite(point.x, figureY, key, frame).setOrigin(asset.metadata.anchor.x, asset.metadata.anchor.y)
          .setScale(scale).setDepth(point.y * 4 + 1);
        if (frames.length > 1) figure.play(idleKey);
        left = point.x - width * asset.metadata.anchor.x;
        top = point.y - height * asset.metadata.anchor.y;
        const label = this.add.text(point.x, top - 5, npc.name, {
          fontSize: '11px', color: '#fff4d8', stroke: '#132016', strokeThickness: 3,
        }).setOrigin(0.5, 1).setDepth(point.y * 4 + 2);
        // Players and standing tiles share this layer; depth only sorts siblings.
        this.terrain.actors.add([shadow, figure, label]);
        visuals.push(shadow, figure, label);
      } else {
        const avatar = createIsometricAvatar(this, this.terrain.actors, projection, color, npc.name);
        avatar.walker.setPosition(point.x, point.y).setDepth(point.y * 4 + 1);
        visuals.push(avatar.walker);
      }
      this.npcMarkers.push({ id: npc.id, x: spawn.x, y: spawn.y, bounds: new Phaser.Geom.Rectangle(
        left - Math.max(0, (32 - width) / 2), top, Math.max(32, width), height + 8),
        name: npc.name, title: npc.title, faction: npc.faction, point, visuals });
    }
    const camera = this.cameras.main;
    const center = this.toView(this.frames().current?.players.get(this.characterId) ?? geometry.spawn);
    const updateCameraBounds = (zoom: number) => {
      const marginX = Math.max(0, (camera.width / zoom - projection.width) / 2);
      const marginY = Math.max(0, (camera.height / zoom - projection.height) / 2);
      camera.setBounds(-marginX, -marginY, projection.width + marginX * 2, projection.height + marginY * 2);
    };
    enableCameraZoom(this, this.controls, this.zoomState, updateCameraBounds);
    this.scale.on(Phaser.Scale.Events.RESIZE, () => updateCameraBounds(camera.zoom));
    camera.centerOn(center.x, center.y);
    this.keys = this.input.keyboard!.addKeys({
      up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', W: 'W', A: 'A', S: 'S', D: 'D',
    }) as typeof this.keys;
    document.querySelector<HTMLInputElement>('#chat-input')!.addEventListener('focus', () => {
      this.input.keyboard?.resetKeys();
    }, { signal: this.controls });
    document.querySelector<HTMLInputElement>('#chat-input')!.addEventListener('blur', () => {
      this.input.keyboard?.resetKeys();
    }, { signal: this.controls });
    this.input.keyboard!.addCapture(['UP', 'DOWN', 'LEFT', 'RIGHT']);
    let selectedNpc: (typeof this.npcMarkers)[number] | undefined;
    const attack = () => {
      if (!this.socket.connected || !this.frames().movement || this.frames().crossing) return;
      if (!selectedNpc) { this.feedback.textContent = 'Selecciona un enemigo para atacar.'; return; }
      this.socket.emit('attackNpc', { x: selectedNpc.x, y: selectedNpc.y });
    };
    document.querySelector<HTMLButtonElement>('#action-attack')!.addEventListener('click', attack, { signal: this.controls });
    window.addEventListener('keydown', (event) => {
      if (event.code !== 'Digit2' || event.repeat || event.defaultPrevented ||
        event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable], button')) return;
      event.preventDefault(); attack();
    }, { signal: this.controls });
    window.addEventListener('keydown', (event) => {
      if ((event.code !== 'Space' && event.code !== 'KeyE') || event.defaultPrevented ||
          (event.target instanceof HTMLElement && (event.target.closest('input, select, textarea, [contenteditable]') ||
            (event.code === 'Space' && event.target.closest('button, a'))))) return;
      event.preventDefault();
      const frames = this.frames();
      if (event.repeat || !this.socket.connected || !frames.movement || frames.crossing) return;
      if (event.code === 'Space') this.socket.emit('jump');
      else if (portalAt(map.portals, frames.movement)) {
        frames.crossing = true;
        this.feedback.textContent = 'Cruzando portal…';
        this.socket.emit('usePortal');
      } else if (selectedNpc) {
        this.socket.emit('interactNpc', { x: selectedNpc.x, y: selectedNpc.y });
      }
      else {
        this.feedback.textContent = 'Selecciona un personaje cercano para hablar.';
      }
    }, { signal: this.controls });
    this.targetRing = this.add.ellipse(0, 0, 18, 9).setStrokeStyle(2, 0xf6c776).setDepth(0.5).setVisible(false);
    const selectionRing = this.add.ellipse(0, 0, 22, 11).setDepth(1).setVisible(false);
    this.terrain.actors.add(selectionRing);
    this.npcSelectionRing = selectionRing;
    const selectNpc = (npc?: (typeof this.npcMarkers)[number]) => {
      selectedNpc = npc;
      this.selectedNpc = npc;
      document.querySelector<HTMLElement>('#target-health')!.textContent = '';
      targetFrame.hidden = !npc;
      selectionRing.setVisible(Boolean(npc));
      if (!npc) return;
      selectionRing.setPosition(npc.point.x, npc.point.y).setStrokeStyle(2,
        npc.faction === 'hostile' ? 0xe87565 : npc.faction === 'neutral' ? 0xe0c36f : 0x8dd59a);
      selectionRing.setSize(26, 13).setDepth(npc.point.y * 4 + 0.5);
      targetName.textContent = npc.name;
      targetTitle.textContent = npc.title;
      targetFaction.textContent = npc.faction === 'hostile' ? 'Hostil' : npc.faction === 'neutral' ? 'Neutral' : 'Amistoso';
      targetFrame.dataset.faction = npc.faction;
    };
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      const frames = this.frames();
      if (!this.socket.connected || !frames.movement || frames.crossing || pointer.rightButtonDown() || pointer.middleButtonDown()) return;
      const projected = camera.getWorldPoint(pointer.x, pointer.y);
      const npc = this.npcMarkers.find((entry) => entry.visuals[0]?.visible && entry.bounds.contains(projected.x, projected.y));
      if (npc) {
        selectNpc(npc);
        this.feedback.textContent = npc.faction === 'hostile'
          ? `${npc.name} te mira con hostilidad.` : `Pulsa E para hablar con ${npc.name}.`;
        return;
      }
      selectNpc(undefined);
      const cell = projection.unproject(projected);
      const x = cell.x * WORLD.cell, y = cell.y * WORLD.cell;
      if (x < 0 || y < 0 || x > geometry.width || y > geometry.height) return;
      this.feedback.textContent = '';
      this.pending = [];
      this.requested = { x, y, sequence: ++this.sequence.value };
      this.socket.emit('moveTo', this.requested);
    });
    window.addEventListener('keydown', (event) => {
      if (event.code !== 'Escape' || event.defaultPrevented) return;
      selectNpc(undefined);
    }, { signal: this.controls });
  }

  update(time: number, delta: number) {
    const frames = this.frames();
    const { current, previous, movement } = frames;
    for (const npc of current?.npcs ?? []) {
      const marker = this.npcMarkers.find((entry) => entry.x === npc.spawnX && entry.y === npc.spawnY);
      if (marker) {
        const point = this.toView(npc);
        const dx = point.x - marker.point.x, dy = point.y - marker.point.y;
        marker.bounds.x += dx; marker.bounds.y += dy;
        marker.point = point;
        for (const visual of marker.visuals) {
          visual.x += dx; visual.y += dy; visual.setVisible(npc.alive);
          if (visual instanceof Phaser.GameObjects.Ellipse) visual.setDepth(point.y * 4);
          else if (visual instanceof Phaser.GameObjects.Text) visual.setDepth(point.y * 4 + 2);
          else visual.setDepth(point.y * 4 + 1);
        }
        if (this.selectedNpc?.x === npc.spawnX && this.selectedNpc.y === npc.spawnY) {
          this.npcSelectionRing?.setPosition(point.x, point.y).setDepth(point.y * 4 + 0.5).setVisible(npc.alive);
        }
      }
    }
    if (this.selectedNpc) {
      const selected = this.selectedNpc;
      const npc = current?.npcs.find((entry) => entry.spawnX === selected.x && entry.spawnY === selected.y);
      document.querySelector<HTMLElement>('#target-health')!.textContent = npc ? `${npc.health} / ${npc.maxHealth}` : '—';
      document.querySelector<HTMLElement>('#target-health-fill')!.style.width = npc ? `${npc.health / npc.maxHealth * 100}%` : '0%';
      document.querySelector<HTMLElement>('.target-meter')!.setAttribute('aria-valuenow', String(npc?.health ?? 0));
      document.querySelector<HTMLElement>('.target-meter')!.setAttribute('aria-valuemax', String(npc?.maxHealth ?? 100));
    }
    if (this.lastFrames !== frames) {
      this.cameras.main.stopFollow();
      for (const marker of this.actors.values()) marker.avatar.walker.destroy();
      this.actors.clear();
      this.lastFrames = frames;
      this.pending = [];
      this.requested = undefined;
      this.acknowledged = 0;
      this.feedback.textContent = '';
    }
    const portal = movement && !frames.crossing ? portalAt(this.content.map.portals, movement) : undefined;
    for (const [key, label] of this.portalLabels) label.setVisible(Boolean(portal && key === `${portal.x},${portal.y}`));
    this.portalHint.hidden = !portal;
    if (portal) this.portalHint.textContent = `Portal a ${this.destinations[portal.targetMapId] ?? 'destino'} · Pulsa E para cruzar`;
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
    const typing = document.activeElement instanceof HTMLElement && Boolean(document.activeElement.closest('input, textarea, select, [contenteditable]'));
    const walking = Boolean(x || y) && !typing && this.socket.connected && Boolean(movement) && !frames.crossing;
    if (!walking) this.nextInput = time;
    else if (time >= this.nextInput) {
      const input: KeyboardIntent = { x, y, sequence: ++this.sequence.value };
      this.requested = undefined;
      this.feedback.textContent = '';
      this.pending.push(input);
      if (this.pending.length > 8) this.pending.shift();
      this.socket.emit('move', input);
      this.nextInput = this.nextInput + STEP_MS >= time ? this.nextInput + STEP_MS : time + STEP_MS;
    }

    const target = walking || frames.crossing || this.pending.length ? null : this.requested ?? movement?.destination;
    this.targetRing.setVisible(Boolean(target));
    if (target) {
      const point = this.toView(target);
      this.targetRing.setPosition(point.x, point.y);
    }

    const players = current?.players;
    for (const [id, marker] of this.actors) {
      if (players?.has(id)) continue;
      if (id === this.characterId) this.cameras.main.stopFollow();
      marker.avatar.walker.destroy();
      this.actors.delete(id);
    }

    const now = performance.now();
    const fraction = current && previous
      ? (now - STEP_MS - previous.receivedAt) / Math.max(1, current.receivedAt - previous.receivedAt)
      : 1;
    const displayedTick = current ? current.tick + (now - current.receivedAt) / STEP_MS : 0;
    for (const player of players?.values() ?? []) {
      const { id, x, y, name, spriteId } = player;
      const isLocal = id === this.characterId;
      let marker = this.actors.get(id);
      const firstAppearance = !marker;
      if (!marker) {
        marker = {
          avatar: createIsometricAvatar(this, this.terrain.actors, this.content.projection, colors.get(spriteId) ?? 0x94d3cf, name, 'player-adventurer'),
          position: { x, y },
        };
        this.actors.set(id, marker);
      }

      const before = previous?.players.get(id);
      let position = interpolatePosition(before ?? player, player, fraction);
      if (isLocal && movement) {
        const predicted = { x: movement.x, y: movement.y };
        for (const input of this.pending) stepPlayer(predicted, input, this.content.geometry);
        const eased = interpolatePosition(marker.position, predicted, 1 - Math.exp(-delta / 28));
        position = isWalkable(eased, this.content.geometry) ? eased : predicted;
      }
      const previousPoint = this.toView(marker.position);
      const point = this.toView(position);
      const deltaX = point.x - previousPoint.x, deltaY = point.y - previousPoint.y;
      marker.avatar.move(Math.hypot(deltaX, deltaY) > 0.025, deltaX, deltaY, time);
      marker.position = position;
      const depth = point.y * 4 + (isLocal ? 1.1 : 1);
      const { walker, jump } = marker.avatar;
      walker.setPosition(point.x, point.y);
      if (walker.depth !== depth) walker.setDepth(depth);
      const airtime = player.jump ?? before?.jump;
      jump(airtime?.kind, airtime ? (displayedTick - airtime.tick - (isLocal ? 0 : 1)) / JUMP_TICKS : 0);
      if (firstAppearance && isLocal) this.cameras.main.startFollow(walker, true, 0.15, 0.15);
    }
    this.terrain.cull(this.cameras.main.worldView);
    if (time >= this.nextMinimap && !document.querySelector<HTMLElement>('#minimap-content')!.hidden) {
      const local = this.actors.get(this.characterId)?.position;
      const others = [...(players?.values() ?? [])].filter((player) => player.id !== this.characterId);
      const npcs = (this.content.map.npcSpawns ?? []).map(({ x, y }) => ({ x: (x + 0.5) * WORLD.cell, y: (y + 0.5) * WORLD.cell }));
      this.drawMinimap?.(local, others, npcs);
      this.nextMinimap = time + 100;
    }
  }
}
