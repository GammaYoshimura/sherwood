import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isometricProjection } from '../src/isometric-projection.ts';

test('el clic devuelve la misma celda en mapas rectangulares, estrechos y de tamaño máximo', () => {
  for (const map of [{ width: 20, height: 14, tileSize: 32 }, { width: 1, height: 64, tileSize: 16 },
    { width: 64, height: 64, tileSize: 64 }]) {
    const view = isometricProjection(map);
    for (let y = 0; y < map.height; y += 1) {
      for (let x = 0; x < map.width; x += 1) {
        assert.deepEqual(view.cellAt(view.center({ x, y })), { x, y });
      }
    }
    assert.deepEqual(view.cellAt(view.project(-0.25, 0.5)), { x: -1, y: 0 });
    assert.deepEqual(view.cellAt(view.project(map.width + 0.25, 0.5)), { x: map.width, y: 0 });
    assert.deepEqual(view.cellAt(view.project(0.5, map.height + 0.25)), { x: 0, y: map.height });
  }
});

test('la proyección deja margen para la decoración y limita la textura en mapas grandes', () => {
  const map = { width: 64, height: 64, tileSize: 64 };
  const view = isometricProjection(map);
  assert.ok(view.width <= 2048 && view.height <= 2048);
  assert.equal(view.project(0, 0).y, view.halfWidth * 2);
  assert.equal(view.project(0, map.height).x, view.halfWidth);
  assert.equal(view.width - view.project(map.width, 0).x, view.halfWidth);
  assert.ok(view.height - view.project(map.width, map.height).y >= view.halfWidth);
});
