// A free-form table state for the GM/debug mode and the rules zoo. Every change
// is an explicit edit recorded in the game log. A few small helpers (attack,
// heal, end of round, long rest, traps) apply the rule they name; everything
// else is set by hand, which is the manual-ruling path for mechanics the
// encounter engine does not automate yet.
import { hexKey, hexToWorld, worldToHex, type Hex } from '../hex';

export const conditionNames = ['poison', 'wound', 'immobilize', 'disarm', 'stun', 'muddle', 'invisible', 'strengthen'] as const;
export type Condition = typeof conditionNames[number];
export const elementNames = ['fire', 'ice', 'air', 'earth', 'light', 'dark'] as const;
export type ElementName = typeof elementNames[number];
export type ElementState = 'inert' | 'waning' | 'strong';
export type Terrain = 'obstacle' | 'trap' | 'hazardous' | 'difficult';
export type Tile = Hex & { room: string; terrain?: Terrain; door?: 'closed' | 'open'; loot?: number };
export type Kind = 'hero' | 'monster' | 'summon';
export type Figure = {
  id: string; name: string; kind: Kind; hex: Hex; hp: number; maxHp: number; conditions: Condition[];
  seat?: number; owner?: string; group?: string; standee?: number; elite?: boolean; boss?: boolean;
  initiative?: number; shield?: number; retaliate?: number; flying?: boolean; look?: string;
};
export type AreaPattern = { hexes: Hex[]; melee?: boolean };
export type HalfAction = {
  move?: number; jump?: boolean; fly?: boolean; attack?: number; range?: number; targets?: number;
  aoe?: AreaPattern; push?: number; pull?: number; pierce?: number; conditions?: Condition[];
  infuse?: ElementName[]; consume?: ElementName[]; shield?: number; retaliate?: number; heal?: number;
  loot?: number; summon?: { name: string; hp: number; look?: string };
};
export type Half = { text: string; lost?: boolean; persistent?: boolean; uses?: number; action?: HalfAction };
export type Card = { id: string; name: string; initiative: number; top: Half; bottom: Half };
export type Zone = 'hand' | 'active' | 'discard' | 'lost';
export type ActiveCard = { card: string; half: 'top' | 'bottom'; uses?: number };
export type Zones = { hand: string[]; active: ActiveCard[]; discard: string[]; lost: string[] };
export type Objective = { id: string; label: string; progress: number; target: number };
export type Focus = { figure?: string; card?: string; half?: 'top' | 'bottom'; tool?: Tool; anchor?: Hex; target?: string };
export type Tool = 'move' | 'jump' | 'fly' | 'push' | 'pull' | 'aoe' | 'attack' | 'measure';
export type FixtureInfo = { id: string; title: string; category: string; look: string };

export type Sandbox = {
  fixture: FixtureInfo;
  gm: boolean;
  round: number;
  tiles: Tile[];
  revealed: string[];
  figures: Figure[];
  elements: Record<ElementName, ElementState>;
  objectives: Objective[];
  cards: Record<string, Card>;
  zones: Record<string, Zones>;
  coins: Record<string, number>;
  trapDamage: number;
  focus?: Focus;
  last: string;
};

export type Edit =
  | { kind: 'move'; figure: string; hex: Hex; how?: 'move' | 'push' | 'pull' | 'jump' | 'fly' | 'place'; by?: string; path?: Hex[] }
  | { kind: 'place'; figure: Figure }
  | { kind: 'remove'; figure: string }
  | { kind: 'hp'; figure: string; hp: number }
  | { kind: 'condition'; figure: string; condition: Condition; on: boolean }
  | { kind: 'elite'; figure: string; elite: boolean }
  | { kind: 'initiative'; figure: string; initiative: number | null }
  | { kind: 'defense'; figure: string; shield: number; retaliate: number }
  | { kind: 'card'; hero: string; card: string; to: Zone; half?: 'top' | 'bottom' }
  | { kind: 'uses'; hero: string; card: string; uses: number }
  | { kind: 'element'; element: ElementName; state: ElementState }
  | { kind: 'objective'; id: string; progress: number }
  | { kind: 'door'; hex: Hex; open: boolean }
  | { kind: 'loot'; hex: Hex; figure: string }
  | { kind: 'attack'; attacker?: string; targets: string[]; value: number; pierce?: number; conditions?: Condition[];
      infuse?: ElementName[]; consume?: ElementName[]; card?: string }
  | { kind: 'heal'; figure: string; value: number }
  | { kind: 'turn'; figure: string; phase: 'start' | 'end' }
  | { kind: 'end-round' }
  | { kind: 'long-rest'; hero: string; lose: string }
  | { kind: 'note'; text: string };

