// What the engine does with monster ability cards beyond move and attack: area attacks, push and
// pull, heals and conditions on allies, summons, elements. Each case plays a monster group's turn
// headlessly on a small board whose acting group holds a card written in the imports' keys (the
// fixture's `ai.card`), so the engine reads it as it reads a real one. Tests over the private
// imports read them at runtime, assert on structure and counts only, and skip visibly without one.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hexKey, type Hex } from '../../src/hex';
import { parseArea, readParts } from '../../src/engine/card-read';
import type { Fixture } from '../../src/engine/fixture';
import { hexToOffset } from '../../src/engine/fixture';
import { runMonsters } from '../../src/engine/monster-turn';
import type { MonsterCard } from '../../src/play/content';
import type { ImportedMonsterClass } from '../../src/import/digital';
import { monsterStats } from '../../src/play/text';
import { onMonsterTurn, table } from './helpers';

type Card = NonNullable<NonNullable<Fixture['ai']>['card']>;
const figure = (id: string, kind: 'hero' | 'monster', at: [number, number], extra: Record<string, unknown> = {}) =>
  ({ id, name: id.replace(/-/g, ' '), kind, at, hp: 10, ...(kind === 'monster' ? { group: 'Pack', initiative: 40 } : { seat: 0 }), ...extra }) as Fixture['figures'][number];
const grid = (cols: number, rows: number) => Array.from({ length: rows }, () => Array(cols).fill('.').join(' '));
/** A fixture whose acting monster ('pack-1') holds `card`. */
const withCard = (id: string, map: string[], figures: Fixture['figures'], card: Card, extra: Partial<Fixture> = {}): Fixture =>
  ({ schema: 1, id: `test/${id}`, title: id, category: 'Test', look: id, map, figures, ai: { figure: 'pack-1', action: {}, card }, ...extra });
const run = (t: ReturnType<typeof table>) => runMonsters(t.content, t.rules, t.state, a => t.act(a));
/** Runs the group's turn to its end, taking the first option wherever the rules leave a choice (or the given picks, in order). */
function playOut(t: ReturnType<typeof table>, picks: number[] = []) {
  const asked: { kind: string; what?: string; labels: string[] }[] = [];
  for (let guard = 0; guard < 60; guard++) {
    run(t);
    const pending = t.rules.view(t.history, 0).monsters.turn?.pending;
    if (!pending) return asked;
    asked.push({ kind: pending.kind, what: pending.what, labels: pending.options.map(o => o.label) });
    const k = Math.min(picks[asked.length - 1] ?? 0, pending.options.length - 1);
    t.act({ type: 'monster', step: { kind: 'pick', choice: pending.kind, value: pending.options[k].value } });
  }
  throw Error('the turn did not finish');
}
const log = (t: ReturnType<typeof table>) => t.rules.view(t.history, 0).log.map(l => l.text);
const at = (t: ReturnType<typeof table>, id: string): [number, number] => hexToOffset(t.fig(id).hex);

// ---- 1. area attacks from real cards -------------------------------------------------------------

/** The same shape written the way each import writes it, from relative axial hexes (the first is the attacker's own). */
const digitalArea = (hexes: Hex[], melee: boolean) => hexes.map((h, i) => `${2 * h.q + h.r},${h.r},${melee && i === 0 ? 'G' : 'R'}`).join('|');
const ghsArea = (hexes: Hex[], melee: boolean) => hexes.map((h, i) => `(${h.q + (h.r - (h.r & 1)) / 2},${h.r},${melee && i === 0 ? 'active' : 'target'})`).join('|');
const wedge: Hex[] = [{ q: 0, r: 0 }, { q: 0, r: 1 }, { q: 1, r: -1 }, { q: 1, r: 0 }];
const norm = (hs: Hex[]) => hs.map(hexKey).sort().join(' ');

test('area patterns read from both imports mean the same shape, with the attacker hex only where a melee pattern has one', () => {
  for (const write of [digitalArea, ghsArea]) {
    const melee = parseArea(write(wedge, true))!;
    assert.equal(melee.melee, true);
    assert.equal(norm(melee.hexes), norm(wedge.slice(1)), 'the hexes are relative to the attacker');
    const ranged = parseArea(write(wedge.slice(1), false))!;
    assert.equal(ranged.melee, false);
    assert.equal(ranged.hexes.length, 3);
  }
  assert.equal(parseArea('nonsense'), null);
  assert.equal(parseArea('(0,0,active)|(1,0,active)|(2,0,target)'), null, 'two attacker hexes are not a pattern');
  assert.equal(parseArea('(0,0,target)|(1,0,odd)'), null);
});

for (const [name, write] of [['Digital', digitalArea], ['Secretariat', ghsArea]] as const) {
  test(`a ${name} melee area card runs: the monster moves in and hits every enemy in the pattern, each through the ordinary attack`, () => {
    // The Monster Mover scenario with a melee wedge (aa-079): the oracle moves to (4, 8) and hits both characters.
    const c = JSON.parse(readFileSync(join(import.meta.dirname, 'monster-ai/aa-079.json'), 'utf8')) as Fixture;
    const aoe = c.ai!.action.aoe!;
    const card: Card = { Abilities: { Move1: { Move: 0 }, Attack1: { Attack: 0, AreaEffect: write([{ q: 0, r: 0 }, ...aoe.hexes], true), Filter: 'Enemy', MultiPassAttack: false } } };
    const f: Fixture = { ...c, ai: { ...c.ai!, action: {}, card }, figures: c.figures.map(x => (x.kind === 'monster' ? { ...x, group: 'Pack', move: 2, attack: 1, initiative: 40 } : { ...x, initiative: undefined })) };
    const t = table(f, 3);
    onMonsterTurn(t, t.fig('active').classId, 'run', Object.fromEntries(c.figures.filter(x => x.kind === 'hero').map(x => [x.id, x.initiative ?? 10])));
    playOut(t);
    assert.deepEqual(at(t, 'active'), [4, 8], 'the destination the oracle gives');
    const text = log(t);
    for (const id of ['Character 3,8', 'Character 3,7']) assert.ok(text.some(l => new RegExp(`attacks ${id}: 1, draws`).test(l)), `${id} is hit through the ordinary attack:\n${text.join('\n')}`);
    assert.ok(!text.some(l => /resolve by hand/.test(l)));
  });
}

