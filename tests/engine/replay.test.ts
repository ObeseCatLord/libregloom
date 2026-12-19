// Replay: where each entry's replay starts, what a reset would undo, the one animation plan every commit shares, and the player itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawKey, drawToPop, moveHints, stepPlan } from '../../src/play/animate';
import { createReplay, type ReplayDeps, type ReplayState } from '../../src/play/replay';
import { replayFrom, roundSteps, undoneBy } from '../../src/play/replay-span';
import type { PlayView } from '../../src/play/rules';
import { table } from './helpers';

function played() {
  const t = table('conditions-gallery');
  const base = t.history.length - 1;
  const hound = t.fig('hound-1');
  t.act({ type: 'gm', edit: { kind: 'hp', figure: 'rope', hp: t.fig('rope').hp - 1 } });
  t.act({ type: 'attack', attacker: 'rope', target: 'hound-1', value: 1 });
  const attackAt = t.history.length - 1;
  t.act({ type: 'gm-commit', actions: [{ type: 'gm', edit: { kind: 'teleport', figure: 'hound-1', hex: { q: hound.hex.q + 3, r: hound.hex.r } } }, { type: 'gm', edit: { kind: 'hp', figure: 'rope', hp: 3 } }], summary: ['moved', 'hp'] });
  const ruling = t.history.length - 1;
  t.act({ type: 'rollback', to: attackAt });
  const restore = t.history.length - 1;
  return { t, base, attackAt, ruling, restore };
}
const view = (t: ReturnType<typeof table>, i: number) => t.rules.view(t.history.slice(0, i + 1), 0);

test('a replay starts from the state the commit was applied to; a ruling from its checkpoint; a restore from the table it left', () => {
  const { t, base, attackAt, ruling, restore } = played();
  assert.equal(replayFrom(t.history[0], 0), null);
  assert.equal(replayFrom(t.history[base + 1], base + 1), base);
  assert.equal(replayFrom(t.history[attackAt], attackAt), attackAt - 1);
  assert.equal(replayFrom(t.history[ruling], ruling), attackAt, 'a commit carries its whole ruling from the checkpoint');
  assert.equal(replayFrom(t.history[restore], restore), restore - 1, 'a restore replays from the table it threw away, not the one it went back to');
});

test('log entries say where their replay starts and which round they belong to', () => {
  const { t, attackAt, restore } = played();
  const log = view(t, restore).log;
  assert.equal(log[0].from, undefined);
  assert.equal(log[attackAt].from, attackAt - 1);
  assert.equal(log[restore].from, restore - 1);
  assert.ok(log.every(e => e.round === 1));
  assert.deepEqual(roundSteps(log, 1).map(e => e.revision), log.filter(e => e.active && e.revision > 0).map(e => e.revision));
  assert.deepEqual(roundSteps(log, 2), []);
});

test('a reset names the live entries after the target, a committed ruling once, and nothing from an undone branch', () => {
  const { t, base, attackAt, ruling, restore } = played();
  const log = view(t, restore).log;
  assert.deepEqual(undoneBy(log, base).map(e => e.revision), [base + 1, attackAt, restore]);
  assert.deepEqual(undoneBy(log, restore), []);
  assert.equal(log[ruling].active, false, 'the ruling is on the branch the restore left');
  const before = view(t, ruling).log;
  assert.deepEqual(undoneBy(before, attackAt).map(e => e.revision), [ruling]);
});

test('every commit animates from the same plan: restores snap, attacks pop their draw, rulings walk straight', () => {
  const { t, attackAt, ruling, restore } = played();
  const plain = stepPlan(view(t, attackAt - 1), view(t, attackAt), false);
  assert.equal(plain.snap, false);
  assert.ok(plain.pop, 'the attack drew a modifier');
  assert.equal(drawToPop(view(t, attackAt))?.text, plain.pop!.text);
  assert.equal(drawKey(view(t, attackAt)), `${attackAt}|${plain.pop!.text}`);
  assert.deepEqual(plain.hints, []);
  const rule = stepPlan(view(t, attackAt), view(t, ruling), true);
  assert.equal(rule.pop, null, 'a ruling does not pop the earlier attack again');
  assert.deepEqual(rule.hints.map(x => x.figure), ['hound-1']);
  assert.equal(rule.hints[0].path.length, 2);
  assert.equal(stepPlan(view(t, restore - 1), view(t, restore), false).snap, true);
  assert.deepEqual(moveHints(view(t, attackAt), view(t, attackAt)), []);
});

