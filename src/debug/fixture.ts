// Fixtures describe a whole board state in a small, hand-written JSON format.
// The map is a list of rows of hex tokens; odd rows sit half a hex to the
// right (odd-r offset). A token is one terrain character, optionally prefixed
// with a room letter (default room A):
//   .  floor     #  obstacle   ^  trap        ~  hazardous
//   :  difficult |  closed door $  one coin    -  no hex (wall)
import type { Hex } from '../hex';
import {
  conditionNames, elementNames, type ActiveCard, type Card, type Condition, type ElementName, type ElementState,
  type Figure, type Focus, type Objective, type Sandbox, type Tile, type Zones,
} from './sandbox';

export type FixtureFigure = Omit<Figure, 'hex' | 'conditions' | 'maxHp'> & { at: [number, number]; maxHp?: number; conditions?: Condition[] };
export type Fixture = {
  schema: 1;
  id: string;
  title: string;
  category: string;
  look: string;
  map: string[];
  hidden?: string[];
  trapDamage?: number;
  round?: number;
  figures: FixtureFigure[];
  hands?: Record<string, Partial<Zones>>;
  elements?: Partial<Record<ElementName, ElementState>>;
  objectives?: Objective[];
  focus?: Omit<Focus, 'anchor'> & { anchor?: [number, number] };
  cards?: Card[];
};

export const offsetToHex = (col: number, row: number): Hex => ({ q: col - ((row - (row & 1)) / 2), r: row });
export const hexToOffset = ({ q, r }: Hex): [number, number] => [q + (r - (r & 1)) / 2, r];

const slug = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(value);
const text = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim());
const int = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

