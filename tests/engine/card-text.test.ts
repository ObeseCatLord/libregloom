import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lineText, readRows } from '../../src/ui/card-text';
import { ICONS, iconHtml, consumeHtml, isAction } from '../../src/ui/icons';

const texts = (rows: string[]) => readRows(rows).map(lineText);

test('a card half reads into one line per action, an icon and a number per clause', () => {
  assert.deepEqual(texts(['Attack 2, range 3. Pull 2.']), ['attack 2, range 3', 'pull 2']);
  assert.deepEqual(texts(['Move 3, jump. Lost.']), ['move 3, jump']);
  assert.deepEqual(texts(['Attack 3, adjacent. Push 2.']), ['attack 3, adjacent', 'push 2']);
  assert.deepEqual(texts(['Heal [Heal] 5', 'Shield 1, retaliate 2']), ['heal 5', 'shield 1, retaliate 2']);
});

test('consumes show the element, conditions and elements are icons, persistence is a mark', () => {
  const [line] = readRows(['Consume fire or ice: poison, wound.']);
  assert.deepEqual(line.parts[0], { kind: 'consume', elements: ['fire', 'ice'] });
  assert.deepEqual(line.parts.slice(1), [{ kind: 'icon', icon: 'poison' }, { kind: 'icon', icon: 'wound' }]);
  assert.deepEqual(readRows(['Infuse air.']), [{ parts: [{ kind: 'infuse', element: 'air' }] }]);
  const [p] = readRows(['Persistent, 3 uses.']);
  assert.equal(p.parts[0].kind === 'icon' && p.parts[0].icon, 'persistent');
  assert.deepEqual(p.parts[1], { kind: 'text', text: '3 uses' });
});

test('anything without an icon stays as text, so nothing on a card is dropped', () => {
  assert.deepEqual(texts(['Take 1 damage. Gain a cloak of shadows']), ['Take 1 damage', 'Gain a cloak of shadows']);
  const [l] = readRows(['Attack 2, flurry 4']);
  assert.deepEqual(l.parts, [{ kind: 'icon', icon: 'attack', value: '2' }, { kind: 'text', text: 'flurry 4' }]);
});

test('every action, condition, element and mark the cards use has an icon, and a consume is the element crossed out', () => {
  for (const name of ['move', 'attack', 'range', 'target', 'jump', 'fly', 'push', 'pull', 'heal', 'shield', 'retaliate', 'loot', 'pierce', 'xp',
    'poison', 'wound', 'stun', 'muddle', 'immobilize', 'disarm', 'strengthen', 'invisible', 'curse', 'bless',
    'fire', 'ice', 'air', 'earth', 'light', 'dark', 'lost', 'persistent', 'discard']) {
    assert.ok(ICONS[name], `${name} has no icon`);
    assert.match(iconHtml(name)!, /<svg/);
  }
  assert.ok(isAction('attack'));
  assert.match(consumeHtml('fire'), /consume/);
  assert.equal(iconHtml('nonsense'), undefined);
});

test('a monster card line reads into icons with the resulting numbers', () => {
  const [l] = readRows(['Move +1 = 3 / 4, Attack +0 = 2 / 3, Range +1 = 2']);
  assert.deepEqual(l.parts.map(p => p.kind === 'icon' ? [p.icon, p.value] : p), [['move', '3 / 4'], ['attack', '2 / 3'], ['range', '2']]);
  assert.deepEqual(texts(['Shield 1 (allies)']), ['shield 1']);
});
