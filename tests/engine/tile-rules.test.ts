// Manipulating tiles (rulebook p. 30): create and destroy obstacles and traps, designate destruction tokens, the rule that an
// obstacle may not cut the map in two, trap damage and conditions, obstacles left where targets fell, pushes through obstacles,
// and the rest of what the cards of obstacle-and-trap classes do around them. The cards are made up (the same mechanics, original
// wording), written as Secretariat action trees so they go through the reader real cards do. Headless.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexKey, type Hex } from '../../src/hex';
import { offsetToHex, type Card, type Fixture, type FixtureFigure } from '../../src/engine/fixture';
import { readHalf, type HeroAct } from '../../src/engine/hero-read';
import type { Choice } from '../../src/engine/hero-turn';
import type { GAction } from '../../src/import/ghs';
import { distance } from '../../src/engine/geometry';
import type { PlayState } from '../../src/play/rules';
import { cardId, offer, onHeroTurn, table } from './helpers';

const say = (text: string, ...subs: GAction[]): GAction => ({ type: 'custom', value: '', text, ...(subs.length ? { subActions: subs } : {}) });
const melee = (n: number, ...subs: GAction[]): GAction => ({ type: 'attack', value: n, subActions: subs });
const shoot = (n: number, range: number, ...subs: GAction[]): GAction => ({ type: 'attack', value: n, subActions: [{ type: 'range', value: range }, ...subs] });
const move = (n: number): GAction => ({ type: 'move', value: n });
const push = (n: number): GAction => ({ type: 'push', value: n });
const consume = (el: string, ...gain: GAction[]): GAction => ({ type: 'element', value: el, valueType: 'minus', subActions: gain });
const half = (text: string, actions: GAction[], extra: Record<string, unknown> = {}) => ({ text, actions, ...extra });
const self = (type: string, value: string): GAction => ({ type: 'condition', value, subActions: [{ type: 'specialTarget', value: 'self' }] });

