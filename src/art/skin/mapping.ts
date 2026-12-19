// Maps a compiled art room (private; a list of cells in the art's own units) onto the hexes of an imported scenario.
// Pure functions, no three.js: the private alignment test and the synthetic public tests both run in Node.
//
// An art cell on a hex carries integers `q` and `north` and a centre (x, z) in study units. Its local axial hex is
// ((q + north - offset) / 2, -north), where `offset` (0 or 1) is the parity the art's doubled-width columns use. A
// single rotation (multiples of 60 degrees) and one axial translation put the whole art on the scenario's hexes; both
// are found by search and must be unique, or nothing is drawn.
import { hexKey, hexToWorld, type Hex } from '../../hex';

export interface ArtCell {
  kind: string; room: number; x: number; z: number; q?: number; north?: number | null;
  to?: number; across?: boolean; axis?: [number, number]; mist?: boolean; elite?: boolean; start?: boolean; unit?: string;
  [key: string]: unknown;
}
export interface SceneRoom { id: string; tiles: Hex[] }
export interface Mapping {
  /** Number of 60 degree turns (axial rotation) from the art's local hexes to the scenario's. */
  rotation: number;
  /** Axial translation applied after the rotation. */
  shift: Hex;
  /** Doubled-width column parity of the art (0 or 1). */
  offset: number;
  /** The scenario hex each art cell stands on, by cell index (undefined for cells that are not on a hex). */
  hexes: (Hex | undefined)[];
  /** Art room index to scenario room id (door cells excluded: a door belongs to the room it opens into). */
  roomIds: string[];
  /** Art cell indexes on each scenario hex (a door hex holds the door plus nothing else). */
  at: Map<string, number[]>;
}
export type Solved = { ok: true; mapping: Mapping } | { ok: false; reason: string };

/** World units per study unit: a hex is 48 study units wide. */
export const STUDY_SCALE = Math.sqrt(3) / 48;

const rotate = ({ q, r }: Hex, turns: number): Hex => {
  let h = { q, r };
  for (let i = 0; i < ((turns % 6) + 6) % 6; i++) h = { q: -h.r, r: h.q + h.r };
  return h;
};
const onHex = (c: ArtCell): c is ArtCell & { q: number; north: number } => Number.isInteger(c.q) && Number.isInteger(c.north);

/** Local axial hex of an art cell before the rotation and shift, or null when its parity does not fit. */
export function localHex(c: ArtCell, offset: number): Hex | null {
  if (!onHex(c)) return null;
  const s = c.q + c.north - offset;
  return s % 2 === 0 ? { q: s / 2, r: -c.north } : null;
}

/** Where the study's origin and axes land on the table: world = position + R(rotationY) * (scale * study point). */
export function placement(m: Pick<Mapping, 'rotation' | 'shift' | 'offset'>) {
  const turn = -m.rotation * Math.PI / 3, c = Math.cos(turn), s = Math.sin(turn);
  const to = hexToWorld(m.shift);
  const ox = STUDY_SCALE * 24 * m.offset;
  // Rotation about Y (three.js): x' = x c + z s, z' = -x s + z c, applied to the offset (ox, 0).
  return { x: to.x - (ox * c), z: to.z + (ox * s), rotationY: turn, scale: STUDY_SCALE };
}
/** The table position of a point in the art's units. */
export function studyToWorld(m: Pick<Mapping, 'rotation' | 'shift' | 'offset'>, x: number, z: number) {
  const p = placement(m), c = Math.cos(p.rotationY), s = Math.sin(p.rotationY);
  return { x: p.x + p.scale * (x * c + z * s), z: p.z + p.scale * (-x * s + z * c) };
}

/**
 * Finds the rotation and shift that lay every art hex (doors included) exactly on the scenario's floor, the art rooms'
 * non-door cells inside one scenario room each, and checks every mapped centre against the board's own hex maths.
 * Fails (rather than guessing) when there is no such placement or more than one.
 */
