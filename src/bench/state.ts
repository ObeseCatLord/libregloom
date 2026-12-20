// Bench states: a named moment of the real table, kept as data. A table state is a fixture plus the
// commands that reach the moment plus a few interface flags; a session state is a script over the
// network (a guest joining, the host dropping) that the page plays against the real host and guest
// code. States are plain JSON, so one saved from a live table loads the same way as a bundled one.
// This module has no DOM: it builds journals headless (tests and the bench page both use it).
import { offsetToHex, type Fixture } from '../engine/fixture';
import { fixtureJournal, fixtureTable } from '../engine/table';
import { nextMonsterAction } from '../engine/monster-turn';
import { zooDeck, bundledFixture } from '../content/zoo';
import { type Action, type HeroStep, type Journal, type PlayState, type Setup } from '../play/rules';
import type { MonsterMode } from '../play/monster-state';
import { ENGINE_VERSION } from '../version';
import type { CampAction, CampResult } from '../camp/state';

export const BENCH_SCHEMA = 1;

/** Interface flags a state may set once the table has drawn: which panel is open, who is picked, the camera. */
export interface BenchUi {
  drawer?: 'monsters-panel' | 'party-panel' | 'history-panel' | 'table-panel';
  /** A figure to select in the inspector. */
  inspect?: string;
  /** The figure whose reach and targets show. */
  actor?: string;
  topView?: boolean;
  /** The fixture panel (what to look at) is collapsed unless the state asks for it. */
  fixturePanel?: 'open';
  /** GM mode on or off at the start (off unless the state says so, even on a rules-zoo fixture). */
  gm?: boolean;
  /** GM mode edits already staged when the state opens (the host's batch, before Commit). */
  stage?: Action[];
  /** The draw picker variant to show first (the flight lets the player switch). */
  draw?: 'fan' | 'deck' | 'ghost';
  /** A character whose short-rest confirmation is open. */
  shortRest?: string;
}

/** A table built from the private import on the machine that opens it: a new campaign of the edition with these classes seated. */
export interface ImportSource { edition: string; scenario: string; classes: string[] }

/** Where a table state starts: a bundled fixture by name, a fixture carried inline, or a setup saved from a table over a private import. */
export type BenchSource =
  | { import: ImportSource }
  | { fixture: string }
  | { fixtureInline: Fixture }
  | { setup: Setup };

/** A hex written the way fixture maps are: [column, row]. */
export type Spot = [number, number];
type HeroStepSpec = (Omit<Extract<HeroStep, { kind: 'move' | 'force' | 'summon' }>, 'hex'> & { at: Spot })
  | (Omit<Extract<HeroStep, { kind: 'attack' }>, 'anchor'> & { at?: Spot })
  | Exclude<HeroStep, { kind: 'move' | 'force' | 'summon' | 'attack' }>;

/**
 * One step of the script. A raw step is a command as the journal holds it. The others stand for the commands a
 * player would send and are resolved against the table as it is at that point, so a state names cards by key and
 * hexes by map position instead of by engine ids.
 */
export type Step =
  | { seat?: number; action: Action }
  /** One seat plays every character (solo). */
  | { solo: true }
  /** Every character that can choose does: the named ones take these cards (key, key; the first leads), the rest their first two; `rest` long-rests. */
  | { choose: Record<string, [string, string] | 'rest'> | 'first' }
  /** Ends turns until it is this character's (a monster group's turn runs the engine first), or this many. */
  | { endTurnsUntil: string }
  | { endTurns: number }
  /** Plays a half of the active character's card. */
  | { use: { card: string; half: 'top' | 'bottom' } }
  /** A pick in the character's action. */
  | { hero: HeroStepSpec }
  /** Runs the monster engine until it must wait for the table (a tie, a hand-resolved card, an end of turn). */
  | { engine: true }
  /** Runs `n` engine steps only, as the host's Next button does (so it also moves a one-figure-at-a-time table on). */
  | { engineSteps: number };

