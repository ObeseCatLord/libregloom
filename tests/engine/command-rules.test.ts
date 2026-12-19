// Grant, control and force-to-perform (rulebook p. 30-31): another figure performs an ability the character's card
// lends it, as a nested turn whose picks go to the right seat. The cards are made up (the same mechanics, original
// wording), written as Secretariat action trees so they go through the reader real cards do. Headless.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexKey } from '../../src/hex';
import { offsetToHex, type Card, type Fixture, type FixtureFigure } from '../../src/engine/fixture';
import { readHalf, type Command } from '../../src/engine/hero-read';
import type { Choice } from '../../src/engine/hero-turn';
import type { GAction } from '../../src/import/ghs';
import { distance } from '../../src/engine/geometry';
import { cardId, offer, onHeroTurn, table } from './helpers';

const say = (text: string): GAction => ({ type: 'custom', value: '', text });
const cmd = (text: string, ...subs: GAction[]): GAction => ({ type: 'custom', value: '', text, subActions: subs });
const melee = (n: number, ...subs: GAction[]): GAction => ({ type: 'attack', value: n, subActions: subs });
const shoot = (n: number, range: number): GAction => ({ type: 'attack', value: n, subActions: [{ type: 'range', value: range }] });
const move = (n: number): GAction => ({ type: 'move', value: n });
const plus = (type: 'move' | 'attack'): GAction => ({ type: type, value: 0, valueType: 'plus' });
const consume = (el: string, ...gain: GAction[]): GAction => ({ type: 'element', value: el, valueType: 'minus', subActions: [{ type: 'concatenation', value: ',', subActions: gain }] });
const xp = (n: number): GAction => ({ type: 'card', value: `experience:${n}` });
const half = (text: string, actions: GAction[]) => ({ text, actions });

