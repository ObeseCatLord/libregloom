// Monster ability cards that are sentences: damage the figure suffers or deals around it, loot, a trap,
// and an infusion that follows consuming any element. Made-up cards in the imports' keys, played
// headlessly like tests/engine/monster-abilities.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { textExtra } from '../../src/engine/card-read';
import type { Fixture } from '../../src/engine/fixture';
import { runMonsters } from '../../src/engine/monster-turn';
import { onMonsterTurn, table } from './helpers';

type Card = NonNullable<NonNullable<Fixture['ai']>['card']>;
const figure = (id: string, kind: 'hero' | 'monster', at: [number, number], extra: Record<string, unknown> = {}) =>
  ({ id, name: id.replace(/-/g, ' '), kind, at, hp: 10, ...(kind === 'monster' ? { group: 'Pack', initiative: 40 } : { seat: 0 }), ...extra }) as Fixture['figures'][number];
const grid = (cols: number, rows: number) => Array.from({ length: rows }, () => Array(cols).fill('.').join(' '));
const withCard = (id: string, map: string[], figures: Fixture['figures'], card: Card, extra: Partial<Fixture> = {}): Fixture =>
  ({ schema: 1, id: `test/${id}`, title: id, category: 'Test', look: id, map, figures, ai: { figure: 'pack-1', action: {}, card }, ...extra });
const playOut = (t: ReturnType<typeof table>) => {
  for (let i = 0; i < 40; i++) {
    runMonsters(t.content, t.rules, t.state, a => t.act(a));
    const pending = t.rules.view(t.history, 0).monsters.turn?.pending;
    if (!pending) return;
    t.act({ type: 'monster', step: { kind: 'pick', choice: pending.kind, value: pending.options[0].value } });
  }
  throw Error('the turn did not finish');
};
const log = (t: ReturnType<typeof table>) => t.rules.view(t.history, 0).log.map(l => l.text);

test('sentences read: suffer damage, damage all around, loot, a trap; anything else is not read', () => {
  assert.deepEqual(textExtra('Suffer 2 damage'), { kind: 'damage', amount: 2, who: 'self' });
  assert.deepEqual(textExtra('Deal 1 damage, Self'), { kind: 'damage', amount: 1, who: 'self' });
  assert.deepEqual(textExtra('All adjacent allies and enemies suffer 3 damage.'), { kind: 'damage', amount: 3, who: 'adjacent' });
  assert.deepEqual(textExtra('Loot 2'), { kind: 'loot', range: 2 });
  assert.deepEqual(textExtra('Create one 4 damage trap in an adjacent empty hex closest to an enemy.'), { kind: 'trap', damage: 4 });
  assert.equal(textExtra('Do a little dance'), null);
});

test('suffer damage is not targeted: the monster takes it with nobody in range, and the self stun still follows', () => {
  const t = onMonsterTurn(table(withCard('suffer', grid(8, 3), [figure('rope', 'hero', [7, 2], { hp: 20 }), figure('pack-1', 'monster', [0, 0], { move: 0, attack: 1, hp: 6 })],
    { Abilities: { A1: { Text: 'Suffer 1 damage' }, A2: { Stun: true, Filter: 'Self' } } })), 'pack');
  playOut(t);
  assert.equal(t.fig('pack-1').hp, 5);
  assert.ok(t.fig('pack-1').conditions.includes('stun') || log(t).some(l => /stunned/.test(l)));
  assert.ok(log(t).some(l => /suffers 1/.test(l)), log(t).join('\n'));
});

test('damage to everything adjacent reaches both sides and ignores shield, and not those further off', () => {
  const t = onMonsterTurn(table(withCard('around', grid(8, 3), [
    figure('rope', 'hero', [1, 1], { hp: 20 }), figure('scribe', 'hero', [6, 1], { hp: 20, seat: 1 }), figure('pack-1', 'monster', [0, 1], { move: 0, attack: 1, hp: 8 }),
    figure('pack-2', 'monster', [0, 0], { move: 0, attack: 1, hp: 8, group: 'Pack' }),
  ], { Abilities: { A1: { Text: 'All adjacent allies and enemies suffer 2 damage.' } } })), 'pack');
  t.act({ type: 'bonus', figure: 'rope', shield: 4, retaliate: 0 });
  playOut(t);
  assert.equal(t.fig('rope').hp, 18, 'the adjacent hero suffers it through its shield');
  assert.equal(t.fig('scribe').hp, 20, 'a far hero does not');
  assert.ok(t.fig('pack-2').hp <= 6, 'an adjacent monster suffers it too');
});

