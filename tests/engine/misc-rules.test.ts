// Smaller rules the character cards lean on: Hatchet's Favorite token (kept on a card, thrown to a target with a ranged
// attack, left where its target died, returned by looting that hex), +attack per negative condition, moves that ignore
// difficult terrain, retaliate experience and the like. The cards are made up (the same mechanics, original wording),
// written as Secretariat action trees so they go through the reader real cards do. Headless.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexKey, type Hex } from '../../src/hex';
import { offsetToHex, type Card, type Fixture, type FixtureFigure } from '../../src/engine/fixture';
import { readHalf, type HeroAct } from '../../src/engine/hero-read';
import type { Choice } from '../../src/engine/hero-turn';
import type { GAction } from '../../src/import/ghs';
import { cardId, offer, onHeroTurn, table } from './helpers';

const say = (text: string, ...subs: GAction[]): GAction => ({ type: 'custom', value: '', text, ...(subs.length ? { subActions: subs } : {}) });
const melee = (n: number, ...subs: GAction[]): GAction => ({ type: 'attack', value: n, subActions: subs });
const shoot = (n: number, range: number, ...subs: GAction[]): GAction => ({ type: 'attack', value: n, subActions: [{ type: 'range', value: range }, ...subs] });
const move = (n: number, ...subs: GAction[]): GAction => ({ type: 'move', value: n, ...(subs.length ? { subActions: subs } : {}) });
const half = (text: string, actions: GAction[], extra: Record<string, unknown> = {}) => ({ text, actions, ...extra });