const cards: Card[] = [
  { id: 'tl-grasp', name: 'Grasp', initiative: 20, top: half('Move 1', [move(1)]),
    bottom: half('Create an obstacle next to you; the figures around it suffer.', [say('Create a 1-hex obstacle tile in an adjacent empty hex. All allies an enemies adjacent to the created tile suffer 1 damage.')]) },
  { id: 'tl-bulwark', name: 'Bulwark', initiative: 21, top: half('Two obstacles within 3; consume earth for the allies around them.',
    [say('Create two 1-hex obstacle tiles in empty hexes within Range 3 Square ., Consume earth: All allies adjacent to at least one created tile suffer 1 damage and gain ward, Experience.',
      consume('earth', say('All allies adjacent to at least one created tile suffer 1 damage and gain ward, Experience.')))]), bottom: half('Move 1', [move(1)]) },
  { id: 'tl-gas', name: 'Gas', initiative: 22, top: half('A trap next to you.', [say('Create one 4 damage Square ,muddle trap in an adjacent empty hey.')]),
    bottom: half('A trap within 3.', [say('Create one 3-damage poison trap in an empty hex within Range 3.')]) },
  { id: 'tl-blow', name: 'Blow', initiative: 23, top: half('Destroy an adjacent obstacle, gain strengthen.',
    [say('Destroy one adjacent obstacle. If you do, gain Experience and perform, Strengthen, Self', self('condition', 'strengthen'))]),
    bottom: half('Destroy an obstacle within 3.', [say('Destroy one obstacle within Range 3.')]) },
  { id: 'tl-blast', name: 'Blast', initiative: 24, top: half('Destroy an adjacent obstacle; stun and hurt the enemies around it.',
    [say('Destroy one adjacent obstacle. If you do, gain Experience and perform, Stun, Target all enemies adjacent to the destroyed obstacle, Each target suffers 2 damage.')]), bottom: half('Move 1', [move(1)]) },
  { id: 'tl-rubble', name: 'Rubble', initiative: 25, top: half('Designate a destruction token; everybody in or next to it suffers.',
    [say('Designate one hex within Range 3 containing a destruction token. All allies and enemies in or adjacent to that hex suffer 2 damage.')]),
    bottom: half('A trap on a destruction token.', [move(1), say('Create one 2-damage trap in an adjacent empty hex containing a destruction token.')]) },
  { id: 'tl-swing', name: 'Swing', initiative: 26, top: half('Attack, push into obstacles.', [melee(3, push(1)), say('You may push the target into hexes containing obstacles. In each case, destroy the obstacle, the target suffers 2 damage, and you gain Experience.')]),
    bottom: half('Destroy an obstacle or suffer 1 to add 3 to the next melee attack this round.', [say('Destroy an adjacent obstacle or suffer 1 damage to add +3 Attack to your next melee attack this round.')], { active: 'Round' }) },
  { id: 'tl-petrify', name: 'Petrify', initiative: 27, top: half('Attack; an obstacle where each target falls.', [shoot(9, 3), say('For each target killed, gain Experience and create one 1-hex obstacle tile in the featureless hex they occupied.')]), bottom: half('Move 1', [move(1)]) },
  { id: 'tl-mud', name: 'Mud', initiative: 28, top: half('Attack and push; an obstacle where each target stood.', [shoot(3, 3, push(1)), say('Create one 1-hex obstacle tile in the featureless hex each target previously occupied.')]), bottom: half('Move 1', [move(1)]) },
  { id: 'tl-clod', name: 'Clod', initiative: 29, top: half('Attack, more for each obstacle next to the target.', [shoot(3, 5), say('Add +1 Attack for each obstacle or objective adjacent to the target.')]), bottom: half('Move 1', [move(1)]) },
  { id: 'tl-reflex', name: 'Reflex', initiative: 30, top: half('Move 3 and spare traps; destroy one entered.',
    [{ type: 'grid', value: 1, subActions: [move(3), say('You may choose not to spring traps in hexes you enter with this movement.')] }, say('Destroy one trap in a hex you entered with the move ability to gain Experience.')]), bottom: half('Move 3 and loot.', [move(3), say('Loot each hex you entered with the move ability.')]) },
  { id: 'tl-boulder', name: 'Boulder', initiative: 31, top: half('Attack; all around the target suffer.', [shoot(3, 4), say('All allies and enemies adjacent to the target suffer 1 damage.')]), bottom: half('Move 1', [move(1)]) },
  { id: 'tl-pause', name: 'Pause', initiative: 90, top: half('Attack 1', [melee(1)]), bottom: half('Move 1', [move(1)]) },
];
const hero = (id: string, name: string, seat: number, at: [number, number], extra: Partial<FixtureFigure> = {}): FixtureFigure => ({ id, name, kind: 'hero', seat, at, hp: 12, maxHp: 12, initiative: 30, look: 'knight', ...extra });
const hound = (n: number, at: [number, number], extra: Partial<FixtureFigure> = {}): FixtureFigure => ({ id: `hound-${n}`, name: `Gravel Hound ${n}`, kind: 'monster', group: 'Gravel Hound', standee: n, at, hp: 40, initiative: 44, look: 'orc', ...extra });
const floor = (rows: number, cols: number, marks: Record<string, string> = {}) =>
  Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => marks[`${c},${r}`] ?? '.').join(' '));
