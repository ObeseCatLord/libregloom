// The character modal's pure rules: the modifier deck as ordered pips, the equip slots, the perk shelf and the hand drags.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRules } from '../../src/campaign/data';
import { equipProblems } from '../../src/campaign/rules';
import { deckDelta, deckRows, isEmptyDelta } from '../../src/camp/deck';
import { moveCard } from '../../src/camp/hand';
import { canApply, canRemove, tiles } from '../../src/camp/perks';
import { autoTarget, canEquip, doll, slotKind, type SlotItem } from '../../src/camp/slots';

const item = (id: string, slot: string, name = id): SlotItem => ({ id, name, slot });

test('the deck reads null, -2, -1, +0, +1, +2, x2, then elements, conditions and rolling cards', () => {
  const rows = deckRows([
    { label: 'Rolling Stun', count: 1 }, { label: '+0 Fire', count: 1 }, { label: 'x2', count: 1 }, { label: '+1', count: 5 }, { label: '-1', count: 5 }, { label: '+2', count: 1 },
    { label: '+1 Poison', count: 1 }, { label: 'null', count: 1 }, { label: '-2', count: 1 }, { label: '+0', count: 6 }, { label: 'Rolling +1', count: 2 },
  ]);
  assert.deepEqual(rows.map(r => r.label), ['null', '-2', '-1', '+0', '+1', '+2', 'x2', '+0 Fire', '+1 Poison', 'Rolling +1', 'Rolling Stun']);
  assert.deepEqual(rows.map(r => r.group), ['value', 'value', 'value', 'value', 'value', 'value', 'value', 'element', 'condition', 'rolling', 'rolling']);
});

test('a perk change is the difference between two decks', () => {
  const before = [{ label: '-1', count: 5 }, { label: '+1', count: 5 }];
  const after = [{ label: '-1', count: 4 }, { label: '+1', count: 6 }];
  assert.deepEqual(deckDelta(before, after), { added: { '+1': 1 }, removed: { '-1': 1 } });
  assert.equal(isEmptyDelta(deckDelta(before, before)), true);
});

test('equip slots: one head, body and legs, two hands, small items by level', () => {
  const helm = item('helm', 'Head', 'Helm'); const cap = item('cap', 'head', 'Cap'); const maul = item('maul', 'TwoHand', 'Maul'); const axe = item('axe', 'OneHand', 'Axe'); const hook = item('hook', 'onehand', 'Hook');
  assert.equal(slotKind('SmallItem'), 'small'); assert.equal(slotKind('small'), 'small'); assert.equal(slotKind('twohand'), 'two');
  assert.deepEqual(canEquip(helm, [], 1, 'head'), { ok: true });
  assert.match((canEquip(helm, [], 1, 'legs') as { reason: string }).reason, /goes in head, not a legs slot/, 'wrong slot says what goes where');
  assert.match((canEquip(cap, [helm], 1, 'head') as { reason: string }).reason, /holds Helm/, 'a full slot names what is in it');
  assert.deepEqual(canEquip(helm, [helm], 1, 'head'), { ok: true }, 'the item itself does not block its own slot');
  assert.deepEqual(canEquip(axe, [hook], 1, 'hand-1'), { ok: true });
  assert.match((canEquip(maul, [hook], 1, 'hand-0') as { reason: string }).reason, /needs both hands/);
  assert.match((canEquip(axe, [maul], 1, 'hand-0') as { reason: string }).reason, /Both hands hold Maul/);
  assert.match((canEquip(item('x', 'OneHand', 'X'), [axe, hook], 1, 'hand-0') as { reason: string }).reason, /Both hands are full/);
  const d = doll([maul], 1);
  assert.deepEqual([d.hands[0]?.id, d.hands[1]?.id, d.twoHanded?.id], ['maul', 'maul', 'maul']);
  // Small slots follow the level: half of it, rounded up.
  assert.equal(doll([], 1).small.length, 1); assert.equal(doll([], 4).small.length, 2); assert.equal(doll([], 9).small.length, 5);
  const salve = item('salve', 'SmallItem', 'Salve'); const flint = item('flint', 'SmallItem', 'Flint');
  assert.match((canEquip(flint, [salve], 1, 'small-0') as { reason: string }).reason, /small slot/);
  assert.deepEqual(canEquip(flint, [salve], 3, 'small-1'), { ok: true });
  assert.deepEqual(autoTarget(flint, [salve], 3), { target: 'small-0' }, 'a small slot is any free one');
  assert.match((autoTarget(flint, [salve], 1) as { reason: string }).reason, /full/);
  assert.match((canEquip(item('q', 'QuestItem', 'Q'), [], 1, 'head') as { reason: string }).reason, /no equip slot/);
});

test('the slot model agrees with the rules about what is a problem, in either spelling of the slots', () => {
  const two = [{ name: 'A', slot: 'Head' }, { name: 'B', slot: 'head' }];
  assert.deepEqual(equipProblems(two, 1), ['More than one head item.']);
  assert.deepEqual(equipProblems([{ name: 'M', slot: 'twohand' }, { name: 'S', slot: 'onehand' }], 1), ['More hand items than two hands.']);
  assert.deepEqual(equipProblems([{ name: 'a', slot: 'small' }, { name: 'b', slot: 'SmallItem' }], 1), ['More than 1 small items at level 1.']);
  assert.deepEqual(doll([item('a', 'Head'), item('b', 'head')], 1).extra.map(i => i.id), ['b']);
});

