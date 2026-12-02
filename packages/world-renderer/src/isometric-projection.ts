import type { MapCell, MapDocument, Movement, Point } from '@sherwood/shared';

export function isometricProjection(map: Pick<MapDocument, 'width' | 'height' | 'tileSize'>, options?: { fixedTileSize?: boolean }) {
  const span = map.width + map.height;
  const halfWidth = options?.fixedTileSize ? map.tileSize : Math.min(map.tileSize, Math.floor(2048 / (span + 2)));
  const halfHeight = halfWidth / 2;
  const origin = { x: (map.height + 1) * halfWidth, y: 2 * halfWidth };

  const project = (x: number, y: number): Point => ({
    x: origin.x + (x - y) * halfWidth,
    y: origin.y + (x + y) * halfHeight,
  });
  const center = ({ x, y }: MapCell) => project(x + 0.5, y + 0.5);
  const unproject = ({ x, y }: Point): Point => {
    const horizontal = (x - origin.x) / halfWidth;
    const vertical = (y - origin.y) / halfHeight;
    return { x: (vertical + horizontal) / 2, y: (vertical - horizontal) / 2 };
  };
  const cellAt = (point: Point): MapCell => {
    const { x, y } = unproject(point);
    return { x: Math.floor(x), y: Math.floor(y) };
  };
  return {
    width: (span + 2) * halfWidth, height: Math.ceil(span * halfHeight + 3 * halfWidth),
    origin, halfWidth, halfHeight, project, center, unproject, cellAt,
  };
}

export function isometricMovement(screenX: number, screenY: number): Movement {
  const direction = (value: number) => value === 0 ? 0 : value > 0 ? 1 : -1;
  return { x: direction(screenY + screenX), y: direction(screenY - screenX) };
}
