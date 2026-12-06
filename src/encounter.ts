import { hexKey, room, type Hex } from './hex';
import { saltVault } from './content/pack';

export const encounterOpening = saltVault.room.starts;
export const names = ['Salt Warden', 'Lantern Adept', 'Tide Runner', 'Vault Sentinel', 'Ash Husk'];
export const cards = saltVault.cards;
const neighbors: Hex[] = [{ q: 1, r: 0 }, { q: 0, r: 1 }, { q: -1, r: 1 }, { q: -1, r: 0 }, { q: 0, r: -1 }, { q: 1, r: -1 }];
const board = new Set(room.map(hexKey));
type Plan = { strike: number; stride: number } | 'rest';
type Hero = { hand: number[]; discard: number[] };
type Effect = { draw: number; amount: number; targets: number[] };

export type Encounter = {
  positions: Hex[];
  hp: number[];
  heroes: Hero[];
  plans: (Plan | null)[];
  round: number;
  order: number[];
  moved: boolean;
  struck: boolean;
  effect: Effect | null;
  last: string;
  result: 'victory' | 'defeat' | null;
  rng: number;
};

export type EncounterAction =
  | { type: 'encounter-plan'; plan: Plan }
  | { type: 'encounter-move'; hex: Hex }
  | { type: 'encounter-attack'; target: number }
  | { type: 'encounter-effect'; target: number | null }
  | { type: 'encounter-end' }
  | { type: 'encounter-rewind' };

export function newEncounter(seed: number): Encounter {
  return {
    positions: [...encounterOpening], hp: [9, 8, 8, 5, 7],
    heroes: Array.from({ length: 3 }, () => ({ hand: cards.map((_, index) => index), discard: [] })),
    plans: [null, null, null], round: 1, order: [], moved: false, struck: false,
    effect: null, last: saltVault.room.objective, result: null, rng: seed,
  };
}

export function distance(a: Hex, b: Hex) {
  const q = a.q - b.q;
  const r = a.r - b.r;
  return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
}

function routes(state: Encounter, figure: number, budget: number): Map<string, Hex[]> {
  const occupied = new Set(state.positions.filter((_, i) => i !== figure && state.hp[i] > 0).map(hexKey));
  const origin = state.positions[figure];
  const seen = new Map([[hexKey(origin), [origin]]]);
  let frontier = [origin];
  for (let step = 0; step < budget; step++) {
    const next: Hex[] = [];
    for (const hex of frontier) for (const offset of neighbors) {
      const adjacent = { q: hex.q + offset.q, r: hex.r + offset.r };
      const key = hexKey(adjacent);
      if (seen.has(key) || occupied.has(key) || !board.has(key)) continue;
      seen.set(key, [...seen.get(hexKey(hex))!, adjacent]);
      next.push(adjacent);
    }
    frontier = next;
  }
  return seen;
}

function finish(state: Encounter) {
  if (state.hp.slice(3).every(hp => hp === 0)) state.result = 'victory';
  else if (state.hp.slice(0, 3).every(hp => hp === 0)) state.result = 'defeat';
  return state;
}

function takeEnemyTurns(state: Encounter) {
  while (state.order[0] >= 3 && !state.result) {
    const enemy = state.order.shift()!;
    if (state.hp[enemy] === 0) continue;
    const hero = [0, 1, 2].filter(i => state.hp[i] > 0).sort((a, b) =>
      distance(state.positions[enemy], state.positions[a]) - distance(state.positions[enemy], state.positions[b]))[0];
    const legal = routes(state, enemy, 1);
    state.positions[enemy] = room.filter(hex => legal.has(hexKey(hex))).sort((a, b) =>
      distance(a, state.positions[hero]) - distance(b, state.positions[hero]))[0];
    if (distance(state.positions[enemy], state.positions[hero]) === 1) {
      state.hp[hero] = Math.max(0, state.hp[hero] - 2);
      state.last = `${names[enemy]} hits ${names[hero]} for 2.`;
      state.order = state.order.filter(i => state.hp[i] > 0);
      finish(state);
    }
  }
  if (state.order.length === 0 && !state.result) {
    state.round++;
    state.plans = [null, null, null];
    for (const [i, hero] of state.heroes.entries()) {
      if (hero.hand.length < 2 && hero.hand.length + hero.discard.length < 3) state.hp[i] = 0;
    }
    finish(state);
  }
  return state;
}

