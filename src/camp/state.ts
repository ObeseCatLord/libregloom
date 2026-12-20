// The camp: what a session keeps between scenarios besides the party itself. Who plays which character, which characters
// are ready, which scenario is next, and whether the party is in camp or at a table. It is a small journal of its own,
// replayed the same way as the table's: every change is a command with an author (a player id), so the host can reassign
// anything and a reconnecting player lands where the session is. Control belongs to characters: each has at most one
// player, a player may hold several or none, and readiness is the character's. Only characters that are assigned (in play)
// gate the start; a player holding none never does. The party (characters, perks, items, results) stays in the campaign
// journal (src/campaign/state.ts); this module has no DOM and no campaign rules.
export const CAMP_VERSION = 1;
/** A scenario holds at most four characters. */
export const MAX_PARTY = 4;

/** What a finished table leaves for the banner in camp. */
export interface CampResult {
  scenario: string; title: string; success: boolean; level: number;
  /** Resolved numbered-treasure rewards, kept with the result so every camp client can disclose them without an import. */
  treasureRewards?: Record<string, string>;
  /** The campaign's recorded outcome, including scenario rewards and track changes. */
  campaignEvent?: string;
  members: { id: string; name: string; xp: number; gold: number; treasures: string[]; resources?: Record<string, number>; checks?: number }[];
}

export interface CampSession {
  version: typeof CAMP_VERSION;
  /** Names by player id, as people gave them (0 is the host). */
  players: Record<string, string>;
  /** Who plays whom: character id to player id. A character with no entry is on the bench (nobody controls it, and it is not in play). */
  assign: Record<string, number>;
  /** Ready marks by character id: only a character in play can be ready. (Saves from before characters were ready by themselves keyed this by player id; `readSave` converts them.) */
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
  /** A player gave (or changed) their name. */
  | { type: 'join'; name: string }
  /** Player `to` plays the character; null puts it on the bench. */
  | { type: 'assign'; member: string; to: number | null }
  /** One character is ready, or (no `member`) every character a player controls (the sender's own, or `seat`'s: the host can mark anyone's). */
  | { type: 'ready'; on: boolean; member?: string; seat?: number }
  /** The host removes a player: the characters they held go back to the bench. */
  | { type: 'remove-player'; player: number }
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

/** Player ids are small integers the host hands out (the host is 0); the same rule the table's engine applies to a command's `seat`. */
const isPlayerId = (id: unknown): id is number => Number.isInteger(id) && (id as number) >= 0 && (id as number) <= 999;
const fail = (message: string): never => { throw Error(message); };
const cleanName = (name: unknown) => (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 24) : '');

