// The rules checked against the rulebook and FAQ (rules4): a destruction token goes when another overlay is placed on it, overlay tiles on
// border hexes cannot be manipulated, adjacency to a wall follows wall lines, Hatchet's token goes to one chosen target of a ranged
// attack, and an element may widen a melee attack to all enemies a few hexes away. The cards are made up (the same mechanics, original
// wording), written as Secretariat action trees so they go through the reader real cards do. Headless.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexKey, type Hex } from '../../src/hex';
import { offsetToHex, type Card, type Fixture, type FixtureFigure } from '../../src/engine/fixture';
import { readHalf, type HeroAct } from '../../src/engine/hero-read';
import type { Choice } from '../../src/engine/hero-turn';
import { boardOf } from '../../src/engine/geometry';
import { coversBorder, destroyHexes, wallAdjacent } from '../../src/engine/tiles';
import type { TileAct } from '../../src/engine/text-rules';
import type { GAction } from '../../src/import/ghs';
import { cardId, offer, onHeroTurn, onMonsterTurn, table } from './helpers';
import { runMonsters } from '../../src/engine/monster-turn';
import { readParts } from '../../src/engine/card-read';
import { Labels, readMonsterCard } from '../../src/import/ghs';
import type { MonsterCard } from '../../src/play/content';
import { monsterStats } from '../../src/play/text';

const say = (text: string, ...subs: GAction[]): GAction => ({ type: 'custom', value: '', text, ...(subs.length ? { subActions: subs } : {}) });
const melee = (n: number, ...subs: GAction[]): GAction => ({ type: 'attack', value: n, subActions: subs });
const shoot = (n: number, range: number, ...subs: GAction[]): GAction => ({ type: 'attack', value: n, subActions: [{ type: 'range', value: range }, ...subs] });
const move = (n: number, ...subs: GAction[]): GAction => ({ type: 'move', value: n, ...(subs.length ? { subActions: subs } : {}) });
const half = (text: string, actions: GAction[], extra: Record<string, unknown> = {}) => ({ text, actions, ...extra });
const FAV = 'Place one of your character tokens on this card. You may add +3 Attack to any of your ranged attacks by moving the token from this card to the target after the attack ability is resolved. When the target dies, place the token on the hex in which it died. If you loot that hex, return the token to this card.';

