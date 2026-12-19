// The camp: what a session keeps between scenarios besides the party itself. Who plays which character, who is ready,
// which scenario is next, and whether the party is in camp or at a table. It is a small journal of its own, replayed
// the same way as the table's: every change is a command with an author, so the host can reassign anything and a
// reconnecting seat lands where the session is. The party (characters, perks, items, results) stays in the campaign
// journal (src/campaign/state.ts); this module has no DOM and no campaign rules.
export const CAMP_VERSION = 1;
export const MAX_CAMP_SEATS = 4;
/** A scenario holds at most four characters. */
export const MAX_PARTY = 4;

/** What a finished table leaves for the banner in camp. */
export interface CampResult {
  scenario: string; title: string; success: boolean; level: number;
  members: { id: string; name: string; xp: number; gold: number; treasures: string[]; resources?: Record<string, number>; checks?: number }[];
}

export interface CampSession {
  version: typeof CAMP_VERSION;
  /** Names by seat, as people gave them (seat 0 is the host). */
  players: Record<string, string>;
  /** Who plays whom: character id to seat. A character with no entry is on the bench. */
  assign: Record<string, number>;
  /** Ready marks by seat. */
  ready: Record<string, boolean>;
  scenario: string | null;
  phase: 'camp' | 'table';
  /** Scenarios started so far in this session. */
  tables: number;
  /** The running table: its scenario, and the characters in table order (hero 0, 1, ...). */
  table: { scenario: string; members: string[]; assign: Record<string, number> } | null;
  /** What the last table left, until the next one starts. */
  last: CampResult | null;
}

export type CampAction =
  /** A seat gave (or changed) its name. */
  | { type: 'join'; name: string }
  /** Seat `to` plays the character; null puts it on the bench. */
  | { type: 'assign'; member: string; to: number | null }
  /** A seat is ready (the host can mark any seat). */
  | { type: 'ready'; on: boolean; seat?: number }
  /** The host picks the next scenario. */
  | { type: 'scenario'; id: string | null }
  /** The host starts the table; `anyway` when not everyone is ready. */
  | { type: 'start'; anyway?: boolean }
  /** The table is over: back to camp with these results. */
  | { type: 'return'; result?: CampResult }
  /** A change to a character, applied to the campaign (perks, hand, items, a new recruit). Checked by the host glue, not here. */
  | { type: 'edit'; action: unknown; member?: string };
export interface CampCommand { id: string; seat: number; action: CampAction }
/** How a camp was made: `bundled` runs on the invented party and the bundled encounters; otherwise the edition's private import. */
export interface CampMeta { bundled?: boolean; edition: string; /** A fresh campaign of this edition, kept with the session instead of the party page's (src/camp/new-campaign.ts). */ newCampaign?: boolean }
export interface CampSave { version: typeof CAMP_VERSION; base: CampSession; commands: CampCommand[]; meta?: CampMeta }

/** What the reducer needs to know about the campaign: the characters that can be assigned. */
export interface CampContext { members: string[]; /** Display names by character id and scenario id, for the log lines. */ names?: Record<string, string> }

export const newSession = (hostName = 'Host'): CampSession => ({
  version: CAMP_VERSION, players: { '0': hostName }, assign: {}, ready: {}, scenario: null, phase: 'camp', tables: 0, table: null, last: null,
});

const fail = (message: string): never => { throw Error(message); };
const cleanName = (name: unknown) => (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 24) : '');

/** The seats that have a character, in seat order. */
export const seatsWithCharacters = (s: CampSession) => [...new Set(Object.values(s.assign))].sort((a, b) => a - b);
export const charactersOf = (s: CampSession, seat: number) => Object.keys(s.assign).filter(id => s.assign[id] === seat);
/** Which seats the start is waiting for: those with a character who are not ready. */
export function waitingFor(s: CampSession): number[] { return seatsWithCharacters(s).filter(seat => !s.ready[String(seat)]); }
export interface StartCheck { ok: boolean; everyoneReady: boolean; waiting: number[]; reason?: string }
export function startCheck(s: CampSession): StartCheck {
  const waiting = waitingFor(s);
  if (s.phase !== 'camp') return { ok: false, everyoneReady: false, waiting, reason: 'The party is already at a table.' };
  if (!s.scenario) return { ok: false, everyoneReady: waiting.length === 0, waiting, reason: 'Choose a scenario first.' };
  if (!seatsWithCharacters(s).length) return { ok: false, everyoneReady: false, waiting, reason: 'Nobody has a character yet.' };
  return { ok: true, everyoneReady: waiting.length === 0, waiting };
}

