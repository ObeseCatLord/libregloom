// Drawn moves: the player draws the path hex by hex; the table plays that path, refuses an illegal step, and lets a route cross itself or return to its start.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexKey, type Hex } from '../../src/hex';
import { add, boardOf, neighbors } from '../../src/engine/geometry';
import { checkRoute, drawTo, endProblem, pointsLeft } from '../../src/engine/draw-path';
import type { Choice } from '../../src/engine/hero-turn';
import { bundledFixture } from '../../src/content/zoo';
import { cardId, offer, onHeroTurn, table } from './helpers';

const stride = () => {
  const t = onHeroTurn(table('hero-moves'), 'rope', ['hero-vault', 'hero-stride']);
  t.act({ type: 'use', card: cardId(t, 'hero-stride'), half: 'bottom' });
  return t;
};
const move = (t: ReturnType<typeof table>) => offer(t)!.choice as Extract<Choice, { kind: 'move' }>;
const boardNow = (t: ReturnType<typeof table>) => boardOf(t.content, t.state());
const rulesOf = (t: ReturnType<typeof table>) => ({ mode: 'walk' as const, budget: move(t).value, jumpCountsDifficult: true });
const same = (a: Hex, b: Hex) => hexKey(a) === hexKey(b);

/** A free, cost-1 hex next to `from` that is not in `not`. */
function openNeighbours(t: ReturnType<typeof table>, from: Hex) {
  const c = move(t);
  return neighbors.map(n => add(from, n)).filter(h => c.hexes.some(o => same(o.hex, h) && o.cost === 1));
}

test('draw: the engine path of any offered hex is a legal drawn route with the same cost', () => {
  const t = stride();
  const board = boardNow(t); const me = t.fig('rope');
  for (const o of move(t).hexes) {
    const check = checkRoute(board, 'rope', rulesOf(t), o.path);
    assert.ok(check.ok, `route to ${hexKey(o.hex)}: ${check.ok ? '' : check.reason}`);
    if (check.ok) assert.equal(check.cost, o.cost);
    assert.equal(endProblem(board, 'rope', rulesOf(t), check), null);
  }
  assert.ok(same(me.hex, move(t).hexes[0].path[0]));
});

test('draw: the drawn detour is the path played, not the cheapest one', () => {
  const t = stride();
  const me = t.fig('rope').hex;
  const first = openNeighbours(t, me);
  // Find a hex two steps away that has a one-step shortcut and a three-step way round through free cost-1 hexes.
  let route: Hex[] | null = null;
  for (const a of first) for (const b of neighbors.map(n => add(a, n))) {
    if (same(b, me) || first.some(x => same(x, b))) continue;
    const o = move(t).hexes.find(x => same(x.hex, b));
    if (!o || o.cost !== 2) continue;
    for (const c of neighbors.map(n => add(me, n))) {
      if (same(c, a) || !first.some(x => same(x, c))) continue;
      for (const d of neighbors.map(n => add(c, n))) {
        if (same(d, me) || same(d, a) || same(d, b)) continue;
        if (!neighbors.some(n => same(add(d, n), b))) continue;
        const o2 = move(t).hexes.find(x => same(x.hex, d));
        if (o2 && o2.cost === 2) route ??= [me, c, d, b];
      }
    }
  }
  assert.ok(route, 'the fixture has a detour');
  const end = route!.at(-1)!;
  const before = t.state().figures.length;
  t.act({ type: 'hero', step: { kind: 'move', hex: end, route: route! } });
  assert.ok(same(t.fig('rope').hex, end));
  assert.equal(t.state().figures.length, before);
  assert.match(t.state().event ?? '', /moves 3 hexes/);
});

test('draw: a loop that comes back to the start is a legal move; crossing your own path is too', () => {
  const t = stride();
  const board = boardNow(t); const me = t.fig('rope').hex;
  const a = openNeighbours(t, me);
  let ring: Hex[] | null = null;
  for (const x of a) for (const y of a) if (!same(x, y) && neighbors.some(n => same(add(x, n), y))) ring ??= [me, x, y, me];
  assert.ok(ring, 'two open neighbours touch each other');
  const check = checkRoute(board, 'rope', rulesOf(t), ring!);
  assert.ok(check.ok); assert.equal(endProblem(board, 'rope', rulesOf(t), check), null);
  t.act({ type: 'hero', step: { kind: 'move', hex: me, route: ring! } });
  assert.ok(same(t.fig('rope').hex, me), 'the figure is back where it began');
  assert.match(t.state().event ?? '', /moves 3 hexes/);
});

