// The card choice of card selection: zones, swaps, the click fallback and the reordering of the hand.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clickCard, fromSlots, inOrder, reorder, secondOf, swapSlots, toSlot, type Pick } from '../../src/play/hand-pick';

const none: Pick = { picked: [], lead: null };

test('dropping on the primary then the secondary zone fills them in turn; a drop on an occupied zone sends the occupant back', () => {
  let p = toSlot(none, 5, 'primary');
  assert.deepEqual(p, { picked: [5], lead: 5 });
  p = toSlot(p, 7, 'secondary');
  assert.deepEqual(p, { picked: [5, 7], lead: 5 });
  assert.equal(secondOf(p), 7);
  p = toSlot(p, 9, 'secondary');
  assert.deepEqual(p, { picked: [5, 9], lead: 5 }, '7 went back to the hand');
  p = toSlot(p, 4, 'primary');
  assert.deepEqual(p, { picked: [4, 9], lead: 4 }, '5 went back to the hand');
});

test('a card dragged from one zone to the other swaps them', () => {
  const p: Pick = { picked: [5, 7], lead: 5 };
  assert.deepEqual(toSlot(p, 7, 'primary'), { picked: [7, 5], lead: 7 });
  assert.deepEqual(toSlot(p, 5, 'secondary'), { picked: [7, 5], lead: 7 });
  assert.deepEqual(swapSlots(p), { picked: [7, 5], lead: 7 });
  assert.deepEqual(toSlot(p, 5, 'primary'), p);
});

test('a lone card dropped on the secondary zone leads: the secondary zone is never filled alone', () => {
  assert.deepEqual(toSlot(none, 3, 'secondary'), { picked: [3], lead: 3 });
  assert.deepEqual(toSlot({ picked: [3], lead: 3 }, 3, 'secondary'), { picked: [3], lead: 3 });
});

test('taking a card out of a zone: the other becomes the lead', () => {
  assert.deepEqual(fromSlots({ picked: [5, 7], lead: 5 }, 5), { picked: [7], lead: 7 });
  assert.deepEqual(fromSlots({ picked: [5, 7], lead: 5 }, 7), { picked: [5], lead: 5 });
  assert.deepEqual(fromSlots({ picked: [5], lead: 5 }, 9), { picked: [5], lead: 5 });
});

test('the click fallback: first empty zone, then the secondary is replaced, and a click on a chosen card takes it back', () => {
  let p = clickCard(none, 1);
  assert.deepEqual(p, { picked: [1], lead: 1 });
  p = clickCard(p, 2);
  assert.deepEqual(p, { picked: [1, 2], lead: 1 });
  p = clickCard(p, 3);
  assert.deepEqual(p, { picked: [1, 3], lead: 1 });
  p = clickCard(p, 1);
  assert.deepEqual(p, { picked: [3], lead: 3 });
  assert.deepEqual(clickCard(p, 3), none);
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