/** The players that hold a character, in id order. A player with none is only here, and gates nothing. */
export const seatsWithCharacters = (s: CampSession) => [...new Set(Object.values(s.assign))].sort((a, b) => a - b);
export const charactersOf = (s: CampSession, player: number) => Object.keys(s.assign).filter(id => s.assign[id] === player);
/** Which characters the start is waiting for: those in play that are not ready. */
export function waitingFor(s: CampSession): string[] { return Object.keys(s.assign).filter(id => !s.ready[id]); }
export interface StartCheck { ok: boolean; everyoneReady: boolean; waiting: string[]; reason?: string }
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
      if (to !== null && !isPlayerId(to)) fail('Unknown player.');
      const from = s.assign[action.member] ?? null;
      if (from === to) return { session: s, event: '' };
      if (!host) {
        // Anyone may take an unclaimed character or put their own back; only the host moves what another player holds.
        if (to !== null && to !== seat) fail('Only the host can give a character to someone else.');
        if (from !== null && from !== seat) fail(`${nameOf(from)} holds this character. Only the host can move it.`);
      }
      if (to !== null && !s.players[String(to)]) fail('That player has not given a name yet.');
      const assign = { ...s.assign };
      if (to === null) delete assign[action.member]; else assign[action.member] = to;
      if (Object.keys(assign).length > MAX_PARTY) fail(`A scenario holds at most ${MAX_PARTY} characters.`);
      // A character that changes hands is not ready for its new player: they should look again.
      const ready = { ...s.ready };
      delete ready[action.member];
      return {
        session: { ...s, assign, ready },
        event: to === null ? `${label(action.member)} goes back to the bench.` : from === null ? `${nameOf(to)} takes ${label(action.member)}.` : `${nameOf(to)} takes ${label(action.member)} from ${nameOf(from)}.`,
      };
    }
    case 'ready': {
      inCamp();
      const on = Boolean(action.on);
      if (action.member !== undefined) {
        const holder = s.assign[action.member];
        if (holder === undefined) fail(`${label(action.member)} is not in play.`);
        if (!host && holder !== seat) fail(`Only ${nameOf(holder)} or the host can mark ${label(action.member)} ready.`);
        return { session: { ...s, ready: { ...s.ready, [action.member]: on } }, event: `${label(action.member)} is ${on ? 'ready' : 'not ready'}.` };
      }
      const who = action.seat ?? seat;
      if (!isPlayerId(who)) fail('Unknown player.');
      if (who !== seat && !host) fail('Only the host can mark someone else ready.');
      const held = charactersOf(s, who);
      if (!held.length) return { session: s, event: '' };
      const ready = { ...s.ready };
      for (const id of held) ready[id] = on;
      return { session: { ...s, ready }, event: `${nameOf(who)} is ${on ? 'ready' : 'not ready'}.` };
    }
    case 'remove-player': {
      if (!host) fail('Only the host can remove a player.');
      const who = action.player;
      if (!isPlayerId(who) || who === 0) fail('Choose a player to remove.');
      const name = nameOf(who);
      const assign = { ...s.assign }, ready = { ...s.ready }, players = { ...s.players };
      for (const id of charactersOf(s, who)) { delete assign[id]; delete ready[id]; }
      delete players[String(who)];
      return { session: { ...s, assign, ready, players }, event: `${name} is no longer in the camp.` };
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
      const who = (id: string) => `${label(id)} (${nameOf(s.assign[id])})`;
      if (!check.everyoneReady && !action.anyway) fail(`Waiting for ${check.waiting.map(who).join(', ')}. Start anyway to go without them.`);
      // The table's characters, in the order of their seats then the party's own order.
      const members = ctx.members.filter(id => id in s.assign).sort((a, b) => s.assign[a] - s.assign[b]);
      return {
        session: { ...s, phase: 'table', tables: s.tables + 1, table: { scenario: s.scenario!, members, assign: { ...s.assign } }, last: null },
        event: check.everyoneReady ? 'The party sets out.' : `The party sets out without ${check.waiting.map(who).join(', ')} being ready.`,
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

/** A session from before characters were ready by themselves had its ready marks under player ids: they become marks on that player's characters. */
export function migrateSession(s: CampSession): CampSession {
  const keys = Object.keys(s.ready ?? {});
  if (!keys.some(k => /^\d+$/.test(k))) return s;
  const ready: Record<string, boolean> = {};
  for (const k of keys) {
    if (/^\d+$/.test(k)) { if (s.ready[k]) for (const id of charactersOf(s, Number(k))) ready[id] = true; } else ready[k] = s.ready[k];
  }
  return { ...s, ready };
}

/** A save from storage, or null when it is not one this version knows. Saves made when people sat in seats load as they were: seat N is player N. */
export function readSave(raw: string | null): CampSave | null {
  if (!raw) return null;
  try {
    const save = JSON.parse(raw) as CampSave;
    if (save?.version !== CAMP_VERSION || !save.base || !Array.isArray(save.commands)) return null;
    save.base = migrateSession(save.base);
    return save;
  } catch { return null; }
}

export const campKey = (room: string) => `libregloom-camp:${room}`;
export const chatKey = (room: string) => `libregloom-camp-chat:${room}`;
/** The name a player gave (by their own link, or an older seat's number), kept in this browser so a reload goes straight back into camp. */
export const nameKey = (room: string, who: number | string) => `libregloom-camp-name:${room}:${who}`;
