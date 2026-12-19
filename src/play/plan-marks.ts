// What the board shows of the engine's monster plan, as plain data (the scene draws it): kept apart from the page so a
// test can ask, for every choice a tie leaves open, whether the board marks it.
import type { Hex } from '../hex';
import type { PlayView } from './rules';

/** A translucent copy of a figure standing where a proposed move would leave it (or a forced move would leave its target). */
export type Ghost = { figure: string; hex: Hex };
/** A path drawn over the board: hex centres in order; `arrow` ends it in an arrowhead (a push or pull). */
export type PathLine = { path: Hex[]; arrow?: boolean; color?: string; /** A thicker line (a path the player is drawing). */ bold?: boolean };
export type PlanMarks = { route: Hex[]; destinations: Hex[]; targets: string[]; /** Hexes of an area being placed, and figures picked as targets. */ area?: Hex[]; /** Figures picked as targets, in the order picked (drawn solid and numbered); `targets` are the ones still open to pick. */ picked?: string[]; ghost?: Ghost; line?: PathLine };

/** What the board shows of the engine's plan: its route, the hexes a tie leaves open, and whom it may attack. */
export function planMarks(v: PlayView, tiePick?: string | null): PlanMarks | undefined {
  const mt = v.monsters.turn;
  if (!mt?.figure) return undefined;
  if (mt.pending) {
    const p = mt.pending;
    // A tie option picked but not yet confirmed: the figure's ghost on the hex and the way there, as a player's move shows (the table confirms in the bar).
    const picked = tiePick ? p.options.find(o => o.value === tiePick) : undefined;
    if (picked) {
      const plan = picked.hex ? mt.options.find(o => o.destination.q === picked.hex!.q && o.destination.r === picked.hex!.r) : undefined;
      return { route: plan ? plan.path.slice(1, -1) : [], destinations: picked.hex ? [picked.hex] : [], targets: picked.ids ?? [],
        ...(picked.hex && mt.figure ? { ghost: { figure: mt.figure, hex: picked.hex } } : {}), ...(plan && plan.path.length > 1 ? { line: { path: plan.path } } : {}) };
    }
    return { route: [], destinations: p.kind === 'destination' || p.kind === 'effect' ? p.options.flatMap(o => (o.hex ? [o.hex] : [])) : mt.options.map(o => o.destination), targets: p.options.flatMap(o => o.ids ?? []) };
  }
  if (!mt.chosen) return undefined;
  return { route: mt.chosen.moved ? [] : mt.chosen.path.slice(1, -1), destinations: mt.chosen.moved ? [] : [mt.chosen.destination], targets: mt.chosen.attacks.filter(id => !mt.chosen!.attacked.includes(id)),
    ...(!mt.chosen.moved && mt.chosen.path.length > 1 ? { line: { path: mt.chosen.path } } : {}) };
}