// ---- the player ----------------------------------------------------------------------------------------------------

function rig(t: ReturnType<typeof table>, o: { missing?: number } = {}) {
  const calls: string[] = [];
  const states: (ReplayState | null)[] = [];
  const deps: ReplayDeps = {
    fetch: async (from, to) => (to === o.missing ? null : { before: view(t, from), after: view(t, to) }),
    show: (v, plan) => calls.push(`show ${v.revision}${plan.snap ? ' snap' : ''}${plan.pop ? ' pop' : ''}${plan.hints.length ? ' hints' : ''}`),
    settled: async () => {},
    sleep: async () => {},
    changed: s => states.push(s && { ...s }),
    finish: () => calls.push('live'),
  };
  return { calls, states, replay: createReplay(deps, { lead: 0, hold: 0 }) };
}
const flush = () => new Promise(r => setTimeout(r, 5));

test('one entry: the state before, the commit, then back to the live table', async () => {
  const { t, attackAt } = played();
  const { calls, states, replay } = rig(t);
  replay.start([{ revision: attackAt, from: attackAt - 1, text: 'attack' }]);
  await flush();
  assert.deepEqual(calls, [`show ${attackAt - 1} snap`, `show ${attackAt} pop`, 'live']);
  assert.equal(replay.active(), false);
  assert.equal(states.at(-1), null);
});

test('a GM ruling plays all its changes at once, walking the figure it moved', async () => {
  const { t, attackAt, ruling } = played();
  const { calls, replay } = rig(t);
  replay.start([{ revision: ruling, from: replayFrom(t.history[ruling], ruling)!, text: 'ruling' }]);
  await flush();
  assert.deepEqual(calls, [`show ${attackAt} snap`, `show ${ruling} hints`, 'live']);
});

test('a round plays its entries in order and does not jump back between neighbours', async () => {
  const { t, base, attackAt } = played();
  const { calls, replay } = rig(t);
  replay.start([{ revision: base + 1, from: base, text: 'a' }, { revision: attackAt, from: base + 1, text: 'b' }]);
  await flush();
  assert.deepEqual(calls, [`show ${base} snap`, `show ${base + 1}`, `show ${attackAt} pop`, 'live']);
});

test('stopping ends it at once and shows the live table; a missing view skips the step', async () => {
  const { t, base, attackAt } = played();
  const a = rig(t);
  a.replay.start([{ revision: base + 1, from: base, text: 'a' }, { revision: attackAt, from: base + 1, text: 'b' }]);
  a.replay.stop();
  await flush();
  assert.deepEqual(a.calls, ['live']);
  const b = rig(t, { missing: base + 1 });
  b.replay.start([{ revision: base + 1, from: base, text: 'a' }, { revision: attackAt, from: base + 1, text: 'b' }]);
  await flush();
  assert.deepEqual(b.calls, [`show ${base + 1} snap`, `show ${attackAt} pop`, 'live']);
});

test('stepping by hand: pause after a step, go to another, play on', async () => {
  const { t, base, attackAt } = played();
  const { calls, states, replay } = rig(t);
  const steps = [{ revision: base + 1, from: base, text: 'a' }, { revision: attackAt, from: base + 1, text: 'b' }];
  replay.start(steps);
  replay.pause();
  await flush();
  assert.equal(replay.active(), true, 'paused, not ended');
  assert.equal(replay.state()!.playing, false);
  assert.equal(replay.state()!.index, 0);
  replay.goto(1);
  await flush();
  assert.equal(replay.state()!.index, 1);
  assert.equal(calls.at(-1), `show ${attackAt} pop`);
  replay.goto(0);
  await flush();
  assert.equal(replay.state()!.index, 0);
  replay.resume();
  await flush();
  assert.equal(replay.active(), false, 'playing on from the first step reaches the end');
  assert.equal(calls.at(-1), 'live');
  assert.ok(states.some(s => s?.auto === false));
});

test('restoring to a revision that was a ruling does not hide the entries after it', () => {
  const t = table('conditions-gallery');
  const edit = (hp: number) => t.act({ type: 'gm-commit', actions: [{ type: 'gm', edit: { kind: 'hp', figure: 'rope', hp } }], summary: ['hp'] });
  edit(5); edit(4); edit(3);
  t.act({ type: 'rollback', to: 1 });
  const log = t.rules.view(t.history, 0).log;
  assert.deepEqual(log.map(e => !!e.grouped), [false, false, false, false, false]);
  assert.deepEqual(log.map(e => e.active), [true, true, false, false, true]);
});
