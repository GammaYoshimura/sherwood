import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyMap } from '@sherwood/shared';
import { copyArea, fill, line, paint, paintWalls, pasteArea, rectangle, resizeMap, wallLine, winningZone } from '../src/map-tools.ts';

const tile = { assetId: '00000000-0000-4000-8000-000000000000', revision: 1, frame: 0 };
const blank = () => emptyMap({ name: 'Prueba', width: 5, height: 3, tileSize: 32 });

test('los bordes opuestos identifican el mismo muro y el recorte protege sus tramos', () => {
  const south = wallLine({ x: 4, y: 1 }, { x: 2, y: 2 }, 'south');
  const north = wallLine({ x: 2, y: 2 }, { x: 4, y: 2 }, 'north');
  assert.deepEqual(south, north);
  const corner = wallLine({ x: 4, y: 2 }, { x: 4, y: 2 }, 'east');
  assert.deepEqual(corner, [{ x: 5, y: 2, axis: 'y' }]);
  const drawing = paintWalls(paintWalls(blank(), north, { height: 2, tile: null }), corner, { height: 3, tile });
  assert.equal(drawing.walls.length, 4);
  assert.equal(paintWalls(drawing, south, { height: 2, tile: null }), drawing);
  assert.deepEqual(paintWalls(drawing, south).walls, [{ ...corner[0], height: 3, tile }]);
  assert.match(resizeMap(drawing, tile.assetId, 4, 3).message, /tramo de muro/);
});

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

test('ampliar conserva coordenadas en cada capa y se pueden recortar los bordes vacíos', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const map = blank();
  const index = 2 * map.width + 4;
  map.layers.ground[index] = tile;
  map.layers.detail[index] = tile;
  map.layers.upper[index] = tile;
  map.layers.collision[index] = true;
  map.spawns = [{ x: 0, y: 1 }];
  map.zones = [{ x: 2, y: 1, width: 2, height: 2, kind: 'sanctuary', priority: 0 }];
  map.portals = [{ x: 3, y: 2, targetMapId: id, targetX: 4, targetY: 2, facing: 'east' }];
  const { map: larger } = resizeMap(map, id, 7, 4);
  const movedIndex = 2 * larger.width + 4;
  for (const layer of Object.keys(map.layers)) {
    assert.equal(larger.layers[layer].length, 28);
    assert.equal(larger.layers[layer][movedIndex], map.layers[layer][index]);
    assert.equal(larger.layers[layer].at(-1), layer === 'collision' ? false : null);
  }
  assert.deepEqual(resizeMap(larger, id, 5, 3).map, map);
  assert.match(resizeMap(larger, id, 4, 3).message, /portal o su destino/);
  assert.match(resizeMap({ ...larger, portals: [] }, id, 4, 3).message, /teselas o colisiones/);
  assert.match(resizeMap({ ...larger, portals: [] }, id, 7, 2).message, /parte de una zona/);
  assert.match(resizeMap(larger, id, 7, 1).message, /punto de inicio/);
  assert.match(resizeMap(larger, id, 65, 3).message, /entre 1 y 64/);
});