test('loot: the monster takes the money tokens in range and nobody drops them again', () => {
  const t = onMonsterTurn(table(withCard('loot', ['. $ . . .', '. . . . .', '. . . . $'], [figure('rope', 'hero', [4, 1], { hp: 20 }), figure('pack-1', 'monster', [0, 0], { move: 0, attack: 0 })],
    { Abilities: { A1: { Text: 'Loot 1' } } })), 'pack');
  const coins = () => t.state().props.filter(p => !p.gone && p.kind === 'loot').length;
  assert.equal(coins(), 2);
  playOut(t);
  assert.equal(coins(), 1, 'the token beside it is taken; the far one stays');
});

test('a trap is set in the empty hex beside the monster closest to an enemy, and springs for its own damage', () => {
  const t = onMonsterTurn(table(withCard('trap', grid(9, 3), [figure('rope', 'hero', [8, 1], { hp: 20 }), figure('pack-1', 'monster', [2, 1], { move: 0, attack: 0 })],
    { Abilities: { A1: { Text: 'Create one 4 damage trap in an adjacent empty hex closest to an enemy.' } } })), 'pack');
  playOut(t);
  const traps = t.state().props.filter(p => p.kind === 'trap' && !p.gone);
  assert.equal(traps.length, 1, log(t).join('\n'));
  assert.equal(traps[0].value, 4);
  const near = (a: { q: number; r: number }, b: { q: number; r: number }) => Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.q + a.r - b.q - b.r));
  assert.equal(near(traps[0].hex, t.fig('pack-1').hex), 1);
  const east = { q: t.fig('pack-1').hex.q + 1, r: t.fig('pack-1').hex.r };
  assert.deepEqual(traps[0].hex, east, 'on the side of the hero');
  // A hero stepping on it takes the trap's own damage, not the scenario's.
  const fresh = onMonsterTurn(table(withCard('trap-spring', grid(9, 3), [figure('rope', 'hero', [8, 1], { hp: 20 }), figure('pack-1', 'monster', [2, 1], { move: 0, attack: 0 })], { Abilities: { A1: { Text: 'Loot 1' } } })), 'pack');
  const s = structuredClone(fresh.state());
  s.props.push({ ...traps[0], id: 'tx', gone: false });
  fresh.history.push({ ...s, parentRevision: fresh.history.length - 1 });
  const hp = fresh.fig('rope').hp;
  fresh.act({ type: 'trap', figure: 'rope', prop: 'tx' });
  assert.equal(fresh.fig('rope').hp, hp - 4);
});

test('consume any element: infuse another. The group takes the ready element at the start and infuses after its turn; with nothing ready nothing happens', () => {
  const card: Card = { Abilities: { A1: { Attack: 0, Range: 0, Target: 1 } }, Consumes: { C1: { Elements: ['wild'], Abilities: { A1: { Text: 'Infuse ice' } } } } };
  const map = grid(6, 2);
  const figs = () => [figure('rope', 'hero', [1, 0], { hp: 30 }), figure('pack-1', 'monster', [0, 0], { move: 0, attack: 1 })];
  const ready = onMonsterTurn(table(withCard('wild', map, figs(), card, { elements: { fire: 'strong' } })), 'pack');
  playOut(ready);
  assert.equal(ready.state().elements.fire, 0, 'the ready element is consumed');
  assert.ok(ready.state().elements.ice > 0, 'and the named one infused');
  const none = onMonsterTurn(table(withCard('wild-none', map, figs(), card)), 'pack');
  playOut(none);
  assert.equal(none.state().elements.ice, 0);
});

test('a negative condition on a consumed ability with its own range and target is its own ability when the card has no attack', () => {
  const card: Card = { Abilities: { H1: { Heal: 2, Filter: 'Self' } }, Consumes: { C1: { Elements: ['earth'], Abilities: { A1: { Immobilize: true, Target: -1, Range: 3, Filter: 'Enemy' } } } } };
  const t = onMonsterTurn(table(withCard('consume-condition', grid(6, 2), [figure('rope', 'hero', [2, 0], { hp: 30 }), figure('pack-1', 'monster', [0, 0], { move: 0, attack: 0, hp: 5, maxHp: 8 })], card, { elements: { earth: 'strong' } })), 'pack');
  playOut(t);
  assert.ok(t.fig('rope').conditions.includes('immobilize'), log(t).join('\n'));
  assert.equal(t.fig('pack-1').hp, 7);
});