type Opts = { map?: string[]; figures?: FixtureFigure[]; heroId?: string; trapDamage?: number };
const arena = (o: Opts = {}): Fixture => {
  const id = o.heroId ?? 'rope';
  return {
    schema: 1, id: 'tile-rules', title: 'Tiles', category: 'Character turns', look: 'knight', heroes: 'auto', cards, trapDamage: o.trapDamage,
    map: o.map ?? floor(7, 12),
    figures: o.figures ?? [hero(id, 'Ropewright', 1, [4, 3]), hero('scribe', 'Ember Scribe', 2, [4, 4]), hound(1, [6, 3]), hound(2, [3, 2], { hp: 1 }), hound(3, [8, 3])],
    hands: { [id]: { hand: cards.map(c => c.id) }, scribe: { hand: ['tl-pause', ...cards.map(c => c.id).filter(c => c !== 'tl-pause')] } },
  };
};
type T = ReturnType<typeof table>;
/** Every modifier draw is +0, so the numbers in these cases are the card's own. */
const rig = (t: T) => { const s = t.state(); for (const h of s.heroes) h.deck.draw = Array(20).fill('+0'); s.monsterModifiers.draw = Array(20).fill('+0'); return t; };
const play = (keys: [string, string], o: Opts = {}) => rig(onHeroTurn(table(arena(o)), o.heroId ?? 'rope', keys));
const use = (t: T, key: string, h: 'top' | 'bottom') => t.act({ type: 'use', card: cardId(t, key), half: h }, 0);
const who = (t: T, id = 'rope') => t.state().heroes.find(h => h.id === id)!;
const choice = <K extends Choice['kind']>(t: T, kind: K) => {
  const c = offer(t)?.choice;
  assert.equal(c?.kind, kind, `the table asks for ${kind}, not ${c?.kind}`);
  return c as Extract<Choice, { kind: K }>;
};
const hexesStep = (t: T, hexes: Hex[], seat = 1) => t.act({ type: 'hero', step: { kind: 'hexes', hexes } }, seat);
const live = (t: T, kind: string) => t.state().props.filter(p => !p.gone && p.kind === kind);
const hexAt = (col: number, row: number) => offsetToHex(col, row);
const same = (a: Hex, b: Hex) => hexKey(a) === hexKey(b);
const readOf = (t: T, key: string, h: 'top' | 'bottom') => readHalf(t.content.cards.get(cardId(t, key))![h]);
const kinds = (acts: HeroAct[]) => acts.map(a => a.kind);
const seed = (t: T, kind: string, at: Hex, extra: Record<string, unknown> = {}) => {
  t.state().props.push({ id: `x${t.state().props.length}`, kind, prefab: kind, hex: at, hexes: [at], room: 'A', rotation: 0, gone: false, open: false, ...extra });
};

test('reader: every sentence is an action, and nothing is left by hand', () => {
  const t = play(['tl-grasp', 'tl-pause']);
  const all: [string, 'top' | 'bottom', string[]][] = [['tl-grasp', 'bottom', ['tile', 'blast']], ['tl-bulwark', 'top', ['tile']], ['tl-gas', 'top', ['tile']], ['tl-gas', 'bottom', ['tile']], ['tl-blow', 'top', ['tile']],
    ['tl-blow', 'bottom', ['tile']], ['tl-blast', 'top', ['tile']], ['tl-rubble', 'top', ['tile', 'blast']], ['tl-rubble', 'bottom', ['move', 'tile']], ['tl-swing', 'top', ['attack']], ['tl-swing', 'bottom', ['tile', 'rule']],
    ['tl-petrify', 'top', ['attack']], ['tl-mud', 'top', ['attack']], ['tl-clod', 'top', ['attack']], ['tl-reflex', 'top', ['move', 'tile']], ['tl-reflex', 'bottom', ['move', 'loot']], ['tl-boulder', 'top', ['attack', 'blast']]];
  for (const [key, h, want] of all) {
    const r = readOf(t, key, h);
    assert.deepEqual(kinds(r.acts), want, `${key} ${h}`);
    assert.ok(r.items.every(i => i.auto), `${key} ${h} has nothing by hand: ${JSON.stringify(r.items.filter(i => !i.auto))}`);
  }
  const bulwark = readOf(t, 'tl-bulwark', 'top');
  assert.equal(bulwark.consumes.length, 1);
  assert.equal(bulwark.consumes[0].extra[0]?.kind, 'blast', 'the consume brings the damage to the allies');
  const grasp = readOf(t, 'tl-grasp', 'bottom').acts[0] as Extract<HeroAct, { kind: 'tile' }>;
  assert.deepEqual([grasp.do, grasp.what, grasp.count, grasp.range, grasp.adjacent], ['create', 'obstacle', 1, 1, true]);
  const gas = readOf(t, 'tl-gas', 'top').acts[0] as Extract<HeroAct, { kind: 'tile' }>;
  assert.deepEqual([gas.what, gas.damage, gas.conditions, gas.adjacent], ['trap', 4, ['muddle'], true]);
  const swing = readOf(t, 'tl-swing', 'top').acts[0] as Extract<HeroAct, { kind: 'attack' }>;
  assert.deepEqual(swing.map, { smash: { damage: 2, xp: 1 } });
});

