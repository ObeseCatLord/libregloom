// Manipulating tiles (rulebook p. 30): which hexes an ability may create, destroy or designate a tile in.
// Pure and headless: it reads the table (content, state, board) and says what is legal; the reducer
// (src/play/rules.ts) places and removes the props. An overlay tile is an obstacle, trap, hazardous or
// difficult terrain, a treasure chest or a door; tokens (money, destruction tokens, character tokens) are not (p. 13).
// A hex with no overlay tile is featureless, one with no figure is unoccupied, both together is empty.
import { hexKey, type Hex } from '../hex';
import type { Content } from '../play/content';
import type { PlayState, Prop } from '../play/rules';
import type { TileAct } from './text-rules';
import { add, boardOf, distance, neighbors, tileMap, type Board } from './geometry';
import { sightOf } from './hero-turn';

/** Prop kinds that are overlay tiles. */
export const OVERLAY_KINDS = ['obstacle', 'trap', 'hazard', 'difficult', 'door', 'chest'];
/** Prop kind of a destruction token (a token, not a tile). */
export const DESTRUCTION = 'destruction';
/** The classes whose abilities leave a destruction token where an obstacle was destroyed (their class rule; the cards only count the tokens). */
export const DESTROYERS = ['demolitionist'];

const hexesOf = (p: Prop): Hex[] => (p.hexes?.length ? p.hexes : [p.hex]);
export const propHere = (p: Prop, hex: Hex) => hexesOf(p).some(h => hexKey(h) === hexKey(hex));
const live = (s: PlayState) => s.props.filter(p => !p.gone);

/** The overlay tile on a hex, if any. */
export const overlayAt = (s: PlayState, hex: Hex): Prop | undefined => live(s).find(p => OVERLAY_KINDS.includes(p.kind) && propHere(p, hex));
export const obstacleAt = (s: PlayState, hex: Hex): Prop | undefined => live(s).find(p => p.kind === 'obstacle' && propHere(p, hex));
export const trapAt = (s: PlayState, hex: Hex): Prop | undefined => live(s).find(p => p.kind === 'trap' && propHere(p, hex));
export const tokenAt = (s: PlayState, hex: Hex): Prop | undefined => live(s).find(p => p.kind === DESTRUCTION && propHere(p, hex));
export const occupantAt = (s: PlayState, hex: Hex) => s.figures.find(f => f.alive && hexKey(f.hex) === hexKey(hex));

/** The map as connected floor: every hex of every room (revealed or not), joined across the hexes that share a room or touch a door; obstacles cut it. */
function components(board: Board, blocked: Set<string>): number {
  const tiles = board.tiles.filter(t => t.terrain !== 'obstacle' && !blocked.has(hexKey(t)));
  const by = new Map(tiles.map(t => [hexKey(t), t]));
  const seen = new Set<string>();
  let count = 0;
  for (const t of tiles) {
    if (seen.has(hexKey(t))) continue;
    count++;
    const stack = [t]; seen.add(hexKey(t));
    while (stack.length) {
      const cur = stack.pop()!;
      for (const n of neighbors) {
        const next = by.get(hexKey(add(cur, n)));
        if (!next || seen.has(hexKey(next))) continue;
        if (next.room !== cur.room && !next.door && !cur.door) continue;
        seen.add(hexKey(next)); stack.push(next);
      }
    }
  }
  return count;
}

/** Whether an obstacle in these hexes would cut one area of the map off from another (p. 30): the floor must not fall into more pieces than before. */
export function splitsMap(board: Board, hexes: Hex[]): boolean {
  return components(board, new Set(hexes.map(hexKey))) > components(board, new Set());
}

/**
 * Whether an overlay tile in this hex covers a border hex of a map tile (p. 31: "figures cannot manipulate any overlay tile that is
 * covering a border hex"). The border hexes are the ring of wall along each map tile's edge; the only floor that sits on one is a door
 * or corridor laid over it, so a door hex is what this finds. Nothing may be created in such a hex, and nothing in it destroyed.
 */
export function coversBorder(board: Board, hex: Hex): boolean {
  return Boolean(tileMap(board).get(hexKey(hex))?.door);
}

