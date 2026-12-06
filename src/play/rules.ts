// An assisted tabletop for imported scenarios. The reducer keeps the
// bookkeeping (initiative, card zones, decks, modifier draws, damage,
// conditions, elements, doors, loot, rests, the round) and leaves judgment
// (focus, paths, most card effects) to the players, through commands that are
// logged like any other and can be rewound.
import { hexKey, type Hex } from '../hex';
import type { PartyMember } from '../import/digital';
import type { Content } from './content';
import { cardFace, monsterCardDeltas, monsterCardLines, monsterStats, statLine, type CardFace, type Stats } from './text';

export const conditionNames = ['poison', 'wound', 'immobilize', 'disarm', 'stun', 'muddle', 'invisible', 'strengthen'] as const;
export type Condition = typeof conditionNames[number];
/** Conditions removed at the end of the figure's next turn. */
const expiring: Condition[] = ['immobilize', 'disarm', 'stun', 'muddle', 'invisible', 'strengthen'];
export const elementNames = ['fire', 'ice', 'air', 'earth', 'light', 'dark'] as const;
export type Element = typeof elementNames[number];
export type Zone = 'hand' | 'discard' | 'lost' | 'active';
const cardZones: readonly string[] = ['hand', 'discard', 'lost', 'active'];
export type Half = 'top' | 'bottom';

export interface Figure {
  id: string; kind: 'hero' | 'monster' | 'summon'; classId: string; name: string; hex: Hex; room: string;
  hp: number; maxHp: number; elite: boolean; standee: number; alive: boolean;
  conditions: Condition[]; expiring: Condition[]; shield: number; retaliate: number; owner?: string;
}
export interface Deck { draw: string[]; discard: string[]; reshuffle: boolean }
export interface MonsterDeck { draw: number[]; discard: number[]; current: number | null }
export type Plan = { cards: [number, number]; lead: number } | { rest: true };
export interface Used { card: number | 'basic'; half: Half }
export interface Hero {
  id: string; seat: number | null; member: SeatMember; className: string; level: number;
  hand: number[]; discard: number[]; lost: number[]; active: number[];
  xp: number; coins: number; exhausted: boolean; plan: Plan | null; used: Used[]; rested: boolean;
  shortRest: { lost: number; redrawn: boolean; returned?: number[] } | null; deck: Deck;
}
export interface Prop { id: string; kind: string; prefab: string; hex: Hex; hexes: Hex[]; room: string; rotation: number; gone: boolean; open: boolean; value?: number }
export type OrderEntry = { kind: 'hero'; id: string; initiative: number; second: number } | { kind: 'monster'; classId: string; initiative: number };
export interface Draw { attacker: string; target: string; cards: string[]; chosen: string; value: number; result: number; damage: number; text: string }
export interface Proposal { seat: number; to: number; text: string }

export interface PlayState {
  scenarioId: string; title: string; players: number; level: number; round: number;
  phase: 'select' | 'turns'; result: 'won' | 'lost' | null;
  heroes: Hero[]; figures: Figure[]; props: Prop[]; revealed: string[];
  elements: Record<Element, 0 | 1 | 2>;
  monsterDecks: Record<string, MonsterDeck>; monsterModifiers: Deck;
  order: OrderEntry[]; turn: number; rng: number;
  lastDraw: Draw | null; proposal: Proposal | null;
  event?: string; branchStart?: number; parentRevision?: number;
}

export type PlanView = { rest: true } | { cards: CardFace[]; lead: number };
/** A character as the host seated it: the imported member plus the campaign's loadout when there is one. */
export type SeatMember = PartyMember & { maxHp?: number; modifiers?: string[] };
export interface Setup { scenario: string; members: SeatMember[] }
export interface Journal { seed: number; setup: Setup; commands: Command[] }
export interface Command { id: string; revision: number; seat: number; action: Action }

export type Action =
  | { type: 'claim'; hero: string; seat?: number }
  | { type: 'plan'; plan: Plan | null; hero?: string }
  | { type: 'short-rest'; redraw?: boolean; hero?: string }
  | { type: 'swap-order'; index: number; reason?: string }
  | { type: 'use'; card: number | 'basic'; half: Half }
  | { type: 'unuse' }
  | { type: 'move'; figure: string; hex: Hex; reason?: string }
  | { type: 'attack'; attacker: string; target: string; value: number; pierce?: number; conditions?: Condition[]; mode?: 'advantage' | 'disadvantage' }
  | { type: 'hp'; figure: string; delta: number; reason?: string }
  | { type: 'condition'; figure: string; condition: Condition; on: boolean; reason?: string }
  | { type: 'bonus'; figure: string; shield: number; retaliate: number; reason?: string }
  | { type: 'element'; element: Element; level: 0 | 1 | 2; reason?: string }
  | { type: 'zone'; hero: string; card: number; to: Zone; reason?: string }
  | { type: 'xp'; hero: string; delta: number; reason?: string }
  | { type: 'door'; prop: string; reason?: string }
  | { type: 'loot'; figure: string; prop: string; reason?: string }
  | { type: 'trap'; figure: string; prop: string; reason?: string }
  | { type: 'long-rest'; lose: number }
  | { type: 'end-turn'; zones?: Record<string, Zone> }
  | { type: 'result'; result: 'won' | 'lost' | null; reason?: string }
  | { type: 'note'; text: string }
  | { type: 'propose'; to: number; text: string }
  | { type: 'dismiss' }
  | { type: 'rollback'; to: number };

// ---- helpers --------------------------------------------------------------

const BASE_DECK = ['+0', '+0', '+0', '+0', '+0', '+0', '+1', '+1', '+1', '+1', '+1', '-1', '-1', '-1', '-1', '-1', '+2', '-2', 'x2', 'null'];
const GOLD_PER_COIN = [2, 2, 3, 3, 4, 4, 5, 6];
const near: Hex[] = [{ q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 }, { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 }];
export const distance = (a: Hex, b: Hex) => Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.q + a.r - b.q - b.r));
const clone = <V>(v: V): V => structuredClone(v);

