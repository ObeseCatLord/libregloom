// Monster turns run by the engine: the driver plays ordinary journal commands, the
// reducer resolves them through the same move and attack code as by hand, and the
// players decide only what the rules leave open. Headless; no browser.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Fixture } from '../../src/engine/fixture';
import { hexToOffset } from '../../src/engine/fixture';
import { nextMonsterAction, readCard, runMonsters } from '../../src/engine/monster-turn';
import { createRules, type Action } from '../../src/play/rules';
import { onMonsterTurn, table } from './helpers';

const figure = (id: string, kind: 'hero' | 'monster', at: [number, number], extra: Record<string, unknown> = {}) =>
  ({ id, name: id.replace(/-/g, ' '), kind, at, hp: 10, ...(kind === 'monster' ? { group: 'Pack', initiative: 40 } : { seat: 0 }), ...extra }) as Fixture['figures'][number];
const board = (rows: string[]): string[] => rows;
const fx = (id: string, map: string[], figures: Fixture['figures']): Fixture => ({ schema: 1, id: `test/${id}`, title: id, category: 'Test', look: id, map, figures });
const run = (t: ReturnType<typeof table>, force = false) => runMonsters(t.content, t.rules, t.state, a => t.act(a), { force });
/** Runs the group's turn to its end, taking the first option wherever the rules leave a choice. */
function playOut(t: ReturnType<typeof table>) {
  for (let guard = 0; guard < 40; guard++) {
    run(t);
    const pending = t.rules.view(t.history, 0).monsters.turn?.pending;
    if (!pending) return;
    t.act({ type: 'monster', step: { kind: 'pick', choice: pending.kind, value: pending.options[0].value } });
  }
  throw Error('the turn did not finish');
}
const log = (t: ReturnType<typeof table>) => t.rules.view(t.history, 0).log.map(l => l.text);

test('a group acts elites first, each figure moves and attacks, and the turn ends on its own', () => {
  const t = onMonsterTurn(table(fx('pack', board(['. . . . . . .', '. . . . . . .', '. . . . . . .', '. . . . . . .']), [
    figure('rope', 'hero', [5, 1], { hp: 12 }),
    figure('pack-1', 'monster', [1, 1], { move: 3, attack: 2 }),
    figure('pack-2', 'monster', [1, 3], { move: 3, attack: 2, elite: true }),
  ])), 'pack');
  playOut(t);
  const steps = t.journal.commands.map(c => (c.action.type === 'monster' ? c.action.step.kind : c.action.type));
  assert.equal(steps.filter(k => k === 'plan').length, 2);
  assert.equal(steps.at(-1), 'end-turn');
  const text = log(t);
  const plans = text.filter(l => / acts\b/.test(l));
  assert.match(plans[0], /^Elite pack 2 acts/, 'elites go first');
  assert.match(plans[1], /^pack 1 acts/);
  assert.ok(text.some(l => /attacks rope: 2, draws/.test(l)), 'attacks use the ordinary resolution with a modifier draw');
  assert.ok(t.fig('pack-2').hex.q !== 1 || t.fig('pack-2').hex.r !== 3, 'the elite moved');
  assert.equal(t.state().monsterTurn, undefined);
});

test('a monster crosses a trap on its route and springs it', () => {
  // The only way to the hero is through the trap in the one-hex corridor.
  const t = onMonsterTurn(table(fx('trap', board(['# # # # # # #', '. . ^ . . . .', '# # # # # # #']), [
    figure('rope', 'hero', [5, 1]), figure('pack-1', 'monster', [0, 1], { move: 4, attack: 1 }),
  ])), 'pack');
  run(t);
  assert.ok(log(t).some(l => /Trap sprung/.test(l)), log(t).join('\n'));
  assert.equal(t.state().props.find(p => p.kind === 'trap')!.gone, true);
  assert.equal(t.fig('pack-1').hp, 10 - 3, 'trap damage hit the monster');
});

