// What a table remembers while the engine runs a monster group's turn, and the
// choices it leaves to the players. Types and pure helpers only: the reducer
// (src/play/rules.ts) and the driver (src/engine/monster-turn.ts) both read it.
import { hexKey, type Hex } from '../hex';
import type { MonsterPlan, PlanOption } from '../engine/monster-ai';
import type { AreaPattern } from '../engine/fixture';

/** How a table runs monster turns: all at once, one figure per click, or not at all (by hand). */
export type MonsterMode = 'run' | 'step' | 'off';

/** The ability card as the figure acts on it: the numbers the plan and the attacks use. */
export type MonsterCall = {
  move: number;
  /** Heal on the figure itself, played before it moves (Heal with Filter Self). */
  heal?: number;
  mode: 'walk' | 'jump' | 'fly' | 'teleport';
  flying: boolean;
  attack: { value: number; range: number; targets: number | 'all'; pierce: number; conditions: string[]; curse: boolean; /** An area attack's pattern (fixture tables). */ aoe?: AreaPattern } | null;
  /** A short line for the log: "Move 3, Attack 2 range 3". */
  text: string;
};

/** One group's turn in progress. Nothing here exists on a table that runs its monsters by hand. */
export interface MonsterTurn {
  classId: string;
  round: number;
  /** Figures that have finished acting. */
  done: string[];
  /** The figure acting now, its card numbers and the plan the rules allow. */
  figure?: string;
  call?: MonsterCall;
  plan?: MonsterPlan;
  /** Indexes into plan.options still possible after the players' picks. */
  candidates?: number[];
  focusPick?: string;
  moved?: boolean;
  healed?: boolean;
  attacked?: string[];
  /** Set when the card has effects the engine does not run: the lines to resolve by hand. The turn then waits for the players. */
  manual?: string[];
}

export type MonsterStep =
  | { kind: 'plan'; figure: string; plan: MonsterPlan; call: MonsterCall }
  | { kind: 'pick'; choice: 'focus' | 'destination' | 'targets'; value: string }
  | { kind: 'heal' }
  | { kind: 'move' }
  | { kind: 'attack'; target: string }
  | { kind: 'manual'; lines: string[] }
  | { kind: 'resume' };

export type PendingOption = { value: string; label: string; hex?: Hex; ids?: string[] };
export type Pending = { kind: 'focus' | 'destination' | 'targets'; figure: string; options: PendingOption[] };

const attackKey = (o: PlanOption) => [...o.attacks].sort().join(',');
export const destinationKey = (o: PlanOption) => hexKey(o.destination);

/** The options the players' picks have left open. */
export function remaining(mt: MonsterTurn): PlanOption[] {
  return (mt.candidates ?? []).map(i => mt.plan!.options[i]);
}

/** The one plan the turn will run, once nothing is left to choose. */
export function chosenOption(mt: MonsterTurn): PlanOption | null {
  if (!mt.plan || pendingOf(mt, id => id)) return null;
  return remaining(mt)[0] ?? null;
}

/**
 * What the players must choose before the figure can act: first a tied focus,
 * then (of the plans still possible) a destination, then the targets.
 */
export function pendingOf(mt: MonsterTurn | undefined, name: (id: string) => string): Pending | null {
  if (!mt?.figure || !mt.plan) return null;
  const { plan } = mt;
  if (plan.focus?.tie && !mt.focusPick) {
    return { kind: 'focus', figure: mt.figure, options: plan.focus.ids.map(id => ({ value: id, label: name(id), ids: [id] })) };
  }
  const options = remaining(mt);
  const destinations = new Map<string, PlanOption>();
  for (const o of options) if (!destinations.has(destinationKey(o))) destinations.set(destinationKey(o), o);
  if (destinations.size > 1) {
    return { kind: 'destination', figure: mt.figure, options: [...destinations.entries()].map(([value, o]) => ({
      value, hex: o.destination, ids: o.attacks,
      label: `(${o.destination.q}, ${o.destination.r})${o.attacks.length ? `, attacks ${o.attacks.map(name).join(' and ')}` : o.heading.length ? ', moves closer' : ''}`,
    })) };
  }
  if (options.length > 1) {
    return { kind: 'targets', figure: mt.figure, options: options.map(o => ({ value: attackKey(o), label: o.attacks.length ? `attacks ${o.attacks.map(name).join(' and ')}` : 'no attack', ids: o.attacks })) };
  }
  return null;
}

/** The candidates left after a pick, or null when the pick is not one of the open options. */
export function narrow(mt: MonsterTurn, choice: Pending['kind'], value: string): { candidates: number[]; focusPick?: string } | null {
  const plan = mt.plan!;
  const all = mt.candidates ?? [];
  if (choice === 'focus') {
    const candidates = all.filter(i => plan.options[i].focus.includes(value));
    return plan.focus?.ids.includes(value) && candidates.length ? { candidates, focusPick: value } : null;
  }
  const key = choice === 'destination' ? destinationKey : attackKey;
  const candidates = all.filter(i => key(plan.options[i]) === value);
  return candidates.length ? { candidates } : null;
}
