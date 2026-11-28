import type Phaser from 'phaser';

const zoomLevels = [0.75, 0.9, 1.1, 1.35, 1.6, 1.9, 2.2, 2.5] as const;
const initialZoom = 4;

export function enableCameraZoom(scene: Phaser.Scene, signal: AbortSignal) {
  const camera = scene.cameras.main;
  const out = document.querySelector<HTMLButtonElement>('#zoom-out')!;
  const input = document.querySelector<HTMLButtonElement>('#zoom-in')!;
  const output = document.querySelector<HTMLOutputElement>('#zoom-value')!;
  let index = initialZoom;
  let nextWheel = 0;
  const sync = () => {
    const zoom = zoomLevels[index]!;
    camera.setZoom(zoom);
    output.value = `${Math.round(zoom * 100)} %`;
    out.disabled = index === 0;
    input.disabled = index === zoomLevels.length - 1;
  };
  const change = (direction: number) => {
    const next = Math.max(0, Math.min(zoomLevels.length - 1, index + direction));
    if (next === index || signal.aborted) return;
    index = next;
    sync();
  };
  if (signal.aborted) return;
  sync();
  out.addEventListener('click', () => change(-1), { signal });
  input.addEventListener('click', () => change(1), { signal });
  scene.input.on('wheel', (_pointer: Phaser.Input.Pointer, _objects: Phaser.GameObjects.GameObject[], _dx: number, dy: number) => {
    const now = performance.now();
    if (!dy || now < nextWheel) return;
    nextWheel = now + 80;
    change(dy > 0 ? -1 : 1);
  });
}