function next(rng: number) {
  // mulberry32: small, seedable and identical on every client.
  let t = (rng + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), t | 1);
  r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
  t = ((r ^ (r >>> 14)) >>> 0);
  return { rng: (rng + 0x6d2b79f5) >>> 0, value: t / 4294967296 };
}
function shuffle<V>(s: { rng: number }, list: V[]) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const step = next(s.rng); s.rng = step.rng;
    const j = Math.floor(step.value * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Reads a modifier card label as the import writes it: "+1", "x2", "null",
 * "+1 Wound", "Rolling Fire", "+0 Push 1". Conditions and elements on the card
 * are applied automatically; anything else is left to the table.
 */
export function parseModifier(card: string) {
  const rolling = /^Rolling\b/i.test(card);
  const rest = card.replace(/^Rolling\s*/i, '');
  const m = rest.match(/^(x2|null|[+-]\d+)\s*(.*)$/i);
  const value = m ? m[1].toLowerCase() : '+0';
  const words = (m ? m[2] : rest).trim().split(/\s+/).filter(Boolean);
  const conditions: Condition[] = [];
  const infuse: Element[] = [];
  const manual: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i].toLowerCase();
    if ((conditionNames as readonly string[]).includes(w) && w !== 'invisible' && w !== 'strengthen') conditions.push(w as Condition);
    else if ((elementNames as readonly string[]).includes(w)) infuse.push(w as Element);
    else if (/^\d+$/.test(words[i + 1] ?? '')) { manual.push(`${words[i]} ${words[i + 1]}`); i++; }
    else manual.push(words[i]);
  }
  return { rolling, value, conditions, infuse, manual: manual.length ? manual.join(' ') : '' };
}

/** Applies a chain of drawn modifiers (rolling cards, then one that ends it) to an attack value. */
function modifierValue(chain: string[], value: number) {
  let total = value;
  for (const card of chain) {
    const { value: v } = parseModifier(card);
    if (v === 'null') return 0;
    total = v === 'x2' ? total * 2 : total + Number(v);
  }
  return Math.max(0, total);
}

