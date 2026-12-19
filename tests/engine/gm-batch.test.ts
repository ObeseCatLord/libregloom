// A GM batch: a checkpoint, the changes read back in plain words, one commit that undoes at once, and a discard.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { batchChanges, batchGhosts, undoTarget } from '../../src/play/gm-batch';
import { table } from './helpers';
import type { Action } from '../../src/play/rules';

function edited() {
  const t = table('conditions-gallery');
  const base = t.history.length - 1;
  const rope = t.fig('rope'), hound = t.fig('hound-1');
  const from = { ...hound.hex };
  t.act({ type: 'gm', edit: { kind: 'teleport', figure: 'hound-1', hex: { q: from.q + 3, r: from.r } } });
  t.act({ type: 'gm', edit: { kind: 'hp', figure: 'rope', hp: rope.hp - 2 } });
  t.act({ type: 'condition', figure: 'rope', condition: 'wound', on: true });
  return { t, base, from, hound, rope };
}

test('the summary reads each change in plain words', () => {
  const { t, base, from } = edited();
  const lines = batchChanges(t.history[base], t.history.at(-1)!);
  assert.ok(lines.includes(`${t.fig('hound-1').name}: (${from.q}, ${from.r}) → (${from.q + 3}, ${from.r}), 3 hexes`), lines.join(' | '));
  assert.ok(lines.some(l => /^Ropewright: HP \d+ → \d+; gains wound$/.test(l)), lines.join(' | '));
});

test('ghosts mark where moved figures were at the checkpoint', () => {
  const { t, base, from } = edited();
  assert.deepEqual(batchGhosts(t.history[base], t.history.at(-1)!), [{ figure: 'hound-1', hex: from }]);
  assert.deepEqual(batchGhosts(t.history[base], t.history[base]), []);
});

test('committing records one grouped ruling, and undo goes back to the checkpoint in one step', () => {
  const { t, base } = edited();
  const summary = batchChanges(t.history[base], t.history.at(-1)!);
  t.act({ type: 'gm-batch', from: base, summary, note: 'fixing a push' });
  const log = t.rules.view(t.history, 0).log;
  const last = log.at(-1)!;
  assert.equal(last.batchFrom, base);
  assert.match(last.text, /^GM batch, 2 changes \(fixing a push\):\n· /);
  assert.deepEqual(log.slice(base + 1, -1).map(e => e.grouped), [true, true, true]);
  assert.equal(undoTarget(log, last.revision), base);
  // The batch itself changes nothing.
  assert.deepEqual(t.history.at(-1)!.figures, t.history.at(-2)!.figures);
  const back = t.act({ type: 'rollback', to: undoTarget(log, last.revision)! });
  assert.equal(back.figures.find(f => f.id === 'rope')!.hp, t.history[base].figures.find(f => f.id === 'rope')!.hp);
});

test('discarding goes back to the checkpoint and leaves nothing grouped', () => {
  const { t, base, hound } = edited();
  t.act({ type: 'rollback', to: base });
  assert.deepEqual(t.fig('hound-1').hex, hound.hex);
  assert.deepEqual(batchChanges(t.history[base], t.history.at(-1)!), []);
  assert.ok(!t.rules.view(t.history, 0).log.some(e => e.grouped || e.batchFrom !== undefined));
});

test('only the host commits a batch', () => {
  const { t, base } = edited();
  assert.throws(() => t.act({ type: 'gm-batch', from: base, summary: [] }, 1), /host/);
});

// ---- the atomic commit: the whole GM session is one journal entry --------------------------------------------------

function staged(t: ReturnType<typeof table>) {
  const rope = t.fig('rope'), hound = t.fig('hound-1');
  return [
    { type: 'gm', edit: { kind: 'teleport', figure: 'hound-1', hex: { q: hound.hex.q + 3, r: hound.hex.r } } },
    { type: 'gm', edit: { kind: 'hp', figure: 'rope', hp: rope.hp - 2 } },
    { type: 'condition', figure: 'rope', condition: 'wound', on: true },
  ] as Action[];
}

test('a GM commit is one journal entry holding every edit, and the table ends up as if each had been applied', () => {
  const t = table('conditions-gallery');
  const probe = table('conditions-gallery');
  const edits = staged(t);
  for (const e of edits) probe.act(e);
  const before = t.history.length;
  const summary = batchChanges(t.history.at(-1)!, probe.state());
  t.act({ type: 'gm-commit', actions: edits, summary, note: 'fixing a push' });
  assert.equal(t.history.length, before + 1, 'one revision, not one per edit');
  assert.equal(t.journal.commands.at(-1)!.action.type, 'gm-commit');
  assert.deepEqual(t.state().figures, probe.state().figures);
  const last = t.rules.view(t.history, 0).log.at(-1)!;
  assert.match(last.text, /^GM commit, 2 changes \(fixing a push\):\n· /);
  assert.equal(last.batchFrom, before - 1);
  assert.ok(!t.rules.view(t.history, 0).log.some(e => e.grouped), 'nothing is hidden behind it: there are no parts');
});

test('the summary carries the old and the new values', () => {
  const t = table('conditions-gallery');
  const probe = table('conditions-gallery');
  const hp = t.fig('rope').hp;
  for (const e of staged(t)) probe.act(e);
  const lines = batchChanges(t.history.at(-1)!, probe.state());
  assert.ok(lines.some(l => l.includes(`HP ${hp} → ${hp - 2}`)), lines.join(' | '));
});

test('undo takes a whole GM commit back in one step, and a journal with one replays to the same table', () => {
  const t = table('conditions-gallery');
  const base = t.history.length - 1;
  t.act({ type: 'gm-commit', actions: staged(t), summary: ['three edits'] });
  const log = t.rules.view(t.history, 0).log;
  assert.equal(undoTarget(log, t.history.length - 1), base);
  const replayed = t.rules.replay(t.journal);
  assert.deepEqual(replayed.at(-1)!.figures, t.state().figures);
  assert.equal(replayed.length, t.history.length);
  t.act({ type: 'rollback', to: base });
  assert.equal(t.fig('rope').hp, t.history[base].figures.find(f => f.id === 'rope')!.hp);
});

test('a GM commit is refused for guests, when empty, when an edit fails, and when it tries to nest', () => {
  const t = table('conditions-gallery');
  assert.throws(() => t.act({ type: 'gm-commit', actions: staged(t), summary: [] }, 1), /host/);
  assert.throws(() => t.act({ type: 'gm-commit', actions: [], summary: [] }), /between 1 and/);
  assert.throws(() => t.act({ type: 'gm-commit', actions: [{ type: 'rollback', to: 0 }], summary: [] }), /cannot be part/);
  assert.throws(() => t.act({ type: 'gm-commit', actions: [{ type: 'gm', edit: { kind: 'hp', figure: 'nobody', hp: 1 } }], summary: [] }), /not on the table/);
  assert.equal(t.history.length, t.journal.commands.length + 1, 'a refused commit leaves the journal alone');
});