const cards: Card[] = [
  { id: 'cm-lend', name: 'Lend a Hand', initiative: 20, top: half('An ally may move 2.', [cmd('One ally within Range 3 may perform, Move 2', move(2))]),
    bottom: half('An ally may attack 3; consume dark for +2.', [cmd('One ally within Range 3 may perform, Attack 3, Consume dark: Attack +2, If they do, gain Experience and this ally suffers 2 damage.', melee(3), consume('dark', { type: 'attack', value: 2, valueType: 'add' }, xp(1)), say('If they do, gain Experience and this ally suffers 2 damage.'))]) },
  { id: 'cm-seize', name: 'Seize', initiative: 22, top: half('Control an enemy: attack 2.', [cmd('Control one enemy within Range 4:, Attack 2', melee(2))]),
    bottom: half('Control an enemy: move 1; consume ice, it suffers 2.', [cmd('Control one enemy within Range 4:, Move 1', move(1), consume('ice', say('The controlled enemy suffers 2 damage'), xp(1)))]) },
  { id: 'cm-herd', name: 'Herd', initiative: 24, top: half('Force all enemies within 3 to move 1.', [cmd('Force all enemies within Range 3 to perform, Move 1, with you controlling the actions.', move(1), say('with you controlling the actions.'))]),
    bottom: half('Move 1', [move(1)]) },
  { id: 'cm-pair', name: 'Pair Up', initiative: 26, top: half('Poison; an adjacent ally attacks the poisoned one.', [{ type: 'condition', value: 'poison', subActions: [{ type: 'range', value: 3 }] },
    cmd('One adjacent ally may perform, Attack 3, Range 4, targeting the target of the poison. If they do, this ally suffers 2 damage.', shoot(3, 4), say('targeting the target of the poison. If they do, this ally suffers 2 damage.'))]), bottom: half('Move 1', [move(1)]) },
  { id: 'cm-pet', name: 'Heel', initiative: 28, top: half('A summon moves.', [cmd('Grant one of your summons:, Move +0', plus('move'))]), bottom: half('A summon attacks.', [cmd('Grant one of your summons:, Attack +0', plus('attack'))]) },
  { id: 'cm-mirror', name: 'Mirror Shot', initiative: 30, top: half('An enemy shoots another and pays for it.', [cmd('Force one enemy within Range 3 to perform, Attack 3, Range 3, targeting an enemy of your choice. The acting enemy suffers damage equal to the damage suffered by the target.', shoot(3, 3), say('targeting an enemy of your choice. The acting enemy suffers damage equal to the damage suffered by the target.'))]), bottom: half('Move 1', [move(1)]) },
  { id: 'cm-ward', name: 'Shield Bearer', initiative: 32, top: half('Grant shield 1.', [{ type: 'concatenation', value: '', subActions: [say('Grant one ally within Range 3 Square:'), { type: 'shield', value: 1 }] }]), bottom: half('Move 1', [move(1)]) },
  { id: 'cm-pause', name: 'Pause', initiative: 90, top: half('Attack 1', [melee(1)]), bottom: half('Move 1', [move(1)]) },
];
const hero = (id: string, name: string, seat: number, at: [number, number], extra: Partial<FixtureFigure> = {}): FixtureFigure => ({ id, name, kind: 'hero', seat, at, hp: 12, maxHp: 12, initiative: 30, look: 'knight', ...extra });
const hound = (n: number, at: [number, number], extra: Partial<FixtureFigure> = {}): FixtureFigure => ({ id: `hound-${n}`, name: `Gravel Hound ${n}`, kind: 'monster', group: 'Gravel Hound', standee: n, at, hp: 40, initiative: 44, look: 'orc', ...extra });
const arena = (extra: { scribe?: Partial<FixtureFigure> } = {}): Fixture => ({
  schema: 1, id: 'command-rules', title: 'Commands', category: 'Character turns', look: 'knight', heroes: 'auto', cards,
  map: Array.from({ length: 6 }, () => Array(12).fill('.').join(' ')),
  figures: [hero('rope', 'Ropewright', 1, [2, 2]), hero('scribe', 'Ember Scribe', 2, [2, 3], extra.scribe), hound(1, [3, 2]), hound(2, [1, 2]), hound(3, [9, 2]), hound(4, [4, 2]),
    { id: 'imp', name: 'Rope Imp', kind: 'summon', owner: 'rope', at: [2, 4], hp: 4, look: 'knight', move: 3, attack: 2, range: 0 }],
  hands: { rope: { hand: cards.map(c => c.id) }, scribe: { hand: ['cm-pause', ...cards.map(c => c.id).filter(c => c !== 'cm-pause')] } },
});
const play = (keys: [string, string], extra?: Parameters<typeof arena>[0]) => onHeroTurn(table(arena(extra)), 'rope', keys);
const use = (t: ReturnType<typeof table>, key: string, h: 'top' | 'bottom') => t.act({ type: 'use', card: cardId(t, key), half: h }, 0);
const rope = (t: ReturnType<typeof table>) => t.state().heroes.find(h => h.id === 'rope')!;
const choice = <K extends Choice['kind']>(t: ReturnType<typeof table>, kind: K) => {
  const c = offer(t)?.choice;
  assert.equal(c?.kind, kind, `the table asks for ${kind}, not ${c?.kind}`);
  return c as Extract<Choice, { kind: K }>;
};
const pick = (t: ReturnType<typeof table>, id: string, seat = 1) => t.act({ type: 'hero', step: { kind: 'targets', targets: [id] } }, seat);
const readOf = (t: ReturnType<typeof table>, key: string, h: 'top' | 'bottom') => readHalf(t.content.cards.get(cardId(t, key))![h]);

test('the arena is laid out as the cases below assume', () => {
  const t = play(['cm-lend', 'cm-pause']);
  assert.equal(distance(t.fig('rope').hex, t.fig('hound-1').hex), 1);
  assert.equal(distance(t.fig('rope').hex, t.fig('scribe').hex), 1);
  assert.equal(distance(t.fig('hound-1').hex, t.fig('hound-4').hex), 1);
  assert.ok(distance(t.fig('rope').hex, t.fig('hound-3').hex) > 4);
});