export interface BenchBase {
  schema: typeof BENCH_SCHEMA;
  id: string;
  title: string;
  /** The theme it is listed under. */
  group: string;
  /** One line: what moment this is. */
  label: string;
  /** The engine it was made on (saved states); bundled states leave it out. */
  engine?: string;
}
export interface BenchTable extends BenchBase {
  kind: 'table';
  source: BenchSource;
  seed?: number;
  monsters?: MonsterMode;
  steps: Step[];
  /**
   * A short lead-in: the last N commands of the journal are held back and played with their normal animations
   * once the page has drawn the moment before them, so a reveal or a monster's move happens in front of the player.
   */
  leadIn?: number;
  ui?: BenchUi;
}

export type NetMode = 'normal' | 'slow' | 'drop' | 'refuse' | 'vanish' | 'down';
export const NET_MODES: NetMode[] = ['normal', 'slow', 'drop', 'refuse', 'vanish', 'down'];
/** A scripted change of the network mode, `at` milliseconds after the state opens. */
export interface NetEvent { at: number; mode: NetMode }

/** Which of the page's session scenarios this state plays. */
export type SessionScenario =
  | 'host-invite' | 'guest-joins' | 'wrong-code' | 'expired-invite' | 'host-drops' | 'host-silent' | 'seat-reopened'
  | 'saved-table' | 'old-save' | 'unreplayable-save' | 'missing-import'
  | 'assets-panel' | 'assets-receive'
  | 'camp'
  /** A guest at a table whose host enters GM mode and stages edits (the host's own script is `gm`). */
  | 'gm-paused';

/** One beat of a camp script, `at` ms after the state opens. `who` 0 is the host, k the k-th scripted peer. */
export type CampStep = { at: number; who: number } & (
  | { chat: string }
  | { act: CampAction }
  | { away: true }
  | { back: true }
  /** Opens a character's modal on the screen (and scrolls to the section with this class). */
  | { open: string; scroll?: string });
/** A camp session state: who is on screen, who else is in the camp, and what happens. */
export interface CampPlan {
  view: 'host' | 'guest';
  /** A guest's name when it was given before (else the name card shows). */
  named?: string;
  /** Scripted peers (names). With the host on screen they take seats 1, 2, 3; with a guest on screen, 2 and 3. */
  peers: string[];
  /** A new campaign of this edition over the private import, in place of the bundled demo party. */
  newCampaign?: string;
  /** What the last table left in camp (a win to come back from). */
  last?: CampResult;
  steps: CampStep[];
}
/** One beat of a host's GM-mode script, `at` ms after the state opens: enter GM mode, stage edits, commit or discard them. */
export type GmBeat = { at: number } & ({ enter: true } | { stage: Action[] } | { commit: string } | { discard: true } | { leave: true });
export interface BenchSession extends BenchBase {
  kind: 'session';
  scenario: SessionScenario;
  /** A host that adjusts the table while the visible guest watches (scenario 'gm-paused'). */
  gm?: GmBeat[];
  /** The table the session plays on (a bundled fixture), with the commands reached before the moment. */
  table?: { source: BenchSource; steps: Step[]; seed?: number; monsters?: MonsterMode };
  net: { mode: NetMode; script?: NetEvent[] };
  camp?: CampPlan;
  ui?: BenchUi;
}
export type BenchState = BenchTable | BenchSession;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Checks a state read from a file or from storage; throws with the first problem. */
export function validateBenchState(raw: unknown): BenchState {
  if (!isObject(raw) || raw.schema !== BENCH_SCHEMA) throw Error('Not a bench state (schema 1).');
  for (const k of ['id', 'title', 'group', 'label'] as const) if (typeof raw[k] !== 'string' || !(raw[k] as string).trim()) throw Error(`A bench state needs a ${k}.`);
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(raw.id as string)) throw Error('Use lowercase letters, digits and dashes in the id.');
  if (raw.kind === 'table') {
    if (!isObject(raw.source) || !('import' in raw.source || 'fixture' in raw.source || 'fixtureInline' in raw.source || 'setup' in raw.source)) throw Error('A table state needs a source.');
    if (!Array.isArray(raw.steps)) throw Error('A table state needs steps.');
    if (raw.leadIn !== undefined && !(Number.isInteger(raw.leadIn) && (raw.leadIn as number) >= 0 && (raw.leadIn as number) <= 12)) throw Error('A lead-in is a whole number of commands, 0 to 12.');
  } else if (raw.kind === 'session') {
    if (typeof raw.scenario !== 'string' || !isObject(raw.net) || !NET_MODES.includes(raw.net.mode as NetMode)) throw Error('A session state needs a scenario and a network mode.');
    for (const e of (raw.net.script as NetEvent[] | undefined) ?? []) if (!Number.isFinite(e.at) || !NET_MODES.includes(e.mode)) throw Error('A network script is a list of { at, mode }.');
  } else throw Error('A bench state is a table or a session.');
  return raw as unknown as BenchState;
}