export type SandboxAction =
  | { type: 'sandbox-gm'; on: boolean }
  | { type: 'sandbox-edit'; edit: Edit; reason?: string };

export const neighbors: Hex[] = [{ q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 }, { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 }];
export const add = (a: Hex, b: Hex): Hex => ({ q: a.q + b.q, r: a.r + b.r });
export function distance(a: Hex, b: Hex) {
  const q = a.q - b.q;
  const r = a.r - b.r;
  return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
}
/** Rotate a relative hex by `steps` sixths of a turn. */
export function rotate(hex: Hex, steps: number): Hex {
  let { q, r } = hex;
  for (let i = 0; i < ((steps % 6) + 6) % 6; i++) [q, r] = [-r, q + r];
  return { q: q || 0, r: r || 0 };
}
export const at = (s: Sandbox, hex: Hex) => s.figures.find(f => f.hp > 0 && hexKey(f.hex) === hexKey(hex));
export const figure = (s: Sandbox, id: string) => s.figures.find(f => f.id === id);
export const side = (f: Figure) => (f.kind === 'monster' ? 'monster' : 'party');
export const enemies = (a: Figure, b: Figure) => side(a) !== side(b);
export const tileMap = (s: Sandbox) => new Map(s.tiles.map(t => [hexKey(t), t]));
export const revealed = (s: Sandbox, tile: Tile | undefined) => Boolean(tile && (s.revealed.includes(tile.room) || tile.door));
export const visibleFigure = (s: Sandbox, f: Figure) => {
  const tile = tileMap(s).get(hexKey(f.hex));
  return f.hp > 0 && revealed(s, tile);
};
export function seatOf(s: Sandbox, f: Figure | undefined): number | undefined {
  if (!f) return undefined;
  if (f.kind === 'hero') return f.seat;
  if (f.kind === 'summon' && f.owner) return figure(s, f.owner)?.seat;
  return undefined;
}

export type Reach = { path: Hex[]; cost: number; notes: string[] };

/** Destinations for a move of `budget` points, by movement type. */
export function reachable(s: Sandbox, id: string, budget: number, mode: 'move' | 'jump' | 'fly'): Map<string, Reach> {
  const mover = figure(s, id);
  const result = new Map<string, Reach>();
  if (!mover) return result;
  if (mover.conditions.includes('stun') || mover.conditions.includes('immobilize')) return result;
  const tiles = tileMap(s);
  const flying = mode === 'fly' || Boolean(mover.flying);
  const ignoring = mode !== 'move' || flying;
  const best = new Map<string, Reach>([[hexKey(mover.hex), { path: [mover.hex], cost: 0, notes: [] }]]);
  let frontier = [mover.hex];
  while (frontier.length) {
    const next: Hex[] = [];
    for (const hex of frontier) {
      const here = best.get(hexKey(hex))!;
      for (const step of neighbors) {
        const to = add(hex, step);
        const key = hexKey(to);
        const tile = tiles.get(key);
        if (!tile || !revealed(s, tile)) continue;
        const other = at(s, to);
        if (!ignoring && (tile.terrain === 'obstacle' || (other && enemies(other, mover)))) continue;
        const cost = here.cost + (!ignoring && tile.terrain === 'difficult' ? 2 : 1);
        if (cost > budget || (best.get(key)?.cost ?? Infinity) <= cost) continue;
        const notes = [...here.notes];
        if (!ignoring && tile.terrain === 'trap') notes.push(`springs the trap at (${to.q}, ${to.r})`);
        if (!ignoring && tile.terrain === 'hazardous') notes.push(`crosses hazardous terrain at (${to.q}, ${to.r})`);
        if (!ignoring && tile.terrain === 'difficult') notes.push('difficult terrain costs 2');
        if (tile.door === 'closed') notes.push('opens a door');
        best.set(key, { path: [...here.path, to], cost, notes });
        next.push(to);
      }
    }
    frontier = next;
  }
  for (const [key, reach] of best) {
    const end = reach.path.at(-1)!;
    const tile = tiles.get(key)!;
    if (reach.cost === 0 || at(s, end) || tile.terrain === 'obstacle') continue;
    const notes = [...new Set(reach.notes)];
    if (mode === 'jump' && !flying) {
      if (tile.terrain === 'trap') notes.push(`lands on the trap at (${end.q}, ${end.r})`);
      if (tile.terrain === 'hazardous') notes.push('lands on hazardous terrain');
    }
    if (flying && (tile.terrain === 'trap' || tile.terrain === 'hazardous')) notes.push('flying ignores the terrain here');
    result.set(key, { ...reach, notes });
  }
  return result;
}