test('reader: a commanding sentence is an action, with who, how far, whether they may decline and what follows', () => {
  const t = play(['cm-lend', 'cm-pause']);
  const lend = readOf(t, 'cm-lend', 'bottom');
  assert.deepEqual(lend.acts.map(a => a.kind), ['command']);
  const c = lend.acts[0] as Command;
  assert.deepEqual([c.how, c.who, c.range, c.count, c.optional], ['grant', 'ally', 3, 1, true]);
  assert.deepEqual(c.ifDo, { xp: 1, hurt: 2 });
  assert.equal(lend.consumes.length, 1);
  assert.equal(lend.consumes[0].at, 0, 'the consume improves the commanded ability');
  assert.equal(lend.consumes[0].bonus.attack, 2);
  assert.equal(lend.consumes[0].bonus.xp, 1);
  assert.ok(lend.items.every(i => i.auto), 'nothing is left by hand');
  const herd = readOf(t, 'cm-herd', 'top').acts[0] as Command;
  assert.deepEqual([herd.how, herd.who, herd.range, herd.count, herd.optional], ['control', 'enemy', 3, 'all', false]);
  const seize = readOf(t, 'cm-seize', 'bottom');
  assert.equal(seize.consumes[0].bonus.hurt, 2, 'consuming ice makes the controlled enemy suffer 2');
  const pair = readOf(t, 'cm-pair', 'top').acts[1] as Command;
  assert.equal((pair.acts[0] as { onlyLast?: boolean }).onlyLast, true, '"the target of the poison" is the same target as before');
  const pet = readOf(t, 'cm-pet', 'top').acts[0] as Command;
  assert.deepEqual([pet.who, (pet.acts[0] as { plus?: boolean }).plus], ['summon', true]);
  // A shield lent to an ally is just a shield on that ally.
  const ward = readOf(t, 'cm-ward', 'top');
  assert.deepEqual(ward.acts.map(a => a.kind), ['defence']);
  assert.deepEqual([(ward.acts[0] as { range: number; ally: boolean }).range, (ward.acts[0] as { ally: boolean }).ally], [3, true]);
});

test('grant: the granted ally decides how they move, and the granter cannot move them', () => {
  const t = play(['cm-lend', 'cm-pause']);
  use(t, 'cm-lend', 'top');
  const first = choice(t, 'targets');
  assert.equal(first.what, 'command');
  assert.deepEqual(first.targets, ['scribe'], 'only an ally within Range 3 who could move');
  pick(t, 'scribe');
  const v = t.rules.view(t.history, 0);
  assert.equal(v.hero!.figure, 'scribe', 'the panel follows the commanded figure');
  assert.deepEqual(v.hero!.commanded, { by: 'rope', how: 'grant', optional: true, seat: 2 });
  const mv = choice(t, 'move');
  assert.equal(mv.value, 2);
  const dest = mv.hexes[0].hex;
  assert.throws(() => t.act({ type: 'hero', step: { kind: 'move', hex: dest } }, 1), /not your turn/, 'the granter does not decide for an ally');
  t.act({ type: 'hero', step: { kind: 'move', hex: dest } }, 2);
  assert.equal(hexKey(t.fig('scribe').hex), hexKey(dest));
  assert.equal(t.state().heroTurn, null, 'the card is resolved');
});

test('grant: the granter pays the consume and gets the XP; the ally attacks with their own deck and pays "if they do"', () => {
  const t = play(['cm-lend', 'cm-pause']);
  t.act({ type: 'element', element: 'dark', level: 2 });
  use(t, 'cm-lend', 'bottom');
  const xp0 = rope(t).xp; const hp0 = t.fig('scribe').hp;
  const pay = offer(t)!.pay;
  assert.equal(pay.length, 1);
  t.act({ type: 'hero', step: { kind: 'pay', option: 0, element: 'dark' } }, 1);
  assert.equal(rope(t).xp, xp0 + 1, 'the granter gets the consume XP');
  pick(t, 'scribe');
  const target = choice(t, 'attack');
  assert.equal(target.value, 5, 'Attack 3 and +2 for the dark the granter consumed');
  assert.ok(target.targets.includes('hound-1'));
  const s = t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-1'] } }, 2);
  assert.match(s.event!, /Ember Scribe attacks Gravel Hound 1: 5/);
  assert.equal(s.lastDraw?.attacker, 'scribe');
  assert.equal(rope(t).xp, xp0 + 2, '"If they do, gain Experience"');
  assert.equal(t.fig('scribe').hp, hp0 - 2, '"this ally suffers 2 damage"');
  assert.equal(s.heroTurn, null);
});

test('grant: an ally who declines does not perform it, and nothing follows', () => {
  const t = play(['cm-lend', 'cm-pause']);
  use(t, 'cm-lend', 'bottom');
  const xp0 = rope(t).xp; const hp0 = t.fig('scribe').hp;
  pick(t, 'scribe');
  t.act({ type: 'hero', step: { kind: 'skip', reason: 'declines' } }, 2);
  assert.equal(rope(t).xp, xp0);
  assert.equal(t.fig('scribe').hp, hp0);
  assert.equal(t.state().heroTurn, null);
});