const FAV = 'Place one of your character tokens on this card. You may add +3 Attack to any of your ranged attacks by moving the token from this card to the target after the attack ability is resolved. When the target dies, place the token on the hex in which it died. If you loot that hex, return the token to this card.';
const cards: Card[] = [
  { id: 'mc-fav', name: 'Keepsake', initiative: 20, top: half('A token on the card.', [say(FAV)], { active: 'Persistent' }), bottom: half('Move 1', [move(1)]) },
  { id: 'mc-bow', name: 'Longbow', initiative: 21, top: half('Move 1', [move(1)]), bottom: half('Ranged attack 2.', [shoot(2, 4)]) },
  { id: 'mc-retrieve', name: 'Fetch', initiative: 22, top: half('Attack; take the token back.', [melee(2), say('If the target has your Favorite token, return the token to its card.')]), bottom: half('Move 1', [move(1)]) },
  { id: 'mc-follow', name: 'Follow', initiative: 23, top: half('Attack more against the target with the token.', [shoot(2, 4), say('Add +2 Attack and gain Experience if the target has your Favorite token.')]), bottom: half('Move 1', [move(1)]) },
  { id: 'mc-venom', name: 'Venom', initiative: 24, top: half('More for each condition.', [shoot(2, 4), say('Add +1 Attack for each negative condition the target has.')]), bottom: half('Move 1', [move(1)]) },
  { id: 'mc-edge', name: 'Edge', initiative: 25, top: half('More against a afflicted target.', [shoot(2, 4), say('Add +3 Attack if the target has a negative condition.')]), bottom: half('Move 1', [move(1)]) },
  { id: 'mc-wall', name: 'Wallop', initiative: 26, top: half('More and experience against a target by a wall.', [melee(2), say('Add +2 Attack and gain Experience if the target is adjacent to a wall.')]), bottom: half('Move 1', [move(1)]) },
  { id: 'mc-crash', name: 'Crash', initiative: 27, top: half('The next two attacks on wall-side targets gain 2.', [say('On your next two attacks targeting enemies adjacent to a wall, add +2 Attack.')], { active: 'Round' }), bottom: half('Move 1', [move(1)]) },
  { id: 'mc-eye', name: 'Eye', initiative: 28, top: half('Shield and retaliate; experience for the first retaliation.', [{ type: 'shield', value: 1 }, { type: 'grid', value: 1, subActions: [{ type: 'retaliate', value: 1 }, say('Gain Experience the next time you retaliate this round.')] }], { active: 'Round' }), bottom: half('Move 1', [move(1)]) },
  { id: 'mc-boots', name: 'Boots', initiative: 29, top: half('Attack 1', [melee(1)]), bottom: half('Move 3 over rough ground.', [move(3, say('This movement is unaffected by difficult terrain.'))]) },
  { id: 'mc-jab', name: 'Jab', initiative: 91, top: half('Attack 1', [melee(1)]), bottom: half('Attack 1', [melee(1)]) },
  { id: 'mc-pause', name: 'Pause', initiative: 90, top: half('Attack 1', [melee(1)]), bottom: half('Move 1', [move(1)]) },
];
const hero = (id: string, name: string, seat: number, at: [number, number], extra: Partial<FixtureFigure> = {}): FixtureFigure => ({ id, name, kind: 'hero', seat, at, hp: 12, maxHp: 12, initiative: 30, look: 'knight', ...extra });
const hound = (n: number, at: [number, number], extra: Partial<FixtureFigure> = {}): FixtureFigure => ({ id: `hound-${n}`, name: `Gravel Hound ${n}`, kind: 'monster', group: 'Gravel Hound', standee: n, at, hp: 40, initiative: 44, look: 'orc', ...extra });
const arena = (figures?: FixtureFigure[], map?: string[]): Fixture => ({
  schema: 1, id: 'misc-rules', title: 'Misc', category: 'Character turns', look: 'knight', heroes: 'auto', cards,
  map: map ?? Array.from({ length: 7 }, () => Array(12).fill('.').join(' ')),
  figures: figures ?? [hero('rope', 'Ropewright', 1, [2, 3]), hero('scribe', 'Ember Scribe', 2, [2, 5]), hound(1, [6, 3]), hound(2, [7, 4], { hp: 3 }), hound(3, [9, 3])],
  hands: { rope: { hand: cards.map(c => c.id) }, scribe: { hand: ['mc-pause', ...cards.map(c => c.id).filter(c => c !== 'mc-pause')] } },
});
type T = ReturnType<typeof table>;
const rig = (t: T) => { const s = t.state(); for (const h of s.heroes) h.deck.draw = Array(20).fill('+0'); s.monsterModifiers.draw = Array(20).fill('+0'); return t; };
const play = (keys: [string, string], figures?: FixtureFigure[], map?: string[]) => rig(onHeroTurn(table(arena(figures, map)), 'rope', keys));
const use = (t: T, key: string, h: 'top' | 'bottom') => t.act({ type: 'use', card: cardId(t, key), half: h }, 0);
const rope = (t: T) => t.state().heroes.find(h => h.id === 'rope')!;
const choice = <K extends Choice['kind']>(t: T, kind: K) => {
  const c = offer(t)?.choice;
  assert.equal(c?.kind, kind, `the table asks for ${kind}, not ${c?.kind}`);
  return c as Extract<Choice, { kind: K }>;
};
const shot = (t: T, targets: string[], favorite?: boolean) => t.act({ type: 'hero', step: { kind: 'attack', targets, ...(favorite ? { favorite } : {}) } }, 1);
const same = (a: Hex, b: Hex) => hexKey(a) === hexKey(b);
const at = (col: number, row: number) => offsetToHex(col, row);
const readOf = (t: T, key: string, h: 'top' | 'bottom') => readHalf(t.content.cards.get(cardId(t, key))![h]);
void at;

