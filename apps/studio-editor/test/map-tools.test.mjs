import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyMap } from '@sherwood/shared';
import { copyArea, fill, line, paint, pasteArea, rectangle, winningZone } from '../src/map-tools.ts';

const tile = { assetId: '00000000-0000-4000-8000-000000000000', revision: 1, frame: 0 };
const blank = () => emptyMap({ name: 'Prueba', width: 5, height: 3, tileSize: 32 });

test('el relleno no cruza una separación ni modifica otras capas', () => {
  const divider = line({ x: 2, y: 0 }, { x: 2, y: 2 });
  const divided = paint(blank(), 'ground', divider, tile);
  const filled = fill(divided, 'ground', { x: 0, y: 0 }, { ...tile, frame: 1 });
  assert.deepEqual(filled.layers.ground.map((cell) => cell?.frame ?? null), [
    1, 1, 0, null, null,
    1, 1, 0, null, null,
    1, 1, 0, null, null,
  ]);
  assert.equal(filled.layers.detail, divided.layers.detail);
  assert.equal(filled.layers.collision, divided.layers.collision);
});

test('al pegar un rectángulo en el borde se recorta sin saltar de fila', () => {
  const original = blank();
  const area = rectangle({ x: 1, y: 1 }, { x: 0, y: 0 });
  const painted = fill(original, 'ground', { x: 0, y: 0 }, tile);
  const clip = copyArea(painted, 'ground', area);
  const pasted = pasteArea(original, { x: 4, y: 1 }, clip);
  assert.equal(pasted.layers.ground.length, 15);
  assert.deepEqual(pasted.layers.ground.slice(5, 15), [null, null, null, null, tile, null, null, null, null, tile]);
});

test('ante zonas solapadas gana la prioridad más alta y luego la última creada', () => {
  const first = { x: 0, y: 0, width: 4, height: 2, kind: 'pvp', priority: 7 };
  const high = { x: 1, y: 0, width: 3, height: 2, kind: 'sanctuary', priority: 9 };
  const later = { ...high, kind: 'transition' };
  assert.equal(winningZone([high, first], { x: 1, y: 0 }), high);
  assert.equal(winningZone([high, first, later], { x: 1, y: 0 }), later);
  assert.equal(winningZone([high, first], { x: 0, y: 0 }), first);
});