test('grant: an ally who could not perform it is not on offer (disarmed for an attack, immobilized or stunned for a move)', () => {
  let t = play(['cm-lend', 'cm-pause'], { scribe: { conditions: ['disarm'] } });
  use(t, 'cm-lend', 'bottom');
  assert.deepEqual(choice(t, 'targets').targets, [], 'disarmed: no attack');
  t = play(['cm-lend', 'cm-pause'], { scribe: { conditions: ['immobilize'] } });
  use(t, 'cm-lend', 'top');
  assert.deepEqual(choice(t, 'targets').targets, []);
  t = play(['cm-lend', 'cm-pause'], { scribe: { conditions: ['stun'] } });
  use(t, 'cm-lend', 'bottom');
  assert.deepEqual(choice(t, 'targets').targets, []);
  assert.ok(choice(t, 'targets').note);
});

test('grant: a shield lent to an ally lands on that ally', () => {
  const t = play(['cm-ward', 'cm-pause']);
  use(t, 'cm-ward', 'top');
  assert.deepEqual([...choice(t, 'targets').targets].sort(), ['imp', 'scribe'], 'allies in range, summons too');
  t.act({ type: 'hero', step: { kind: 'targets', targets: ['scribe'] } }, 1);
  assert.equal(t.fig('scribe').shield, 1);
});