export function parseMap(rows: string[]): Tile[] {
  if (!Array.isArray(rows) || !rows.length || rows.length > 60) throw Error('A fixture needs map rows.');
  const tiles: Tile[] = [];
  rows.forEach((row, r) => {
    if (typeof row !== 'string') throw Error('Map rows are strings.');
    row.trim().split(/\s+/).forEach((token, col) => {
      const match = /^([A-Z])?([.#^~:|$-])$/.exec(token);
      if (!match) throw Error(`Unknown map token "${token}" in row ${r}.`);
      const [, room = 'A', mark] = match;
      if (mark === '-') return;
      const tile: Tile = { ...offsetToHex(col, r), room };
      if (mark === '#') tile.terrain = 'obstacle';
      if (mark === '^') tile.terrain = 'trap';
      if (mark === '~') tile.terrain = 'hazardous';
      if (mark === ':') tile.terrain = 'difficult';
      if (mark === '|') tile.door = 'closed';
      if (mark === '$') tile.loot = 1;
      tiles.push(tile);
    });
  });
  if (tiles.length > 400) throw Error('Fixtures are capped at 400 hexes.');
  return tiles;
}

export function fromFixture(fixture: Fixture, deck: Card[]): Sandbox {
  if (fixture?.schema !== 1 || !slug(fixture.id.replace(/\//g, '-')) || !text(fixture.title) || !text(fixture.look)) {
    throw Error('Unsupported fixture.');
  }
  const tiles = parseMap(fixture.map);
  const keys = new Map(tiles.map(t => [`${t.q},${t.r}`, t]));
  const rooms = [...new Set(tiles.map(t => t.room))];
  const hidden = fixture.hidden ?? [];
  const cards = new Map([...deck, ...(fixture.cards ?? [])].map(card => [card.id, card]));
  const used: Record<string, Card> = {};
  const occupied = new Set<string>();
  const figures: Figure[] = (fixture.figures ?? []).map(spec => {
    const hex = offsetToHex(spec.at?.[0], spec.at?.[1]);
    const key = `${hex.q},${hex.r}`;
    if (!slug(spec.id) || !text(spec.name) || !['hero', 'monster', 'summon'].includes(spec.kind)) throw Error(`Invalid figure ${spec.id}.`);
    if (!keys.has(key) || occupied.has(key)) throw Error(`${spec.id} needs an empty hex on the map.`);
    if (!int(spec.hp, 0, 99) || (spec.maxHp !== undefined && !int(spec.maxHp, 1, 99))) throw Error(`${spec.id} has invalid HP.`);
    if (spec.initiative !== undefined && !int(spec.initiative, 1, 99)) throw Error(`${spec.id} has invalid initiative.`);
    const conditions = spec.conditions ?? [];
    if (conditions.some(c => !conditionNames.includes(c))) throw Error(`${spec.id} has an unknown condition.`);
    occupied.add(key);
    const { at, maxHp, conditions: _c, ...rest } = spec;
    return { ...rest, hex, maxHp: maxHp ?? spec.hp, conditions: [...conditions] };
  });
  const ids = new Set(figures.map(f => f.id));
  if (ids.size !== figures.length) throw Error('Duplicate figure IDs.');
  for (const f of figures) if (f.owner && !ids.has(f.owner)) throw Error(`${f.id} has an unknown owner.`);
  const zones: Record<string, Zones> = {};
  for (const [hero, hand] of Object.entries(fixture.hands ?? {})) {
    if (!figures.some(f => f.id === hero && f.kind === 'hero')) throw Error(`Hand for unknown hero ${hero}.`);
    const take = (id: string) => {
      const card = cards.get(id);
      if (!card) throw Error(`Unknown card ${id}.`);
      used[id] = card;
      return id;
    };
    const active: ActiveCard[] = (hand.active ?? []).map(a => ({ ...a, card: take(a.card), uses: a.uses ?? cards.get(a.card)?.[a.half]?.uses }));
    zones[hero] = { hand: (hand.hand ?? []).map(take), active, discard: (hand.discard ?? []).map(take), lost: (hand.lost ?? []).map(take) };
    const all = [...zones[hero].hand, ...zones[hero].discard, ...zones[hero].lost, ...active.map(a => a.card)];
    if (new Set(all).size !== all.length) throw Error(`${hero} holds a card twice.`);
  }
  const elements = Object.fromEntries(elementNames.map(e => [e, fixture.elements?.[e] ?? 'inert'])) as Record<ElementName, ElementState>;
  const focus = fixture.focus ? { ...fixture.focus, anchor: fixture.focus.anchor ? offsetToHex(...fixture.focus.anchor) : undefined } : undefined;
  return {
    fixture: { id: fixture.id, title: fixture.title, category: fixture.category ?? 'Other', look: fixture.look },
    gm: false, round: fixture.round ?? 1, tiles, revealed: rooms.filter(r => !hidden.includes(r)), figures,
    elements, objectives: (fixture.objectives ?? []).map(o => ({ ...o })), cards: used, zones, coins: {},
    trapDamage: fixture.trapDamage ?? 3, focus, last: fixture.look,
  };
}

/** Write the current table back out as a fixture, so a debugged state can be saved and shared. */
export function toFixture(s: Sandbox, id: string, title: string): Fixture {
  const rows = new Map<number, Map<number, string>>();
  let width = 0;
  for (const tile of s.tiles) {
    const [col, row] = hexToOffset(tile);
    if (col < 0 || row < 0) throw Error('Saving needs a map with non-negative offset coordinates.');
    const mark = tile.door === 'closed' ? '|' : tile.terrain === 'obstacle' ? '#' : tile.terrain === 'trap' ? '^'
      : tile.terrain === 'hazardous' ? '~' : tile.terrain === 'difficult' ? ':' : tile.loot ? '$' : '.';
    if (!rows.has(row)) rows.set(row, new Map());
    rows.get(row)!.set(col, tile.room === 'A' ? mark : tile.room + mark);
    width = Math.max(width, col + 1);
  }
  const height = Math.max(...rows.keys()) + 1;
  const map = Array.from({ length: height }, (_, r) =>
    Array.from({ length: width }, (_, c) => rows.get(r)?.get(c) ?? '-').join(' '));
  const rooms = [...new Set(s.tiles.map(t => t.room))];
  return {
    schema: 1, id, title, category: s.fixture.category, look: s.fixture.look, map,
    hidden: rooms.filter(r => !s.revealed.includes(r)), trapDamage: s.trapDamage, round: s.round,
    figures: s.figures.map(({ hex, ...f }) => ({ ...f, at: hexToOffset(hex) })),
    hands: structuredClone(s.zones),
    elements: Object.fromEntries(Object.entries(s.elements).filter(([, v]) => v !== 'inert')),
    objectives: structuredClone(s.objectives),
    cards: Object.values(s.cards),
  };
}
