// The host's chosen modifier cards for an attack by hand (GM mode), and the decks as the view shows them (pips).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BASE_DECK } from '../../src/play/rules';
import { table } from './helpers';

const count = (cards: string[]) => cards.reduce<Record<string, number>>((n, c) => ({ ...n, [c]: (n[c] ?? 0) + 1 }), {});

test('the view tells each card left in a modifier deck, and what has been drawn', () => {
  const t = table('shield-and-retaliate');
  const v0 = t.rules.view(t.history, 0);
  assert.deepEqual(v0.monsterModifiers.pool, count(BASE_DECK));
  assert.equal(v0.monsterModifiers.draw, 20);
  const hero = v0.heroes[0];
  assert.equal(Object.values(hero.modifiers.pool).reduce((a, b) => a + b, 0), hero.modifiers.draw);
  t.act({ type: 'attack', attacker: 'hound-1', target: 'rope', value: 2 });
  const v1 = t.rules.view(t.history, 0);
  const left = Object.values(v1.monsterModifiers.pool).reduce((a, b) => a + b, 0);
  assert.equal(left, v1.monsterModifiers.draw);
  assert.equal(v1.monsterModifiers.discard.length + left, 20);
  assert.deepEqual(count([...Object.entries(v1.monsterModifiers.pool).flatMap(([c, n]) => Array(n).fill(c) as string[]), ...v1.monsterModifiers.discard]), count(BASE_DECK));
});

test('the host names the modifier card an attack draws; the card comes out of the deck, and only the host may', () => {
  const t = table('shield-and-retaliate');
  const s = t.act({ type: 'attack', attacker: 'rope', target: 'hound-1', value: 3, force: ['+2'] });
  assert.match(s.lastDraw!.cards[0], /^\+2$/);
  assert.equal(s.lastDraw!.result, 5);
  // The deck still holds its twenty cards between the pile and the discard: the +2 came from the pile.
  const hero = s.heroes.find(h => h.id === 'rope')!;
  assert.equal(hero.deck.draw.length + hero.deck.discard.length, BASE_DECK.length);
  assert.equal(hero.deck.discard.at(-1), '+2');
  // Advantage names two cards: the kept one is the better.
  const adv = table('shield-and-retaliate').act({ type: 'attack', attacker: 'rope', target: 'hound-1', value: 2, mode: 'advantage', force: ['-1', '+1'] });
  assert.deepEqual(adv.lastDraw!.cards, ['-1', '+1']);
  assert.equal(adv.lastDraw!.chosen, '+1');
  assert.equal(adv.lastDraw!.result, 3);
  // A guest cannot choose the card.
  assert.throws(() => table('shield-and-retaliate').act({ type: 'attack', attacker: 'hound-1', target: 'rope', value: 2, force: ['x2'] }, 1), /host/);
  // A rolling or doubling card is drawn like any other.
  const dbl = table('shield-and-retaliate').act({ type: 'attack', attacker: 'rope', target: 'hound-1', value: 3, force: ['x2'] });
  assert.equal(dbl.lastDraw!.result, 6);
  const nul = table('shield-and-retaliate').act({ type: 'attack', attacker: 'rope', target: 'hound-1', value: 3, force: ['null'] });
  assert.equal(nul.lastDraw!.result, 0);
});

test('a monster attack names a card from the monsters\' deck, and a figure with no such card in the pile still draws it', () => {
  const t = table('shield-and-retaliate');
  const s = t.act({ type: 'attack', attacker: 'hound-1', target: 'rope', value: 2, force: ['-2'] });
  assert.equal(s.lastDraw!.result, 0);
  assert.equal(s.monsterModifiers.discard.includes('-2'), true);
  // Blessing the hero adds a card to the pile; naming it draws that one and the pile shrinks by one.
  t.act({ type: 'modifier-card', figure: 'rope', card: 'bless' });
  const before = t.state().heroes.find(h => h.id === 'rope')!.deck.draw.length;
  const b = t.act({ type: 'attack', attacker: 'rope', target: 'hound-1', value: 2, force: ['bless'] });
  assert.equal(b.lastDraw!.result, 4);
  assert.equal(b.heroes.find(h => h.id === 'rope')!.deck.draw.length, before - 1);
});