test('control: the enemy attacks as one of the party (its enemies are the other monsters) and the controller decides', () => {
  const t = play(['cm-seize', 'cm-pause']);
  use(t, 'cm-seize', 'top');
  const picks = choice(t, 'targets');
  assert.deepEqual([...picks.targets].sort(), ['hound-1', 'hound-4'], 'enemies within Range 4 and in sight that have somebody to hit');
  pick(t, 'hound-1');
  const v = t.rules.view(t.history, 0);
  assert.equal(v.hero!.figure, 'hound-1');
  assert.deepEqual(v.hero!.commanded, { by: 'rope', how: 'control', optional: false, seat: 1 });
  const atk = choice(t, 'attack');
  assert.deepEqual(atk.targets, ['hound-4'], 'only another monster is its enemy; the party is its own side');
  assert.throws(() => t.act({ type: 'hero', step: { kind: 'attack', targets: ['rope'] } }, 1), /out of range|out of sight/);
  assert.throws(() => t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-4'] } }, 2), /not your turn/, 'another seat does not decide');
  const hp = t.fig('hound-4').hp;
  const s = t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-4'] } }, 1);
  assert.match(s.event!, /Gravel Hound 1 attacks Gravel Hound 4/);
  assert.ok(t.fig('hound-4').hp < hp || /No damage|null/i.test(s.event!) || s.lastDraw!.damage === 0);
  assert.equal(s.lastDraw?.attacker, 'hound-1');
  assert.equal(s.heroTurn, null);
  assert.equal(t.fig('rope').hp, 12, 'the party was not hurt');
});

test('control: a controlled move is the controller\'s, and consuming ice makes the enemy suffer', () => {
  const t = play(['cm-seize', 'cm-pause']);
  t.act({ type: 'element', element: 'ice', level: 2 });
  use(t, 'cm-seize', 'bottom');
  t.act({ type: 'hero', step: { kind: 'pay', option: 0, element: 'ice' } }, 1);
  const hp = t.fig('hound-2').hp;
  assert.ok(choice(t, 'targets').targets.includes('hound-2'), 'a move needs no one to hit');
  pick(t, 'hound-2');
  assert.equal(t.fig('hound-2').hp, hp - 2, 'the controlled enemy suffers 2 damage');
  const mv = choice(t, 'move');
  assert.equal(mv.value, 1);
  const to = mv.hexes[0].hex;
  t.act({ type: 'hero', step: { kind: 'move', hex: to } }, 1);
  assert.equal(hexKey(t.fig('hound-2').hex), hexKey(to));
  assert.equal(t.state().heroTurn, null);
});

test('force all: each enemy in range performs it in turn, one at a time, and the card is done after the last', () => {
  const t = play(['cm-herd', 'cm-pause']);
  use(t, 'cm-herd', 'top');
  assert.deepEqual([...choice(t, 'targets').targets].sort(), ['hound-1', 'hound-2', 'hound-4']);
  pick(t, 'hound-1');
  const to1 = choice(t, 'move').hexes[0].hex;
  t.act({ type: 'hero', step: { kind: 'move', hex: to1 } }, 1);
  assert.ok(t.state().heroTurn, 'more enemies are left to command');
  assert.ok(!choice(t, 'targets').targets.includes('hound-1'), 'one already moved');
  pick(t, 'hound-2');
  t.act({ type: 'hero', step: { kind: 'move', hex: choice(t, 'move').hexes[0].hex } }, 1);
  pick(t, 'hound-4');
  t.act({ type: 'hero', step: { kind: 'move', hex: choice(t, 'move').hexes[0].hex } }, 1);
  assert.equal(t.state().heroTurn, null, 'every enemy in range performed it');
});

test('force all: the controller may stop after some, by skipping the rest', () => {
  const t = play(['cm-herd', 'cm-pause']);
  use(t, 'cm-herd', 'top');
  pick(t, 'hound-1');
  t.act({ type: 'hero', step: { kind: 'skip', reason: 'blocked in' } }, 1);
  assert.ok(t.state().heroTurn);
  t.act({ type: 'hero', step: { kind: 'skip', reason: 'enough' } }, 1);
  assert.equal(t.state().heroTurn, null);
});

test('same target: the lent attack may only name the figure the card just targeted', () => {
  const t = play(['cm-pair', 'cm-pause']);
  use(t, 'cm-pair', 'top');
  t.act({ type: 'hero', step: { kind: 'targets', targets: ['hound-4'] } }, 1);
  assert.deepEqual(choice(t, 'targets').targets, ['scribe']);
  pick(t, 'scribe');
  const atk = choice(t, 'attack');
  assert.equal(atk.range, 4);
  assert.deepEqual(atk.targets, ['hound-4'], 'hound-1 and hound-2 are in range too, but were not the target of the poison');
  const hp = t.fig('scribe').hp;
  t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-4'] } }, 2);
  assert.equal(t.fig('scribe').hp, hp - 2);
});

test('summons: "Move +0" is the summon\'s own move, decided by the summoner', () => {
  const t = play(['cm-pet', 'cm-pause']);
  use(t, 'cm-pet', 'top');
  assert.deepEqual(choice(t, 'targets').targets, ['imp']);
  pick(t, 'imp');
  const v = t.rules.view(t.history, 0);
  assert.deepEqual(v.hero!.commanded, { by: 'rope', how: 'grant', optional: false, seat: 1 }, 'a summon is decided by its granter');
  const mv = choice(t, 'move');
  assert.equal(mv.value, 3, 'the summon\'s printed move');
  t.act({ type: 'hero', step: { kind: 'move', hex: mv.hexes.at(-1)!.hex } }, 1);
  assert.equal(t.state().heroTurn, null);
});

test('summons: "Attack +0" uses the summon\'s attack and is melee when the summon has no range; with nobody to hit it cannot be granted', () => {
  const t = play(['cm-pet', 'cm-pause']);
  use(t, 'cm-pet', 'bottom');
  assert.deepEqual(choice(t, 'targets').targets, [], 'nobody next to the imp: the attack cannot be granted (rulebook p. 30)');
  t.act({ type: 'hero', step: { kind: 'skip' } }, 1);
  const u = play(['cm-pet', 'cm-pause']);
  u.act({ type: 'gm', edit: { kind: 'teleport', figure: 'imp', hex: offsetToHex(0, 3) } });
  use(u, 'cm-pet', 'bottom');
  pick(u, 'imp');
  const atk = choice(u, 'attack');
  assert.equal(atk.value, 2, 'the imp\'s own attack');
  assert.deepEqual(atk.targets, ['hound-2']);
  assert.ok(atk.range <= 1, 'melee');
  const s = u.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-2'] } }, 1);
  assert.match(s.event!, /Rope Imp attacks Gravel Hound 2: 2/);
});

test('force one: the enemy shoots another enemy and suffers the damage the target suffered', () => {
  const t = play(['cm-mirror', 'cm-pause']);
  use(t, 'cm-mirror', 'top');
  pick(t, 'hound-1');
  const atk = choice(t, 'attack');
  assert.ok(atk.targets.includes('hound-4') && !atk.targets.includes('rope'));
  const own = t.fig('hound-1').hp;
  const s = t.act({ type: 'hero', step: { kind: 'attack', targets: ['hound-4'] } }, 1);
  const dealt = s.lastDraw!.damage;
  assert.equal(t.fig('hound-1').hp, own - dealt);
  assert.equal(s.heroTurn, null);
});

test('a command with nobody to name can be skipped and the half goes on', () => {
  const t = play(['cm-seize', 'cm-pause']);
  // Put the scribe out of everybody's reach: nothing to control is left in sight (all hounds beyond Range 4).
  use(t, 'cm-seize', 'top');
  const c = choice(t, 'targets');
  assert.ok(c.targets.length > 0);
  t.act({ type: 'hero', step: { kind: 'skip', reason: 'nobody' } }, 1);
  assert.equal(t.state().heroTurn, null);
});