test('favorite: the sentences read as a rule on the card and flags on the attacks', () => {
  const t = play(['mc-fav', 'mc-bow']);
  const fav = readOf(t, 'mc-fav', 'top');
  assert.deepEqual(fav.acts.map(a => a.kind), ['rule']);
  assert.deepEqual((fav.acts[0] as Extract<HeroAct, { kind: 'rule' }>).rule, { kind: 'favorite', count: null, attack: 3 });
  assert.ok(fav.items.every(i => i.auto));
  const ret = readOf(t, 'mc-retrieve', 'top').acts[0] as Extract<HeroAct, { kind: 'attack' }>;
  assert.equal(ret.map?.favorite, 'return');
  const fol = readOf(t, 'mc-follow', 'top').acts[0] as Extract<HeroAct, { kind: 'attack' }>;
  assert.deepEqual(fol.map?.favorite, { attack: 2, xp: 1 });
  assert.ok(readOf(t, 'mc-retrieve', 'top').items.every(i => i.auto) && readOf(t, 'mc-follow', 'top').items.every(i => i.auto));
});

test('favorite: playing the card puts the token on it; a ranged attack on one target may carry it for +3, and the token stays on the target', () => {
  const t = play(['mc-fav', 'mc-bow']);
  use(t, 'mc-fav', 'top');
  assert.deepEqual(rope(t).favorite, { card: cardId(t, 'mc-fav'), at: 'card' });
  use(t, 'mc-bow', 'bottom');
  const c = choice(t, 'attack');
  assert.equal(c.favorite, 3, 'the table offers the token');
  assert.throws(() => shot(t, ['hound-1', 'hound-2'], true), /1 to 1 target/);
  const hp = t.fig('hound-1').hp;
  shot(t, ['hound-1'], true);
  assert.equal(t.fig('hound-1').hp, hp - 5, 'attack 2 and the token\'s 3');
  assert.deepEqual(rope(t).favorite, { card: cardId(t, 'mc-fav'), at: 'figure', id: 'hound-1' });
});

test('favorite: an attack without the token is unchanged, and a melee attack cannot carry it', () => {
  const t = play(['mc-fav', 'mc-bow']);
  use(t, 'mc-fav', 'top');
  use(t, 'mc-bow', 'bottom');
  const hp = t.fig('hound-1').hp;
  shot(t, ['hound-1']);
  assert.equal(t.fig('hound-1').hp, hp - 2);
  assert.equal(rope(t).favorite?.at, 'card');
  const u = play(['mc-fav', 'mc-pause']);
  use(u, 'mc-fav', 'top');
  use(u, 'mc-pause', 'bottom');
  assert.equal(offer(u)?.choice?.kind, 'move', 'no attack in the way');
});

test('favorite: a kill leaves the token on the hex; looting that hex returns it to the card', () => {
  const t = play(['mc-fav', 'mc-bow'], [hero('rope', 'Ropewright', 1, [2, 3]), hero('scribe', 'Ember Scribe', 2, [2, 5]), hound(2, [4, 3], { hp: 3 }), hound(3, [9, 3])]);
  use(t, 'mc-fav', 'top');
  use(t, 'mc-bow', 'bottom');
  const where = t.fig('hound-2').hex;
  shot(t, ['hound-2'], true);
  assert.equal(t.fig('hound-2').alive, false);
  assert.deepEqual(rope(t).favorite, { card: cardId(t, 'mc-fav'), at: 'hex', hex: where });
  const coin = t.state().props.find(p => !p.gone && p.kind === 'loot' && same(p.hex, where))!;
  assert.ok(coin, 'a money token lies where it died');
  t.act({ type: 'loot', figure: 'rope', prop: coin.id });
  assert.deepEqual(rope(t).favorite, { card: cardId(t, 'mc-fav'), at: 'card' });
});

test('favorite: a token on a target that another figure kills lies where it fell, and looting that hex brings it home', () => {
  const t = play(['mc-fav', 'mc-bow']);
  use(t, 'mc-fav', 'top');
  use(t, 'mc-bow', 'bottom');
  shot(t, ['hound-1'], true);
  const where = t.fig('hound-1').hex;
  t.act({ type: 'hp', figure: 'hound-1', delta: -99, reason: 'the scribe finishes it' });
  assert.equal(t.fig('hound-1').alive, false);
  const coin = t.state().props.find(p => !p.gone && p.kind === 'loot' && same(p.hex, where))!;
  assert.ok(coin);
  t.act({ type: 'loot', figure: 'rope', prop: coin.id });
  assert.deepEqual(rope(t).favorite, { card: cardId(t, 'mc-fav'), at: 'card' });
});

