// Character turns on the play engine: the table offers the legal options for each action of a played
// half, applies the player's pick, and keeps manual rulings available. Headless; zoo fixtures only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexKey, type Hex } from '../../src/hex';
import { offsetToHex, parseMap } from '../../src/engine/fixture';
import type { Choice } from '../../src/engine/hero-turn';
import { cardId, offer, onHeroTurn, table } from './helpers';

const choice = <K extends Choice['kind']>(t: ReturnType<typeof table>, kind: K) => {
  const c = offer(t)?.choice;
  assert.equal(c?.kind, kind, `the table asks for ${kind}, not ${c?.kind}`);
  return c as Extract<Choice, { kind: K }>;
};
const keys = (hexes: Hex[]) => new Set(hexes.map(hexKey));
const names = (t: ReturnType<typeof table>) => t.rules.view(t.history, 0).log.map(l => l.text);
const hex = (col: number, row: number) => offsetToHex(col, row);
const NEAR: Hex[] = [{ q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 }, { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 }];

/** An independent walk of the fixture's own map: what a move of `budget` may reach, by the rulebook, for cross-checking the engine. */
function oracle(t: ReturnType<typeof table>, hero: string, budget: number, mode: 'walk' | 'jump' | 'fly') {
  const tiles = new Map(parseMap(t.fixture.map).filter(x => !(t.fixture.hidden ?? []).includes(x.room)).map(x => [hexKey(x), x]));
  const s = t.state();
  const me = s.figures.find(f => f.id === hero)!;
  const foes = new Set(s.figures.filter(f => f.alive && f.kind === 'monster').map(f => hexKey(f.hex)));
  const occupied = new Set(s.figures.filter(f => f.alive).map(f => hexKey(f.hex)));
  const best = new Map<string, number>([[hexKey(me.hex), 0]]);
  let frontier = [me.hex];
  while (frontier.length) {
    const next: Hex[] = [];
    for (const h of frontier) for (const n of NEAR) {
      const to = { q: h.q + n.q, r: h.r + n.r };
      const tile = tiles.get(hexKey(to));
      if (!tile) continue;
      if (mode === 'walk' && (tile.terrain === 'obstacle' || foes.has(hexKey(to)))) continue;
      const cost = best.get(hexKey(h))! + (mode === 'walk' && tile.terrain === 'difficult' ? 2 : 1);
      if (cost > budget || (best.get(hexKey(to)) ?? 99) <= cost) continue;
      best.set(hexKey(to), cost); next.push(to);
    }
    frontier = next;
  }
  return new Set([...best.keys()].filter(k => k !== hexKey(me.hex) && !occupied.has(k) && tiles.get(k)!.terrain !== 'obstacle'));
}

test('move: the table offers exactly the hexes a walk can reach, around enemies and through allies', () => {
  const t = onHeroTurn(table('hero-moves'), 'rope', ['hero-vault', 'hero-stride']);
  t.act({ type: 'use', card: cardId(t, 'hero-stride'), half: 'bottom' });
  const c = choice(t, 'move');
  assert.equal(c.mode, 'walk'); assert.equal(c.value, 4);
  const got = keys(c.hexes.map(x => x.hex));
  assert.deepEqual([...got].sort(), [...oracle(t, 'rope', 4, 'walk')].sort());
  assert.ok(!got.has(hexKey(t.fig('hound-1').hex)), 'cannot stop on an enemy');
  assert.ok(!got.has(hexKey(t.fig('scribe').hex)), 'cannot stop on an ally');
  assert.ok(c.hexes.every(x => x.path.length - 1 <= x.cost && x.cost <= 4));
  assert.ok(c.hexes.some(x => x.notes.some(n => /difficult/.test(n))), 'difficult terrain is flagged');
  // The stepper reads "Move 4" with the half in progress.
  assert.deepEqual(offer(t)!.steps.map(s => [s.text, s.state]), [['Move 4', 'now']]);
});

test('move: a jump and a fly ignore enemies and rock, a walk cannot', () => {
  const jump = onHeroTurn(table('hero-moves'), 'rope', ['hero-stride', 'hero-vault']);
  jump.act({ type: 'use', card: cardId(jump, 'hero-vault'), half: 'bottom' });
  const j = choice(jump, 'move');
  assert.equal(j.mode, 'jump');
  assert.deepEqual([...keys(j.hexes.map(x => x.hex))].sort(), [...oracle(jump, 'rope', 3, 'jump')].sort());
  const fly = onHeroTurn(table('hero-moves'), 'rope', ['hero-stride', 'hero-glide']);
  fly.act({ type: 'use', card: cardId(fly, 'hero-glide'), half: 'bottom' });
  const f = choice(fly, 'move');
  assert.equal(f.mode, 'fly');
  assert.deepEqual([...keys(f.hexes.map(x => x.hex))].sort(), [...oracle(fly, 'rope', 3, 'fly')].sort());
  const walk = onHeroTurn(table('hero-moves'), 'rope', ['hero-vault', 'hero-stride']);
  walk.act({ type: 'use', card: cardId(walk, 'hero-stride'), half: 'bottom' });
  const w = oracle(walk, 'rope', 3, 'walk');
  assert.ok([...keys(j.hexes.map(x => x.hex))].some(k => !w.has(k)), 'a jump of 3 reaches what a walk of 3 cannot');
});