test('create: an obstacle in an adjacent empty hex, and the figures around it suffer', () => {
  const t = play(['tl-grasp', 'tl-pause']);
  use(t, 'tl-grasp', 'bottom');
  const c = choice(t, 'hexes');
  assert.deepEqual([c.what, c.tile, c.count], ['create', 'obstacle', 1]);
  const me = t.fig('rope').hex;
  assert.ok(c.hexes.length > 0 && c.hexes.every(h => distance(h, me) === 1), 'adjacent only');
  assert.ok(!c.hexes.some(h => same(h, t.fig('scribe').hex)), 'not where somebody stands');
  // The hex between the hero and the hound at (6,3) leaves (5,3): the new obstacle at (5,3) touches the hound and the hero.
  const at = hexAt(5, 3);
  assert.ok(c.hexes.some(h => same(h, at)));
  const hp = { hound: t.fig('hound-1').hp, scribe: t.fig('scribe').hp, rope: t.fig('rope').hp };
  hexesStep(t, [at]);
  assert.equal(live(t, 'obstacle').length, 1);
  assert.ok(same(live(t, 'obstacle')[0].hex, at));
  assert.equal(t.fig('hound-1').hp, hp.hound - 1, 'an enemy next to the tile suffers 1');
  assert.equal(t.fig('rope').hp, hp.rope, 'the character themself is not an ally of themself');
  assert.equal(t.state().heroTurn, null);
  // The board treats it as an obstacle from now on.
  assert.throws(() => t.act({ type: 'move', figure: 'hound-1', hex: at }), /obstacle/);
});

test('create: a tile may not cut the map in two (p. 30), and a hex out of reach or occupied is refused', () => {
  // One row of floor: any obstacle between the two ends would leave an area that cannot be entered without going through it.
  const t = play(['tl-grasp', 'tl-pause'], { map: floor(1, 5), figures: [hero('rope', 'Ropewright', 1, [0, 0]), hound(1, [4, 0])] });
  use(t, 'tl-grasp', 'bottom');
  const c = choice(t, 'hexes');
  assert.deepEqual(c.hexes, [], 'the only hex next to the character would cut the row in two');
  assert.match(c.note ?? '', /cut the map/);
  assert.throws(() => hexesStep(t, [hexAt(1, 0)]), /cannot go|nothing/i);
  t.act({ type: 'hero', step: { kind: 'skip' } }, 1);
  assert.equal(live(t, 'obstacle').length, 0);
  // An obstacle at the very end of a row cuts nothing.
  const u = play(['tl-grasp', 'tl-pause'], { map: floor(1, 5), figures: [hero('rope', 'Ropewright', 1, [1, 0]), hound(1, [4, 0])] });
  use(u, 'tl-grasp', 'bottom');
  assert.deepEqual(choice(u, 'hexes').hexes.map(h => hexKey(h)), [hexKey(hexAt(0, 0))]);
});

test('create two with a consume: both hexes are chosen, the allies around them suffer and ward up, and each placement is checked after the one before', () => {
  const t = play(['tl-bulwark', 'tl-pause']);
  t.act({ type: 'element', element: 'earth', level: 2 });
  use(t, 'tl-bulwark', 'top');
  t.act({ type: 'hero', step: { kind: 'pay', option: 0, element: 'earth' } }, 1);
  const c = choice(t, 'hexes');
  assert.equal(c.count, 2);
  const xp0 = who(t).xp; const hp0 = t.fig('scribe').hp;
  const next = hexAt(3, 4);
  assert.ok(c.hexes.some(h => same(h, next)));
  hexesStep(t, [next, hexAt(5, 4)]);
  assert.equal(live(t, 'obstacle').length, 2);
  assert.equal(t.fig('scribe').hp, hp0 - 1, 'an ally adjacent to a created tile suffers 1');
  assert.ok(t.fig('scribe').conditions.includes('ward'), 'and gains ward');
  assert.equal(who(t).xp, xp0 + 1);
  assert.equal(t.state().heroTurn, null);
});

