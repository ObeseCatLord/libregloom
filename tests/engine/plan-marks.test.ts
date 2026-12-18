// What the board marks for a monster's plan: every choice a tie leaves open must be marked, and flat marks must lie
// above the tallest floor tile (a tile that pokes through hides a mark: the second flight lost one of two options).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexKey } from '../../src/hex';
import { zooDeck } from '../../src/content/zoo';
import { fixtureTable } from '../../src/engine/table';
import { buildTableState } from '../../src/bench/state';
import { benchStates } from '../../src/bench/states';
import { FLOOR_TOP, TILE_TOP_MAX, tileLift, TILE_JITTER_STEPS } from '../../src/art/floor';
import { planMarks } from '../../src/play/plan-marks';

test('a tie on where a monster moves marks every option on the board', () => {
  const built = buildTableState(benchStates.find(s => s.id === 'monster-tie') as never);
  const { rules } = fixtureTable(built.fixture!, zooDeck);
  const view = rules.view(built.history, 0);
  const pending = view.monsters.turn?.pending;
  assert.equal(pending?.kind, 'destination');
  assert.ok(pending!.options.length >= 2);
  const marks = planMarks(view)!;
  const marked = new Set(marks.destinations.map(hexKey));
  for (const o of pending!.options) assert.ok(o.hex && marked.has(hexKey(o.hex)), `option ${o.label} has no highlight`);
  assert.equal(marked.size, pending!.options.length);
});

test('flat marks lie above the tallest tile', () => {
  let tallest = 0;
  for (let seed = 0; seed < 1000; seed++) tallest = Math.max(tallest, tileLift(seed));
  assert.equal(tallest, TILE_TOP_MAX);
  assert.ok(FLOOR_TOP > tallest);
  assert.equal(TILE_JITTER_STEPS, 7);
});