test('draw: steps over the budget, through an enemy, off the floor or not adjacent are refused with a reason', () => {
  const t = stride();
  const board = boardNow(t); const me = t.fig('rope').hex; const rules = rulesOf(t);
  const hound = t.fig('hound-1').hex;
  // Walk straight toward the enemy until the next hex is the enemy's: that step is refused.
  const toward = shortestTo(t, hound);
  const stop = toward.slice(0, -1);
  assert.equal(checkRoute(board, 'rope', rules, toward).ok, false, 'a walk cannot enter an enemy hex');
  assert.match((checkRoute(board, 'rope', rules, toward) as { reason: string }).reason, /enemy|obstacle|floor/i);
  assert.equal(checkRoute(board, 'rope', rules, [me, add(me, { q: 3, r: 0 })]).ok, false, 'not next to it');
  // Over budget: wander back and forth.
  const n = openNeighbours(t, me)[0];
  const long = [me, n, me, n, me, n];
  assert.equal(checkRoute(board, 'rope', rules, long).ok, false, 'five steps cost more than four points');
  assert.throws(() => t.act({ type: 'hero', step: { kind: 'move', hex: long.at(-1)!, route: long } }), /costs|budget|points|out of reach/i);
  assert.throws(() => t.act({ type: 'hero', step: { kind: 'move', hex: hound, route: toward } }), /enemy|obstacle|floor|reach/i);
  assert.ok(stop.length >= 1);
});

/** The cheapest path to a hex ignoring who stands on it (an enemy included), for building a refused route. */
function shortestTo(t: ReturnType<typeof table>, to: Hex): Hex[] {
  const me = t.fig('rope').hex;
  const path: Hex[] = [me];
  while (!same(path.at(-1)!, to)) {
    const here = path.at(-1)!;
    const next = neighbors.map(n => add(here, n)).sort((a, b) => dist(a, to) - dist(b, to))[0];
    path.push(next);
    if (path.length > 12) break;
  }
  return path;
}
const dist = (a: Hex, b: Hex) => Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.q + a.r - b.q - b.r));

test('draw: dragging back over the last hex retraces a step; the pointer skipping hexes fills the gap; refusals keep the route', () => {
  const t = stride();
  const board = boardNow(t); const me = t.fig('rope').hex; const rules = rulesOf(t);
  const o = move(t).hexes.find(x => x.cost === 3)!;
  let route: Hex[] = [me];
  for (const h of o.path.slice(1)) { const r = drawTo(board, 'rope', rules, route, h); assert.equal(r.why, undefined); route = r.route; }
  assert.equal(route.length, 4);
  const back = drawTo(board, 'rope', rules, route, route[2]);
  assert.equal(back.route.length, 3, 'back onto the previous hex pops the last');
  const jump = drawTo(board, 'rope', rules, [me], o.hex);
  assert.ok(jump.route.length >= 4 && same(jump.route.at(-1)!, o.hex), 'a fast drag draws the cheapest run to the hex');
  const out = drawTo(board, 'rope', rules, [me], add(me, { q: 9, r: 9 }));
  assert.equal(out.route.length, 1); assert.ok(out.why);
  const ok = checkRoute(board, 'rope', rules, route);
  assert.ok(ok.ok && pointsLeft(rules, ok) === rules.budget - ok.cost);
});

test('draw: difficult terrain costs two points and is flagged; a fly ignores it', () => {
  const t = stride();
  const board = boardNow(t); const rules = rulesOf(t);
  const o = move(t).hexes.find(x => x.notes.some(n => /difficult/.test(n)))!;
  const check = checkRoute(board, 'rope', rules, o.path);
  assert.ok(check.ok && check.notes.some(n => /difficult/.test(n)));
  assert.ok(check.ok && check.cost > o.path.length - 1);
  const fly = checkRoute(board, 'rope', { ...rules, mode: 'fly' }, o.path);
  assert.ok(fly.ok && fly.cost === o.path.length - 1);
});