test('create: more hexes than the card allows, or one that is not offered, is refused', () => {
  const t = play(['tl-bulwark', 'tl-pause']);
  use(t, 'tl-bulwark', 'top');
  assert.throws(() => hexesStep(t, [hexAt(3, 4), hexAt(5, 4), hexAt(2, 3)]), /1 to 2 hexes/);
  assert.throws(() => hexesStep(t, [hexAt(11, 6)]), /cannot go/);
  assert.throws(() => hexesStep(t, []), /Choose/);
});

test('traps: the card gives the damage and conditions, the trap is sprung by the next figure that enters, and is then gone', () => {
  const t = play(['tl-gas', 'tl-pause']);
  use(t, 'tl-gas', 'top');
  const at = hexAt(5, 3);
  hexesStep(t, [at]);
  const trap = live(t, 'trap')[0];
  assert.equal(trap.value, 4);
  assert.deepEqual(trap.conditions, ['muddle']);
  const hp = t.fig('hound-1').hp;
  const s = t.act({ type: 'move', figure: 'hound-1', hex: at });
  assert.equal(t.fig('hound-1').hp, hp - 4);
  assert.ok(t.fig('hound-1').conditions.includes('muddle'));
  assert.match(s.event!, /Trap sprung/);
  assert.equal(live(t, 'trap').length, 0);
});

test('traps: a trap placed within range needs line of sight and an empty hex, and takes the card\'s own condition', () => {
  const t = play(['tl-gas', 'tl-pause']);
  use(t, 'tl-gas', 'bottom');
  const c = choice(t, 'hexes');
  const me = t.fig('rope').hex;
  assert.ok(c.hexes.every(h => distance(h, me) <= 3 && distance(h, me) >= 1));
  assert.ok(!c.hexes.some(h => [t.fig('hound-1').hex, t.fig('scribe').hex].some(o => same(o, h))), 'figures block');
  hexesStep(t, [hexAt(2, 5)]);
  assert.deepEqual(live(t, 'trap')[0].conditions, ['poison']);
  assert.equal(live(t, 'trap')[0].value, 3);
});

test('destroy: an adjacent obstacle goes, the character gains experience and strengthen; none adjacent offers nothing', () => {
  const t = play(['tl-blow', 'tl-pause']);
  const near = hexAt(5, 3);
  seed(t, 'obstacle', near);
  use(t, 'tl-blow', 'top');
  const c = choice(t, 'hexes');
  assert.deepEqual([c.what, c.tile], ['destroy', 'obstacle']);
  assert.deepEqual(c.hexes.map(hexKey), [hexKey(near)]);
  const xp0 = who(t).xp;
  hexesStep(t, [near]);
  assert.equal(live(t, 'obstacle').length, 0);
  assert.equal(who(t).xp, xp0 + 1);
  assert.ok(t.fig('rope').conditions.includes('strengthen'));
  assert.equal(live(t, DESTRUCTION).length, 0, 'only a Demolitionist leaves destruction tokens');
  const u = play(['tl-blow', 'tl-pause']);
  use(u, 'tl-blow', 'top');
  assert.deepEqual(choice(u, 'hexes').hexes, []);
  assert.ok(choice(u, 'hexes').note);
});
const DESTRUCTION = 'destruction';

test('destroy within range needs line of sight; a multi-hex obstacle goes whole', () => {
  const t = play(['tl-blow', 'tl-pause']);
  const a = hexAt(3, 5); const b = hexAt(4, 5);
  seed(t, 'obstacle', a, { hexes: [a, b] });
  use(t, 'tl-blow', 'bottom');
  const c = choice(t, 'hexes');
  assert.ok(c.hexes.some(h => same(h, a)) && c.hexes.some(h => same(h, b)));
  hexesStep(t, [b]);
  assert.equal(live(t, 'obstacle').length, 0, 'the whole tile is destroyed');
});