test('retrieval and follow through: against the target that has the token', () => {
  const t = play(['mc-follow', 'mc-pause']);
  const r = rope(t); r.active.push(cardId(t, 'mc-fav')); r.hand = r.hand.filter(c => c !== cardId(t, 'mc-fav'));
  r.favorite = { card: cardId(t, 'mc-fav'), at: 'figure', id: 'hound-1' };
  use(t, 'mc-follow', 'top');
  const xp = rope(t).xp; const hp = t.fig('hound-1').hp;
  shot(t, ['hound-1']);
  assert.equal(t.fig('hound-1').hp, hp - 4, '2 and 2 more against the target with the token');
  assert.equal(rope(t).xp, xp + 1);
  assert.equal(rope(t).favorite?.at, 'figure', 'follow through leaves the token where it is');
  // Against another target it adds nothing.
  const u = play(['mc-follow', 'mc-pause'], [hero('rope', 'Ropewright', 1, [2, 3]), hero('scribe', 'Ember Scribe', 2, [2, 5]), hound(1, [6, 3]), hound(3, [4, 2])]);
  const q = rope(u); q.active.push(cardId(u, 'mc-fav')); q.favorite = { card: cardId(u, 'mc-fav'), at: 'figure', id: 'hound-1' };
  use(u, 'mc-follow', 'top');
  const hp2 = u.fig('hound-3').hp;
  shot(u, ['hound-3']);
  assert.equal(u.fig('hound-3').hp, hp2 - 2);
  // Retrieval takes the token back.
  const v = play(['mc-retrieve', 'mc-pause'], [hero('rope', 'Ropewright', 1, [2, 3]), hero('scribe', 'Ember Scribe', 2, [2, 5]), hound(1, [3, 3]), hound(3, [9, 3])]);
  const w = rope(v); w.active.push(cardId(v, 'mc-fav')); w.favorite = { card: cardId(v, 'mc-fav'), at: 'figure', id: 'hound-1' };
  use(v, 'mc-retrieve', 'top');
  shot(v, ['hound-1']);
  assert.equal(rope(v).favorite?.at, 'card');
});

test('favorite: the token is gone when its card leaves play', () => {
  const t = play(['mc-follow', 'mc-pause']);
  const r = rope(t); r.favorite = { card: cardId(t, 'mc-fav'), at: 'figure', id: 'hound-1' };
  use(t, 'mc-follow', 'top');
  const hp = t.fig('hound-1').hp;
  shot(t, ['hound-1']);
  assert.equal(t.fig('hound-1').hp, hp - 2, 'no card in play, no bonus');
  assert.equal(rope(t).favorite, undefined);
});

test('+attack for each negative condition (or once, if any), and a spot by a wall', () => {
  const t = play(['mc-venom', 'mc-pause']);
  t.act({ type: 'condition', figure: 'hound-1', condition: 'poison', on: true });
  t.act({ type: 'condition', figure: 'hound-1', condition: 'wound', on: true });
  use(t, 'mc-venom', 'top');
  const hp = t.fig('hound-1').hp;
  shot(t, ['hound-1']);
  assert.equal(t.fig('hound-1').hp, hp - 2 - 2 - 1, 'attack 2, +1 for each of two conditions, +1 poison');
  const u = play(['mc-edge', 'mc-pause']);
  u.act({ type: 'condition', figure: 'hound-1', condition: 'poison', on: true });
  u.act({ type: 'condition', figure: 'hound-1', condition: 'wound', on: true });
  use(u, 'mc-edge', 'top');
  const hp2 = u.fig('hound-1').hp;
  shot(u, ['hound-1']);
  assert.equal(u.fig('hound-1').hp, hp2 - 2 - 3 - 1, 'once, however many conditions');
  const w = play(['mc-wall', 'mc-pause'], [hero('rope', 'Ropewright', 1, [10, 3]), hound(1, [11, 3]), hound(2, [9, 3])]);
  use(w, 'mc-wall', 'top');
  const xp = rope(w).xp; const hp3 = w.fig('hound-1').hp;
  shot(w, ['hound-1']);
  assert.equal(w.fig('hound-1').hp, hp3 - 4, 'a hex at the edge of the map shares a border with a wall');
  assert.equal(rope(w).xp, xp + 1);
  const v = play(['mc-wall', 'mc-pause'], [hero('rope', 'Ropewright', 1, [4, 3]), hound(2, [5, 3])]);
  use(v, 'mc-wall', 'top');
  const hp4 = v.fig('hound-2').hp;
  shot(v, ['hound-2']);
  assert.equal(v.fig('hound-2').hp, hp4 - 2, 'in the open floor nothing is added');
});