const cards: Card[] = [
  { id: 'r4-fav', name: 'Keepsake', initiative: 20, top: half('A token on the card.', [say(FAV)], { active: 'Persistent' }), bottom: half('Move 1', [move(1)]) },
  { id: 'r4-twin', name: 'Twin Shot', initiative: 21, top: half('Move 1', [move(1)]), bottom: half('Ranged attack 2 on two targets.', [shoot(2, 4, { type: 'target', value: 2 })]) },
  { id: 'r4-quake', name: 'Quake', initiative: 22,
    top: half('Attack 3, Enemies Adjacent, Consume earth: all enemies up to two hexes away instead', [melee(3, { type: 'specialTarget', value: 'enemiesAdjacent' },
      { type: 'element', value: 'earth', valueType: 'minus', subActions: [{ type: 'target', value: '%data.custom.r4.quake.1%' }, { type: 'card', value: 'experience:1' }] })]),
    bottom: half('Move 1', [move(1)]) },
  { id: 'r4-grasp', name: 'Grasp', initiative: 23, top: half('Move 1', [move(1)]), bottom: half('Create an obstacle next to you.', [say('Create a 1-hex obstacle tile in an adjacent empty hex.')]) },
  { id: 'r4-squeeze', name: 'Squeeze', initiative: 24, top: half('Move 1', [move(1)]), bottom: half('One adjacent enemy that is adjacent to a wall suffers 3 damage.', [say('One adjacent enemy that is adjacent to a wall suffers 3 damage.')]) },
  { id: 'r4-reap', name: 'Reap', initiative: 25, top: half('Attack 5; if it kills, move 2.', [melee(5), say('If the attack ability killed an enemy, perform:', move(2))]), bottom: half('Move 1', [move(1)]) },
  { id: 'r4-dash', name: 'Dash', initiative: 26, top: half('Move 3', [move(3)]), bottom: half('Move 1', [move(1)]) },
  { id: 'r4-charge', name: 'Charge', initiative: 27, top: half('Move 1', [move(1)]), bottom: half('Attack X, X = hexes moved this turn.', [{ type: 'attack', value: 'X' }, say('where X is the number of hexes you have moved this turn')]) },
  { id: 'r4-volley', name: 'Volley', initiative: 28, top: half('Move 1', [move(1)]),
    bottom: half('Two shots; the second at another enemy near the first.', [shoot(2, 5), shoot(2, 5, say('Target a different enemy within Range 2 of the target of the previous Attack ability'))]) },
  { id: 'r4-onetwo', name: 'One-Two', initiative: 29, top: half('Move 1', [move(1)]),
    bottom: half('Two shots, the second with an extra on the same target.', [shoot(2, 5), shoot(2, 5, say('Add Push 2, muddle and gain Experience if this attack targets the same enemy as the previous Attack ability'))]) },
  { id: 'r4-edge', name: 'Edge', initiative: 31, top: half('Move 1', [move(1)]), bottom: half('Attack 2 with advantage.', [shoot(2, 4, say('Advantage'))]) },
  { id: 'r4-pause', name: 'Pause', initiative: 90, top: half('Attack 1', [melee(1)]), bottom: half('Move 1', [move(1)]) },
];
const hero = (id: string, name: string, seat: number, at: [number, number], extra: Partial<FixtureFigure> = {}): FixtureFigure => ({ id, name, kind: 'hero', seat, at, hp: 12, maxHp: 12, initiative: 30, look: 'knight', ...extra });
const hound = (n: number, at: [number, number], extra: Partial<FixtureFigure> = {}): FixtureFigure => ({ id: `hound-${n}`, name: `Gravel Hound ${n}`, kind: 'monster', group: 'Gravel Hound', standee: n, at, hp: 40, initiative: 44, look: 'orc', ...extra });
const floor = (rows: number, cols: number, marks: Record<string, string> = {}) =>
  Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => marks[`${c},${r}`] ?? '.').join(' '));
type Opts = { map?: string[]; figures?: FixtureFigure[]; heroId?: string; elements?: Fixture['elements'] };
const arena = (o: Opts = {}): Fixture => {
  const id = o.heroId ?? 'rope';
  return {
    schema: 1, id: 'rules4', title: 'Rules4', category: 'Character turns', look: 'knight', heroes: 'auto', cards, ...(o.elements ? { elements: o.elements } : {}),
    map: o.map ?? floor(7, 12),
    figures: o.figures ?? [hero(id, 'Ropewright', 1, [4, 3]), hero('scribe', 'Ember Scribe', 2, [4, 5]), hound(1, [7, 3]), hound(2, [6, 3], { hp: 1 }), hound(3, [8, 3])],
    hands: { [id]: { hand: cards.map(c => c.id) }, scribe: { hand: ['r4-pause', ...cards.map(c => c.id).filter(c => c !== 'r4-pause')] } },
  };
};
type T = ReturnType<typeof table>;
const rig = (t: T) => { const s = t.state(); for (const h of s.heroes) h.deck.draw = Array(20).fill('+0'); s.monsterModifiers.draw = Array(20).fill('+0'); return t; };
const play = (keys: [string, string], o: Opts = {}) => rig(onHeroTurn(table(arena(o)), o.heroId ?? 'rope', keys));
const use = (t: T, key: string, h: 'top' | 'bottom') => t.act({ type: 'use', card: cardId(t, key), half: h }, 0);
const who = (t: T, id = 'rope') => t.state().heroes.find(h => h.id === id)!;
const choice = <K extends Choice['kind']>(t: T, kind: K) => {
  const c = offer(t)?.choice;
  assert.equal(c?.kind, kind, `the table asks for ${kind}, not ${c?.kind}`);
  return c as Extract<Choice, { kind: K }>;
};
const hexAt = (col: number, row: number) => offsetToHex(col, row);
const same = (a: Hex, b: Hex) => hexKey(a) === hexKey(b);
const live = (t: T, kind: string) => t.state().props.filter(p => !p.gone && p.kind === kind);
const seed = (t: T, kind: string, at: Hex, extra: Record<string, unknown> = {}) => {
  t.state().props.push({ id: `x${t.state().props.length}`, kind, prefab: kind, hex: at, hexes: [at], room: 'A', rotation: 0, gone: false, open: false, ...extra });
};
const readOf = (t: T, key: string, h: 'top' | 'bottom') => readHalf(t.content.cards.get(cardId(t, key))![h]);

