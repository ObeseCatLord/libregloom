// A move the player draws hex by hex. Pure rules on the engine's board: which step may follow a drawn route, what the route costs
// (difficult terrain counts double), which traps it springs, and whether it may end where it ends. The page uses this while the
// pointer is down (to refuse an illegal step as it is drawn) and the table uses the same check when the move is confirmed, so the
// path that was shown is the path that is played. No DOM.
import { hexKey, type Hex } from '../hex';
import { add, at, distance, enemies, figure, neighbors, revealed, tileMap, type Board } from './geometry';

export type PathRules = {
  mode: 'walk' | 'jump' | 'fly';
  /** Movement points the ability gives. */
  budget: number;
  /** Difficult terrain costs nothing extra (a card that says so). */
  ignoreDifficult?: boolean;
  /** First-edition rules: a jump pays one more for difficult terrain it lands on. */
  jumpCountsDifficult?: boolean;
};

export type Route = {
  route: Hex[];
  /** Movement points spent so far (a landing surcharge for a jump is in `landing`). */
  cost: number;
  /** Extra points the landing hex asks of a jump (first-edition difficult terrain). */
  landing: number;
  notes: string[];
  /** Trap hexes the move springs, in order, each once. */
  springs: Hex[];
  /** The route reached a closed door: the move pauses there (the door opens, the rest of the points wait). */
  door: boolean;
};
export type RouteCheck = ({ ok: true } & Route) | { ok: false; reason: string };

const same = (a: Hex, b: Hex) => a.q === b.q && a.r === b.r;

/** Whether the mover passes over everything on the way (flying and jumping) rather than walking round it. */
function passing(board: Board, id: string, rules: PathRules) {
  const me = figure(board, id);
  return rules.mode !== 'walk' || Boolean(me?.flying);
}

/** Why this mover cannot move at all, if it cannot. */
export function immobile(board: Board, id: string): string | null {
  const me = figure(board, id);
  if (!me) return 'That figure is not on the board.';
  if (me.conditions.includes('stun')) return 'A stunned figure cannot move.';
  if (me.conditions.includes('immobilize')) return 'An immobilized figure cannot move.';
  return null;
}

/** What entering `to` costs, or why it cannot be entered. `last`: this hex ends the route (a jump lands, a closed door stops it). */
function enter(board: Board, id: string, rules: PathRules, to: Hex): { cost: number; why?: string } {
  const me = figure(board, id)!;
  const tile = tileMap(board).get(hexKey(to));
  if (!tile || !revealed(board, tile)) return { cost: 0, why: 'That is not open floor.' };
  const passes = passing(board, id, rules);
  if (!passes) {
    if (tile.terrain === 'obstacle') return { cost: 0, why: 'An obstacle fills that hex.' };
    const other = at(board, to);
    if (other && other.id !== id && enemies(other, me)) return { cost: 0, why: 'An enemy stands there.' };
  }
  const hard = !passes && !rules.ignoreDifficult && tile.terrain === 'difficult';
  return { cost: hard ? 2 : 1 };
}

/** Checks a whole drawn route from the figure's own hex. Every step must be one hex on, within the points, and legal for the move. */
export function checkRoute(board: Board, id: string, rules: PathRules, route: Hex[]): RouteCheck {
  const me = figure(board, id);
  const stuck = immobile(board, id);
  if (stuck) return { ok: false, reason: stuck };
  if (!me || route.length < 1 || !same(route[0], me.hex)) return { ok: false, reason: 'A route starts on the figure.' };
  const tiles = tileMap(board);
  const passes = passing(board, id, rules);
  const out: Route = { route: [route[0]], cost: 0, landing: 0, notes: [], springs: [], door: false };
  const hazards = new Set<string>();
  for (let i = 1; i < route.length; i++) {
    const [from, to] = [route[i - 1], route[i]];
    if (out.door) return { ok: false, reason: 'A closed door stops the move: nothing beyond it can be drawn.' };
    if (distance(from, to) !== 1) return { ok: false, reason: `(${to.q}, ${to.r}) is not next to (${from.q}, ${from.r}).` };
    const step = enter(board, id, rules, to);
    if (step.why) return { ok: false, reason: step.why };
    out.cost += step.cost;
    if (out.cost > rules.budget) return { ok: false, reason: `That costs ${out.cost}, more than the ${rules.budget} movement points.` };
    out.route.push(to);
    const tile = tiles.get(hexKey(to))!;
    if (!passes && !rules.ignoreDifficult && tile.terrain === 'difficult' && !out.notes.includes('difficult terrain costs 2')) out.notes.push('difficult terrain costs 2');
    if (tile.door === 'closed') { out.door = true; out.notes.push('opens a door'); }
    if (tile.terrain === 'trap' && !passes && !out.springs.some(h => same(h, to))) { out.springs.push(to); out.notes.push(`springs the trap at (${to.q}, ${to.r})`); }
    if (tile.terrain === 'hazardous' && !passes && !hazards.has(hexKey(to))) { hazards.add(hexKey(to)); out.notes.push(`crosses hazardous terrain at (${to.q}, ${to.r})`); }
  }
  const end = out.route.at(-1)!;
  const tile = tiles.get(hexKey(end));
  // A jump springs only the trap it lands on, and may pay for difficult terrain there.
  if (rules.mode === 'jump' && !me.flying && out.route.length > 1 && tile) {
    if (tile.terrain === 'trap') { out.springs.push(end); out.notes.push(`lands on the trap at (${end.q}, ${end.r})`); }
    if (tile.terrain === 'hazardous') out.notes.push('lands on hazardous terrain');
    if (rules.jumpCountsDifficult && tile.terrain === 'difficult') out.landing = 1;
  }
  if (rules.mode === 'fly' || me.flying) {
    if (tile && (tile.terrain === 'trap' || tile.terrain === 'hazardous')) out.notes.push('flying ignores the terrain here');
  }
  return { ok: true, ...out };
}

