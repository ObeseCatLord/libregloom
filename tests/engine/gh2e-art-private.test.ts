// The private alignment test: the compiled art for GH2E scenarios 1 and 2 against the authored scenario maps.
// Needs both: the art files (camp.json, crypt.json, checked against SHA256SUMS) in <cache>/gh2e-art, and the GH2E
// import with authored (book) layouts. It skips without either, and never prints their content.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hexKey, hexToWorld, type Hex } from '../../src/hex';
import { modelFor, spriteFor } from '../../src/art/skin/figures';
import { overlayCells, solveMapping, studyToWorld, type ArtCell } from '../../src/art/skin/mapping';

const cache = process.env.LIBREGLOOM_CACHE ?? join(homedir(), '.cache/libregloom');
const art = join(cache, 'gh2e-art');
const gh2e = join(cache, 'gh2e');
const have = ['camp.json', 'crypt.json'].every(f => existsSync(join(art, f))) && existsSync(join(gh2e, 'scenarios/2.json'));
const skip = have ? false : 'no private art and GH2E import';
type Scenario = { layout: string; rooms: { id: string; tiles: Hex[] }[]; starts: Hex[]; props: { kind: string; prefab: string; hexes: Hex[]; room: string }[]; monsters: { classId: string }[] };
const scenario = (n: number) => JSON.parse(readFileSync(join(gh2e, `scenarios/${n}.json`), 'utf8')) as Scenario;
const cellsOf = (name: string) => (JSON.parse(readFileSync(join(art, `${name}.json`), 'utf8')) as { cells: ArtCell[] }).cells;

test('the art files match their checksums', { skip: skip || (existsSync(join(art, 'SHA256SUMS')) ? false : 'no SHA256SUMS') }, () => {
  for (const line of readFileSync(join(art, 'SHA256SUMS'), 'utf8').trim().split('\n')) {
    const [sum, file] = line.split(/\s+/);
    if (existsSync(join(art, file))) assert.equal(createHash('sha256').update(readFileSync(join(art, file))).digest('hex'), sum, file);
  }
});

for (const [n, name, total] of [[1, 'camp', 56], [2, 'crypt', 114]] as const) {
  test(`${name} art maps uniquely onto scenario ${n}`, { skip }, () => {
    const sc = scenario(n), cells = cellsOf(name);
    assert.equal(sc.layout, 'book');
    const solved = solveMapping(cells, sc.rooms);
    assert.ok(solved.ok, solved.ok ? '' : solved.reason);
    if (!solved.ok) return;
    const m = solved.mapping;
    // Every hex cell, doors included, is on a scenario hex: 56 and 114 unique centres, to 1e-4.
    const placed = cells.map((c, i) => [c, m.hexes[i]] as const).filter(([, h]) => h);
    assert.equal(new Set(placed.map(([, h]) => hexKey(h!))).size, total);
    for (const [c, h] of placed) {
      const w = studyToWorld(m, c.x, c.z), want = hexToWorld(h!);
      assert.ok(Math.hypot(w.x - want.x, w.z - want.z) < 1e-4);
    }
    // Rooms: each art room sits in one scenario room, in the scenario's order for these two.
    assert.deepEqual(m.roomIds, sc.rooms.map(r => r.id));
    // A door belongs to the art room it leaves, and sits on the first hex of the room it opens (the scenario's door prop).
    const doors = cells.flatMap((c, i) => (c.kind === 'door' ? [i] : []));
    const doorProps = sc.props.filter(p => p.kind === 'door');
    assert.equal(doors.length, doorProps.length);
    for (const p of doorProps) assert.ok(doors.some(i => hexKey(m.hexes[i]!) === hexKey(p.hexes[0])), 'a door prop with no door in the art');
    // Starts: every start hex of the full scenario is an art start, and the other way round.
    const artStarts = new Set(cells.flatMap((c, i) => (c.start ? [hexKey(m.hexes[i]!)] : [])));
    assert.deepEqual([...artStarts].sort(), sc.starts.map(hexKey).sort());
    // Overlays: each scenario prop that the art draws matches by kind and its whole footprint, and nothing is drawn twice.
    const used = new Set<number>();
    for (const p of sc.props) {
      const found = overlayCells(p, cells, m);
      if (p.kind === 'door') { assert.ok(found, `door at ${hexKey(p.hexes[0])}`); continue; }
      assert.ok(found, `${p.kind} ${p.prefab} at ${hexKey(p.hexes[0])} has no art`);
      for (const i of found!) { assert.ok(!used.has(i), 'one art cell for two props'); used.add(i); }
    }
    // The other way: every art piece the table can remove belongs to a scenario prop.
    for (const [i, c] of cells.entries()) if (['trap', 'jaw', 'chest', 'coins', 'altar', 'rubble', 'tree', 'bush'].includes(c.kind)) assert.ok(used.has(i), `art ${c.kind} at ${hexKey(m.hexes[i]!)} has no scenario prop`);
  });
}

test('the scenarios\' monsters and the starting heroes all resolve to art', { skip }, () => {
  const wantSprite = new Set(['dark-ritual-cultist', 'night-demon', 'earth-demon', 'frost-demon']);
  const wantModel = new Set(['bandit-scout', 'bandit-archer', 'living-bones']);
  for (const n of [1, 2]) for (const { classId } of scenario(n).monsters) {
    assert.ok(wantSprite.has(classId) ? spriteFor(classId) : wantModel.has(classId) ? modelFor(classId, 'monster') : null, classId);
  }
  for (const id of ['bruiser', 'cragheart', 'silent-knife', 'spellweaver', 'tinkerer']) assert.ok(modelFor(id, 'hero'), id);
  assert.equal(modelFor('mindthief', 'hero'), null, 'the pack has no Mindthief: that class keeps its usual figure');
});
