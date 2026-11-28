import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isometricMovement, isometricProjection } from '../src/isometric-projection.ts';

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

test('la proyección conserva posiciones entre celdas y las flechas siguen los ejes de la pantalla', () => {
  const view = isometricProjection({ width: 30, height: 18, tileSize: 32 });
  const start = { x: 8.25, y: 4.75 };
  const pixel = view.project(start.x, start.y);
  assert.deepEqual(view.unproject(pixel), start);
  for (const x of [-1, 0, 1]) {
    for (const y of [-1, 0, 1]) {
      const movement = isometricMovement(x, y);
      const target = view.project(start.x + movement.x, start.y + movement.y);
      assert.equal(Math.sign(target.x - pixel.x), x);
      assert.equal(Math.sign(target.y - pixel.y), y);
    }
  }
});