test('destroy: the enemies around the destroyed obstacle are stunned and hurt', () => {
  const t = play(['tl-blast', 'tl-pause']);
  const ob = hexAt(5, 3);
  seed(t, 'obstacle', ob);
  use(t, 'tl-blast', 'top');
  const hp = t.fig('hound-1').hp;
  hexesStep(t, [ob]);
  assert.equal(t.fig('hound-1').hp, hp - 2);
  assert.ok(t.fig('hound-1').conditions.includes('stun'));
  assert.equal(t.fig('hound-3').hp, 40, 'enemies elsewhere are not touched');
  assert.equal(t.state().heroTurn, null);
});

test('a Demolitionist leaves a destruction token; designating it hurts everybody in or next to it, and a trap goes on it', () => {
  const t = play(['tl-blast', 'tl-rubble'], { heroId: 'demolitionist' });
  const ob = hexAt(5, 3);
  seed(t, 'obstacle', ob);
  use(t, 'tl-blast', 'top');
  hexesStep(t, [ob]);
  const token = live(t, DESTRUCTION);
  assert.equal(token.length, 1, 'a destruction token marks where the obstacle stood');
  assert.ok(same(token[0].hex, ob));
  assert.equal(live(t, 'obstacle').length, 0);
  // Rubble: designate the token; the hound beside it and the hero beside it (allies and enemies, not the hero themself).
  t.act({ type: 'end-turn' }, 0);
  const u = play(['tl-rubble', 'tl-pause'], { heroId: 'demolitionist' });
  seed(u, DESTRUCTION, ob);
  use(u, 'tl-rubble', 'top');
  const c = choice(u, 'hexes');
  assert.deepEqual([c.what, c.tile], ['designate', 'destruction']);
  const hound = u.fig('hound-1').hp; const hurt = u.fig('hound-1').hex;
  assert.equal(distance(hurt, ob), 1);
  hexesStep(u, [ob]);
  assert.equal(u.fig('hound-1').hp, hound - 2);
  assert.equal(u.fig('demolitionist').hp, 12, 'the character is not their own ally');
  // The bottom: a trap in an adjacent empty hex that holds a token.
  const w = play(['tl-pause', 'tl-rubble'], { heroId: 'demolitionist' });
  seed(w, DESTRUCTION, hexAt(5, 3));
  use(w, 'tl-rubble', 'bottom');
  t.state();
  const mv = choice(w, 'move');
  w.act({ type: 'hero', step: { kind: 'skip' } }, 1);
  assert.ok(mv.hexes.length > 0);
  const place = choice(w, 'hexes');
  assert.deepEqual(place.hexes.map(hexKey), [hexKey(hexAt(5, 3))], 'only the hex with a token');
  hexesStep(w, [hexAt(5, 3)]);
  assert.equal(live(w, 'trap')[0].value, 2);
});

test('swing: a push may drive the target into an obstacle, which is destroyed; the target suffers and the character gains experience', () => {
  const t = play(['tl-swing', 'tl-pause'], { figures: [hero('rope', 'Ropewright', 1, [4, 3]), hero('scribe', 'Ember Scribe', 2, [4, 5]), hound(1, [5, 3]), hound(3, [9, 5])] });
  const ob = hexAt(6, 3);
  seed(t, 'obstacle', ob);
  // The hound stands at (5,3), east of the hero: the push goes east into (6,3).
  use(t, 'tl-swing', 'top');
  t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1'] } }, 1);
  const f = choice(t, 'force');
  assert.ok(f.hexes.some(h => same(h.hex, ob)), 'the obstacle hex is a legal end for this push');
  const hp = t.fig('hound-1').hp; const xp = who(t).xp;
  t.act({ type: 'hero', step: { kind: 'force', hex: ob } }, 1);
  assert.equal(live(t, 'obstacle').length, 0);
  assert.ok(same(t.fig('hound-1').hex, ob));
  assert.equal(t.fig('hound-1').hp, hp - 2, 'the smash (the attack was already counted)');
  assert.equal(who(t).xp, xp + 1);
});

test('swing: without the sentence a push cannot enter an obstacle', () => {
  const t = play(['tl-mud', 'tl-pause']);
  seed(t, 'obstacle', hexAt(7, 3));
  use(t, 'tl-mud', 'top');
  t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1'] } }, 1);
  const f = choice(t, 'force');
  assert.ok(f.hexes.length > 0 && !f.hexes.some(h => same(h.hex, hexAt(7, 3))));
});