/** Why the route cannot stop where it ends (null: it may), for the release and for the confirm. */
export function endProblem(board: Board, id: string, rules: PathRules, check: RouteCheck): string | null {
  if (!check.ok) return check.reason;
  const end = check.route.at(-1)!;
  if (check.route.length < 2) return 'Draw the path first.';
  const tile = tileMap(board).get(hexKey(end));
  const other = at(board, end);
  if (tile?.terrain === 'obstacle') return 'The move cannot end on an obstacle.';
  if (other && other.id !== id) return 'Another figure is standing on that hex: the move cannot end there.';
  if (check.cost + check.landing > rules.budget) return 'A jump pays for the difficult terrain it lands on: not enough points left.';
  return null;
}

/** Whether `to` may be drawn onto the end of the route, with the reason when it may not. */
export function canExtend(board: Board, id: string, rules: PathRules, route: Hex[], to: Hex): RouteCheck {
  return checkRoute(board, id, rules, [...route, to]);
}

/**
 * Takes the pointer onto `to`. Back onto the hex before the last one retraces a step; onto the hex beside the end draws it (a loop
 * back through hexes already crossed, or to the start, is fine); further away, the shortest legal way there is drawn. A refused
 * step leaves the route as it was and says why.
 */
export function drawTo(board: Board, id: string, rules: PathRules, route: Hex[], to: Hex): { route: Hex[]; why?: string } {
  const last = route.at(-1)!;
  if (same(last, to)) return { route };
  if (route.length >= 2 && same(route[route.length - 2], to)) return { route: route.slice(0, -1) };
  if (distance(last, to) === 1) {
    const next = canExtend(board, id, rules, route, to);
    return next.ok ? { route: next.route } : { route, why: next.reason };
  }
  // Moved further than a hex (a fast drag): fill the gap with the cheapest legal run of hexes.
  const gap = shortest(board, id, rules, route, to);
  if (gap) return { route: [...route, ...gap] };
  const next = canExtend(board, id, rules, route, to);
  return { route, why: next.ok ? 'That hex cannot be reached.' : distance(last, to) > 1 ? 'That hex is out of reach from here.' : next.reason };
}

/** The cheapest legal hexes to draw from the end of the route to `to` (not including the end), or null. */
export function shortest(board: Board, id: string, rules: PathRules, route: Hex[], to: Hex): Hex[] | null {
  const base = checkRoute(board, id, rules, route);
  if (!base.ok || base.door) return null;
  const best = new Map<string, { cost: number; prev: string | null; hex: Hex }>([[hexKey(route.at(-1)!), { cost: base.cost, prev: null, hex: route.at(-1)! }]]);
  let frontier = [route.at(-1)!];
  while (frontier.length) {
    const next: Hex[] = [];
    for (const hex of frontier) {
      const here = best.get(hexKey(hex))!;
      for (const step of neighbors) {
        const n = add(hex, step);
        const k = hexKey(n);
        const e = enter(board, id, rules, n);
        if (e.why) continue;
        const cost = here.cost + e.cost;
        if (cost > rules.budget || (best.get(k)?.cost ?? Infinity) <= cost) continue;
        best.set(k, { cost, prev: hexKey(hex), hex: n });
        // A closed door ends the run: nothing is drawn past it.
        if (tileMap(board).get(k)?.door !== 'closed' || same(n, to)) next.push(n);
      }
    }
    frontier = next;
  }
  const goal = best.get(hexKey(to));
  if (!goal || goal.prev === null) return null;
  const out: Hex[] = [];
  for (let k: string | null = hexKey(to); k && best.get(k)!.prev !== null; k = best.get(k)!.prev) out.unshift(best.get(k)!.hex);
  // A route through an enemy-free but occupied-by-ally hex is fine; the check is the last word.
  return checkRoute(board, id, rules, [...route, ...out]).ok ? out : null;
}

/** Movement points left after the route (a jump's landing surcharge counts). */
export function pointsLeft(rules: PathRules, check: RouteCheck): number {
  return check.ok ? rules.budget - check.cost - check.landing : rules.budget;
}