test('a tie pauses the turn for a pick; any seat may choose, then the engine carries on', () => {
  const t = onMonsterTurn(table(fx('tie', board(['. . . . . . .', '. . . . . . .', '. . . . . . .', '. . . . . . .', '. . . . . . .']), [
    figure('left', 'hero', [1, 2], { seat: 0 }), figure('right', 'hero', [5, 2], { seat: 1 }), figure('pack-1', 'monster', [3, 2], { move: 2, attack: 1 }),
  ])), 'pack');
  const first = run(t);
  assert.equal(first.at(-1)!.type, 'monster');
  const v = t.rules.view(t.history, 1);
  const pending = v.monsters.turn!.pending!;
  assert.equal(pending.kind, 'focus');
  assert.deepEqual(pending.options.map(o => o.value).sort(), ['left', 'right']);
  assert.equal(nextMonsterAction(t.content, t.rules, t.state()), null, 'the engine waits');
  assert.match(log(t).at(-1)!, /The table chooses the focus/);
  assert.throws(() => t.act({ type: 'monster', step: { kind: 'pick', choice: 'focus', value: 'nobody' } }, 1), /not one of the choices/);
  assert.throws(() => t.act({ type: 'monster', step: { kind: 'move' } }, 1), /host runs the monsters|no move/);
  t.act({ type: 'monster', step: { kind: 'pick', choice: 'focus', value: 'right' } }, 1);
  assert.match(log(t).at(-1)!, /Seat 2 chooses right as pack 1's focus/);
  const rest = run(t);
  assert.ok(rest.length >= 2);
  assert.ok(log(t).some(l => /^pack 1 attacks right/.test(l)));
  assert.equal(t.state().monsterTurn, undefined, 'the turn ended');
});

test('a tied destination is a choice too, and it narrows to the targets it reaches', () => {
  // Two hexes sit between the monster and the hero: both attack the same target.
  const t = onMonsterTurn(table(fx('dest', board(['. . . . .', '. . . . .', '. . . . .']), [
    figure('rope', 'hero', [1, 2]), figure('pack-1', 'monster', [1, 0], { move: 1, attack: 1 }),
  ])), 'pack');
  run(t);
  const p = t.rules.view(t.history, 0).monsters.turn!.pending!;
  assert.equal(p.kind, 'destination');
  assert.equal(p.options.length, 2);
  assert.ok(p.options.every(o => o.hex && o.ids!.includes('rope')));
  t.act({ type: 'monster', step: { kind: 'pick', choice: 'destination', value: p.options[1].value } }, 0);
  assert.match(log(t).at(-1)!, /chooses where pack 1 moves/);
  run(t);
  assert.ok(log(t).some(l => /^pack 1 attacks rope/.test(l)));
  assert.deepEqual(t.fig('pack-1').hex, p.options[1].hex);
});

test('rolling back an automated step holds the engine; Next and resume continue it', () => {
  const t = onMonsterTurn(table(fx('hold', board(['. . . . . . .', '. . . . . . .']), [
    figure('rope', 'hero', [5, 0]), figure('ink', 'hero', [6, 1], { seat: 1 }), figure('pack-1', 'monster', [0, 0], { move: 3, attack: 1 }),
  ])), 'pack');
  const before = t.history.length - 1;
  run(t);
  const moveRevision = t.history.findIndex(h => /moves \d+ hex/.test(h.event ?? ''));
  assert.ok(moveRevision > before);
  const s = t.act({ type: 'rollback', to: moveRevision - 1 });
  assert.equal(s.monsterHold, true);
  assert.equal(nextMonsterAction(t.content, t.rules, t.state()), null, 'on hold');
  // The host rules by hand instead, then resumes.
  t.act({ type: 'move', figure: 'pack-1', hex: { q: 1, r: 0 }, reason: 'host ruling' });
  assert.equal(nextMonsterAction(t.content, t.rules, t.state()), null);
  assert.throws(() => t.act({ type: 'monster', step: { kind: 'resume' } }, 1), /host runs|not on hold/);
  t.act({ type: 'monster', step: { kind: 'resume' } });
  assert.ok(nextMonsterAction(t.content, t.rules, t.state()));
  // A click on Next acts even while held.
  const held = table(fx('hold2', board(['. . . . . . .']), [figure('rope', 'hero', [5, 0]), figure('pack-1', 'monster', [0, 0], { move: 2, attack: 1 })]));
  onMonsterTurn(held, 'pack');
  const r = held.history.length - 1;
  runMonsters(held.content, held.rules, held.state, a => held.act(a), { limit: 1 });
  held.act({ type: 'rollback', to: r });
  assert.ok(nextMonsterAction(held.content, held.rules, held.state(), { force: true }));
});

test('step mode waits for each figure; off leaves the turn to the players', () => {
  const f = fx('modes', board(['. . . . . . .']), [
    figure('rope', 'hero', [4, 0], { hp: 30 }), figure('ink', 'hero', [6, 0], { hp: 30, seat: 1 }), figure('sage', 'hero', [5, 0], { hp: 30, seat: 2 }),
    figure('pack-1', 'monster', [3, 0], { move: 1, attack: 1 }), figure('pack-2', 'monster', [1, 0], { move: 1, attack: 1 }),
  ]);
  const off = onMonsterTurn(table(f), 'pack', 'off');
  assert.equal(nextMonsterAction(off.content, off.rules, off.state()), null);
  const t = onMonsterTurn(table(f), 'pack', 'step');
  assert.equal(nextMonsterAction(t.content, t.rules, t.state()), null, 'waits for Next before the first figure');
  run(t, true);
  assert.equal(t.state().monsterTurn?.done.length, 1, 'one figure acted');
  assert.equal(run(t).length, 0);
  assert.equal(t.rules.view(t.history, 0).monsters.mode, 'step');
  const mode = t.act({ type: 'monster-mode', mode: 'run' }, 2);
  assert.equal(mode.monsterMode, 'run');
  assert.match(mode.event!, /Seat 3 sets monster turns to run on their own/);
  run(t);
  assert.equal(t.state().monsterTurn, undefined, 'the second figure acted and the turn ended');
});

test('a played round replays from its journal to the same states, and old tables keep running monsters by hand', () => {
  const f = { ...fx('replay', board(['. . . . . . .', '. . . . . . .', '. . . . . . .']), [
    figure('rope', 'hero', [5, 1]), figure('pack-1', 'monster', [0, 0], { move: 3, attack: 2 }), figure('pack-2', 'monster', [0, 2], { move: 3, attack: 2, elite: true }),
  ]), hands: { rope: { hand: ['hook-and-haul', 'shoulder-check', 'vault-the-gap'] } } } satisfies Fixture;
  const t = table(f, 5);
  t.act({ type: 'plan', plan: { cards: [1, 2], lead: 1 }, hero: 'rope' });
  for (let guard = 0; guard < 24 && !t.state().result; guard++) {
    playOut(t);
    const e = t.state().order[t.state().turn];
    if (!e || t.state().phase !== 'turns') break;
    if (e.kind === 'hero') t.act({ type: 'end-turn' });
  }
  assert.equal(t.state().round, 2, 'the round ended after the monsters acted');
  assert.ok(log(t).some(l => /^Elite pack 2 acts/.test(l)));
  assert.ok(t.journal.commands.some(c => c.action.type === 'monster'));
  const again = t.rules.replay(structuredClone(t.journal));
  assert.equal(JSON.stringify(again), JSON.stringify(t.history), 'the journal alone rebuilds every state');
  // A table saved before the engine ran monsters has no mode, never starts one, and carries none of its fields.
  const legacy = structuredClone(t.journal);
  delete legacy.setup.monsters;
  legacy.commands = legacy.commands.filter(c => c.action.type !== 'monster' && c.action.type !== 'end-turn').slice(0, 1);
  const hist = t.rules.replay(legacy);
  assert.equal(hist.at(-1)!.monsterMode, undefined);
  assert.equal(nextMonsterAction(t.content, t.rules, hist.at(-1)!), null);
  assert.ok(!JSON.stringify(hist).includes('monsterTurn'));
});

test('the engine declines cards it cannot run and says so', () => {
  const t = table(fx('cards', board(['. . . .']), [figure('rope', 'hero', [3, 0]), figure('pack-1', 'monster', [0, 0], { move: 2, attack: 1 })]));
  const content = { ...t.content, fixture: undefined };
  const rules = createRules(content);
  const base = (abilities: Record<string, Record<string, unknown>>, extra: Record<string, unknown> = {}) => {
    content.monsterCards.set(9000, { id: 9000, file: 'x', initiative: 40, shuffle: false, data: { Abilities: abilities, ...extra } as never });
    const s = structuredClone(t.state());
    s.monsterDecks.pack.current = 9000;
    return readCard(content, rules, s, s.figures.find(f => f.id === 'pack-1')!);
  };
  const ok = base({ a: { Move: 1 }, b: { Attack: 1 } });
  assert.equal(ok.manual, null);
  assert.equal(ok.call!.move, 3, 'the card changes the stat line: move 2 + 1');
  assert.equal(ok.call!.attack!.value, 2, 'attack 1 + 1');
  assert.deepEqual(base({ a: { Move: 1 }, b: { Heal: 2, Filter: 'Self' } }).manual?.length, 1);
  assert.ok(base({ a: { Move: 1 } }, { Consumes: { c: { Elements: ['fire'], Abilities: { x: { Attack: 1 } } } } }).manual);
  assert.ok(base({ a: { Attack: 1 }, b: { Move: 2 } }).manual?.some(l => /attacks before it moves/.test(l)));
  assert.ok(base({ a: { Attack: 1, AreaEffect: '(0,1,target)' } }).manual);
  assert.ok(base({ a: { Attack: 1, Text: 'Push 2' } }).manual);
  assert.ok(base({ a: { Attack: 1, Conditions: ['Poison'] }, b: { Move: -1 } }).manual, 'attack before move');
  const adj = base({ a: { Move: 0 }, b: { Attack: 1, Text: 'Enemies Adjacent' } });
  assert.equal(adj.call?.attack?.targets, 'all');
  const cond = base({ a: { Move: 1 }, b: { Attack: 0, Conditions: ['Poison', 'Curse'] } });
  assert.deepEqual(cond.call?.attack?.conditions, ['poison']);
  assert.equal(cond.call?.attack?.curse, true);
  assert.equal(base({ a: { Move: 1, Jump: true } }).call?.mode, 'jump');
});

test('a card with effects the engine does not run is handed to the table, with the lines to resolve', () => {
  const t = onMonsterTurn(table(fx('manual', board(['. . . . .']), [figure('rope', 'hero', [4, 0]), figure('pack-1', 'monster', [0, 0], { move: 2, attack: 1 })])), 'pack');
  t.act({ type: 'monster', step: { kind: 'manual', lines: ['Heal 2, Range 3', 'Consume fire: Attack +1'] } });
  assert.match(log(t).at(-1)!, /^Pack: resolve by hand: Heal 2, Range 3; Consume fire: Attack \+1\. Play the figures/);
  assert.equal(nextMonsterAction(t.content, t.rules, t.state()), null, 'the engine does not act on a hand-resolved turn');
  assert.deepEqual(t.rules.view(t.history, 0).monsters.turn!.manual, ['Heal 2, Range 3', 'Consume fire: Attack +1']);
  // The players use the ordinary controls, then end the turn.
  t.act({ type: 'move', figure: 'pack-1', hex: { q: 2, r: 0 } });
  t.act({ type: 'end-turn' });
  assert.equal(t.state().monsterTurn, undefined);
});