test('swing: destroy an obstacle, or suffer 1 damage, to add to the next melee attack this round', () => {
  const t = play(['tl-swing', 'tl-pause']);
  use(t, 'tl-swing', 'bottom');
  const c = choice(t, 'hexes');
  assert.equal(c.hurt, 1);
  assert.deepEqual(c.hexes, [], 'nothing to destroy, but the damage is on offer');
  const hp = t.fig('rope').hp;
  t.act({ type: 'hero', step: { kind: 'hexes', hexes: [], instead: 'hurt' } }, 1);
  assert.equal(t.fig('rope').hp, hp - 1);
  use(t, 'tl-pause', 'top');
  const atk = choice(t, 'attack');
  assert.equal(atk.value, 1 + 3, 'the unlocked bonus is folded into the next melee attack');
  const fresh = play(['tl-swing', 'tl-pause']);
  use(fresh, 'tl-swing', 'bottom');
  fresh.act({ type: 'hero', step: { kind: 'skip' } }, 1);
  use(fresh, 'tl-pause', 'top');
  assert.equal(choice(fresh, 'attack').value, 1, 'declining unlocks nothing');
});

test('swing: destroying the obstacle unlocks it without costing health', () => {
  const t = play(['tl-swing', 'tl-pause']);
  seed(t, 'obstacle', hexAt(5, 3));
  use(t, 'tl-swing', 'bottom');
  const hp = t.fig('rope').hp;
  hexesStep(t, [hexAt(5, 3)]);
  assert.equal(t.fig('rope').hp, hp);
  use(t, 'tl-pause', 'top');
  assert.equal(choice(t, 'attack').value, 4);
});

test('petrify: an obstacle where each target fell, experience for each kill, and none where it did not', () => {
  const t = play(['tl-petrify', 'tl-pause']);
  use(t, 'tl-petrify', 'top');
  const xp = who(t).xp;
  const where = t.fig('hound-2').hex;
  t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-2'] } }, 1);
  assert.equal(t.fig('hound-2').alive, false);
  assert.equal(who(t).xp, xp + 1);
  assert.ok(live(t, 'obstacle').some(p => same(p.hex, where)), 'the hex it fell in holds an obstacle now');
  const u = play(['tl-petrify', 'tl-pause']);
  use(u, 'tl-petrify', 'top');
  u.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1'] } }, 1);
  assert.equal(live(u, 'obstacle').length, 0, 'a target that lives leaves nothing');
});

test('mud: every target leaves an obstacle where it stood, once it has been pushed away', () => {
  const t = play(['tl-mud', 'tl-pause']);
  use(t, 'tl-mud', 'top');
  const where = t.fig('hound-1').hex;
  t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1'] } }, 1);
  assert.equal(live(t, 'obstacle').length, 0, 'not before the push is done');
  const f = choice(t, 'force');
  t.act({ type: 'hero', step: { kind: 'force', hex: f.hexes[0].hex } }, 1);
  assert.ok(live(t, 'obstacle').some(p => same(p.hex, where)));
  assert.equal(t.state().heroTurn, null);
});

test('mud: a target that could not be pushed leaves its hex occupied, so no obstacle goes there', () => {
  const t = play(['tl-mud', 'tl-pause']);
  use(t, 'tl-mud', 'top');
  t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1'] } }, 1);
  t.act({ type: 'hero', step: { kind: 'skip' } }, 1);
  assert.equal(live(t, 'obstacle').length, 0);
});

test('clod: +1 attack for each obstacle or objective next to the target', () => {
  const t = play(['tl-clod', 'tl-pause']);
  const at = t.fig('hound-1').hex;
  seed(t, 'obstacle', { q: at.q + 1, r: at.r });
  seed(t, 'obstacle', { q: at.q, r: at.r + 1 });
  use(t, 'tl-clod', 'top');
  const hp = t.fig('hound-1').hp;
  t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1'] } }, 1);
  assert.equal(t.fig('hound-1').hp, hp - 5, '3 and two obstacles');
});