const fixtureOf = (source: BenchSource): Fixture | null => {
  if ('fixtureInline' in source) return source.fixtureInline;
  if ('fixture' in source) return bundledFixture(source.fixture);
  return null;
};

/** What building a table state gives back: the journal to store and the history it replays to. */
export interface BuiltTable { journal: Journal; history: PlayState[]; fixture: Fixture | null }

const hexOf = (at: Spot) => offsetToHex(at[0], at[1]);

/** Builds a journal from a source and steps, running each step on the real engine. */
export function buildJournal(source: BenchSource, steps: Step[], opts: { seed?: number; monsters?: MonsterMode } = {}): BuiltTable {
  const fixture = fixtureOf(source);
  let journal: Journal;
  if ('import' in source) throw Error('A state over the private import is built when it opens (src/bench/private.ts).');
  if ('setup' in source) {
    journal = { seed: opts.seed ?? 1, setup: structuredClone(source.setup), commands: [] };
    const raw = steps.every(s => 'action' in s);
    if (!raw) throw Error('Steps over an imported setup must be raw commands.');
    for (const s of steps) journal.commands.push({ id: `b${journal.commands.length}`, revision: journal.commands.length, seat: (s as { seat?: number }).seat ?? 0, action: (s as { action: Action }).action });
    return { journal, history: [], fixture: null };
  }
  if (!fixture) throw Error(`No fixture for this state.`);
  journal = fixtureJournal(fixture, opts.seed ?? 7);
  if (opts.monsters) journal.setup.monsters = opts.monsters;
  const { content, rules } = fixtureTable(fixture, zooDeck);
  const history: PlayState[] = rules.replay(journal);
  const now = () => history.at(-1)!;
  const push = (action: Action, seat = 0) => {
    const command = { id: `b${journal.commands.length}`, revision: history.length - 1, seat, action };
    history.push(rules.apply(history, command));
    journal.commands.push(command);
  };
  const cardId = (key: string) => {
    const card = [...content.cards.values()].find(c => c.key === key);
    if (!card) throw Error(`No card ${key} in this fixture.`);
    return card.id;
  };
  const engine = (limit: number, force = false) => {
    for (let i = 0; i < limit; i++) {
      const next = nextMonsterAction(content, rules, now(), force ? { force: true } : {});
      if (!next) return;
      push(next);
    }
  };
  const turnOf = () => { const e = now().order[now().turn]; return now().phase === 'turns' && e?.kind === 'hero' ? e.id : null; };
  for (const step of steps) {
    if ('action' in step) push(step.action, step.seat ?? 0);
    else if ('solo' in step) push({ type: 'claim-all' });
    else if ('choose' in step) {
      for (const h of now().heroes.filter(x => !x.exhausted && !x.plan)) {
        const pick = step.choose === 'first' ? undefined : step.choose[h.id];
        // Each character chooses as its own seat, so no choice is logged as a ruling.
        const seat = h.seat ?? 0;
        if (pick === 'rest') push({ type: 'plan', plan: { rest: true }, hero: h.id, own: true }, seat);
        else {
          const cards = pick ? pick.map(cardId) as [number, number] : [h.hand[0], h.hand[1]] as [number, number];
          push({ type: 'plan', plan: { cards, lead: cards[0] }, hero: h.id, own: true }, seat);
        }
      }
    } else if ('endTurnsUntil' in step) {
      for (let i = 0; i < 40 && turnOf() !== step.endTurnsUntil; i++) {
        if (now().phase !== 'turns') throw Error(`The round ended before ${step.endTurnsUntil}'s turn.`);
        engine(300);
        if (turnOf() === step.endTurnsUntil) break;
        push({ type: 'end-turn' });
      }
      if (turnOf() !== step.endTurnsUntil) throw Error(`Could not reach ${step.endTurnsUntil}'s turn.`);
    } else if ('endTurns' in step) {
      for (let i = 0; i < step.endTurns; i++) { engine(300); push({ type: 'end-turn' }); }
    } else if ('use' in step) push({ type: 'use', card: cardId(step.use.card), half: step.use.half });
    else if ('hero' in step) {
      const h = step.hero;
      const spec = h as { kind: string; at?: Spot };
      const { at, ...rest } = h as { at?: Spot } & Record<string, unknown>;
      const heroStep = (spec.kind === 'move' || spec.kind === 'force' || spec.kind === 'summon' ? { ...rest, hex: hexOf(at!) }
        : spec.kind === 'attack' && at ? { ...rest, anchor: hexOf(at) } : rest) as HeroStep;
      push({ type: 'hero', step: heroStep });
    } else if ('engine' in step) engine(300);
    else if ('engineSteps' in step) engine(step.engineSteps, true);
  }
  return { journal, history, fixture };
}