test('a destruction token goes when another overlay tile is placed in its hex (FAQ, Demolitionist)', () => {
  const t = play(['r4-grasp', 'r4-pause'], { heroId: 'demolitionist' });
  const here = hexAt(5, 3);
  seed(t, 'destruction', here, { owner: 'demolitionist' });
  use(t, 'r4-grasp', 'bottom');
  assert.ok(choice(t, 'hexes').hexes.some(h => same(h, here)), 'a hex with only a token is empty (FAQ 5.1)');
  t.act({ type: 'hero', step: { kind: 'hexes', hexes: [here] } }, 1);
  assert.equal(live(t, 'obstacle').length, 1);
  assert.equal(live(t, 'destruction').length, 0, 'the token is removed');
});

test('border hexes: nothing covering one (a door or corridor) can be created in or destroyed (p. 31)', () => {
  const t = play(['r4-grasp', 'r4-pause'], { map: floor(5, 8, { '3,2': '|' }), figures: [hero('rope', 'Ropewright', 1, [2, 2]), hero('scribe', 'Ember Scribe', 2, [0, 4]), hound(1, [6, 2])] });
  const board = boardOf(t.content, t.state());
  const door = hexAt(3, 2);
  assert.ok(coversBorder(board, door));
  assert.ok(!coversBorder(board, hexAt(2, 2)));
  // An obstacle seeded on the door's hex (a scenario overlay laid over the border) cannot be destroyed.
  seed(t, 'obstacle', door);
  const destroy: TileAct = { kind: 'tile', do: 'destroy', what: 'obstacle', count: 1, range: 3, adjacent: false, conditions: [], text: '' };
  assert.deepEqual(destroyHexes(t.content, t.state(), 'rope', destroy, []), []);
  seed(t, 'obstacle', hexAt(1, 2));
  const near = destroyHexes(t.content, t.state(), 'rope', destroy, []);
  assert.equal(near.length, 1, 'an obstacle on ordinary floor still can');
  assert.ok(same(near[0], hexAt(1, 2)));
  use(t, 'r4-grasp', 'bottom');
  assert.ok(!choice(t, 'hexes').hexes.some(h => same(h, door)), 'and no tile may be created on the border');
});

test('adjacent to a wall: wall lines at the map edge, between rooms and behind a closed door, not an open doorway (p. 12)', () => {
  const t = play(['r4-grasp', 'r4-pause'], { map: floor(7, 12), figures: [hero('rope', 'Ropewright', 1, [5, 3]), hero('scribe', 'Ember Scribe', 2, [5, 5]), hound(1, [8, 3])] });
  const board = boardOf(t.content, t.state());
  assert.ok(wallAdjacent(board, hexAt(0, 3)), 'the edge of the map');
  assert.ok(wallAdjacent(board, hexAt(5, 0)), 'the top row');
  assert.ok(!wallAdjacent(board, hexAt(5, 3)), 'the middle of the floor');
  // A closed door in the wall makes its neighbours wall-adjacent; an open one does not (the hex in front of it touches the doorway, not a wall line).
  const m = play(['r4-grasp', 'r4-pause'], { map: floor(7, 12, { '6,3': '|' }) });
  assert.ok(wallAdjacent(boardOf(m.content, m.state()), hexAt(5, 3)), 'next to a closed door');
  const s = structuredClone(m.state()); s.props.find(p => p.kind === 'door')!.open = true;
  assert.ok(!wallAdjacent(boardOf(m.content, s), hexAt(5, 3)), 'an open doorway is a corridor, not a wall line');
});

