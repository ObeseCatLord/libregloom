import { hexKey, room, type Hex } from './hex';

export const seats = [0, 1, 2] as const;
export type Seat = typeof seats[number];
export const opening = [{ q: -2, r: 1 }, { q: -1, r: 2 }, { q: 1, r: -1 }, { q: 2, r: 0 }];
const board = new Set(room.map(hexKey));

type State = {
  positions: Hex[];
  plans: (string | null)[];
  choice: { id: number; seat: Seat; draw: number } | null;
  outcome: { draw: number; target: number } | null;
  rng: number;
};

export type Action =
  | { type: 'move'; figure: number; hex: Hex }
  | { type: 'plan'; card: string }
  | { type: 'open'; seat: Seat }
  | { type: 'resolve'; choice: number; target: number }
  | { type: 'rewind'; to: number };

export type Command = { id: string; revision: number; seat: Seat; action: Action };
export type Journal = { seed: number; commands: Command[] };
export type View = Omit<State, 'rng' | 'plans'> & {
  revision: number;
  ownPlan: string | null;
  ready: boolean[];
  rewindTo: number | null;
};

function initial(seed: number): State {
  return { positions: [...opening], plans: [null, null, null], choice: null, outcome: null, rng: seed };
}

export function apply(history: readonly State[], command: Command): State {
  const revision = history.length - 1;
  const state = history[revision];
  const { action, seat } = command;
  if (!seats.includes(seat)) throw Error('Unknown seat.');
  if (action.type === 'plan') {
    if (action.card !== 'Guard' && action.card !== 'Advance') throw Error('Choose a valid card.');
    if (!history[command.revision] || state.choice || state.outcome || state.plans[seat] !== null
      || history.slice(command.revision).some(entry => entry.choice || entry.outcome)) throw Error('Planning has closed.');
    const plans = [...state.plans];
    plans[seat] = action.card;
    return { ...state, plans };
  }
  if (command.revision !== revision) throw Error('The table has advanced. Try again.');
  switch (action.type) {
    case 'move': {
      if (!Number.isInteger(action.figure) || (action.figure !== seat && seat !== 0)
        || !state.positions[action.figure] || state.choice) throw Error('That figure cannot move now.');
      const key = hexKey(action.hex);
      if (!board.has(key) || state.positions.some(hex => hexKey(hex) === key)) throw Error('Choose an empty hex.');
      const positions = [...state.positions];
      positions[action.figure] = { q: action.hex.q, r: action.hex.r };
      return { ...state, positions };
    }
    case 'open': {
      if (seat !== 0 || state.choice || state.outcome || !state.plans.every(Boolean) || !seats.includes(action.seat)) {
        throw Error('All three seats must commit a card first.');
      }
      const rng = (Math.imul(state.rng, 1664525) + 1013904223) >>> 0;
      return { ...state, rng, choice: { id: revision + 1, seat: action.seat, draw: rng % 5 - 2 } };
    }
    case 'resolve':
      if (!state.choice || state.choice.id !== action.choice || state.choice.seat !== seat
        || ![2, 3].includes(action.target)) throw Error('That target choice has closed.');
      return { ...state, outcome: { draw: state.choice.draw, target: action.target }, choice: null };
    case 'rewind': {
      const prior = history[action.to];
      if (seat !== 0 || !state.outcome || !prior?.choice || action.to !== rewindPoint(history)) {
        throw Error('There is no target choice to restore.');
      }
      return { ...prior, choice: { ...prior.choice, id: revision + 1 } };
    }
    default:
      throw Error('Unknown action.');
  }
}

function rewindPoint(history: readonly State[]) {
  const index = history.findLastIndex(entry => entry.choice !== null);
  return index < 0 ? null : index;
}

export function replay(journal: Journal) {
  const history = [initial(journal.seed)];
  for (const command of journal.commands) history.push(apply(history, command));
  return history;
}

export function viewFor(history: readonly State[], seat: Seat): View {
  const revision = history.length - 1;
  const { positions, plans, choice, outcome } = history[revision];
  return { positions, choice, outcome, revision, ownPlan: plans[seat], ready: plans.map(Boolean),
    rewindTo: seat === 0 && outcome ? rewindPoint(history) : null };
}