export function createRules(content: Content) {
  const { scenario } = content;
  const floor = new Map<string, string[]>();
  for (const room of scenario.rooms) for (const t of room.tiles) floor.set(hexKey(t), [...(floor.get(hexKey(t)) ?? []), room.id]);
  const className = (id: string) => content.classes.get(id)?.name ?? id.replace(/ID$/, '');
  const monsterName = (id: string) => content.monsters.get(id)?.name ?? id.replace(/ID$/, '');
  const statsCache = new Map<string, Stats>();
  const stats = (s: PlayState, classId: string, elite: boolean) => {
    const key = `${classId}:${elite}:${s.level}:${s.players}`;
    if (!statsCache.has(key)) {
      const m = content.monsters.get(elite ? classId.replace(/ID$/, 'EliteID') : classId) ?? content.monsters.get(classId);
      statsCache.set(key, monsterStats(m, s.level, s.players));
    }
    return statsCache.get(key)!;
  };
  const figureStats = (s: PlayState, f: Figure) => (f.kind === 'monster' ? stats(s, f.classId, f.elite) : null);

  function initial(journal: Journal): PlayState {
    const members = journal.setup.members;
    const players = Math.max(1, Math.min(4, members.length));
    const level = Math.ceil(members.reduce((a, m) => a + m.level, 0) / players / 2);
    const s = { rng: journal.seed >>> 0 };
    const starts = scenario.starts;
    const heroes: Hero[] = members.map((member, i) => ({
      id: `h${i}`, seat: null, member, className: className(member.classId), level: member.level,
      hand: [...member.handCards], discard: [], lost: [], active: [], xp: 0, coins: 0, exhausted: false,
      plan: null, used: [], rested: false, shortRest: null, deck: { draw: shuffle(s, member.modifiers?.length ? member.modifiers : BASE_DECK), discard: [], reshuffle: false },
    }));
    const figures: Figure[] = heroes.map((h, i) => {
      const hp = h.member.maxHp || (content.classes.get(h.member.classId)?.health[h.level - 1] ?? 8);
      return { id: h.id, kind: 'hero', classId: h.member.classId, name: h.member.name, hex: starts[i] ?? starts[0], room: scenario.rooms.find(r => r.revealed)?.id ?? '',
        hp, maxHp: hp, elite: false, standee: 0, alive: true, conditions: [], expiring: [], shield: 0, retaliate: 0 };
    });
    const standees = new Map<string, number>();
    const state: PlayState = {
      scenarioId: scenario.id, title: scenario.title, players, level, round: 1, phase: 'select', result: null,
      heroes, figures, props: [], revealed: scenario.rooms.filter(r => r.revealed).map(r => r.id),
      elements: { fire: 0, ice: 0, air: 0, earth: 0, light: 0, dark: 0 },
      monsterDecks: {}, monsterModifiers: { draw: [], discard: [], reshuffle: false },
      order: [], turn: 0, rng: 0, lastDraw: null, proposal: null,
    };
    for (const [i, m] of scenario.monsters.entries()) {
      const placement = m.byPartySize[players - 1];
      if (!placement) continue;
      const n = (standees.get(m.classId) ?? 0) + 1;
      standees.set(m.classId, n);
      const elite = placement === 'elite';
      const hp = stats(state, m.classId, elite).health;
      figures.push({ id: `m${i}`, kind: 'monster', classId: m.classId, name: `${monsterName(m.classId)} ${n}`, hex: m.hex, room: m.room,
        hp, maxHp: hp, elite, standee: n, alive: true, conditions: [], expiring: [], shield: 0, retaliate: 0 });
    }
    for (const classId of new Set(figures.filter(f => f.kind === 'monster').map(f => f.classId))) {
      state.monsterDecks[classId] = { draw: shuffle(s, content.monsters.get(classId)?.deck ?? []), discard: [], current: null };
    }
    state.monsterModifiers = { draw: shuffle(s, BASE_DECK), discard: [], reshuffle: false };
    state.props = scenario.props.flatMap((p, i) => (p.byPartySize[players - 1] ? [{
      id: `p${i}`, kind: p.kind, prefab: p.prefab, hex: p.hex, hexes: p.hexes, room: p.room, rotation: p.rotation, gone: false, open: false,
      ...(p.kind === 'loot' ? { value: 1 } : {}),
    }] : []));
    state.rng = s.rng;
    state.event = `${scenario.title} set up for ${players} at monster level ${level}.`;
    return state;
  }

  // ---- queries -------------------------------------------------------------
  const fig = (s: PlayState, id: string) => s.figures.find(f => f.id === id);
  const heroOf = (s: PlayState, id: string) => s.heroes.find(h => h.id === id);
  const shown = (s: PlayState, room: string) => s.revealed.includes(room);
  const visible = (s: PlayState, f: Figure) => f.alive && (f.kind !== 'monster' || shown(s, f.room));
  const current = (s: PlayState) => (s.phase === 'turns' ? s.order[s.turn] : undefined);
  const blocking = (s: PlayState, hex: Hex) => s.props.some(p => !p.gone && p.kind === 'obstacle' && p.hexes.some(h => hexKey(h) === hexKey(hex)));
  const occupant = (s: PlayState, hex: Hex) => s.figures.find(f => f.alive && hexKey(f.hex) === hexKey(hex));
  const roomsAt = (hex: Hex) => floor.get(hexKey(hex)) ?? [];
  const label = (s: PlayState, id: string) => {
    const f = fig(s, id);
    return f ? (f.kind === 'monster' ? `${f.elite ? 'Elite ' : ''}${f.name}` : f.name) : id;
  };
  /** Shortest walking distance on revealed floor, around obstacles and figures of the other side. */
  function steps(s: PlayState, f: Figure, to: Hex) {
    const goal = hexKey(to);
    const seen = new Set([hexKey(f.hex)]);
    let frontier = [f.hex];
    for (let d = 1; d <= 30 && frontier.length; d++) {
      const nextFrontier: Hex[] = [];
      for (const h of frontier) for (const n of near) {
        const hex = { q: h.q + n.q, r: h.r + n.r };
        const key = hexKey(hex);
        if (seen.has(key) || !roomsAt(hex).some(r => shown(s, r)) || blocking(s, hex)) continue;
        if (key === goal) return d;
        const other = occupant(s, hex);
        if (other && (other.kind === 'monster') !== (f.kind === 'monster')) continue;
        seen.add(key);
        nextFrontier.push(hex);
      }
      frontier = nextFrontier;
    }
    return null;
  }

  // ---- reducer -------------------------------------------------------------
  function controls(s: PlayState, seat: number, f: Figure) {
    if (seat === 0) return true;
    if (f.kind === 'monster') return true; // Any player may run the monsters.
    const owner = f.kind === 'hero' ? heroOf(s, f.id) : heroOf(s, f.owner ?? '');
    return owner?.seat === seat;
  }
  const seatHero = (s: PlayState, seat: number) => s.heroes.find(h => h.seat === seat);
  const ruling = (seat: number, reason?: string) => ` (ruling by seat ${seat + 1}${reason ? `: ${reason}` : ''})`;

  function drawModifier(s: PlayState, deck: Deck) {
    if (!deck.draw.length) { deck.draw = shuffle(s, deck.discard); deck.discard = []; }
    const card = deck.draw.shift() ?? '+0';
    deck.discard.push(card);
    const { value } = parseModifier(card);
    if (value === 'x2' || value === 'null') deck.reshuffle = true;
    return card;
  }
  /** Draws rolling modifiers until one that is not rolling (at most a whole deck). */
  function drawChain(s: PlayState, deck: Deck) {
    const chain = [drawModifier(s, deck)];
    while (parseModifier(chain[chain.length - 1]).rolling && chain.length < 40) chain.push(drawModifier(s, deck));
    return chain;
  }

  function damage(s: PlayState, f: Figure, amount: number, why: string): string {
    if (amount <= 0) return '';
    f.hp = Math.max(0, f.hp - amount);
    let text = ` ${label(s, f.id)} suffers ${amount} (${why}), ${f.hp}/${f.maxHp} HP.`;
    if (f.hp === 0) text += kill(s, f);
    return text;
  }
  function kill(s: PlayState, f: Figure) {
    f.alive = false;
    if (f.kind === 'hero') {
      const h = heroOf(s, f.id)!;
      h.exhausted = true;
      return ` ${f.name} is exhausted.`;
    }
    if (f.kind === 'monster') {
      s.props.push({ id: `c${s.props.length}`, kind: 'loot', prefab: 'Coin', hex: f.hex, hexes: [f.hex], room: f.room, rotation: 0, gone: false, open: false, value: 1 });
      return ` ${label(s, f.id)} dies and drops a coin.`;
    }
    return ` ${f.name} is destroyed.`;
  }

  function reveal(s: PlayState, rooms: string[]): string {
    const fresh = rooms.filter(r => !s.revealed.includes(r));
    if (!fresh.length) return '';
    s.revealed.push(...fresh);
    const appeared = s.figures.filter(f => f.alive && f.kind === 'monster' && fresh.includes(f.room));
    let text = ` Revealed ${fresh.map(r => scenario.rooms.find(x => x.id === r)?.name ?? r).join(', ')}: ${appeared.length ? appeared.map(f => label(s, f.id)).join(', ') : 'no monsters'}.`;
    // Newly revealed monsters act this round if their initiative has not passed.
    if (s.phase === 'turns') {
      const now = s.order[s.turn]?.initiative ?? 0;
      const heroNow = s.order[s.turn]?.kind === 'hero';
      for (const classId of new Set(appeared.map(f => f.classId))) {
        if (s.order.some(e => e.kind === 'monster' && e.classId === classId)) continue;
        const card = drawMonsterCard(s, classId);
        if (card === null) continue;
        const initiative = content.monsterCards.get(card)?.initiative ?? 99;
        // Characters win initiative ties, so a monster tied with the current character still acts.
        if (initiative < now || (initiative === now && !heroNow)) { text += ` ${monsterName(classId)} drew ${initiative} and waits for next round.`; continue; }
        const at = s.order.findIndex((e, i) => i > s.turn && (e.initiative > initiative || (e.initiative === initiative && e.kind === 'monster')));
        s.order.splice(at < 0 ? s.order.length : at, 0, { kind: 'monster', classId, initiative });
        text += ` ${monsterName(classId)} acts at ${initiative} this round.`;
      }
    }
    return text;
  }
  function drawMonsterCard(s: PlayState, classId: string) {
    const deck = s.monsterDecks[classId];
    if (!deck) return null;
    if (deck.current !== null) return deck.current;
    if (!deck.draw.length) { deck.draw = shuffle(s, deck.discard); deck.discard = []; }
    deck.current = deck.draw.shift() ?? null;
    return deck.current;
  }

  function openDoor(s: PlayState, door: Prop) {
    door.open = true;
    return ` Door opened.${reveal(s, roomsAt(door.hex))}`;
  }

  /** A heal: on a poisoned figure it only removes poison; otherwise it restores HP and removes wound. */
  function heal(s: PlayState, f: Figure, amount: number) {
    if (f.conditions.includes('poison')) {
      f.conditions = f.conditions.filter(c => c !== 'poison');
      return ` ${label(s, f.id)} is healed; the heal only removes poison.`;
    }
    const healed = Math.min(f.maxHp - f.hp, amount);
    f.hp += healed;
    const wound = f.conditions.includes('wound');
    f.conditions = f.conditions.filter(c => c !== 'wound');
    return ` ${label(s, f.id)} heals ${healed}${wound ? ' and is no longer wounded' : ''}, ${f.hp}/${f.maxHp} HP.`;
  }

  function lootHex(s: PlayState, f: Figure) {
    const h = heroOf(s, f.id);
    let text = '';
    for (const p of s.props) {
      if (p.gone || hexKey(p.hex) !== hexKey(f.hex)) continue;
      if (p.kind === 'loot') {
        p.gone = true;
        const gold = (p.value ?? 1) * GOLD_PER_COIN[Math.min(7, s.level)];
        if (h) h.coins += gold;
        text += ` ${f.name} loots ${gold} gold.`;
      } else if (p.kind === 'chest') {
        p.gone = true;
        text += ` ${f.name} opens a treasure chest (resolve its reward from the book).`;
      }
    }
    return text;
  }

  function startTurn(s: PlayState): string {
    const entry = current(s);
    if (!entry) return '';
    if (entry.kind === 'hero' && heroOf(s, entry.id)?.exhausted) return finishTurn(s);
    const actors = entry.kind === 'hero' ? s.figures.filter(f => f.alive && (f.id === entry.id || f.owner === entry.id))
      : s.figures.filter(f => visible(s, f) && f.kind === 'monster' && f.classId === entry.classId);
    let text = '';
    for (const f of actors) {
      f.expiring = f.conditions.filter(c => expiring.includes(c));
      if (f.conditions.includes('wound')) text += damage(s, f, 1, 'wound');
    }
    // A character the wound just exhausted has no turn to take.
    if (entry.kind === 'hero' && heroOf(s, entry.id)?.exhausted) return text + finishTurn(s);
    if (entry.kind === 'monster') {
      const deltas = monsterCardDeltas(content.monsterCards.get(s.monsterDecks[entry.classId]?.current ?? -1));
      for (const f of actors) { f.shield += deltas.shield; f.retaliate += deltas.retaliate; }
      if (!actors.some(f => f.alive)) return text;
    }
    return text;
  }

  function finishTurn(s: PlayState): string {
    const entry = current(s);
    let text = '';
    if (entry) {
      const actors = s.figures.filter(f => f.alive && (entry.kind === 'hero' ? f.id === entry.id || f.owner === entry.id : f.kind === 'monster' && f.classId === entry.classId));
      for (const f of actors) {
        f.conditions = f.conditions.filter(c => !f.expiring.includes(c));
        f.expiring = [];
      }
      if (entry.kind === 'monster') {
        const card = content.monsterCards.get(s.monsterDecks[entry.classId]?.current ?? -1);
        for (const e of [card?.data?.Infuse ?? []].flat()) {
          const el = String(e).toLowerCase() as Element;
          if (el in s.elements) { s.elements[el] = 2; text += ` ${monsterName(entry.classId)} infuses ${el}.`; }
        }
      }
    }
    s.turn++;
    // Skip entries whose figures are all gone.
    while (s.turn < s.order.length) {
      const e = s.order[s.turn];
      const live = e.kind === 'hero' ? !heroOf(s, e.id)?.exhausted
        : s.figures.some(f => visible(s, f) && f.kind === 'monster' && f.classId === e.classId);
      if (live) break;
      s.turn++;
    }
    if (s.turn >= s.order.length) return text + endRound(s);
    const e = s.order[s.turn];
    return text + ` Next: ${e.kind === 'hero' ? heroOf(s, e.id)!.member.name : monsterName(e.classId)} (${e.initiative}).` + startTurn(s);
  }

  function endRound(s: PlayState) {
    let text = ` Round ${s.round} ends.`;
    for (const el of elementNames) if (s.elements[el]) s.elements[el]--;
    for (const f of s.figures) { f.shield = 0; f.retaliate = 0; }
    for (const h of s.heroes) {
      for (const id of [...h.active]) {
        if (content.cards.get(id)?.top.active === 'Round' || content.cards.get(id)?.bottom.active === 'Round') {
          h.active = h.active.filter(c => c !== id); h.discard.push(id);
        }
      }
      if (h.deck.reshuffle) { h.deck = { draw: shuffle(s, [...h.deck.draw, ...h.deck.discard]), discard: [], reshuffle: false }; text += ` ${h.member.name}'s modifiers reshuffled.`; }
      h.plan = null; h.used = []; h.rested = false; h.shortRest = null;
    }
    for (const [classId, deck] of Object.entries(s.monsterDecks)) {
      if (deck.current === null) continue;
      const card = content.monsterCards.get(deck.current);
      if (card?.shuffle) { deck.draw = shuffle(s, [...deck.draw, ...deck.discard, deck.current]); deck.discard = []; text += ` ${monsterName(classId)} deck reshuffled.`; }
      else deck.discard.push(deck.current);
      deck.current = null;
    }
    const mods = s.monsterModifiers;
    if (mods.reshuffle) { s.monsterModifiers = { draw: shuffle(s, [...mods.draw, ...mods.discard]), discard: [], reshuffle: false }; text += ' Monster modifiers reshuffled.'; }
    s.order = []; s.turn = 0; s.phase = 'select'; s.round++;
    for (const h of s.heroes) {
      if (!h.exhausted && h.hand.length < 2 && h.discard.length < 2) {
        h.exhausted = true; const f = fig(s, h.id); if (f) f.alive = false;
        text += ` ${h.member.name} cannot play or rest and is exhausted.`;
      }
    }
    return text + ` Round ${s.round} begins.` + checkResult(s);
  }

  function revealOrder(s: PlayState) {
    const entries: OrderEntry[] = [];
    for (const h of s.heroes) {
      if (h.exhausted || !h.plan) continue;
      if ('rest' in h.plan) entries.push({ kind: 'hero', id: h.id, initiative: 99, second: 99 });
      else {
        const { cards, lead } = h.plan;
        const other = cards.find(c => c !== lead) ?? lead;
        entries.push({ kind: 'hero', id: h.id, initiative: content.cards.get(lead)?.initiative ?? 99, second: content.cards.get(other)?.initiative ?? 99 });
      }
    }
    const classes = new Set(s.figures.filter(f => visible(s, f) && f.kind === 'monster').map(f => f.classId));
    for (const classId of classes) {
      const card = drawMonsterCard(s, classId);
      if (card !== null) entries.push({ kind: 'monster', classId, initiative: content.monsterCards.get(card)?.initiative ?? 99 });
    }
    // Lower initiative first; characters before monsters on a tie; between
    // characters, the second card breaks the tie. Remaining ties are the
    // table's call (swap-order).
    entries.sort((a, b) => a.initiative - b.initiative || (a.kind === b.kind ? 0 : a.kind === 'hero' ? -1 : 1)
      || (a.kind === 'hero' && b.kind === 'hero' ? a.second - b.second : 0));
    s.order = entries; s.turn = 0; s.phase = 'turns';
    const text = ` Initiative: ${entries.map(e => `${e.kind === 'hero' ? heroOf(s, e.id)!.member.name : monsterName(e.classId)} ${e.initiative}`).join(', ')}.`;
    return text + startTurn(s);
  }

  /** Closes card selection once every character still standing is ready. */
  function settleSelect(s: PlayState): string {
    if (s.phase !== 'select' || s.result) return '';
    const standing = s.heroes.filter(h => !h.exhausted);
    if (!standing.length || standing.some(h => !h.plan)) return '';
    return revealOrder(s);
  }

  function checkResult(s: PlayState): string {
    if (s.result) return '';
    if (s.heroes.every(h => h.exhausted)) { s.result = 'lost'; return ' Every character is exhausted: scenario lost.'; }
    for (const goal of scenario.winObjectives) {
      if (/^kill all enemies$/i.test(goal)) {
        if (s.revealed.length === scenario.rooms.length && !s.figures.some(f => f.alive && f.kind === 'monster')) { s.result = 'won'; return ' All enemies are dead: scenario won.'; }
      }
      const named = goal.match(/^kill the (.+)$/i)?.[1];
      if (named) {
        const targets = s.figures.filter(f => f.kind === 'monster' && monsterName(f.classId).toLowerCase() === named.toLowerCase());
        if (targets.length && targets.every(f => !f.alive)) { s.result = 'won'; return ` The ${named} is dead: scenario won.`; }
      }
    }
    return '';
  }

  function act(state: PlayState, seat: number, action: Action): PlayState {
    const s = clone(state);
    s.lastDraw = action.type === 'attack' ? null : s.lastDraw;
    const hero = seatHero(s, seat);
    const entry = current(s);
    const turnHero = entry?.kind === 'hero' ? heroOf(s, entry.id) : undefined;
    const need = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
    const forHero = (id?: string) => (id && seat === 0 ? heroOf(s, id) : hero);
    const actor = seat === 0 ? 'Host' : `Seat ${seat + 1}`;
    if (s.result && !['result', 'note', 'propose', 'dismiss', 'hp', 'condition', 'zone', 'xp'].includes(action.type)) throw Error('The scenario is over.');
    switch (action.type) {
      case 'claim': {
        const target = heroOf(s, action.hero);
        const who = action.seat ?? seat;
        need(target && who >= 0 && who < s.players, 'Choose a character.');
        need(seat === 0 || (who === seat && (target!.seat === null || target!.seat === seat)), 'Only the host can reassign a taken character.');
        for (const h of s.heroes) if (h.seat === who) h.seat = null;
        target!.seat = who;
        s.event = `Seat ${who + 1} plays ${target!.member.name} the ${target!.className}.`;
        return s;
      }
      case 'plan': {
        // The host may choose for a character whose player has dropped out.
        const hero = forHero(action.hero);
        need(hero && !hero.exhausted, 'Take a character first.');
        need(s.phase === 'select', 'Card selection has closed.');
        const plan = action.plan;
        if (plan && 'cards' in plan) {
          const [a, b] = plan.cards;
          need(a !== b && hero!.hand.includes(a) && hero!.hand.includes(b) && plan.cards.includes(plan.lead), 'Choose two different cards from your hand and a leading card.');
        } else if (plan) need(hero!.discard.length >= 2, 'A long rest needs two cards in your discard pile.');
        hero!.plan = plan;
        s.event = plan ? `${hero!.member.name} is ready.` : `${hero!.member.name} changed their mind.`;
        if (hero!.seat !== seat) s.event += ruling(seat, 'chosen for an absent player');
        s.event += settleSelect(s) + checkResult(s);
        return s;
      }
      case 'short-rest': {
        const hero = forHero(action.hero);
        need(hero && s.phase === 'select' && !hero.plan, 'Short rest happens before you choose cards.');
        if (action.redraw) {
          // Keep the card the rest lost; lose another of the returned cards at random instead.
          const returned = (hero!.shortRest?.returned ?? []).filter(c => hero!.hand.includes(c));
          need(hero!.shortRest && !hero!.shortRest.redrawn && returned.length >= 1, 'You can redraw once, right after a short rest.');
          const f = fig(s, hero!.id)!;
          const keep = hero!.shortRest!.lost;
          hero!.lost = hero!.lost.filter(c => c !== keep);
          const step = next(s.rng); s.rng = step.rng;
          const lose = returned[Math.floor(step.value * returned.length)];
          hero!.hand = hero!.hand.filter(c => c !== lose).concat(keep);
          hero!.lost.push(lose);
          hero!.shortRest = { lost: lose, redrawn: true };
          s.event = `${hero!.member.name} keeps ${content.cards.get(keep)?.name} and loses ${content.cards.get(lose)?.name} instead.${damage(s, f, 1, 'short rest redraw')}`;
          s.event += settleSelect(s) + checkResult(s);
          return s;
        }
        need(hero!.discard.length >= 2 && !hero!.shortRest, 'A short rest needs two cards in your discard pile.');
        const step = next(s.rng); s.rng = step.rng;
        const lose = hero!.discard[Math.floor(step.value * hero!.discard.length)];
        const returned = hero!.discard.filter(c => c !== lose);
        hero!.hand.push(...returned);
        hero!.discard = [];
        hero!.lost.push(lose);
        hero!.shortRest = { lost: lose, redrawn: false, returned };
        s.event = `${hero!.member.name} short rests and loses ${content.cards.get(lose)?.name} at random.`;
        return s;
      }
      case 'swap-order': {
        need(s.phase === 'turns' && action.index > s.turn && action.index + 1 < s.order.length, 'Choose two upcoming turns.');
        const [a, b] = [s.order[action.index], s.order[action.index + 1]];
        [s.order[action.index], s.order[action.index + 1]] = [b, a];
        const name = (e: OrderEntry) => (e.kind === 'hero' ? heroOf(s, e.id)!.member.name : monsterName(e.classId));
        s.event = `${name(b)} now acts before ${name(a)}.${a.initiative !== b.initiative ? ruling(seat, action.reason) : ` Tie broken by seat ${seat + 1}.`}`;
        return s;
      }
      case 'use': {
        need(turnHero && (turnHero.seat === seat || seat === 0), 'It is not your turn.');
        const plan = turnHero!.plan;
        need(plan && 'cards' in plan, 'A long-resting character plays no cards.');
        const cards = (plan as { cards: number[] }).cards;
        const used = turnHero!.used;
        need(used.length < 2 && !used.some(u => u.half === action.half), `You already played a ${action.half} half.`);
        if (action.card === 'basic') {
          need(used.filter(u => u.card !== 'basic').length < 2, 'Both cards are used.');
        } else {
          need(cards.includes(action.card) && !used.some(u => u.card === action.card), 'That card is not available.');
        }
        used.push({ card: action.card, half: action.half });
        const face = action.card === 'basic' ? null : content.cards.get(action.card);
        const xp = face?.[action.half].xp ?? 0;
        turnHero!.xp += xp;
        s.event = `${turnHero!.member.name} plays ${face ? `the ${action.half} of ${face.name}` : action.half === 'top' ? 'a basic Attack 2' : 'a basic Move 2'}${xp ? ` (+${xp} XP)` : ''}.`;
        return s;
      }
      case 'unuse': {
        need(turnHero && (turnHero.seat === seat || seat === 0) && turnHero.used.length, 'Nothing to take back.');
        const u = turnHero!.used.pop()!;
        const xp = u.card === 'basic' ? 0 : content.cards.get(u.card)?.[u.half].xp ?? 0;
        turnHero!.xp -= xp;
        s.event = `${turnHero!.member.name} takes back a ${u.half} half.`;
        return s;
      }
      case 'move': {
        const f = fig(s, action.figure);
        need(f && visible(s, f) && controls(s, seat, f), 'You cannot move that figure.');
        const key = hexKey(action.hex);
        const rooms = roomsAt(action.hex);
        need(rooms.length, 'That hex is not floor.');
        const door = s.props.find(p => p.kind === 'door' && hexKey(p.hex) === key);
        need(rooms.some(r => shown(s, r)) || door, 'That room is not revealed.');
        need(!blocking(s, action.hex), 'An obstacle fills that hex.');
        need(!occupant(s, action.hex), 'Another figure is there.');
        const d = steps(s, f!, action.hex);
        const from = f!.hex;
        f!.hex = { q: action.hex.q, r: action.hex.r };
        if (rooms.some(r => shown(s, r))) f!.room = rooms.find(r => shown(s, r))!;
        const outOfTurn = entry && !(entry.kind === 'hero' ? f!.id === entry.id || f!.owner === entry.id : f!.kind === 'monster' && f!.classId === entry.classId);
        s.event = `${label(s, f!.id)} moves ${d === null ? `from ${from.q},${from.r}` : `${d} hex${d === 1 ? '' : 'es'}`}.${outOfTurn || action.reason ? ruling(seat, action.reason) : ''}`;
        if (door && !door.open && f!.kind === 'hero') s.event += openDoor(s, door);
        const trap = s.props.find(p => !p.gone && p.kind === 'trap' && hexKey(p.hex) === key);
        if (trap && f!.kind !== 'summon') { trap.gone = true; s.event += ` Trap sprung.${damage(s, f!, 2 + s.level, 'trap')}`; }
        s.event += checkResult(s);
        return s;
      }
      case 'attack': {
        const a = fig(s, action.attacker); const t = fig(s, action.target);
        need(a && t && visible(s, a) && visible(s, t) && a.id !== t.id, 'Choose a visible attacker and target.');
        need(controls(s, seat, a!), 'You cannot attack with that figure.');
        need(Number.isInteger(action.value) && action.value >= 0 && action.value < 100, 'Attack value must be a whole number.');
        const deck = a!.kind === 'monster' ? s.monsterModifiers : (heroOf(s, a!.kind === 'hero' ? a!.id : a!.owner ?? '')?.deck ?? s.monsterModifiers);
        let value = action.value + (t!.conditions.includes('poison') ? 1 : 0);
        const mode = action.mode ?? (a!.conditions.includes('strengthen') && !a!.conditions.includes('muddle') ? 'advantage'
          : a!.conditions.includes('muddle') && !a!.conditions.includes('strengthen') ? 'disadvantage' : undefined);
        // Advantage and disadvantage draw two chains and keep one; rolling
        // cards add up within a chain (a simplification the table can correct).
        const chains = [drawChain(s, deck)];
        if (mode) chains.push(drawChain(s, deck));
        const results = chains.map(c => modifierValue(c, value));
        const pickIndex = !mode ? 0 : mode === 'advantage' ? (results[1] > results[0] ? 1 : 0) : (results[1] < results[0] ? 1 : 0);
        const kept = chains[pickIndex];
        const cards = chains.map(c => c.join(' then '));
        const chosen = cards[pickIndex];
        value = results[pickIndex];
        const effects = kept.map(parseModifier);
        const nulled = effects.some(e => e.value === 'null');
        const st = figureStats(s, t!);
        const shield = Math.max(0, (st?.shield ?? 0) + t!.shield - (action.pierce ?? 0));
        const dealt = Math.max(0, value - shield);
        let text = `${label(s, a!.id)} attacks ${label(s, t!.id)}: ${action.value}${t!.conditions.includes('poison') ? ' +1 poison' : ''}, draws ${cards.join(' and ')}${mode ? ` (${mode}, uses ${chosen})` : ''} = ${value}${shield ? `, shield ${shield}` : ''}.`;
        text += damage(s, t!, dealt, 'attack') || ` No damage.`;
        for (const e of effects.flatMap(x => x.infuse)) { s.elements[e] = 2; text += ` Infused ${e}.`; }
        const notes = effects.map(x => x.manual).filter(Boolean);
        if (notes.length) text += ` Modifier effect to resolve: ${notes.join(', ')}.`;
        if (t!.alive && !nulled) {
          const immune = (st?.immunities ?? []).map(i => i.toLowerCase());
          for (const c of new Set([...(action.conditions ?? []), ...effects.flatMap(x => x.conditions)])) {
            if (!conditionNames.includes(c)) continue;
            if (immune.includes(c)) { text += ` ${label(s, t!.id)} is immune to ${c}.`; continue; }
            if (!t!.conditions.includes(c)) t!.conditions.push(c);
            text += ` ${label(s, t!.id)} is ${c === 'poison' ? 'poisoned' : c === 'wound' ? 'wounded' : c === 'stun' ? 'stunned' : c === 'muddle' ? 'muddled' : c === 'disarm' ? 'disarmed' : c === 'immobilize' ? 'immobilized' : c}.`;
          }
        }
        const retaliate = (st?.retaliate ?? 0) + t!.retaliate;
        if (retaliate && a!.alive && t!.alive && distance(a!.hex, t!.hex) <= (st?.retaliateRange ?? 1)) text += damage(s, a!, retaliate, 'retaliate');
        s.lastDraw = { attacker: a!.id, target: t!.id, cards, chosen, value: action.value, result: value, damage: dealt, text };
        s.event = text + checkResult(s);
        return s;
      }
      case 'hp': {
        const f = fig(s, action.figure);
        need(f && f.alive && Number.isInteger(action.delta) && action.delta !== 0, 'Choose a figure and an amount.');
        if (action.delta > 0) {
          s.event = heal(s, f!, action.delta).trim();
        } else {
          f!.hp = Math.max(0, f!.hp + action.delta);
          s.event = `${label(s, f!.id)} loses ${-action.delta} HP, ${f!.hp}/${f!.maxHp} HP.`;
          if (f!.hp === 0) s.event += kill(s, f!);
        }
        s.event += (action.reason || seat !== 0 ? ruling(seat, action.reason) : '') + checkResult(s);
        return s;
      }
      case 'condition': {
        const f = fig(s, action.figure);
        need(f && f.alive && conditionNames.includes(action.condition), 'Choose a figure and a condition.');
        f!.conditions = f!.conditions.filter(c => c !== action.condition);
        if (action.on) f!.conditions.push(action.condition);
        else f!.expiring = f!.expiring.filter(c => c !== action.condition);
        s.event = `${label(s, f!.id)} ${action.on ? 'gains' : 'loses'} ${action.condition}.${action.reason ? ruling(seat, action.reason) : ''}`;
        return s;
      }
      case 'bonus': {
        const f = fig(s, action.figure);
        need(f && f.alive && action.shield >= 0 && action.retaliate >= 0, 'Choose a figure.');
        f!.shield = action.shield; f!.retaliate = action.retaliate;
        s.event = `${label(s, f!.id)} has shield ${action.shield} and retaliate ${action.retaliate} this round.${action.reason ? ruling(seat, action.reason) : ''}`;
        return s;
      }
      case 'element': {
        need(elementNames.includes(action.element) && [0, 1, 2].includes(action.level), 'Unknown element.');
        const was = s.elements[action.element];
        s.elements[action.element] = action.level;
        s.event = action.level === 2 ? `${actor} infuses ${action.element}.` : action.level === 0 && was ? `${actor} consumes ${action.element}.` : `${action.element} is waning.`;
        if (action.reason) s.event += ruling(seat, action.reason);
        return s;
      }
      case 'zone': {
        const h = heroOf(s, action.hero);
        need(h && (h.seat === seat || seat === 0), 'Only that character\'s player or the host can move its cards.');
        const zones: Zone[] = ['hand', 'discard', 'lost', 'active'];
        need(zones.includes(action.to) && zones.some(z => h![z].includes(action.card)), 'That card is not in play.');
        for (const z of zones) h![z] = h![z].filter(c => c !== action.card);
        h![action.to].push(action.card);
        s.event = `${h!.member.name} moves ${content.cards.get(action.card)?.name} to ${action.to}.${ruling(seat, action.reason)}`;
        return s;
      }
      case 'xp': {
        const h = heroOf(s, action.hero);
        need(h && Number.isInteger(action.delta) && (h.seat === seat || seat === 0), 'Choose your character.');
        h!.xp = Math.max(0, h!.xp + action.delta);
        s.event = `${h!.member.name} ${action.delta > 0 ? 'gains' : 'loses'} ${Math.abs(action.delta)} XP (${h!.xp}).${action.reason ? ruling(seat, action.reason) : ''}`;
        return s;
      }
      case 'door': {
        const door = s.props.find(p => p.id === action.prop && p.kind === 'door');
        need(door && !door.open, 'That door is already open.');
        s.event = `${actor} opens a door.${openDoor(s, door!)}${ruling(seat, action.reason)}`;
        return s;
      }
      case 'loot': {
        const f = fig(s, action.figure); const p = s.props.find(x => x.id === action.prop);
        need(f && p && !p.gone && (p.kind === 'loot' || p.kind === 'chest'), 'Nothing to loot there.');
        const at = f!.hex; f!.hex = p!.hex;
        const text = lootHex(s, f!);
        f!.hex = at;
        s.event = `${text.trim()}${ruling(seat, action.reason)}`;
        return s;
      }
      case 'trap': {
        const f = fig(s, action.figure); const p = s.props.find(x => x.id === action.prop);
        need(f && p && !p.gone && p.kind === 'trap', 'No trap there.');
        p!.gone = true;
        s.event = `Trap sprung on ${label(s, f!.id)}.${damage(s, f!, 2 + s.level, 'trap')}${ruling(seat, action.reason)}${checkResult(s)}`;
        return s;
      }
      case 'long-rest': {
        need(turnHero && (turnHero.seat === seat || seat === 0) && turnHero.plan && 'rest' in turnHero.plan && !turnHero.rested, 'Long rest on your own turn.');
        need(turnHero!.discard.includes(action.lose), 'Lose a card from your discard pile.');
        const h = turnHero!;
        const f = fig(s, h.id)!;
        h.discard = h.discard.filter(c => c !== action.lose);
        h.lost.push(action.lose);
        h.hand.push(...h.discard);
        h.discard = [];
        h.rested = true;
        s.event = `${h.member.name} long rests and loses ${content.cards.get(action.lose)?.name}.${heal(s, f, 2)}`;
        return s;
      }
      case 'end-turn': {
        need(entry, 'No turn is in progress.');
        if (entry!.kind === 'hero') {
          const h = turnHero!;
          need(h.seat === seat || seat === 0, 'It is not your turn.');
          const f = fig(s, h.id)!;
          let text = '';
          if (h.plan && 'cards' in h.plan) {
            for (const card of h.plan.cards) {
              if (!h.hand.includes(card)) continue;
              const u = h.used.find(x => x.card === card);
              const half = u ? content.cards.get(card)?.[u.half] : undefined;
              const asked = action.zones?.[String(card)];
              need(asked === undefined || cardZones.includes(asked), 'Unknown card zone.');
              const zone: Zone = asked ?? (half?.lost ? 'lost' : half?.active ? 'active' : 'discard');
              h.hand = h.hand.filter(c => c !== card);
              h[zone].push(card);
              text += ` ${content.cards.get(card)?.name} → ${zone}.`;
              for (const e of half?.infuse ?? []) { const el = e.toLowerCase() as Element; if (el in s.elements) { s.elements[el] = 2; text += ` Infused ${el}.`; } }
            }
          } else need(h.rested, 'Long rest first: lose a card from your discard pile.');
          if (f.alive) text += lootHex(s, f);
          s.event = `${h.member.name} ends their turn.${text}`;
        } else {
          s.event = `${monsterName(entry!.classId)} turn ends.`;
        }
        s.event += finishTurn(s) + checkResult(s);
        return s;
      }
      case 'result': {
        need(seat === 0, 'The host declares the result.');
        s.result = action.result;
        s.event = action.result ? `Host declares the scenario ${action.result}.${action.reason ? ` ${action.reason}` : ''}` : 'Host reopens the scenario.';
        return s;
      }
      case 'note':
        need(action.text.trim().length > 0 && action.text.length < 400, 'Write a short note.');
        s.event = `${actor}: ${action.text.trim()}`;
        return s;
      case 'dismiss':
        need(s.proposal, 'No correction is proposed.');
        s.proposal = null;
        s.event = `${actor} dismissed the proposed correction.`;
        return s;
      default:
        throw Error('Unknown action.');
    }
  }

  function apply(history: readonly PlayState[], command: Command): PlayState {
    const revision = history.length - 1;
    const state = history[revision];
    const { action, seat } = command;
    if (!Number.isInteger(seat) || seat < 0 || seat >= state.players) throw Error('Unknown seat.');
    if (action.type === 'rollback') {
      const prior = history[action.to];
      if (seat !== 0 || command.revision !== revision || !Number.isSafeInteger(action.to) || !prior || action.to >= revision) {
        throw Error('Choose an earlier point in the game log.');
      }
      return { ...clone(prior), proposal: null, branchStart: revision + 1, parentRevision: action.to,
        event: `Host restored revision ${action.to}${state.proposal?.to === action.to ? ` as seat ${state.proposal.seat + 1} proposed` : ''}.` };
    }
    if (action.type === 'propose') {
      if (!history[action.to] || action.to >= revision || typeof action.text !== 'string' || action.text.length > 300) throw Error('Choose an earlier point in the game log.');
      return { ...state, proposal: { seat, to: action.to, text: action.text }, parentRevision: revision,
        event: `Seat ${seat + 1} proposes going back to revision ${action.to}${action.text ? `: ${action.text}` : ''}.` };
    }
    // Card choices are private and simultaneous, so they may answer an older
    // revision of the same selection phase. Everything else must be current.
    const concurrent = action.type === 'plan' || action.type === 'claim' || action.type === 'short-rest';
    if (concurrent) {
      const known = history[command.revision];
      if (!known || command.revision < (state.branchStart ?? 0) || known.round !== state.round || known.phase !== state.phase) throw Error('The table has advanced. Try again.');
    } else if (command.revision !== revision) throw Error('The table has advanced. Try again.');
    const out = act(state, seat, action);
    // Any change during selection (a correction that exhausts the last
    // unready character, say) may leave everyone standing ready.
    if (action.type !== 'plan') out.event = (out.event ?? '') + settleSelect(out) + checkResult(out);
    return { ...out, parentRevision: revision };
  }

  function replay(journal: Journal) {
    const history = [initial(journal)];
    for (const command of journal.commands) history.push(apply(history, command));
    return history;
  }

  // ---- seat views -----------------------------------------------------------
  function view(history: readonly PlayState[], seat: number) {
    const revision = history.length - 1;
    const s = history[revision];
    const active = new Set<number>();
    for (let i = revision; i >= 0; i = history[i].parentRevision ?? i - 1) { active.add(i); if (i === 0) break; }
    const faces = (ids: number[]) => ids.map(id => cardFace(content.cards.get(id), id));
    const revealedPlans = s.phase === 'turns';
    const entry = current(s);
    const heroes = s.heroes.map(h => {
      const f = fig(s, h.id)!;
      const own = h.seat === seat;
      const plan: PlanView | null = h.plan && (own || revealedPlans) ? ('rest' in h.plan ? { rest: true } : { cards: faces(h.plan.cards), lead: h.plan.lead }) : null;
      return {
        id: h.id, seat: h.seat, name: h.member.name, classId: h.member.classId, className: h.className, level: h.level,
        hp: f.hp, maxHp: f.maxHp, xp: h.xp, coins: h.coins, exhausted: h.exhausted, ready: Boolean(h.plan), plan,
        used: h.used, rested: h.rested, shortRest: h.shortRest && own ? { lost: cardFace(content.cards.get(h.shortRest.lost), h.shortRest.lost), redrawn: h.shortRest.redrawn } : null,
        counts: { hand: h.hand.length, discard: h.discard.length, lost: h.lost.length, active: h.active.length },
        hand: own ? faces(h.hand) : null,
        discard: faces(h.discard), lost: faces(h.lost), active: faces(h.active),
        modifiers: { draw: h.deck.draw.length, discard: h.deck.discard, reshuffle: h.deck.reshuffle },
      };
    });
    const figures = s.figures.filter(f => visible(s, f)).map(f => {
      const st = figureStats(s, f);
      return { ...f, label: label(s, f.id), stats: st ? statLine(st) : null,
        base: st ? { move: st.move, attack: st.attack, range: st.range, shield: st.shield, retaliate: st.retaliate, pierce: st.pierce, conditions: st.conditions.map(c => c.toLowerCase()) } : null,
        controller: f.kind === 'monster' ? null : (heroOf(s, f.kind === 'hero' ? f.id : f.owner ?? '')?.seat ?? null) };
    });
    const monsterClasses = Object.entries(s.monsterDecks)
      .filter(([classId]) => s.figures.some(f => f.kind === 'monster' && f.classId === classId && visible(s, f)))
      .map(([classId, deck]) => {
        const card = deck.current !== null ? content.monsterCards.get(deck.current) : undefined;
        const normal = stats(s, classId, false); const elite = stats(s, classId, true);
        const hasElite = s.figures.some(f => f.kind === 'monster' && f.classId === classId && f.elite);
        const hasNormal = s.figures.some(f => f.kind === 'monster' && f.classId === classId && !f.elite);
        return {
          classId, name: monsterName(classId), normal: statLine(normal), elite: statLine(elite), hasElite, hasNormal,
          card: card ? { initiative: card.initiative, lines: monsterCardLines(card, hasNormal ? normal : elite, hasNormal && hasElite ? elite : null), deltas: monsterCardDeltas(card), shuffle: card.shuffle } : null,
          draw: deck.draw.length, discard: deck.discard.length,
        };
      });
    const hiddenMonsters = s.figures.filter(f => f.alive && f.kind === 'monster' && !shown(s, f.room)).length;
    const name = (e: OrderEntry) => (e.kind === 'hero' ? heroOf(s, e.id)!.member.name : monsterName(e.classId));
    return {
      revision, seat, scenarioId: s.scenarioId, title: s.title, players: s.players, level: s.level, round: s.round, phase: s.phase, result: s.result,
      objectives: { win: scenario.winObjectives, lose: scenario.loseObjectives },
      board: {
        rooms: scenario.rooms.map(r => ({ id: r.id, name: r.name, revealed: shown(s, r.id), tiles: r.tiles, walls: r.walls })),
        props: s.props.filter(p => !p.gone && (shown(s, p.room) || p.kind === 'door' || roomsAt(p.hex).some(r => shown(s, r)))),
        starts: s.round === 1 && s.phase === 'select' ? scenario.starts.slice(0, s.players) : [],
      },
      figures, heroes, monsterClasses, hiddenMonsters,
      order: s.order.map((e, i) => ({ ...e, name: name(e), current: s.phase === 'turns' && i === s.turn, done: s.phase === 'turns' && i < s.turn })),
      current: entry ? { ...entry, name: name(entry) } : null,
      elements: s.elements,
      monsterModifiers: { draw: s.monsterModifiers.draw.length, discard: s.monsterModifiers.discard, reshuffle: s.monsterModifiers.reshuffle },
      lastDraw: s.lastDraw, proposal: s.proposal,
      log: history.map((h, i) => ({ revision: i, text: h.event ?? '', active: active.has(i) })),
    };
  }

  return { initial, apply, replay, view, steps };
}

export type Rules = ReturnType<typeof createRules>;
export type PlayView = ReturnType<Rules['view']>;
export type HeroView = PlayView['heroes'][number];
export type FigureView = PlayView['figures'][number];
export type { CardFace };
