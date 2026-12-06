import { hexKey, room, type Hex } from './hex';
import { encounterView, names, newEncounter, playEncounter, type Encounter, type EncounterAction } from './encounter';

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
  encounter?: Encounter;
  branchStart?: number;
  parentRevision?: number;
  event?: string;
};

export type Action = EncounterAction
  | { type: 'table-rollback'; to: number }
  | { type: 'move'; figure: number; hex: Hex }
  | { type: 'plan'; card: string }
  | { type: 'open'; seat: Seat }
  | { type: 'resolve'; choice: number; target: number }
  | { type: 'rewind'; to: number };

export type Command = { id: string; revision: number; seat: Seat; action: Action };
export type Journal = { seed: number; commands: Command[]; mode?: 'encounter' };
export type View = Omit<State, 'rng' | 'plans' | 'encounter'> & {
  revision: number;
  ownPlan: string | null;
  ready: boolean[];
  rewindTo: number | null;
  encounter?: ReturnType<typeof encounterView>;
  canRewindEffect?: boolean;
  log?: LogEntry[];
};
export type LogEntry = { revision: number; text: string; active: boolean };

function initial(seed: number): State {
  return { positions: [...opening], plans: [null, null, null], choice: null, outcome: null, rng: seed };
}

export function apply(history: readonly State[], command: Command): State {
  const revision = history.length - 1;
  const state = history[revision];
  const { action, seat } = command;
  if (!seats.includes(seat)) throw Error('Unknown seat.');
  if (state.encounter) {
    if (action.type === 'table-rollback') {
      const prior = history[action.to];
      if (seat !== 0 || command.revision !== revision || !Number.isSafeInteger(action.to)
        || !prior?.encounter || action.to >= revision) throw Error('Choose an earlier point in the game log.');
      return { ...prior, branchStart: revision + 1, parentRevision: action.to, event: `Host restored revision ${action.to}.` };
    }
    const parent = state.parentRevision ?? revision - 1;
    const previous = history[parent]?.encounter;
    if (action.type === 'encounter-plan') {
      const known = history[command.revision]?.encounter;
      if (!known || command.revision < (state.branchStart ?? 0)
        || known.round !== state.encounter.round || known.order.length) throw Error('Planning has closed.');
    } else if (command.revision !== revision) throw Error('The table has advanced. Try again.');
    if (action.type === 'encounter-rewind') {
      if (seat !== 0 || !previous?.effect || state.encounter.effect) throw Error('There is no effect to rewind.');
      return { ...state, encounter: previous, branchStart: revision + 1,
        parentRevision: parent, event: 'Host restored the pending overflow ruling.' };
    }
    if (!['encounter-plan', 'encounter-move', 'encounter-attack', 'encounter-effect', 'encounter-end'].includes(action.type)) {
      throw Error('Unknown encounter action.');
    }
    const encounter = playEncounter(state.encounter, seat, action as EncounterAction);
    let event = encounter.last;
    if (action.type === 'encounter-plan') {
      event = `${names[seat]} committed a plan.`;
      if (encounter.order.length) event += ' Initiative revealed.';
    } else if (action.type === 'encounter-move') {
      const from = state.encounter.positions[seat];
      event = `${names[seat]} moved (${from.q}, ${from.r}) → (${action.hex.q}, ${action.hex.r}).`;
    } else if (action.type === 'encounter-end') {
      event = `${names[seat]} ${state.encounter.plans[seat] === 'rest' ? 'rested' : 'ended their turn'}.`;
      for (const [i, position] of encounter.positions.entries()) {
        if (i >= 3 && hexKey(position) !== hexKey(state.encounter.positions[i])) {
          event += ` ${names[i]} moved to (${position.q}, ${position.r}).`;
        }
        if (encounter.hp[i] !== state.encounter.hp[i]) event += ` ${names[i]} has ${encounter.hp[i]} HP.`;
      }
      if (encounter.round !== state.encounter.round) event += ` Round ${encounter.round} began.`;
    }
    if (encounter.result) event += encounter.result === 'victory' ? ' Vault secured.' : ' Party defeated.';
    return { ...state, encounter, parentRevision: revision, event };
  }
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
  const start = initial(journal.seed);
  if (journal.mode === 'encounter') start.encounter = newEncounter(journal.seed);
  const history = [start];
  for (const command of journal.commands) history.push(apply(history, command));
  return history;
}

export function viewFor(history: readonly State[], seat: Seat): View {
  const revision = history.length - 1;
  const { positions, plans, choice, outcome, encounter } = history[revision];
  if (encounter) {
    const visible = encounterView(encounter, seat);
    const active = new Set<number>();
    for (let index = revision; index >= 0; index = history[index].parentRevision ?? index - 1) active.add(index);
    return { positions: encounter.positions, choice: null, outcome: null, revision,
      ownPlan: null, ready: visible.ready, rewindTo: null, encounter: visible,
      log: history.map((entry, index) => ({
        revision: index, text: entry.event ?? 'The encounter began.', active: active.has(index),
      })),
      canRewindEffect: seat === 0 && !encounter.effect
        && Boolean(history[history[revision].parentRevision ?? revision - 1]?.encounter?.effect) };
  }
  return { positions, choice, outcome, revision, ownPlan: plans[seat], ready: plans.map(Boolean),
    rewindTo: seat === 0 && outcome ? rewindPoint(history) : null };
}