test('a bonus for the next attacks on enemies adjacent to a wall', () => {
  // Crash plays first (its bonus is in play); the next attack is against a hound by the edge of the map, then one in the open.
  const t = play(['mc-crash', 'mc-jab'], [hero('rope', 'Ropewright', 1, [10, 3]), hound(1, [11, 3]), hound(2, [9, 3])]);
  use(t, 'mc-crash', 'top');
  use(t, 'mc-jab', 'bottom');
  assert.equal(choice(t, 'attack').value, 1, 'the bonus is checked per target');
  const hp = t.fig('hound-1').hp;
  shot(t, ['hound-1']);
  assert.equal(t.fig('hound-1').hp, hp - 3, 'attack 1 and 2 for a target by a wall');
  const u = play(['mc-crash', 'mc-jab'], [hero('rope', 'Ropewright', 1, [4, 3]), hound(2, [5, 3])]);
  use(u, 'mc-crash', 'top');
  use(u, 'mc-jab', 'bottom');
  const hp2 = u.fig('hound-2').hp;
  shot(u, ['hound-2']);
  assert.equal(u.fig('hound-2').hp, hp2 - 1, 'none in the open');
});

test('retaliate: the next time the character retaliates this round brings experience, once', () => {
  const t = play(['mc-eye', 'mc-pause'], [hero('rope', 'Ropewright', 1, [4, 3]), hound(1, [5, 3]), hound(2, [3, 3])]);
  use(t, 'mc-eye', 'top');
  const xp = rope(t).xp;
  t.act({ type: 'attack', attacker: 'hound-1', target: 'rope', value: 3 });
  assert.equal(rope(t).xp, xp + 1, 'retaliating the first time');
  t.act({ type: 'attack', attacker: 'hound-2', target: 'rope', value: 3 });
  assert.equal(rope(t).xp, xp + 1, 'and only the first time');
});

test('a move unaffected by difficult terrain pays one point a hex', () => {
  const marks: Record<string, string> = {};
  for (const c of [3, 4, 5]) marks[`${c},3`] = ':';
  const map = Array.from({ length: 7 }, (_, r) => Array.from({ length: 12 }, (_, c) => marks[`${c},${r}`] ?? '.').join(' '));
  const figures = [hero('rope', 'Ropewright', 1, [2, 3]), hound(1, [10, 6])];
  const t = play(['mc-pause', 'mc-boots'], figures, map);
  use(t, 'mc-boots', 'bottom');
  const reach = choice(t, 'move').hexes;
  assert.ok(reach.some(h => same(h.hex, at(5, 3))), 'three hexes of rough ground cost three');
  const u = play(['mc-pause', 'mc-fav'], figures, map);
  use(u, 'mc-fav', 'bottom');
  const normal = choice(u, 'move');
  assert.equal(normal.value, 1);
  assert.ok(!normal.hexes.some(h => same(h.hex, at(5, 3))), 'the same ground costs double to an ordinary move');
});
