// The art-to-scenario mapping on synthetic rooms (no private content): the search finds the one placement, refuses
// ambiguity and mismatch, and the mapped centres agree with the board's own hex maths.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexToWorld, type Hex } from '../../src/hex';
import { artKinds, overlayCells, placement, solveMapping, STUDY_SCALE, studyToWorld, type ArtCell } from '../../src/art/skin/mapping';

/** Art cell for a local axial hex under a parity offset (the inverse of the mapping's convention). */
function cell(h: Hex, room: number, offset: number, kind = 'floor'): ArtCell {
  const north = -h.r, q = 2 * h.q - north + offset;
  return { kind, room, q, north, x: (Math.sqrt(3) * (h.q + h.r / 2) * 48 / Math.sqrt(3)) + 24 * offset, z: h.r * 24 * Math.sqrt(3) };
}
const rot = ({ q, r }: Hex, k: number): Hex => { let h = { q, r }; for (let i = 0; i < k; i++) h = { q: -h.r, r: h.q + h.r }; return h; };
// A lopsided two-room shape: room 0 a 3x2 block, room 1 an L, the door on the first hex of room 1.
const room0: Hex[] = [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 2, r: 0 }, { q: 0, r: 1 }, { q: 1, r: 1 }, { q: 2, r: 1 }];
const door: Hex = { q: 3, r: 0 };
const room1: Hex[] = [{ q: 3, r: 1 }, { q: 4, r: 0 }, { q: 4, r: 1 }, { q: 5, r: 0 }, { q: 4, r: 2 }];

function build(k: number, shift: Hex, offset: number) {
  const place = (h: Hex): Hex => { const r = rot(h, k); return { q: r.q + shift.q, r: r.r + shift.r }; };
  const cells = [...room0.map(h => cell(h, 0, offset)), cell(door, 0, offset, 'door'), ...room1.map(h => cell(h, 1, offset))];
  const rooms = [{ id: 'a', tiles: room0.map(place) }, { id: 'b', tiles: [door, ...room1].map(place) }];
  // The art's x,z are in its own frame: rotate them with the placement (checked by the solver against hexToWorld).
  return { cells, rooms, place };
}

for (const offset of [0, 1]) for (const k of [0, 1, 2, 3, 4, 5]) {
  test(`mapping finds a unique placement (rotation ${k}, parity ${offset})`, () => {
    const { cells, rooms, place } = build(k, { q: 7, r: -3 }, offset);
    const solved = solveMapping(cells, rooms);
    assert.ok(solved.ok, solved.ok ? '' : solved.reason);
    if (!solved.ok) return;
    const m = solved.mapping;
    assert.equal(m.rotation, k); assert.deepEqual(m.shift, { q: 7, r: -3 }); assert.equal(m.offset, offset);
    assert.deepEqual(m.roomIds, ['a', 'b']);
    cells.forEach((c, i) => {
      assert.deepEqual(m.hexes[i], place(i < room0.length ? room0[i] : i === room0.length ? door : room1[i - room0.length - 1]));
      const w = studyToWorld(m, c.x, c.z), want = hexToWorld(m.hexes[i]!);
      assert.ok(Math.hypot(w.x - want.x, w.z - want.z) < 1e-4);
    });
    const p = placement(m);
    assert.ok(Math.abs(p.scale - STUDY_SCALE) < 1e-12);
  });
}

test('mapping refuses a floor that does not fit, and one that fits twice', () => {
  const { cells, rooms } = build(0, { q: 0, r: 0 }, 0);
  // A scenario with one hex moved: no placement.
  const bent = rooms.map(r => ({ ...r, tiles: r.tiles.map(t => (t.q === 5 && t.r === 0 ? { q: 6, r: 0 } : t)) }));
  const a = solveMapping(cells, bent);
  assert.equal(a.ok, false);
  // A single hex fits in every rotation: not unique.
  const one = solveMapping([cell({ q: 0, r: 0 }, 0, 0)], [{ id: 'x', tiles: [{ q: 0, r: 0 }] }]);
  assert.equal(one.ok, false);
  const sym = solveMapping([cell({ q: 0, r: 0 }, 0, 0), cell({ q: 1, r: 0 }, 0, 0), cell({ q: 0, r: 1 }, 0, 0)], [{ id: 'x', tiles: [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 0, r: 1 }] }]);
  assert.equal(sym.ok, false, 'a triangle fits itself in three rotations');
  // Art room that straddles two scenario rooms.
  const split = solveMapping(cells, [{ id: 'a', tiles: rooms[0].tiles.slice(0, 3) }, { id: 'b', tiles: [...rooms[0].tiles.slice(3), ...rooms[1].tiles] }]);
  assert.equal(split.ok, false);
});

test('overlays match by kind and the whole footprint', () => {
  const { cells, rooms } = build(0, { q: 2, r: 2 }, 0);
  cells[0].kind = 'tree'; cells[1].kind = 'tree'; cells[2].kind = 'tree'; cells[3].kind = 'jaw';
  const solved = solveMapping(cells, rooms);
  assert.ok(solved.ok);
  if (!solved.ok) return;
  const at = (h: Hex) => ({ q: h.q + 2, r: h.r + 2 });
  assert.deepEqual(overlayCells({ kind: 'obstacle', prefab: 'Tree', hexes: [0, 1, 2].map(i => at(room0[i])) }, cells, solved.mapping), [0, 1, 2]);
  assert.equal(overlayCells({ kind: 'obstacle', prefab: 'Tree', hexes: [0, 1, 4].map(i => at(room0[i])) }, cells, solved.mapping), null, 'a hex of another kind');
  assert.equal(overlayCells({ kind: 'obstacle', prefab: 'Bush', hexes: [at(room0[0])] }, cells, solved.mapping), null, 'a bush is not a tree');
  assert.deepEqual(overlayCells({ kind: 'trap', prefab: 'Trap', hexes: [at(room0[3])] }, cells, solved.mapping), [3]);
  assert.deepEqual(artKinds({ kind: 'trap', prefab: 'x', hexes: [] }), ['jaw', 'trap']);
  assert.equal(artKinds({ kind: 'plate', prefab: 'x', hexes: [] }), null);
});
