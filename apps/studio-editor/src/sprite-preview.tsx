import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { frameRect, gridSize } from '@sherwood/shared';
import type { AnimationAction, AssetMetadata, StudioAsset } from '@sherwood/shared';
import { studioRequest, StudioError } from './api.js';

export const assetsPath = '/api/studio/assets';
export const imagePath = (id: string, kind: 'source' | 'thumbnail') => `${assetsPath}/${id}/image/${kind}`;

export function useSprite(id: string | undefined) {
  const [sprite, setSprite] = useState<HTMLImageElement>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    setSprite(undefined);
    setError('');
    if (!id) return;
    void studioRequest(imagePath(id, 'source'), { signal: controller.signal }).then(async (response) => {
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      const image = new Image();
      image.src = url;
      await image.decode();
      if (!controller.signal.aborted) setSprite(image);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof StudioError ? failure.message : 'No se pudo abrir la imagen.');
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return { sprite, error };
}

export function SpriteSheet({ asset, sprite, action, onFrame }: {
  asset: StudioAsset;
  sprite: HTMLImageElement | undefined;
  action: AnimationAction;
  onFrame: (frame: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { grid, animations } = asset.metadata;
  const { columns, rows } = gridSize(asset.width, asset.height, grid);
  const count = columns * rows;
  const frames = animations[action]?.frames;

  useEffect(() => {
    const context = ref.current?.getContext('2d');
    if (!context || !sprite) return;
    context.clearRect(0, 0, asset.width, asset.height);
    context.imageSmoothingEnabled = false;
    context.drawImage(sprite, 0, 0);
    if (count > 4096) return;
    const selected = new Set(frames);
    for (let frame = 0; frame < count; frame += 1) {
      const { x, y, width, height } = frameRect(frame, columns, grid);
      context.strokeStyle = selected.has(frame) ? '#f6d693' : 'rgba(217, 240, 216, .65)';
      context.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
    }
  }, [asset.width, asset.height, sprite, count, columns, grid, frames]);

  function pick(event: MouseEvent<HTMLCanvasElement>) {
    if (!count || count > 4096) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) * asset.width / rect.width - grid.margin;
    const y = (event.clientY - rect.top) * asset.height / rect.height - grid.margin;
    const strideX = grid.width + grid.spacing;
    const strideY = grid.height + grid.spacing;
    const col = Math.floor(x / strideX);
    const row = Math.floor(y / strideY);
    if (col >= 0 && col < columns && row >= 0 && row < rows &&
      x % strideX < grid.width && y % strideY < grid.height) onFrame(row * columns + col);
  }

  return (
    <figure className="sprite-sheet">
      <div className="pixel-surface">
        <canvas ref={ref} width={asset.width} height={asset.height} onClick={pick}
          aria-label="Cuadrícula de la hoja de sprites" />
      </div>
      <figcaption>{columns} × {rows} celdas · {count} fotogramas</figcaption>
    </figure>
  );
}

export function AnimationPreview({ asset, sprite, animation }: {
  asset: StudioAsset;
  sprite: HTMLImageElement | undefined;
  animation: AssetMetadata['animations'][AnimationAction];
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const { grid, anchor } = asset.metadata;
  const { columns, rows } = gridSize(asset.width, asset.height, grid);
  const length = animation?.frames.length ?? 0;
  const frame = animation?.frames[Math.min(step, length - 1)] ?? 0;

  useEffect(() => {
    if (!playing || !animation) return;
    const timer = window.setTimeout(() => {
      if (step < length - 1) setStep(step + 1);
      else if (animation.loop) setStep(0);
      else setPlaying(false);
    }, 1000 / animation.fps);
    return () => window.clearTimeout(timer);
  }, [playing, step, animation, length]);

  useEffect(() => {
    const context = ref.current?.getContext('2d');
    if (!context) return;
    const x = 96, y = 116;
    context.clearRect(0, 0, 192, 160);
    if (sprite && columns && frame < columns * rows) {
      const rect = frameRect(frame, columns, grid);
      const scale = Math.min(4, 76 / Math.max(grid.width, grid.height));
      context.imageSmoothingEnabled = false;
      context.drawImage(sprite, rect.x, rect.y, rect.width, rect.height,
        x - anchor.x * rect.width * scale, y - anchor.y * rect.height * scale, rect.width * scale, rect.height * scale);
    }
    context.strokeStyle = '#f6d693';
    context.beginPath();
    context.moveTo(x - 9, y); context.lineTo(x + 9, y);
    context.moveTo(x, y - 9); context.lineTo(x, y + 9);
    context.stroke();
  }, [sprite, grid, anchor, columns, rows, frame]);

  return (
    <div className="animation-preview">
      <canvas ref={ref} className="pixel-surface" width={192} height={160} aria-label="Previsualización y anclaje" />
      <div className="asset-row">
        <button type="button" className="quiet" disabled={!animation} onClick={() => {
          if (!playing && step >= length - 1) setStep(0);
          setPlaying(!playing);
        }}>{playing ? 'Pausar' : 'Reproducir'}</button>
        <small>Fotograma {frame + 1}</small>
      </div>
    </div>
  );
}