export const buildTableState = (state: BenchTable): BuiltTable => buildJournal(state.source, state.steps, { seed: state.seed, monsters: state.monsters });

/**
 * A live table as a bench state: its setup and every command it took, as raw steps. A table over a private import
 * keeps only the import's ids, but still belongs on the machine it was saved on and nowhere else.
 */
export function momentOf(journal: Journal, meta: { id: string; title: string; group?: string; label?: string; ui?: BenchUi }): BenchTable {
  const fixture = journal.setup.fixture;
  return {
    schema: BENCH_SCHEMA, kind: 'table', id: meta.id, title: meta.title, group: meta.group ?? 'Saved', label: meta.label ?? 'A moment saved from a live table.',
    engine: ENGINE_VERSION, seed: journal.seed,
    source: fixture ? { fixtureInline: fixture } : { setup: { ...journal.setup } },
    monsters: journal.setup.monsters,
    steps: journal.commands.map(c => ({ seat: c.seat, action: c.action })),
    ...(meta.ui && Object.keys(meta.ui).length ? { ui: meta.ui } : {}),
  };
}

/** The journal a saved moment replays from, for any source: a fixture is run on the engine, a setup is taken as saved. */
export function journalOf(state: BenchTable): Journal {
  const built = buildTableState(state);
  if (state.monsters && !('setup' in state.source)) built.journal.setup.monsters = state.monsters;
  return built.journal;
}


/**
 * Holds back the last `n` commands of a journal as a lead-in. Only the host's own commands (seat 0) can be played
 * again by the page, so the lead-in stops short of any other seat's command. Returns the journal without them and
 * the actions to play, in order.
 */
export function splitLeadIn(journal: Journal, n = 0): { journal: Journal; lead: Action[] } {
  let take = Math.max(0, Math.min(n, journal.commands.length));
  while (take > 0 && journal.commands.slice(-take).some(c => c.seat !== 0)) take--;
  if (!take) return { journal, lead: [] };
  return {
    journal: { ...journal, commands: journal.commands.slice(0, journal.commands.length - take) },
    lead: journal.commands.slice(-take).map(c => structuredClone(c.action)),
  };
}
