import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Labels, normalizeKnownCardNames, readCard } from '../../src/import/ghs';
import { loadContent } from '../../src/play/content';

const labels = new Labels({ ability: { 'Potent Potable': 'Potent Potable', 'Potent Potables': 'Potent Potables' } });
const card = (id: number, name: string) => ({
  cardId: id, name, level: 1, initiative: id,
  actions: [{ type: 'attack', value: 3, subActions: [{ type: 'range', value: 3 }, { type: 'condition', value: 'muddle' }] }],
  bottomActions: [],
});

test('GH2E Tinkerer name corrections retain both card identities and the printed range', () => {
  const potent = readCard(card(30, 'Potent Potable'), 'tinkerer', labels, 'gh2e');
  const flash = readCard(card(33, 'Potent Potables'), 'tinkerer', labels, 'gh2e');
  assert.deepEqual([potent.id, flash.id], [30, 33]);
  assert.deepEqual([potent.name, flash.name], ['Potent Potables', 'Disorienting Flash']);
  assert.deepEqual(potent.top.rows, ['Attack 3, Range 3, Muddle']);
  assert.equal(potent.top.abilities.attack?.Range, 3);
});

test('normalizing a stale cache changes only the known GH2E Tinkerer display names', () => {
  const stale = [
    readCard(card(31, 'Ordinary'), 'tinkerer', labels, 'gh2e'),
    { ...readCard(card(30, 'Potent Potable'), 'tinkerer', labels, 'gh2e'), name: 'Potent Potable' },
    { ...readCard(card(33, 'Potent Potables'), 'tinkerer', labels, 'gh2e'), name: 'Potent Potables' },
  ];
  const fixed = normalizeKnownCardNames(stale);
  assert.deepEqual(fixed.map(c => [c.id, c.key, c.name]), [
    [31, 'gh2e/tinkerer/31', 'Ordinary'],
    [30, 'gh2e/tinkerer/30', 'Potent Potables'],
    [33, 'gh2e/tinkerer/33', 'Disorienting Flash'],
  ]);
});

test('loading a stale GH2E cache fixes the names without merging its cards', async () => {
  const stale = [
    { ...readCard(card(30, 'Potent Potable'), 'tinkerer', labels, 'gh2e'), name: 'Potent Potable' },
    { ...readCard(card(33, 'Potent Potables'), 'tinkerer', labels, 'gh2e'), name: 'Potent Potables' },
  ];
  const files: Record<string, unknown> = {
    'scenarios/demo.json': {}, 'classes.json': [], 'cards.json': stale, 'monsters.json': [], 'monster-cards.json': [],
    'party.json': null, 'manifest.json': {}, 'summons.json': [], 'items.json': [], 'story.json': null,
    'campaign/treasures.json': [], 'campaign/labels.json': { treasures: {} },
  };
  const content = await loadContent(async <V>(path: string) => files[path] as V, 'demo');
  assert.deepEqual([...content.cards.values()].map(c => [c.id, c.name]), [[30, 'Potent Potables'], [33, 'Disorienting Flash']]);
});

test('a range immediately followed by XP instructions remains a valued icon', async () => {
  const { readRows } = await import('../../src/ui/card-text');
  const lines = readRows(['Stun, Target 3, Range 3 Gain Experience for each target.']);
  assert.deepEqual(lines[0].parts.at(-1), { kind: 'icon', icon: 'range', value: '3' });
  assert.deepEqual(lines[1].parts, [{ kind: 'text', text: 'Gain Experience for each target' }]);
});

test('a cached nested attack summary retains its numerical attack, range and conditions', async () => {
  const { readHalf } = await import('../../src/engine/hero-read');
  const half = readCard(card(33, 'Example'), 'tinkerer', labels, 'gh2e').top;
  const attack = readHalf({ ...half, actions: undefined }).acts[0];
  assert.equal(attack.kind, 'attack');
  if (attack.kind === 'attack') {
    assert.equal(attack.value, 3);
    assert.equal(attack.range, 3);
    assert.deepEqual(attack.conditions, ['muddle']);
  }
});