test('boulder: everyone next to the target suffers, whoever they are', () => {
  const t = play(['tl-boulder', 'tl-pause'], { figures: [hero('rope', 'Ropewright', 1, [2, 3]), hero('scribe', 'Ember Scribe', 2, [5, 4]), hound(1, [5, 3]), hound(2, [6, 3]), hound(3, [9, 5])] });
  use(t, 'tl-boulder', 'top');
  const hp = { a: t.fig('hound-2').hp, s: t.fig('scribe').hp, far: t.fig('hound-3').hp };
  t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1'] } }, 1);
  assert.equal(t.fig('hound-2').hp, hp.a - 1);
  assert.equal(t.fig('scribe').hp, hp.s - 1);
  assert.equal(t.fig('hound-3').hp, hp.far);
});

test('reflex: the move may spare the traps it crosses, and a trap in a hex it entered may be destroyed for experience', () => {
  const t = play(['tl-reflex', 'tl-pause']);
  const trap = hexAt(5, 3);
  seed(t, 'trap', trap, { value: 3 });
  use(t, 'tl-reflex', 'top');
  const c = choice(t, 'move');
  const route = c.hexes.find(h => h.path.some(p => same(p, trap)) && !same(h.hex, trap))!;
  assert.ok(route, 'a way through the trap');
  const hp = t.fig('rope').hp;
  t.act({ type: 'hero', step: { kind: 'move', hex: route.hex, spare: true } }, 1);
  assert.equal(t.fig('rope').hp, hp, 'the trap was not sprung');
  assert.equal(live(t, 'trap').length, 1);
  const d = choice(t, 'hexes');
  assert.deepEqual([d.what, d.tile], ['destroy', 'trap']);
  assert.deepEqual(d.hexes.map(hexKey), [hexKey(trap)]);
  const xp = who(t).xp;
  hexesStep(t, [trap]);
  assert.equal(live(t, 'trap').length, 0);
  assert.equal(who(t).xp, xp + 1);
});

test('reflex: a move without the sentence springs the trap, and cannot claim to spare it', () => {
  const t = play(['tl-pause', 'tl-reflex']);
  const trap = hexAt(5, 3);
  seed(t, 'trap', trap, { value: 3 });
  use(t, 'tl-reflex', 'bottom');
  const c = choice(t, 'move');
  const route = c.hexes.find(h => h.path.some(p => same(p, trap)) && !same(h.hex, trap))!;
  assert.throws(() => t.act({ type: 'hero', step: { kind: 'move', hex: route.hex, spare: true } }, 1), /cannot avoid traps/);
  const hp = t.fig('rope').hp;
  t.act({ type: 'hero', step: { kind: 'move', hex: route.hex } }, 1);
  assert.equal(t.fig('rope').hp, hp - 3);
});

test('bow: loot is taken from every hex the move entered', () => {
  const t = play(['tl-pause', 'tl-reflex'], { map: floor(7, 12, { '5,3': '$', '6,3': '$', '3,1': '$' }), figures: [hero('rope', 'Ropewright', 1, [4, 3]), hound(1, [9, 5])] });
  use(t, 'tl-reflex', 'bottom');
  const c = choice(t, 'move');
  const to = c.hexes.find(h => same(h.hex, hexAt(7, 3)))!;
  assert.ok(to, 'a way east');
  const coins = () => live(t, 'loot').length;
  const before = coins();
  t.act({ type: 'hero', step: { kind: 'move', hex: to.hex } }, 1);
  assert.equal(coins(), before - 2, 'both coins on the way were picked up');
  assert.ok(live(t, 'loot').some(p => same(p.hex, hexAt(3, 1))), 'one off the path stays');
});

test('state shape: tiles made by a card are ordinary props, so saved tables and the board read them as before', () => {
  const t = play(['tl-gas', 'tl-pause']);
  use(t, 'tl-gas', 'top');
  hexesStep(t, [hexAt(5, 3)]);
  const p = live(t, 'trap')[0];
  assert.deepEqual(Object.keys(p).sort(), ['conditions', 'gone', 'hex', 'hexes', 'id', 'kind', 'open', 'owner', 'prefab', 'room', 'rotation', 'value']);
  const s: PlayState = structuredClone(t.state());
  assert.deepEqual(s.props, t.state().props);
});