export function playEncounter(previous: Encounter, seat: number, action: EncounterAction): Encounter {
  if (previous.result) throw Error('The encounter is finished.');
  const state = structuredClone(previous);
  const hero = state.heroes[seat];
  if (action.type === 'encounter-plan') {
    if (state.hp[seat] === 0 || state.order.length || state.plans[seat]) throw Error('This seat cannot plan now.');
    const plan = action.plan;
    if (plan === 'rest') {
      if (hero.discard.length < 2) throw Error('Rest requires two discarded cards.');
    } else if (!plan || plan.strike === plan.stride || !hero.hand.includes(plan.strike) || !hero.hand.includes(plan.stride)) {
      throw Error('Choose two different cards from your hand.');
    }
    state.plans[seat] = plan;
    if (!state.plans.every((p, i) => p || state.hp[i] === 0)) return state;
    const initiative = (i: number) => {
      const p = state.plans[i];
      return i >= 3 ? 55 : !p || p === 'rest' ? 99 : cards[p.strike].initiative;
    };
    state.order = [0, 1, 2, 3, 4].filter(i => state.hp[i] > 0).sort((a, b) => initiative(a) - initiative(b));
    return takeEnemyTurns(state);
  }
  if (state.order[0] !== seat) throw Error('Wait for your turn.');
  if (state.effect && action.type !== 'encounter-effect') throw Error('Resolve the overflow first.');
  const plan = state.plans[seat];
  if (!plan) throw Error('This seat has no plan.');
  switch (action.type) {
    case 'encounter-move': {
      const from = state.positions[seat];
      if (plan === 'rest' || state.moved || distance(from, action.hex) === 0
        || !routes(state, seat, cards[plan.stride].stride).has(hexKey(action.hex))) throw Error('Choose a reachable empty hex.');
      state.positions[seat] = { q: action.hex.q, r: action.hex.r };
      state.moved = true;
      state.last = `${names[seat]} moved (${from.q}, ${from.r}) → (${action.hex.q}, ${action.hex.r}).`;
      return state;
    }
    case 'encounter-attack': {
      const target = action.target;
      if (plan === 'rest' || state.struck || ![3, 4].includes(target) || state.hp[target] <= 0
        || distance(state.positions[seat], state.positions[target]) > 3) throw Error('Choose a living guardian within three hexes.');
      state.struck = true;
      state.rng = (Math.imul(state.rng, 1664525) + 1013904223) >>> 0;
      const draw = state.rng % 3 - 1;
      const damage = cards[plan.strike].strike + draw;
      const overflow = damage - state.hp[target];
      state.hp[target] = Math.max(0, state.hp[target] - damage);
      const targets = [3, 4].filter(i => state.hp[i] > 0);
      if (overflow > 0 && targets.length) state.effect = { draw, amount: overflow, targets };
      state.last = `${names[seat]} hits ${names[target]} for ${damage} (draw ${draw}).`;
      return finish(state);
    }
    case 'encounter-effect':
      if (!state.effect || (action.target !== null && !state.effect.targets.includes(action.target))) throw Error('Choose the other living guardian or waive overflow.');
      if (action.target !== null) {
        state.hp[action.target] = Math.max(0, state.hp[action.target] - state.effect.amount);
        state.last = `${names[seat]} assigns ${state.effect.amount} overflow to ${names[action.target]}.`;
      } else state.last = `${names[seat]} waives overflow.`;
      state.effect = null;
      return finish(state);
    case 'encounter-end':
      if (plan === 'rest') {
        const [, ...restored] = hero.discard;
        hero.hand.push(...restored);
        hero.discard = [];
        state.hp[seat] = Math.min(seat === 0 ? 9 : 8, state.hp[seat] + 2);
      } else {
        hero.hand = hero.hand.filter(card => card !== plan.strike && card !== plan.stride);
        hero.discard.push(plan.strike, plan.stride);
      }
      state.order.shift();
      state.moved = state.struck = false;
      return takeEnemyTurns(state);
    default:
      throw Error('Unknown encounter action.');
  }
}

export function encounterView(state: Encounter, seat: number) {
  const { heroes, plans, rng: _rng, ...visible } = state;
  const plan = plans[seat];
  const acting = state.order[0] === seat && plan && plan !== 'rest' && !state.effect && !state.result;
  const movePaths = acting && !state.moved
    ? routes(state, seat, cards[plan.stride].stride) : new Map<string, Hex[]>();
  movePaths.delete(hexKey(state.positions[seat]));
  const targets = acting && !state.struck ? [3, 4].filter(i =>
    state.hp[i] > 0 && distance(state.positions[seat], state.positions[i]) <= 3) : [];
  return { ...visible, hero: heroes[seat], plan, ready: plans.map((entry, i) => Boolean(entry) || state.hp[i] === 0),
    movePaths: Object.fromEntries(movePaths), targets };
}
