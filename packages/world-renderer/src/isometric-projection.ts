import type { MapCell, MapDocument, Point } from '@sherwood/shared';

export function isometricProjection(map: Pick<MapDocument, 'width' | 'height' | 'tileSize'>) {
  const span = map.width + map.height;
  const halfWidth = Math.min(map.tileSize, Math.floor(2048 / (span + 2)));
  const halfHeight = halfWidth / 2;
  const origin = { x: (map.height + 1) * halfWidth, y: 2 * halfWidth };

  const project = (x: number, y: number): Point => ({
    x: origin.x + (x - y) * halfWidth,
    y: origin.y + (x + y) * halfHeight,
  });
  const center = ({ x, y }: MapCell) => project(x + 0.5, y + 0.5);
  const cellAt = ({ x, y }: Point): MapCell => {
    const horizontal = (x - origin.x) / halfWidth;
    const vertical = (y - origin.y) / halfHeight;
    return { x: Math.floor((vertical + horizontal) / 2), y: Math.floor((vertical - horizontal) / 2) };
  };
  return {
    width: (span + 2) * halfWidth, height: Math.ceil(span * halfHeight + 3 * halfWidth),
    origin, halfWidth, halfHeight, project, center, cellAt,
  };
}