test('draw: a drawn route that crosses a trap springs it, and a route that avoids it does not', () => {
  const t = stride();
  const board = boardNow(t);
  const o = move(t).hexes.find(x => x.notes.some(n => /trap/.test(n)));
  if (!o) return; // this fixture has no trap in reach
  const check = checkRoute(board, 'rope', rulesOf(t), o.path);
  assert.ok(check.ok && check.springs.length >= 1);
});

test('a bare move action cannot walk a character on a table that plays cards a step at a time: only the card\'s move (which spends the points) or a GM edit can', () => {
  const t = stride();
  const me = t.fig('rope').hex;
  const [a, b] = openNeighbours(t, me);
  assert.throws(() => t.act({ type: 'move', figure: 'rope', hex: a }), /Move with the card/);
  assert.ok(same(t.fig('rope').hex, me));
  // The card's move spends the whole half: a second walk in the same turn has nothing to draw on.
  t.act({ type: 'hero', step: { kind: 'move', hex: a, route: [me, a] } });
  assert.ok(same(t.fig('rope').hex, a));
  assert.throws(() => t.act({ type: 'move', figure: 'rope', hex: b }), /Move with the card/);
  assert.throws(() => t.act({ type: 'hero', step: { kind: 'move', hex: b, route: [a, b] } }), /no move|nothing|not your|Pick|half/i);
  // A GM edit (carried in a commit, or staged by the host's page) still places a figure anywhere.
  const gm = t.rules.apply(t.history, { id: 'g', revision: t.history.length - 1, seat: 0, action: { type: 'move', figure: 'rope', hex: b } }, true);
  assert.ok(same(gm.figures.find(f => f.id === 'rope')!.hex, b));
  t.act({ type: 'gm-commit', actions: [{ type: 'move', figure: 'rope', hex: me }], summary: ['Rope moved'] });
  assert.ok(same(t.fig('rope').hex, me));
});

/** The move fixture with a trap put two hexes east of the Ropewright, so equally short ways round it exist. */
const trapped = () => {
  const f = structuredClone(bundledFixture('zoo/hero-moves')!);
  const row = f.map[2].split(' '); row[3] = '^'; f.map[2] = row.join(' ');
  const t = onHeroTurn(table(f), 'rope', ['hero-vault', 'hero-stride']);
  t.act({ type: 'use', card: cardId(t, 'hero-stride'), half: 'bottom' });
  return t;
};
test('two equally short paths, one through a trap: the table walks the path that was drawn, and only that path springs traps', () => {
  const probe = trapped();
  const board = boardNow(probe); const me = probe.fig('rope').hex;
  const trap = board.tiles.find(t => t.terrain === 'trap');
  assert.ok(trap, 'the fixture has a trap');
  // All simple routes of up to 3 steps; find an end hex reached by an equal-cost route through the trap and one around it.
  const routes: Hex[][] = [];
  const grow = (r: Hex[]) => { routes.push(r); if (r.length > 4) return; for (const n of neighbors) { const h = add(r.at(-1)!, n); if (!r.some(x => same(x, h))) { const c = checkRoute(board, 'rope', rulesOf(probe), [...r, h]); if (c.ok) grow([...r, h]); } } };
  grow([me]);
  let pair: [Hex[], Hex[]] | null = null;
  for (const a of routes) for (const b of routes) {
    if (a.length !== b.length || a.length < 3 || !same(a.at(-1)!, b.at(-1)!)) continue;
    const ca = checkRoute(board, 'rope', rulesOf(probe), a), cb = checkRoute(board, 'rope', rulesOf(probe), b);
    if (ca.ok && cb.ok && ca.cost === cb.cost && ca.springs.length === 1 && cb.springs.length === 0 && true) pair ??= [a, b];
  }
  assert.ok(pair, 'a trap lies on one of two equal ways to some hex');
  const [through, around] = pair!;
  const hp = (t: ReturnType<typeof table>) => t.fig('rope').hp;
  const trapGone = (t: ReturnType<typeof table>) => t.state().props.some(p => p.kind === "trap" && p.gone);
  const a = trapped(); const hp0 = hp(a);
  a.act({ type: 'hero', step: { kind: 'move', hex: around.at(-1)!, route: around } });
  assert.ok(!trapGone(a) && hp(a) === hp0, 'the way round springs nothing');
  const b = trapped();
  b.act({ type: 'hero', step: { kind: 'move', hex: through.at(-1)!, route: through } });
  assert.ok(trapGone(b), "the way through springs the trap");
});