/** End hexes of a push (away from `from`) or pull (towards it) of up to `amount` hexes. */
export function forced(s: Sandbox, id: string, from: Hex, amount: number, mode: 'push' | 'pull'): Map<string, Reach> {
  const target = figure(s, id);
  const result = new Map<string, Reach>();
  if (!target) return result;
  const tiles = tileMap(s);
  const walk = (path: Hex[], notes: string[]) => {
    const hex = path.at(-1)!;
    const options = path.length > amount ? [] : neighbors.map(step => add(hex, step)).filter(to => {
      const tile = tiles.get(hexKey(to));
      const closer = distance(to, from) < distance(hex, from);
      const farther = distance(to, from) > distance(hex, from);
      return tile && revealed(s, tile) && tile.terrain !== 'obstacle' && tile.door !== 'closed' && !at(s, to)
        && !path.some(p => hexKey(p) === hexKey(to)) && (mode === 'push' ? farther : closer);
    });
    if (!options.length) {
      if (path.length > 1) {
        const key = hexKey(hex);
        const prior = result.get(key);
        if (!prior || prior.path.length > path.length) result.set(key, { path, cost: path.length - 1, notes });
      }
      return;
    }
    for (const to of options) {
      const tile = tiles.get(hexKey(to))!;
      const extra = target.flying ? [] : tile.terrain === 'trap' ? [`springs the trap at (${to.q}, ${to.r})`]
        : tile.terrain === 'hazardous' ? [`forced through hazardous terrain at (${to.q}, ${to.r})`] : [];
      walk([...path, to], [...notes, ...extra]);
    }
  };
  walk([target.hex], []);
  return result;
}

/** Hexes an area pattern covers, anchored at a hex (ranged) or around the attacker (melee). */
export function area(pattern: AreaPattern, attacker: Hex, anchor: Hex, rotation: number) {
  if (pattern.melee) return pattern.hexes.map(h => add(attacker, rotate(h, rotation)));
  return pattern.hexes.map(h => add(anchor, rotate(h, rotation)));
}

const corners = (hex: Hex, scale: number) => {
  const { x, z } = hexToWorld(hex);
  return Array.from({ length: 6 }, (_, i) => {
    const angle = Math.PI / 6 + i * Math.PI / 3;
    return { x: x + Math.cos(angle) * scale, z: z + Math.sin(angle) * scale };
  });
};

/**
 * Line of sight from a to b: some line between points of the two hexes stays
 * inside open, revealed hexes. Walls are anything off the map or behind a
 * closed door. Obstacles and figures do not block, as in the board game. This
 * samples slightly shrunken corners, so a line grazing a wall corner passes.
 */
export function lineOfSight(s: Sandbox, a: Hex, b: Hex) {
  const tiles = tileMap(s);
  const open = (hex: Hex) => {
    const tile = tiles.get(hexKey(hex));
    return Boolean(tile && revealed(s, tile) && tile.door !== 'closed');
  };
  const from = [hexToWorld(a), ...corners(a, .9)];
  const to = [hexToWorld(b), ...corners(b, .9)];
  for (const p of from) for (const q of to) {
    const length = Math.hypot(q.x - p.x, q.z - p.z);
    const steps = Math.max(2, Math.ceil(length / .08));
    let clear = true;
    for (let i = 0; i <= steps && clear; i++) {
      const t = i / steps;
      clear = open(worldToHex(p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t));
    }
    if (clear) return { clear: true, from: p, to: q };
  }
  return { clear: false, from: from[0], to: to[0] };
}

export type TurnEntry = { ids: string[]; initiative: number; label: string; tie?: string };