test('move: picking a hex moves the figure along the shown path, an unreachable hex is refused, and the half closes', () => {
  const t = onHeroTurn(table('hero-moves'), 'rope', ['hero-vault', 'hero-stride']);
  t.act({ type: 'use', card: cardId(t, 'hero-stride'), half: 'bottom' });
  const c = choice(t, 'move');
  const far = c.hexes.find(x => x.cost === 3)!;
  assert.throws(() => t.act({ type: 'hero', step: { kind: 'move', hex: t.fig('hound-1').hex } }), /out of reach/);
  const s = t.act({ type: 'hero', step: { kind: 'move', hex: far.hex } });
  assert.deepEqual(t.fig('rope').hex, far.hex);
  assert.match(s.event!, /Ropewright moves 3 hexes/);
  assert.equal(s.heroTurn ?? null, null, 'the half is resolved');
  assert.match(s.event!, /bottom of Stride is resolved/);
});

test('move: stepping on a trap springs it; stopping at a door opens it and the rest of the move goes on beyond', () => {
  const t = onHeroTurn(table('hero-moves'), 'rope', ['hero-vault', 'hero-stride']);
  t.act({ type: 'use', card: cardId(t, 'hero-stride'), half: 'bottom' });
  // Walk the door route: the door is at the row-2 column-8 hex; a long move in a bigger budget would reach it.
  const door = t.state().props.find(p => p.kind === 'door')!;
  const far = table('hero-moves');
  far.act({ type: 'gm', edit: { kind: 'teleport', figure: 'rope', hex: hex(6, 2) } });
  onHeroTurn(far, 'rope', ['hero-vault', 'hero-stride']);
  far.act({ type: 'use', card: cardId(far, 'hero-stride'), half: 'bottom' });
  const c = choice(far, 'move');
  const atDoor = c.hexes.find(x => hexKey(x.hex) === hexKey(door.hex));
  assert.ok(atDoor, 'the door hex is a destination');
  assert.ok(atDoor!.notes.some(n => /door/.test(n)));
  const s = far.act({ type: 'hero', step: { kind: 'move', hex: door.hex } });
  assert.ok(s.revealed.includes('B'), 'the room beyond is revealed');
  assert.ok(s.heroTurn && s.heroTurn.left! > 0, 'move points are left to go on with');
  const more = choice(far, 'move');
  assert.equal(more.value, s.heroTurn!.left);
  assert.ok(more.hexes.some(x => (x.hex.q !== door.hex.q || x.hex.r !== door.hex.r) && far.state().figures.every(f => hexKey(f.hex) !== hexKey(x.hex))));
  far.act({ type: 'hero', step: { kind: 'done' } });
  assert.equal(far.state().heroTurn ?? null, null, 'stopping at the door ends the move');
  // A trap is sprung on the way in.
  const trapped = table('hero-moves');
  trapped.act({ type: 'gm', edit: { kind: 'teleport', figure: 'rope', hex: hex(5, 2) } });
  onHeroTurn(trapped, 'rope', ['hero-vault', 'hero-stride']);
  trapped.act({ type: 'use', card: cardId(trapped, 'hero-stride'), half: 'bottom' });
  const trap = trapped.state().props.find(p => p.kind === 'trap')!;
  const before = trapped.fig('rope').hp;
  const route = choice(trapped, 'move').hexes.find(x => hexKey(x.hex) === hexKey(trap.hex))!;
  trapped.act({ type: 'hero', step: { kind: 'move', hex: route.hex } });
  assert.ok(trapped.fig('rope').hp < before, 'the trap hurt');
  assert.ok(names(trapped).some(l => /Trap sprung/.test(l)));
});

test('a move with nowhere to go says so and can be skipped; a ruling skip needs no legal-option check and is logged', () => {
  const t = onHeroTurn(table('hero-moves'), 'rope', ['hero-vault', 'hero-stride']);
  t.act({ type: 'use', card: cardId(t, 'hero-stride'), half: 'bottom' });
  t.act({ type: 'condition', figure: 'rope', condition: 'immobilize', on: true });
  assert.equal(choice(t, 'move').hexes.length, 0);
  const s = t.act({ type: 'hero', step: { kind: 'skip' } }, 0);
  assert.match(s.event!, /skips Move 4 \(nothing legal\)/);
  assert.equal(s.heroTurn ?? null, null);
  const u = onHeroTurn(table('hero-moves'), 'scribe', ['hero-vault', 'hero-stride']);
  u.act({ type: 'use', card: cardId(u, 'hero-stride'), half: 'bottom' }, 1);
  const r = u.act({ type: 'hero', step: { kind: 'skip', reason: 'the table agreed' } }, 1);
  assert.match(r.event!, /skips Move 4\.\s*\(ruling by seat 2: the table agreed\)/);
});

test('the next half cannot start, and the turn cannot end, while a half is unresolved', () => {
  const t = onHeroTurn(table('hero-moves'), 'rope', ['hero-vault', 'hero-stride']);
  t.act({ type: 'use', card: cardId(t, 'hero-stride'), half: 'bottom' });
  assert.throws(() => t.act({ type: 'use', card: cardId(t, 'hero-vault'), half: 'top' }), /Finish the bottom of Stride first/);
  assert.throws(() => t.act({ type: 'end-turn' }), /Finish the bottom of Stride first/);
  // An unplayed half can be taken back before anything happened to it.
  t.act({ type: 'unuse' });
  assert.equal(t.state().heroTurn ?? null, null);
});