/** Applies one command from a seat and returns the new session and a line for the log. Throws a message for the seat when the command breaks a rule. */
export function applySession(s: CampSession, seat: number, action: CampAction, ctx: CampContext): { session: CampSession; event: string } {
  const host = seat === 0;
  const label = (id: string) => ctx.names?.[id] ?? id;
  const nameOf = (n: number) => s.players[String(n)] ?? (n === 0 ? 'Host' : `Player ${n + 1}`);
  const inCamp = () => { if (s.phase !== 'camp') fail('The party is at a table. Return to camp first.'); };
  switch (action.type) {
    case 'join': {
      const name = cleanName(action.name);
      if (!name) fail('Give a name.');
      return { session: { ...s, players: { ...s.players, [String(seat)]: name } }, event: `${name} is at the fire.` };
    }
    case 'assign': {
      inCamp();
      if (!ctx.members.includes(action.member)) fail('Unknown character.');
      const to = action.to;
      if (to !== null && (!Number.isInteger(to) || to < 0 || to >= MAX_CAMP_SEATS)) fail('Unknown player.');
      const from = s.assign[action.member] ?? null;
      if (from === to) return { session: s, event: '' };
      if (!host) {
        // Anyone may take an unclaimed character or put their own back; only the host moves what another player holds.
        if (to !== null && to !== seat) fail('Only the host can give a character to someone else.');
        if (from !== null && from !== seat) fail(`${nameOf(from)} holds this character. Only the host can move it.`);
      }
      if (to !== null && !s.players[String(to)]) fail('That seat has nobody in it yet.');
      const assign = { ...s.assign };
      if (to === null) delete assign[action.member]; else assign[action.member] = to;
      if (Object.keys(assign).length > MAX_PARTY) fail(`A scenario holds at most ${MAX_PARTY} characters.`);
      // A change to someone's party clears their ready mark: they should look again.
      const ready = { ...s.ready };
      for (const n of [from, to]) if (n !== null) delete ready[String(n)];
      return {
        session: { ...s, assign, ready },
        event: to === null ? `${label(action.member)} goes back to the bench.` : from === null ? `${nameOf(to)} takes ${label(action.member)}.` : `${nameOf(to)} takes ${label(action.member)} from ${nameOf(from)}.`,
      };
    }
    case 'ready': {
      inCamp();
      const who = action.seat ?? seat;
      if (!Number.isInteger(who) || who < 0 || who >= MAX_CAMP_SEATS) fail('Unknown player.');
      if (who !== seat && !host) fail('Only the host can mark someone else ready.');
      const ready = { ...s.ready, [String(who)]: Boolean(action.on) };
      return { session: { ...s, ready }, event: `${nameOf(who)} is ${action.on ? 'ready' : 'not ready'}.` };
    }
    case 'scenario': {
      inCamp();
      if (!host) fail('Only the host picks the scenario.');
      return { session: { ...s, scenario: action.id }, event: action.id ? `The host picked ${label(action.id)}.` : 'No scenario picked.' };
    }
    case 'start': {
      if (!host) fail('Only the host starts the scenario.');
      const check = startCheck(s);
      if (!check.ok) fail(check.reason ?? 'Cannot start.');
      if (!check.everyoneReady && !action.anyway) fail(`Waiting for ${check.waiting.map(nameOf).join(', ')}. Start anyway to go without them.`);
      // The table's characters, in the order of their seats then the party's own order.
      const members = ctx.members.filter(id => id in s.assign).sort((a, b) => s.assign[a] - s.assign[b]);
      return {
        session: { ...s, phase: 'table', tables: s.tables + 1, table: { scenario: s.scenario!, members, assign: { ...s.assign } }, last: null },
        event: check.everyoneReady ? 'The party sets out.' : `The party sets out without ${check.waiting.map(nameOf).join(', ')} being ready.`,
      };
    }
    case 'return': {
      if (s.phase !== 'table') fail('The party is already in camp.');
      return {
        session: { ...s, phase: 'camp', table: null, scenario: null, ready: {}, last: action.result ?? null },
        event: action.result ? `${action.result.success ? 'Won' : 'Lost'} ${action.result.title}. Back at camp.` : 'The party is back at camp.',
      };
    }
    case 'edit': return { session: s, event: '' };
    default: return fail('Unknown camp command.');
  }
}

/** Rebuilds a session from its saved base and commands. A command that no longer applies (a retired character) is skipped. */
export function replaySession(save: CampSave, ctx: CampContext): CampSession {
  let session = save.base;
  for (const command of save.commands) {
    try { session = applySession(session, command.seat, command.action, ctx).session; } catch { /* the camp moved on */ }
  }
  return session;
}

/** A save from storage, or null when it is not one this version knows. */
export function readSave(raw: string | null): CampSave | null {
  if (!raw) return null;
  try {
    const save = JSON.parse(raw) as CampSave;
    if (save?.version !== CAMP_VERSION || !save.base || !Array.isArray(save.commands)) return null;
    return save;
  } catch { return null; }
}

export const campKey = (room: string) => `libregloom-camp:${room}`;
export const chatKey = (room: string) => `libregloom-camp-chat:${room}`;
/** The name a seat gave, kept in this browser so a reload goes straight back into camp. */
export const nameKey = (room: string, seat: number) => `libregloom-camp-name:${room}:${seat}`;