/** Initiative order for the round. Summons act just before their owner. */
export function turnOrder(s: Sandbox): TurnEntry[] {
  const groups = new Map<string, Figure[]>();
  for (const f of s.figures) {
    if (!visibleFigure(s, f)) continue;
    const owner = f.kind === 'summon' && f.owner ? figure(s, f.owner) : undefined;
    const initiative = owner ? owner.initiative : f.initiative;
    if (initiative === undefined) continue;
    const key = f.kind === 'monster' ? `m:${f.group ?? f.name}` : f.kind === 'summon' ? `s:${f.id}` : `h:${f.id}`;
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  const value = (members: Figure[]) => {
    const f = members[0];
    const owner = f.kind === 'summon' && f.owner ? figure(s, f.owner) : undefined;
    return (owner ? owner.initiative! - .5 : f.initiative!);
  };
  const entries = [...groups.values()].map(members => {
    members.sort((a, b) => Number(Boolean(b.elite)) - Number(Boolean(a.elite)) || (a.standee ?? 0) - (b.standee ?? 0));
    const f = members[0];
    return {
      ids: members.map(m => m.id), initiative: Math.ceil(value(members)),
      label: f.kind === 'monster' ? `${f.group ?? f.name}${members.length > 1 ? ` ×${members.length}` : ''}` : f.name,
      sort: value(members), kind: f.kind,
    };
  });
  // Characters act before monsters on equal initiative; players settle ties among characters.
  entries.sort((a, b) => a.sort - b.sort || Number(a.kind === 'monster') - Number(b.kind === 'monster'));
  return entries.map(({ sort, kind, ...entry }, i, all) => {
    const tied = all.filter(other => other !== all[i] && other.sort === sort);
    if (!tied.length) return entry;
    const allHeroes = kind === 'hero' && tied.every(other => other.kind === 'hero');
    const allMonsters = kind === 'monster' && tied.every(other => other.kind === 'monster');
    // Ties between monster sets are not automated: the table rules on the order.
    return { ...entry, tie: allHeroes ? 'tied: players choose' : allMonsters ? 'tied: table rules the order'
      : kind !== 'monster' ? 'tied: characters first' : 'tied: after characters' };
  });
}

export function exhausted(s: Sandbox, f: Figure) {
  if (f.kind !== 'hero') return false;
  const zones = s.zones[f.id];
  return f.hp <= 0 || Boolean(zones && zones.hand.length < 2 && zones.discard.length < 2);
}

function name(s: Sandbox, id: string | undefined) {
  return (id && figure(s, id)?.name) || 'someone';
}
const where = (hex: Hex) => `(${hex.q}, ${hex.r})`;
const signed = (n: number) => (n >= 0 ? `+${n}` : String(n));

function need<T>(value: T | undefined, message: string): T {
  if (value === undefined) throw Error(message);
  return value;
}

function revealFrom(s: Sandbox, hex: Hex) {
  const tiles = tileMap(s);
  const rooms = new Set<string>();
  for (const step of neighbors) {
    const tile = tiles.get(hexKey(add(hex, step)));
    if (tile && !s.revealed.includes(tile.room)) rooms.add(tile.room);
  }
  const door = tiles.get(hexKey(hex));
  if (door && !s.revealed.includes(door.room)) rooms.add(door.room);
  s.revealed.push(...rooms);
  const appeared = s.figures.filter(f => f.hp > 0 && rooms.has(tiles.get(hexKey(f.hex))?.room ?? ''));
  return { rooms: [...rooms], appeared };
}

function damage(f: Figure, amount: number) {
  const before = f.hp;
  f.hp = Math.max(0, f.hp - amount);
  return `${f.name} ${before} → ${f.hp}${f.hp === 0 ? (f.kind === 'hero' ? ' (exhausted)' : ' (defeated)') : ''}`;
}

/** Who may make an edit without GM mode: a player acting with their own hero or summon. */
export function actorOf(s: Sandbox, edit: Edit): string | undefined {
  switch (edit.kind) {
    case 'move': return edit.by ?? edit.figure;
    case 'attack': return edit.attacker;
    case 'heal': case 'turn': case 'condition': case 'defense': return edit.figure;
    case 'card': case 'uses': case 'long-rest': return edit.hero;
    case 'loot': return edit.figure;
    case 'place': return edit.figure.kind === 'summon' ? edit.figure.owner : undefined;
    default: return undefined;
  }
}

export function allowed(s: Sandbox, seat: number, edit: Edit) {
  if (s.gm) return true;
  if (edit.kind === 'note' || edit.kind === 'element' || edit.kind === 'door') return true;
  if (edit.kind === 'move' && edit.how === 'place') return false;
  const actor = actorOf(s, edit);
  const owner = actor === undefined ? undefined : seatOf(s, figure(s, actor));
  // Each seat acts for its own character; the host also runs unclaimed party figures.
  return owner !== undefined && (owner === seat || seat === 0);
}

const zoneNames: Record<Zone, string> = { hand: 'hand', active: 'active area', discard: 'discard', lost: 'lost pile' };

export function playSandbox(previous: Sandbox, seat: number, action: SandboxAction, seatName: string): Sandbox {
  const s = structuredClone(previous);
  if (action.type === 'sandbox-gm') {
    s.gm = Boolean(action.on);
    s.last = `${seatName} turned GM mode ${s.gm ? 'on' : 'off'}.`;
    return s;
  }
  const edit = action.edit;
  if (!edit || typeof edit !== 'object') throw Error('Unknown edit.');
  if (!allowed(s, seat, edit)) throw Error('Turn on GM mode to edit other figures or the board.');
  const actor = s.gm && !(actorOf(s, edit) && seatOf(s, figure(s, actorOf(s, edit)!)) === seat) ? 'GM' : seatName;
  const fig = (id: string) => need(figure(s, id), 'That figure is not on the table.');
  const tiles = tileMap(s);
  let text: string;
  switch (edit.kind) {
    case 'move': {
      const f = fig(edit.figure);
      const tile = need(tiles.get(hexKey(edit.hex)), 'That hex is not on the map.');
      const other = at(s, edit.hex);
      if (other && other.id !== f.id) throw Error(`${other.name} is already on ${where(edit.hex)}.`);
      if (tile.terrain === 'obstacle' && edit.how !== 'place') throw Error('A figure cannot end its move on an obstacle.');
      const from = f.hex;
      f.hex = { q: edit.hex.q, r: edit.hex.r };
      const how = edit.how ?? 'move';
      const steps = edit.path ? edit.path.length - 1 : distance(from, edit.hex);
      text = how === 'place' ? `${actor} placed ${f.name} at ${where(edit.hex)} (was ${where(from)}).`
        : how === 'push' || how === 'pull'
          ? `${name(s, edit.by)} ${how === 'push' ? 'pushed' : 'pulled'} ${f.name} ${steps} ${steps === 1 ? 'hex' : 'hexes'} ${where(from)} → ${where(edit.hex)}.`
          : `${f.name} ${how === 'jump' ? 'jumped' : how === 'fly' ? 'flew' : 'moved'} ${where(from)} → ${where(edit.hex)}.`;
      if (actor === 'GM' && how !== 'place') text = `GM: ${text}`;
      const crossed = (edit.path ?? [edit.hex]).slice(1).map(h => tiles.get(hexKey(h))!).filter(Boolean);
      const ignores = f.flying || how === 'fly' || how === 'place';
      const touched = how === 'jump' ? [tile] : edit.path ? crossed : [tile];
      for (const t of touched) {
        if (t.door === 'closed' && f.kind !== 'monster') {
          t.door = 'open';
          const { rooms, appeared } = revealFrom(s, t);
          text += ` The door at ${where(t)} opens${rooms.length ? `, revealing room ${rooms.join(', ')}` : ''}${appeared.length ? ` with ${appeared.map(a => a.name).join(', ')}` : ''}.`;
        }
        if (ignores) continue;
        if (t.terrain === 'trap') {
          delete t.terrain;
          text += ` The trap at ${where(t)} springs: ${damage(f, s.trapDamage)}.`;
        } else if (t.terrain === 'hazardous') {
          text += ` Hazardous terrain at ${where(t)}: ${damage(f, Math.ceil(s.trapDamage / 2))}.`;
        }
      }
      if (ignores && touched.some(t => t.terrain === 'trap' || t.terrain === 'hazardous')) text += ' Flying ignores the terrain.';
      break;
    }
    case 'place': {
      const spec = edit.figure;
      if (!spec || typeof spec.id !== 'string' || figure(s, spec.id)) throw Error('Choose a new figure ID.');
      if (!tiles.has(hexKey(spec.hex)) || at(s, spec.hex)) throw Error('Choose an empty hex on the map.');
      s.figures.push({ ...spec, conditions: [...(spec.conditions ?? [])] });
      text = `${actor === 'GM' ? 'GM: ' : ''}${spec.owner ? `${name(s, spec.owner)} summoned` : 'Placed'} ${spec.name} at ${where(spec.hex)} (${spec.hp} HP).`;
      break;
    }
    case 'remove': {
      const f = fig(edit.figure);
      s.figures = s.figures.filter(other => other.id !== f.id);
      text = `GM: removed ${f.name} from ${where(f.hex)}.`;
      break;
    }
    case 'hp': {
      const f = fig(edit.figure);
      const hp = Math.max(0, Math.min(99, Math.round(edit.hp)));
      text = `GM: ${f.name} HP ${f.hp} → ${hp}${hp > f.maxHp ? ` (above max ${f.maxHp})` : ''}.`;
      f.hp = hp;
      break;
    }
    case 'condition': {
      const f = fig(edit.figure);
      if (!conditionNames.includes(edit.condition)) throw Error('Unknown condition.');
      f.conditions = f.conditions.filter(c => c !== edit.condition);
      if (edit.on) f.conditions.push(edit.condition);
      text = `${actor === 'GM' ? 'GM: ' : ''}${f.name} ${edit.on ? 'gains' : 'loses'} ${edit.condition}.`;
      break;
    }
    case 'elite': {
      const f = fig(edit.figure);
      f.elite = edit.elite;
      text = `GM: ${f.name} is now ${edit.elite ? 'elite' : 'normal'}.`;
      break;
    }
    case 'initiative': {
      const f = fig(edit.figure);
      if (edit.initiative !== null && (!Number.isInteger(edit.initiative) || edit.initiative < 1 || edit.initiative > 99)) {
        throw Error('Initiative runs from 1 to 99.');
      }
      const members = f.kind === 'monster' ? s.figures.filter(o => o.kind === 'monster' && (o.group ?? o.name) === (f.group ?? f.name)) : [f];
      for (const m of members) m.initiative = edit.initiative ?? undefined;
      text = `GM: ${f.kind === 'monster' ? f.group ?? f.name : f.name} initiative ${edit.initiative ?? 'cleared'}.`;
      break;
    }
    case 'defense': {
      const f = fig(edit.figure);
      f.shield = Math.max(0, edit.shield) || undefined;
      f.retaliate = Math.max(0, edit.retaliate) || undefined;
      text = `GM: ${f.name} shield ${f.shield ?? 0}, retaliate ${f.retaliate ?? 0}.`;
      break;
    }
    case 'card': {
      const hero = fig(edit.hero);
      const zones = need(s.zones[hero.id], `${hero.name} has no cards.`);
      const card = need(s.cards[edit.card], 'Unknown card.');
      const fromZone = (['hand', 'discard', 'lost'] as const).find(z => zones[z].includes(card.id))
        ?? (zones.active.some(a => a.card === card.id) ? 'active' : undefined);
      if (!fromZone) throw Error(`${card.name} is not in ${hero.name}'s zones.`);
      if (fromZone === edit.to) throw Error(`${card.name} is already in the ${zoneNames[edit.to]}.`);
      if (fromZone === 'active') zones.active = zones.active.filter(a => a.card !== card.id);
      else zones[fromZone] = zones[fromZone].filter(id => id !== card.id);
      if (edit.to === 'active') {
        const half = edit.half ?? 'top';
        zones.active.push({ card: card.id, half, uses: card[half].uses });
      } else zones[edit.to].push(card.id);
      text = `${actor === 'GM' ? 'GM: ' : ''}${hero.name}'s ${card.name} ${zoneNames[fromZone]} → ${zoneNames[edit.to]}`
        + `${edit.to === 'active' ? ` (${edit.half ?? 'top'}${card[edit.half ?? 'top'].uses ? `, ${card[edit.half ?? 'top'].uses} uses` : ''})` : ''}.`;
      if (exhausted(s, hero) && !exhausted(previous, hero)) text += ` ${hero.name} cannot play two cards or rest: exhausted.`;
      break;
    }
    case 'uses': {
      const hero = fig(edit.hero);
      const active = need(s.zones[hero.id]?.active.find(a => a.card === edit.card), 'That card is not active.');
      const card = s.cards[active.card];
      active.uses = Math.max(0, edit.uses);
      text = `${hero.name}'s ${card.name}: ${active.uses} ${active.uses === 1 ? 'use' : 'uses'} left.`;
      if (active.uses === 0) {
        s.zones[hero.id].active = s.zones[hero.id].active.filter(a => a !== active);
        const lost = card[active.half].lost;
        s.zones[hero.id][lost ? 'lost' : 'discard'].push(card.id);
        text += ` It goes to the ${lost ? 'lost pile' : 'discard'}.`;
      }
      break;
    }
    case 'element': {
      if (!elementNames.includes(edit.element) || !['inert', 'waning', 'strong'].includes(edit.state)) throw Error('Unknown element.');
      const before = s.elements[edit.element];
      s.elements[edit.element] = edit.state;
      text = `${actor === 'GM' ? 'GM: ' : `${seatName}: `}${edit.element} ${before} → ${edit.state}`
        + `${edit.state === 'strong' ? ' (infused)' : edit.state === 'inert' && before !== 'inert' ? ' (consumed)' : ''}.`;
      break;
    }
    case 'objective': {
      const objective = need(s.objectives.find(o => o.id === edit.id), 'Unknown objective.');
      objective.progress = Math.max(0, Math.min(objective.target, Math.round(edit.progress)));
      text = `GM: ${objective.label} ${objective.progress}/${objective.target}${objective.progress === objective.target ? ' — complete.' : '.'}`;
      break;
    }
    case 'door': {
      const tile = need(tiles.get(hexKey(edit.hex)), 'No door there.');
      if (!tile.door) throw Error('No door there.');
      tile.door = edit.open ? 'open' : 'closed';
      text = `${actor === 'GM' ? 'GM: ' : `${seatName}: `}door at ${where(tile)} ${edit.open ? 'opened' : 'closed'}.`;
      if (edit.open) {
        const { rooms, appeared } = revealFrom(s, tile);
        if (rooms.length) text += ` Room ${rooms.join(', ')} revealed${appeared.length ? `: ${appeared.map(a => a.name).join(', ')}` : ''}.`;
      }
      break;
    }
    case 'loot': {
      const f = fig(edit.figure);
      const tile = need(tiles.get(hexKey(edit.hex)), 'Nothing to loot there.');
      if (!tile.loot) throw Error('Nothing to loot there.');
      if (f.kind === 'summon') throw Error('Summons cannot loot.');
      s.coins[f.id] = (s.coins[f.id] ?? 0) + tile.loot;
      text = `${f.name} loots ${tile.loot} ${tile.loot === 1 ? 'coin' : 'coins'} at ${where(tile)} (now ${s.coins[f.id]}).`;
      delete tile.loot;
      break;
    }
    case 'attack': {
      const attacker = edit.attacker ? fig(edit.attacker) : undefined;
      if (attacker?.conditions.includes('stun')) throw Error(`${attacker.name} is stunned and cannot act.`);
      if (attacker?.conditions.includes('disarm')) throw Error(`${attacker.name} is disarmed and cannot attack.`);
      if (!edit.targets?.length) throw Error('Choose at least one target.');
      const parts: string[] = [];
      for (const id of edit.targets) {
        const target = fig(id);
        if (attacker && target.conditions.includes('invisible') && enemies(attacker, target)) {
          throw Error(`${target.name} is invisible and cannot be targeted by its enemies.`);
        }
        const poison = target.conditions.includes('poison') ? 1 : 0;
        const shield = Math.max(0, (target.shield ?? 0) - (edit.pierce ?? 0));
        const total = Math.max(0, edit.value + poison - shield);
        let line = `${target.name}: ${edit.value}${poison ? ' +1 poison' : ''}${shield ? ` −${shield} shield` : ''}`
          + `${edit.pierce && target.shield ? ` (pierce ${edit.pierce})` : ''} = ${total}; ${damage(target, total)}`;
        if (target.hp > 0 && edit.conditions?.length) {
          for (const c of edit.conditions) if (!target.conditions.includes(c)) target.conditions.push(c);
          line += `; gains ${edit.conditions.join(', ')}`;
        }
        if (attacker && target.retaliate && target.hp > 0 && distance(attacker.hex, target.hex) === 1) {
          line += `; retaliate ${target.retaliate}: ${damage(attacker, target.retaliate)}`;
        }
        parts.push(line);
      }
      const modifiers = [attacker?.conditions.includes('strengthen') ? 'advantage (strengthen)' : '',
        attacker?.conditions.includes('muddle') ? 'disadvantage (muddle)' : ''].filter(Boolean);
      const consumed = (edit.consume ?? []).filter(e => s.elements[e] && s.elements[e] !== 'inert');
      if ((edit.consume ?? []).length !== consumed.length) throw Error('That element is not available to consume.');
      for (const e of consumed) s.elements[e] = 'inert';
      for (const e of edit.infuse ?? []) if (elementNames.includes(e)) s.elements[e] = 'strong';
      const card = edit.card && s.cards[edit.card] ? ` (${s.cards[edit.card].name})` : '';
      text = `${actor === 'GM' ? 'GM: ' : ''}${attacker ? attacker.name : 'An attack'} attacks${card}${modifiers.length ? ` with ${modifiers.join(' and ')}` : ''}`
        + `${consumed.length ? `, consuming ${consumed.join(', ')}` : ''} — ${parts.join(' · ')}.`
        + `${edit.infuse?.length ? ` Infuses ${edit.infuse.join(', ')}.` : ''}`;
      break;
    }
    case 'heal': {
      const f = fig(edit.figure);
      const cured = f.conditions.filter(c => c === 'poison' || c === 'wound');
      f.conditions = f.conditions.filter(c => c !== 'poison' && c !== 'wound');
      if (cured.includes('poison')) {
        text = `${f.name} is healed: poison removed${cured.includes('wound') ? ', wound removed' : ''}, no HP restored.`;
      } else {
        const before = f.hp;
        f.hp = Math.min(f.maxHp, f.hp + Math.max(0, edit.value));
        text = `${f.name} heals ${edit.value}: ${before} → ${f.hp}${cured.length ? ', wound removed' : ''}.`;
      }
      break;
    }
    case 'turn': {
      const f = fig(edit.figure);
      if (edit.phase === 'start') {
        text = f.conditions.includes('wound') ? `${f.name} starts their turn wounded: ${damage(f, 1)}.` : `${f.name} starts their turn.`;
        if (f.conditions.includes('stun')) text += ' Stunned: no abilities this turn.';
      } else {
        const expiring = f.conditions.filter(c => !['poison', 'wound'].includes(c));
        f.conditions = f.conditions.filter(c => c === 'poison' || c === 'wound');
        text = `${f.name} ends their turn${expiring.length ? `: ${expiring.join(', ')} expire` : ''}.`;
      }
      break;
    }
    case 'end-round': {
      const waned: string[] = [];
      for (const e of elementNames) {
        if (s.elements[e] === 'strong') { s.elements[e] = 'waning'; waned.push(`${e} wanes`); }
        else if (s.elements[e] === 'waning') { s.elements[e] = 'inert'; waned.push(`${e} goes inert`); }
      }
      s.round++;
      text = `Round ${s.round - 1} ends${waned.length ? `: ${waned.join(', ')}` : ''}. Round ${s.round} begins.`;
      break;
    }
    case 'long-rest': {
      const hero = fig(edit.hero);
      const zones = need(s.zones[hero.id], `${hero.name} has no cards.`);
      if (zones.discard.length < 2) throw Error('A long rest needs at least two discarded cards.');
      if (!zones.discard.includes(edit.lose)) throw Error('Choose a discarded card to lose.');
      zones.lost.push(edit.lose);
      const returned = zones.discard.filter(id => id !== edit.lose);
      zones.hand.push(...returned);
      zones.discard = [];
      const before = hero.hp;
      hero.hp = Math.min(hero.maxHp, hero.hp + 2);
      text = `${hero.name} long rests: loses ${s.cards[edit.lose].name}, returns ${returned.length} ${returned.length === 1 ? 'card' : 'cards'} to hand, heals 2 (${before} → ${hero.hp}).`;
      break;
    }
    case 'note': {
      const note = String(edit.text ?? '').trim().slice(0, 240);
      if (!note) throw Error('Write a note first.');
      text = `${seatName} ruled: ${note}`;
      break;
    }
    default:
      throw Error('Unknown edit.');
  }
  const reason = typeof action.reason === 'string' ? action.reason.trim().slice(0, 160) : '';
  s.last = reason ? `${text} Reason: ${reason}` : text;
  return s;
}