/** A hex of the floor where a tile may be placed: revealed, no overlay tile, not on a border hex, nobody standing there. */
function floorFree(board: Board, s: PlayState, hex: Hex): boolean {
  const tile = tileMap(board).get(hexKey(hex));
  if (!tile || !board.revealed.includes(tile.room) || coversBorder(board, hex)) return false;
  return !overlayAt(s, hex) && !occupantAt(s, hex);
}

/** Hexes a create action may use now. Obstacles may not cut the map in two; a trap may go anywhere empty. A destruction token may be required in the hex. */
export function createHexes(content: Content, s: PlayState, hero: string, a: TileAct, opts: { ignoreSight?: boolean } = {}): Hex[] {
  const board = boardOf(content, s);
  const me = board.figures.find(f => f.id === hero);
  if (!me) return [];
  const sees = a.adjacent || opts.ignoreSight ? null : sightOf(content, board, hero);
  return board.tiles.filter(t => {
    const d = distance(me.hex, t);
    if (d < 1 || d > a.range) return false;
    if (!floorFree(board, s, t)) return false;
    if (a.onToken && !tokenAt(s, t)) return false;
    if (sees && !sees(me.hex, t)) return false;
    if (a.what === 'obstacle' && splitsMap(board, [t])) return false;
    return true;
  }).map(t => ({ q: t.q, r: t.r }));
}

/** Hexes of obstacles (or traps) a destroy action may remove now: adjacent or within range (with line of sight), or among the hexes the half's move entered. */
export function destroyHexes(content: Content, s: PlayState, hero: string, a: TileAct, trail: Hex[]): Hex[] {
  const board = boardOf(content, s);
  const me = board.figures.find(f => f.id === hero);
  if (!me) return [];
  const sees = a.adjacent || a.entered ? null : sightOf(content, board, hero);
  const kind = a.what === 'trap' ? 'trap' : 'obstacle';
  const out = new Map<string, Hex>();
  for (const p of live(s)) {
    if (p.kind !== kind) continue;
    for (const h of hexesOf(p)) {
      if (coversBorder(board, h)) continue;
      const d = distance(me.hex, h);
      if (a.entered ? !trail.some(x => hexKey(x) === hexKey(h)) : d < 1 || d > a.range) continue;
      if (sees && !sees(me.hex, h)) continue;
      out.set(hexKey(h), { q: h.q, r: h.r });
    }
  }
  return [...out.values()];
}

/** Hexes holding a destruction token that a designate action may name (in range and in sight). */
export function designateHexes(content: Content, s: PlayState, hero: string, a: TileAct): Hex[] {
  const board = boardOf(content, s);
  const me = board.figures.find(f => f.id === hero);
  if (!me) return [];
  const sees = sightOf(content, board, hero);
  return live(s).filter(p => p.kind === DESTRUCTION && distance(me.hex, p.hex) <= a.range && sees(me.hex, p.hex)).map(p => ({ q: p.hex.q, r: p.hex.r }));
}

/** Whether a hex shares a border with a wall line (p. 12): a neighbouring hex off the map, in another room, or behind a closed door. */
export function wallAdjacent(board: Board, hex: Hex): boolean {
  const tiles = tileMap(board);
  const here = tiles.get(hexKey(hex));
  if (!here) return false;
  return neighbors.some(n => {
    const t = tiles.get(hexKey(add(hex, n)));
    return !t || t.door === 'closed' || (t.room !== here.room && !t.door && !here.door);
  });
}

/** The figures a blast reaches: next to the hex, or in it and next to it. Allies are the hero's side other than the hero (the same reading as "all adjacent allies"). */
export function blastVictims(s: PlayState, hero: string, hexes: Hex[], who: 'allies' | 'enemies' | 'both', reach: 'adjacent' | 'within'): string[] {
  const me = s.figures.find(f => f.id === hero);
  const foe = (f: PlayState['figures'][number]) => f.kind === 'monster' || (f.kind === 'objective' && !f.ally);
  return s.figures.filter(f => f.alive && f.id !== hero && (who === 'both' || (who === 'enemies') === foe(f))
    && hexes.some(h => (reach === 'within' ? distance(h, f.hex) <= 1 : distance(h, f.hex) === 1))).map(f => f.id).filter(id => id !== me?.id);
}