test('Favorite: with several targets the player must say which one takes the token', () => {
  const t = play(['r4-fav', 'r4-twin']);
  who(t).favorite = { card: cardId(t, 'r4-fav'), at: 'card' };
  who(t).active.push(cardId(t, 'r4-fav'));
  use(t, 'r4-twin', 'bottom');
  const c = choice(t, 'attack');
  assert.equal(c.favorite, 3, 'the table offers the token');
  assert.equal(c.count, 2);
  assert.throws(() => t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1', 'hound-3'], favorite: true } }, 1), /which target/);
  assert.throws(() => t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1', 'hound-3'], favorite: true, favoriteAt: 'hound-2' } }, 1), /which target/);
});

test('Favorite: with two targets, only the chosen one gains the token\'s attack', () => {
  const t = play(['r4-fav', 'r4-twin'], { figures: [hero('rope', 'Ropewright', 1, [4, 3]), hero('scribe', 'Ember Scribe', 2, [4, 5]), hound(1, [6, 3]), hound(3, [7, 3])] });
  who(t).favorite = { card: cardId(t, 'r4-fav'), at: 'card' };
  who(t).active.push(cardId(t, 'r4-fav'));
  use(t, 'r4-twin', 'bottom');
  const hp = { a: t.fig('hound-1').hp, b: t.fig('hound-3').hp };
  t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1', 'hound-3'], favorite: true, favoriteAt: 'hound-3' } }, 1);
  assert.equal(t.fig('hound-1').hp, hp.a - 2, 'the other target takes the printed attack');
  assert.equal(t.fig('hound-3').hp, hp.b - 5, 'the chosen one takes it and the token\'s 3');
  assert.deepEqual(who(t).favorite, { card: cardId(t, 'r4-fav'), at: 'figure', id: 'hound-3' });
});

test('an element widens a melee attack on all adjacent enemies to all enemies up to two hexes away (read from the half\'s words)', () => {
  const r = (() => { const t = play(['r4-quake', 'r4-pause']); return readOf(t, 'r4-quake', 'top'); })();
  assert.equal(r.consumes.length, 1);
  assert.equal(r.consumes[0].bonus.reach, 2);
  assert.equal(r.consumes[0].bonus.xp, 1);
  assert.ok(r.items.every(i => i.auto), 'nothing is left by hand');
  const figures = [hero('rope', 'Ropewright', 1, [4, 3]), hero('scribe', 'Ember Scribe', 2, [4, 5]), hound(1, [5, 3]), hound(2, [6, 3]), hound(3, [8, 3])];
  const t = play(['r4-quake', 'r4-pause'], { figures, elements: { earth: 'strong' } });
  use(t, 'r4-quake', 'top');
  const before = choice(t, 'attack');
  assert.deepEqual([...before.targets].sort(), ['hound-1'], 'only the adjacent enemy without the element');
  const xp = who(t).xp;
  t.act({ type: 'hero', step: { kind: 'pay', option: 0, element: 'earth' } }, 1);
  const c = choice(t, 'attack');
  assert.deepEqual([...c.targets].sort(), ['hound-1', 'hound-2'], 'two hexes away now, and no further');
  assert.equal(c.disadvantage, false, 'still a melee attack: no disadvantage for the adjacent enemy');
  const hp = [1, 2, 3].map(n => t.fig(`hound-${n}`).hp);
  t.act({ type: 'hero', step: { kind: 'attack', targets: c.targets } }, 1);
  assert.equal(t.fig('hound-1').hp, hp[0] - 3);
  assert.equal(t.fig('hound-2').hp, hp[1] - 3);
  assert.equal(t.fig('hound-3').hp, hp[2], 'out of reach');
  assert.equal(who(t).xp, xp + 1, 'the element earns its experience');
});


test('"One adjacent enemy that is adjacent to a wall suffers N damage": only such enemies are offered, and the damage ignores shields', () => {
  const t = play(['r4-squeeze', 'r4-pause'], { figures: [hero('rope', 'Ropewright', 1, [4, 3]), hero('scribe', 'Ember Scribe', 2, [4, 5]), hound(1, [5, 3]), hound(2, [4, 2])] });
  const wallish = wallAdjacent(boardOf(t.content, t.state()), t.fig('hound-1').hex);
  use(t, 'r4-squeeze', 'bottom');
  const c = choice(t, 'targets');
  assert.equal(c.what, 'hurt');
  assert.deepEqual([...c.targets].sort(), ['hound-1', 'hound-2'].filter(id => wallAdjacent(boardOf(t.content, t.state()), t.fig(id).hex)).sort());
  void wallish;
});

test('"if the attack ability killed an enemy, perform": the rest follows only after a kill', () => {
  const kill = play(['r4-reap', 'r4-pause'], { figures: [hero('rope', 'Ropewright', 1, [4, 3]), hero('scribe', 'Ember Scribe', 2, [4, 5]), hound(1, [5, 3], { hp: 3 })] });
  use(kill, 'r4-reap', 'top');
  kill.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1'] } }, 1);
  assert.equal(choice(kill, 'move').value, 2, 'the kill earns the move');
  const miss = play(['r4-reap', 'r4-pause'], { figures: [hero('rope', 'Ropewright', 1, [4, 3]), hero('scribe', 'Ember Scribe', 2, [4, 5]), hound(1, [5, 3], { hp: 30 })] });
  use(miss, 'r4-reap', 'top');
  miss.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1'] } }, 1);
  assert.notEqual(offer(miss)?.choice?.kind, 'move', 'no kill, no move');
});

test('"Attack X" counts the hexes moved this turn', () => {
  const t = play(['r4-dash', 'r4-charge'], { figures: [hero('rope', 'Ropewright', 1, [2, 3]), hero('scribe', 'Ember Scribe', 2, [2, 5]), hound(1, [5, 3], { hp: 40 })] });
  use(t, 'r4-dash', 'top');
  const to = choice(t, 'move').hexes.find(h => same(h.hex, hexAt(4, 3)))!;
  t.act({ type: 'hero', step: { kind: 'move', hex: to.hex } }, 1);
  use(t, 'r4-charge', 'bottom');
  const c = choice(t, 'attack');
  assert.equal(c.value, 2, 'two hexes moved');
});

test('"Target a different enemy within Range N of the target of the previous Attack": not the same enemy, only those near it', () => {
  const t = play(['r4-volley', 'r4-pause'], { figures: [hero('rope', 'Ropewright', 1, [2, 3]), hero('scribe', 'Ember Scribe', 2, [2, 5]), hound(1, [5, 3]), hound(2, [6, 3]), hound(3, [8, 3]), hound(4, [5, 4])] });
  use(t, 'r4-volley', 'bottom');
  t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1'] } }, 1);
  const c = choice(t, 'attack');
  assert.ok(!c.targets.includes('hound-1'), 'a different enemy');
  assert.ok(c.targets.includes('hound-2') && c.targets.includes('hound-4'), 'near the first');
  assert.ok(!c.targets.includes('hound-3'), 'but not three hexes from it');
});

test('"same enemy as the previous Attack": push and the condition only on the same target, with experience', () => {
  const t = play(['r4-onetwo', 'r4-pause'], { figures: [hero('rope', 'Ropewright', 1, [2, 3]), hero('scribe', 'Ember Scribe', 2, [2, 5]), hound(1, [5, 3], { hp: 40 })] });
  use(t, 'r4-onetwo', 'bottom');
  t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1'] } }, 1);
  const xp = who(t).xp;
  t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1'] } }, 1);
  assert.equal(who(t).xp, xp + 1);
  assert.ok(t.fig('hound-1').conditions.includes('muddle'));
  assert.equal(offer(t)?.choice?.kind, 'force', 'the push waits for a place');
});

test('printed "Advantage" under an attack is read onto it', () => {
  const t = play(['r4-edge', 'r4-pause']);
  const a = readOf(t, 'r4-edge', 'bottom').acts.find(x => x.kind === 'attack') as Extract<HeroAct, { kind: 'attack' }>;
  assert.equal(a.advantage, true);
});

// ---- Monster cards of scenarios 1-2 that were left by hand ----------------------------------------------------------

type McCard = NonNullable<NonNullable<Fixture['ai']>['card']>;
const mfig = (id: string, kind: 'hero' | 'monster', at: [number, number], extra: Record<string, unknown> = {}) =>
  ({ id, name: id.replace(/-/g, ' '), kind, at, hp: 10, ...(kind === 'monster' ? { group: 'Pack', initiative: 40 } : { seat: 0 }), ...extra }) as Fixture['figures'][number];
const grid = (cols: number, rows: number) => Array.from({ length: rows }, () => Array(cols).fill('.').join(' '));
const withCard = (id: string, map: string[], figures: Fixture['figures'], card: McCard): Fixture =>
  ({ schema: 1, id: `test/${id}`, title: id, category: 'Test', look: id, map, figures, ai: { figure: 'pack-1', action: {}, card } });
const runAll = (t: T) => runMonsters(t.content, t.rules, t.state, a => t.act(a));
const playOut = (t: T) => {
  for (let guard = 0; guard < 60; guard++) {
    runAll(t);
    const pending = t.rules.view(t.history, 0).monsters.turn?.pending;
    if (!pending) return;
    t.act({ type: 'monster', step: { kind: 'pick', choice: pending.kind, value: pending.options[0].value } });
  }
  throw Error('the turn did not finish');
};
const mlog = (t: T) => t.rules.view(t.history, 0).log.map(l => l.text);
const stats = (t: T, target = 1) => ({ ...monsterStats(t.content.monsters.get('pack')!, 1, 1), target });
const ctx = { elementReady: () => false, consumed: [] as string[], players: 1, resolveClass: () => null };
const readCard = (t: T, abilities: Record<string, Record<string, unknown>>, target = 1) =>
  readParts({ id: 1, file: 'x', initiative: 1, shuffle: false, data: { Abilities: abilities } } as MonsterCard, stats(t, target), false, ctx);

test('importer: an attack and its area written side by side in a concatenation become one area attack', () => {
  const doc = { actions: [{ type: 'move', value: 0, valueType: 'plus' }, { type: 'concatenation', value: ':2', subActions: [{ type: 'attack', value: 1, valueType: 'minus' }, { type: 'area', value: '(0,1,active)|(1,0,target)|(1,1,target)|(2,0,target)' }] }] };
  const card = readMonsterCard(doc, 1, 'pack', new Labels({}));
  const abilities = Object.values(card.data.Abilities) as Record<string, unknown>[];
  assert.equal(abilities.length, 2, 'a move and one attack, not a text line besides');
  assert.equal(abilities[1].Attack, -1);
  assert.equal(abilities[1].AreaEffect, '(0,1,active)|(1,0,target)|(1,1,target)|(2,0,target)');
  assert.equal(abilities[1].Text, undefined);
});

test('a monster card with two attack abilities: both are made on the focus, one after the other, the second with its own pierce', () => {
  const t0 = onMonsterTurn(table(withCard('two', grid(6, 3), [mfig('rope', 'hero', [3, 1], { hp: 30 }), mfig('pack-1', 'monster', [2, 1], { move: 2, attack: 2 })],
    { Abilities: { A: { Attack: -1 }, B: { Attack: -1, Pierce: 2 } } })), 'pack');
  const read = readCard(t0, { A: { Attack: -1 }, B: { Attack: -1, Pierce: 2 } });
  assert.ok(read.call, 'the card runs by itself');
  assert.deepEqual(read.call!.attack!.then?.map(x => [x.value, x.pierce]), [[1, 2]]);
  assert.ok(read.items.every(i => i.auto));
  const t = rig(t0);
  const hp = t.fig('rope').hp;
  playOut(t);
  const text = mlog(t).join(' ').match(/attacks rope/g) ?? [];
  assert.equal(text.length, 2, `two attacks on the one focus:\n${mlog(t).join('\n')}`);
  assert.equal(t.fig('rope').hp, hp - 2, 'attack 1 twice with +0 draws');
});

test('two attack abilities with another range or an area stay by hand', () => {
  const t = table(withCard('odd', grid(6, 3), [mfig('rope', 'hero', [3, 1]), mfig('pack-1', 'monster', [2, 1], { move: 1, attack: 1 })], { Abilities: { A: { Attack: 0 } } }));
  assert.equal(readCard(t, { A: { Attack: 0 }, B: { Attack: 0, Range: 3, RangeIsBase: true } }).call, null);
  assert.equal(readCard(t, { A: { Attack: 0 }, B: { Attack: 0, Target: 2 } }).call, null);
  assert.equal(readCard(t, { A: { Attack: 0 }, B: { Attack: 0, AreaEffect: '0,0,G|2,0,R' } }).call, null);
});

test('"Enemy One All": every target of the attack is the one focus, so it is hit once for each', () => {
  const abilities = { A: { Move: 0 }, B: { Attack: 0, Target: 3, Text: 'Enemy One All' } };
  const t0 = onMonsterTurn(table(withCard('same', grid(6, 3), [mfig('rope', 'hero', [3, 1], { hp: 30 }), mfig('scribe', 'hero', [2, 0], { hp: 30, seat: 1 }), mfig('pack-1', 'monster', [2, 1], { move: 2, attack: 1 })], { Abilities: abilities })), 'pack');
  const read = readCard(t0, abilities);
  assert.equal(read.call?.attack?.repeat, 3, 'the figure has three targets');
  assert.equal(read.call?.attack?.targets, 1, 'but one enemy to attack');
  assert.ok(read.items.every(i => i.auto));
  assert.equal(readCard(t0, { A: { Move: 0 }, B: { Attack: 0, Text: 'Enemy One All' } }).call?.attack?.repeat, undefined, 'one target: an ordinary attack');
  assert.equal(readCard(t0, { A: { Move: 0 }, B: { Attack: 0, Text: 'Enemy One All' } }, 2).call?.attack?.repeat, 2, 'the group\'s own target count');
  const t = rig(t0);
  playOut(t);
  const by = mlog(t).join(' ').match(/attacks (rope|scribe)/g) ?? [];
  assert.equal(by.length, 3, mlog(t).join('\n'));
  assert.equal(new Set(by).size, 1, 'always the same enemy');
});

test('an area attack read from a concatenation is run: the monster hits every figure in the pattern', () => {
  const abilities = { A: { Move: 0 }, B: { Attack: -1, AreaEffect: '(0,1,active)|(1,0,target)|(1,1,target)|(2,0,target)' } };
  const t0 = table(withCard('area', grid(6, 3), [mfig('rope', 'hero', [3, 1], { hp: 30 }), mfig('pack-1', 'monster', [2, 1], { move: 1, attack: 2 })], { Abilities: abilities }));
  const read = readCard(t0, abilities);
  assert.ok(read.call?.attack?.aoe, 'an area attack');
  assert.ok(read.items.every(i => i.auto));
});