test('a ranged area card places its pattern on the enemies in range and hits each figure in it', () => {
  // A burst of three hexes within range 4: two heroes stand in one pattern, a third out of reach.
  const t = onMonsterTurn(table(withCard('burst', grid(9, 5), [
    figure('rope', 'hero', [4, 2], { hp: 20 }), figure('scribe', 'hero', [5, 2], { hp: 20, seat: 1 }),
    figure('pack-1', 'monster', [0, 1], { move: 0, attack: 2, range: 5 }),
  ], { Abilities: { Attack1: { Attack: 0, Range: 0, AreaEffect: '(0,1,target)|(1,0,target)|(1,1,target)', Filter: 'Enemy' } } })), 'pack');
  playOut(t);
  const text = log(t);
  assert.ok(text.some(l => /attacks rope: 2, draws/.test(l)) && text.some(l => /attacks scribe: 2, draws/.test(l)), text.join('\n'));
  assert.deepEqual(at(t, 'pack-1'), [0, 1], 'a monster with no move stays');
});

test('an area card whose pattern disagrees with its range, or that names a target count, stays by hand', () => {
  const t = table(withCard('odd', grid(5, 3), [figure('rope', 'hero', [4, 1]), figure('pack-1', 'monster', [0, 1], { move: 1, attack: 1 })], { Abilities: { A: { Attack: 0 } } }));
  const stats = monsterStats(t.content.monsters.get('pack'), 1, 1);
  const ctx = { elementReady: () => false, consumed: [], players: 1, resolveClass: () => null };
  const read = (a: Record<string, unknown>) => readParts({ id: 1, file: 'x', initiative: 1, shuffle: false, data: { Abilities: { A: a } } } as MonsterCard, stats, false, ctx);
  assert.ok(read({ Attack: 0, AreaEffect: '0,0,G|2,0,R' }).call, 'a melee pattern on a melee attack');
  assert.equal(read({ Attack: 0, Range: 3, RangeIsBase: true, AreaEffect: '0,0,G|2,0,R' }).call?.attack?.range, 0, 'a pattern centred on the attacker is a melee area whatever range the monster has');
  assert.equal(read({ Attack: 0, AreaEffect: '2,0,R|4,0,R' }).call, null, 'a pattern with no attacker hex on a melee attack');
  assert.equal(read({ Attack: 0, Target: 2, AreaEffect: '0,0,G|2,0,R' }).call, null, 'an area with a target count');
  assert.equal(read({ Attack: 0, AreaEffect: 'junk' }).call, null);
});

// ---- imports -------------------------------------------------------------------------------------

const cache = process.env.LIBREGLOOM_CACHE ?? join(homedir(), '.cache/libregloom');
for (const edition of ['digital', 'gh', 'jotl', 'gh2e', 'fh']) {
  test(`every area pattern in the ${edition} import parses, and the cards that have one run on their own`, t => {
    const dir = join(cache, edition);
    if (!existsSync(join(dir, 'monster-cards.json'))) {
      t.diagnostic(`SKIPPED: no private ${edition} import at ${dir}`);
      t.skip(`no private ${edition} import at ${dir}`);
      return;
    }
    const cards = JSON.parse(readFileSync(join(dir, 'monster-cards.json'), 'utf8')) as MonsterCard[];
    const monsters = JSON.parse(readFileSync(join(dir, 'monsters.json'), 'utf8')) as ImportedMonsterClass[];
    let withArea = 0, whole = 0, parsed = 0, areaActions = 0, ran = 0;
    for (const card of cards) {
      const abilities = Object.values(card.data?.Abilities ?? {});
      const areas = abilities.filter(a => a.AreaEffect !== undefined);
      if (!areas.length) continue;
      withArea++;
      for (const a of areas) { areaActions++; const p = parseArea(a.AreaEffect); if (p) { parsed++; assert.ok(p.hexes.length > 0 && p.hexes.length <= 24); } }
      const owner = monsters.find(m => m.deck.includes(card.id))!;
      const st = monsterStats(owner, 2, 3);
      const r = readParts(card, st, st.flying, { elementReady: () => true, consumed: [], players: 3, resolveClass: id => (monsters.some(m => m.id === id) ? { classId: id, elite: false } : null) });
      ran += r.items.filter(i => i.auto && i.kind.startsWith('area attack')).length;
      if (r.call) whole++;
    }
    console.log(`${edition}: ${withArea} cards with an area attack; ${whole} run entirely on their own; ${ran}/${areaActions} area actions run; ${parsed}/${areaActions} patterns parse`);
    assert.ok(withArea > 0);
    assert.equal(parsed, areaActions, 'every pattern parses');
    assert.ok(ran >= Math.floor(areaActions * 0.6), 'most area actions run');
    assert.ok(whole > 0);
  });
}