export function solveMapping(cells: ArtCell[], rooms: SceneRoom[]): Solved {
  const parity = cells.find(onHex);
  if (!parity) return { ok: false, reason: 'the art has no hex cells' };
  const offset = ((parity.q + parity.north) % 2 + 2) % 2;
  const local: (Hex | null)[] = cells.map(c => (onHex(c) ? localHex(c, offset) : null));
  if (cells.some((c, i) => onHex(c) && !local[i])) return { ok: false, reason: 'art hex columns do not share one parity' };
  const idx = cells.map((_, i) => i).filter(i => local[i]);
  const scenario = new Set(rooms.flatMap(r => r.tiles.map(hexKey)));
  const art = new Set(idx.map(i => hexKey(local[i]!)));
  if (art.size !== idx.length) return { ok: false, reason: 'two art cells share a hex' };
  if (art.size !== scenario.size) return { ok: false, reason: `the art has ${art.size} hexes and the scenario ${scenario.size}` };
  const all = rooms.flatMap(r => r.tiles);
  const found: { rotation: number; shift: Hex }[] = [];
  for (let rotation = 0; rotation < 6; rotation++) {
    const first = rotate(local[idx[0]]!, rotation);
    const tried = new Set<string>();
    for (const t of all) {
      const shift = { q: t.q - first.q, r: t.r - first.r };
      if (tried.has(hexKey(shift))) continue;
      tried.add(hexKey(shift));
      if (idx.every(i => { const h = rotate(local[i]!, rotation); return scenario.has(hexKey({ q: h.q + shift.q, r: h.r + shift.r })); })) found.push({ rotation, shift });
    }
  }
  if (found.length !== 1) return { ok: false, reason: found.length ? `${found.length} placements fit the floor` : 'no rotation and shift fits the floor' };
  const { rotation, shift } = found[0];
  const hexes: (Hex | undefined)[] = cells.map((_, i) => { const l = local[i]; if (!l) return undefined; const h = rotate(l, rotation); return { q: h.q + shift.q, r: h.r + shift.r }; });
  const m: Mapping = { rotation, shift, offset, hexes, roomIds: [], at: new Map() };
  // Centres: the board's hex maths and the art's own coordinates must agree to 1e-4.
  for (const i of idx) {
    const want = hexToWorld(hexes[i]!), got = studyToWorld(m, cells[i].x, cells[i].z);
    if (Math.hypot(want.x - got.x, want.z - got.z) > 1e-4) return { ok: false, reason: `art cell ${i} is ${Math.hypot(want.x - got.x, want.z - got.z).toFixed(4)} off its hex` };
  }
  const roomOf = new Map<string, string>();
  for (const r of rooms) for (const t of r.tiles) roomOf.set(hexKey(t), r.id);
  const artRooms = Math.max(...cells.map(c => c.room)) + 1;
  for (let a = 0; a < artRooms; a++) {
    const owners = new Set(idx.filter(i => cells[i].room === a && cells[i].kind !== 'door' && cells[i].kind !== 'wall').map(i => roomOf.get(hexKey(hexes[i]!))));
    if (owners.size !== 1 || owners.has(undefined)) return { ok: false, reason: `art room ${a} does not sit inside one scenario room` };
    m.roomIds[a] = [...owners][0]!;
  }
  if (new Set(m.roomIds).size !== m.roomIds.length) return { ok: false, reason: 'two art rooms map to one scenario room' };
  for (const i of idx) {
    const k = hexKey(hexes[i]!);
    m.at.set(k, [...(m.at.get(k) ?? []), i]);
  }
  return { ok: true, mapping: m };
}

// ---- overlays ----------------------------------------------------------------

export interface PropLike { kind: string; prefab: string; hexes: Hex[] }
/** The art kinds that can stand for a live prop, by its kind and name; null when no art stands for it. */
export function artKinds(prop: PropLike): string[] | null {
  switch (prop.kind) {
    case 'trap': return ['jaw', 'trap'];
    case 'chest': return ['chest'];
    case 'loot': return ['coins'];
    case 'difficult': return ['rubble'];
    case 'door': return ['door'];
    case 'obstacle': return /tree/i.test(prop.prefab) ? ['tree'] : /bush/i.test(prop.prefab) ? ['bush'] : /altar/i.test(prop.prefab) ? ['altar'] : null;
    default: return null;
  }
}
/** The art cells covering all of a prop's footprint with the right kind, one per hex; null when the art does not match it. */
export function overlayCells(prop: PropLike, cells: ArtCell[], m: Pick<Mapping, 'at'>): number[] | null {
  const kinds = artKinds(prop);
  if (!kinds) return null;
  const out: number[] = [];
  for (const h of prop.hexes) {
    const i = (m.at.get(hexKey(h)) ?? []).find(i => kinds.includes(cells[i].kind));
    if (i === undefined) return null;
    out.push(i);
  }
  return out;
}
