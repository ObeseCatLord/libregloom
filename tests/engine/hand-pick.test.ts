// The card choice of card selection: two freeform slots, swaps, the keyboard's first-empty rule and the reordering of the hand.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyPick, firstEmpty, fromSlots, inOrder, isComplete, isPicked, pickedIds, reorder, swapSlots, toSlot, within, type Pick } from '../../src/play/hand-pick';

const none = emptyPick();

test('dropping on the primary then the secondary slot fills them in turn; a drop on an occupied slot sends the occupant back', () => {
  let p = toSlot(none, 5, 'primary');
  assert.deepEqual(p, { primary: 5, secondary: null });
  p = toSlot(p, 7, 'secondary');
  assert.deepEqual(p, { primary: 5, secondary: 7 });
  assert.equal(isComplete(p), true);
  p = toSlot(p, 9, 'secondary');
  assert.deepEqual(p, { primary: 5, secondary: 9 }, '7 went back to the hand');
  p = toSlot(p, 4, 'primary');
  assert.deepEqual(p, { primary: 4, secondary: 9 }, '5 went back to the hand');
  assert.deepEqual(pickedIds(p), [4, 9]);
});

test('a card dragged from one slot to the other swaps them; to an empty one it moves', () => {
  const p: Pick = { primary: 5, secondary: 7 };
  assert.deepEqual(toSlot(p, 7, 'primary'), { primary: 7, secondary: 5 });
  assert.deepEqual(toSlot(p, 5, 'secondary'), { primary: 7, secondary: 5 });
  assert.deepEqual(swapSlots(p), { primary: 7, secondary: 5 });
  assert.deepEqual(toSlot(p, 5, 'primary'), p);
  assert.deepEqual(toSlot({ primary: 5, secondary: null }, 5, 'secondary'), { primary: null, secondary: 5 });
});

test('the slots are freeform: a card can sit in the secondary slot while the primary is empty, and Ready needs both', () => {
  const p = toSlot(none, 3, 'secondary');
  assert.deepEqual(p, { primary: null, secondary: 3 });
  assert.equal(isComplete(p), false);
  assert.equal(firstEmpty(p), 'primary');
  assert.equal(firstEmpty({ primary: 1, secondary: null }), 'secondary');
  assert.equal(firstEmpty({ primary: 1, secondary: 2 }), null);
  assert.equal(isPicked(p, 3), true);
  assert.equal(isPicked(p, 4), false);
});

test('taking a card out of a slot leaves the other where it is', () => {
  assert.deepEqual(fromSlots({ primary: 5, secondary: 7 }, 5), { primary: null, secondary: 7 });
  assert.deepEqual(fromSlots({ primary: 5, secondary: 7 }, 7), { primary: 5, secondary: null });
  assert.deepEqual(fromSlots({ primary: 5, secondary: null }, 9), { primary: 5, secondary: null });
});

test('cards the hand no longer holds leave the slots', () => {
  assert.deepEqual(within({ primary: 5, secondary: 7 }, [1, 7, 8]), { primary: null, secondary: 7 });
});

test('reordering the hand: before or after a card, or to the end', () => {
  const ids = [1, 2, 3, 4];
  assert.deepEqual(reorder(ids, 4, 2, false), [1, 4, 2, 3]);
  assert.deepEqual(reorder(ids, 1, 3, true), [2, 3, 1, 4]);
  assert.deepEqual(reorder(ids, 2, null, false), [1, 3, 4, 2]);
  assert.deepEqual(reorder(ids, 9, 2, false), ids);
  assert.deepEqual(reorder(ids, 2, 2, true), [1, 3, 4, 2]);
});

test('a saved order wins; new cards follow in their own order; cards that left are dropped', () => {
  assert.deepEqual(inOrder([1, 2, 3, 4], [4, 9, 2]), [4, 2, 1, 3]);
  assert.deepEqual(inOrder([1, 2], undefined), [1, 2]);
});