test('perks shelf: a tile per checkmark box, applied tiles first; each move says why it cannot', () => {
  const perks = [{ id: 'p1', text: 'Swap a -1 for a +1', available: 2, ticked: 1, add: ['+1'], remove: ['-1'] }, { id: 'p2', text: 'Add a +2', available: 1, ticked: 0, add: ['+2'], remove: [] }];
  assert.deepEqual(tiles(perks).map(t => `${t.perk}:${t.box}:${t.applied}`), ['p1:0:true', 'p1:1:false', 'p2:0:false']);
  assert.deepEqual(canApply(perks[0], 1, true), { ok: true });
  assert.match((canApply(perks[0], 0, true) as { reason: string }).reason, /No perk to spend/);
  assert.match((canApply({ ...perks[0], ticked: 2 }, 3, true) as { reason: string }).reason, /already ticked/);
  assert.match((canApply(perks[0], 3, false) as { reason: string }).reason, /only be changed in camp/);
  assert.deepEqual(canRemove(perks[0], true), { ok: true });
  assert.match((canRemove(perks[1], true) as { reason: string }).reason, /not on the shelf/);
});

test('perk application and removal change the deck by the perk and no more', () => {
  const rules = buildRules({
    classes: [], cards: [], items: [], scenarios: [],
    perks: [{ id: 'swap', classId: 'c', name: 'swap', text: 'swap', available: 2, add: ['+1'], remove: ['-1'], ignoreScenarioEffects: false, ignoreItemEffects: false }],
    modifiers: { cards: [], decks: [{ id: 'Standard', monster: false, reducedRandomness: false, cards: ['+0', '-1', '-1', '+1'] }] },
  });
  const counts = (ticks: number) => { const m = new Map<string, number>(); for (const c of rules.deckFor('c', ticks ? { swap: ticks } : {}).cards) m.set(c, (m.get(c) ?? 0) + 1); return [...m].map(([label, count]) => ({ label, count })); };
  assert.deepEqual(deckDelta(counts(0), counts(1)), { added: { '+1': 1 }, removed: { '-1': 1 } }, 'one tick: a -1 out, a +1 in');
  assert.deepEqual(deckDelta(counts(1), counts(0)), { added: { '-1': 1 }, removed: { '+1': 1 } }, 'taking it back reverses it');
  assert.deepEqual(deckDelta(counts(0), counts(2)), { added: { '+1': 2 }, removed: { '-1': 2 } }, 'two boxes, two swaps');
});

test('the hand: cards come in up to the limit, go out, and are reordered', () => {
  assert.deepEqual(moveCard([1, 2], 3, 1, 3), { hand: [1, 3, 2] }, 'from the pool into the middle');
  assert.deepEqual(moveCard([1, 2], 3, 2, 3), { hand: [1, 2, 3] });
  assert.match(moveCard([1, 2, 3], 4, 0, 3).error ?? '', /hand is full \(3 of 3\)/i, 'the limit holds');
  assert.deepEqual(moveCard([1, 2, 3], 4, 0, 3).hand, [1, 2, 3], 'and nothing moves');
  assert.deepEqual(moveCard([1, 2, 3], 2, null, 3), { hand: [1, 3] }, 'back to the pool');
  assert.deepEqual(moveCard([1, 2, 3], 1, 3, 3), { hand: [2, 3, 1] }, 'to the end');
  assert.deepEqual(moveCard([1, 2, 3], 3, 0, 3), { hand: [3, 1, 2] }, 'to the front');
  assert.deepEqual(moveCard([1, 2, 3], 1, 2, 3), { hand: [2, 1, 3] }, 'before the card that was third: one step right');
  assert.deepEqual(moveCard([1, 2, 3], 2, 1, 3), { hand: [1, 2, 3] }, 'dropped where it already is');
  assert.deepEqual(moveCard([1, 2, 3], 9, null, 3), { hand: [1, 2, 3] }, 'a card that is not in the hand cannot leave it');
  assert.deepEqual(moveCard([1, 2, 3], 3, 1, 3), { hand: [1, 3, 2] }, 'a full hand may still be reordered');
});

test('a bundled class perk pool builds a view with the labels it adds and removes', async () => {
  const { bundledRules } = await import('../../src/camp/bundled');
  const { memberView } = await import('../../src/camp/view');
  const rules = bundledRules();
  const m = memberView({ id: 'x', name: 'X', classId: 'lantern', level: 1, xp: 0, gold: 0, retired: false, checks: 0, perkPoints: 1, ownedCards: [100, 101, 102], hand: [102, 100, 101], perks: {}, items: [], equipped: [] } as never, rules);
  assert.deepEqual(m.hand, [102, 100, 101]);
  assert.deepEqual(m.perks.find(p => p.id === 'lantern-p2')?.remove, ['-1']);
  assert.deepEqual(m.perks.find(p => p.id === 'lantern-p2')?.add, ['+1']);
});
