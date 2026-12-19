// Seats for a played scenario over the same transports as the Salt Vault
// table (src/link.ts locally, src/remote-link.ts online). The host owns the
// journal in localStorage and sends each seat its own filtered view; guests
// keep no state of their own. Same protocol as src/multiplayer.ts, but generic
// over the game and the number of seats.
//
// A session may also carry a camp (src/camp): the party, who plays whom, ready marks and the next scenario, which
// outlive any one table. Camp commands, names, presence and chat ride the same links; the table journal is untouched.
// A snapshot says which phase the session is in, and one without a phase is a table, as every snapshot was before camp.
// TODO: move src/multiplayer.ts onto this once the zoo branch has landed.
import { localLinks, type Connect, type Link } from '../link';
import { remoteLinks } from '../remote-link';

/** The wire the tables run over. The state bench swaps in a fake one (src/bench/fake-net.ts) behind the same functions. */
export const transport = { local: localLinks, remote: remoteLinks };
export function useTransport(replacement: Partial<typeof transport>) { Object.assign(transport, replacement); }

export interface Game<A, S, V> {
  seats: number;
  apply(history: readonly S[], command: { id: string; revision: number; seat: number; action: A }): S;
  view(history: readonly S[], seat: number): V;
}
type Command<A> = { id: string; revision: number; seat: number; action: A };
export interface StoredJournal<A> { seed: number; commands: Command<A>[] }
/** A table the host runs: the game, its history and the journal behind it. */
export interface TableParts<A, S, V> { game: Game<A, S, V>; history: S[]; journal: StoredJournal<A> }

/** Liveness: the host pings each seat, the seat answers; either side marks the other away after `lostMs` of silence. */
export const heartbeat = { pingMs: 2000, lostMs: 6500, /** How often a guest that lost the host tries to reach it again. */ retryMs: 4000 };
/** What a guest says while the host is out of reach (the page adds how long, and the retries). */
export const LOST = 'Lost the host — reconnecting…';

/** Where a session is: in camp, or at a table. A snapshot without a phase is a table. */
export type Phase = 'camp' | 'table';
/** A person in the session. `silentMs` is how long the host had not heard from them when the snapshot was made. */
export interface PlayerInfo { seat: number; name: string; host: boolean; connected: boolean; away: boolean; silentMs: number }
/** The seat number a person watching has: no seat, so nothing at the table answers to them. */
export const SPECTATOR = -1;

/** A ping on the board: who, and which hex. Never part of a journal. */
export interface PingNote { from: string; hex: { q: number; r: number } }
/**
 * Signals that ride the session beside the table but are not in any journal: the host's pending GM batch and pings on the board.
 * The page installs the handlers and calls the senders; the session of this page (host or guest) fills in the senders.
 */
export const signals: {
  /** On a guest: the host's pending batch arrived with a snapshot (null when there is none). */
  pending?(batch: unknown): void;
  /** A ping from someone else. */
  ping?(note: PingNote): void;
  /** On the host: why a seat's command is refused right now, or null. Runs before the rules see it. */
  gate?(seat: number, action: unknown): string | null;
  /** On the host: what each seat is told about the pending batch (null: nothing pending). Sends it to every seat at once. */
  setPending?(compute: ((seat: number) => unknown) | null): void;
  /** Pings a hex: from the host to everyone, or from a guest through the host. False when there is no session to ping through. */
  sendPing?(hex: { q: number; r: number }): boolean;
} = {};
/** The least time between two pings from one person. */
export const PING_GAP_MS = 350;
const pingHex = (raw: unknown) => {
  const hex = raw as { q?: unknown; r?: unknown } | null;
  return hex && Number.isInteger(hex.q) && Number.isInteger(hex.r) && Math.abs(hex.q as number) < 200 && Math.abs(hex.r as number) < 200 ? { q: hex.q as number, r: hex.r as number } : null;
};
/** Someone with the link and no seat. `asking` is true after they ask for a seat; `want` is the seat they named, if any. */
export interface SpectatorInfo { id: string; name: string; connected: boolean; asking: boolean; want: number | null }
/** A seat nobody is connected to: it can take a spectator. `holds` says it still has characters (a player who dropped out). */
export interface OpenSeat { seat: number; name: string | null; holds: boolean; /** Someone is there but silent: the host may give the seat away. */ away: boolean }
/** A line of chat. `seat` is null for a line from the session itself ("Vessa joined"). Chat is not in any journal. */
export interface ChatLine { n: number; at: number; seat: number | null; name: string; text: string }
/** What a seat knows of the session besides the table. */
export interface SessionInfo<C> {
  phase: Phase; camp: C | null; players: PlayerInfo[]; you: number; error?: string;
  /** Everyone watching without a seat. The host also gets the open seats and whether asking is answered automatically. */
  spectators: SpectatorInfo[]; openSeats: OpenSeat[]; autoSeat: boolean;
}

/** The camp's side of the protocol, supplied by src/camp: its state lives there, the session carries it. */
export interface CampHooks<C> {
  /** The camp as one seat sees it. */
  view(seat: number): C;
  /** Applies a camp command; throws a message for the seat when it is refused. May be async (starting a table loads content). */
  apply(seat: number, action: unknown): void | Promise<void>;
  /** A seat gave its name (on every join). */
  joined(seat: number, name: string): void;
  /** Names the camp already knows, by seat, so a restarted host recognises its players. */
  names(): Record<number, string>;
}

type GuestPacket<A> =
  | { type: 'join'; token: string; instance: string; name?: string }
  | { type: 'pong' }
  /** A spectator asks for a seat (a given one, or any open one). */
  | { type: 'ask-seat'; seat?: number }
  /** A seated guest gives up their seat and goes on watching. */
  | { type: 'leave-seat' }
  | { type: 'command'; id: string; revision: number; action: A; scope?: 'camp' }
  | { type: 'chat'; text: string }
  /** A player's mark ("something is wrong here", src/feedback): kept by the host, never part of a journal. */
  | { type: 'mark'; mark: unknown }
  /** A replay (src/play/replay.ts) asks for the table as it was at two revisions; the host answers with those views for this seat. */
  | { type: 'replay'; id: string; from: number; to: number }

  /** A ping on the board (a hex); the host passes it on with the sender's name. */
  | { type: 'point'; hex: { q: number; r: number } };
type HostPacket<V, C> =
  | { type: 'snapshot'; view: V | null; seat: number; ack?: string; error?: string; phase?: Phase; camp?: C; players?: PlayerInfo[]; spectators?: SpectatorInfo[]; openSeats?: OpenSeat[]; autoSeat?: boolean; /** The host's pending GM batch for this seat (see src/play/gm-stage.ts). */ pending?: unknown }
  /** Someone pinged a hex. */
  | { type: 'pointed'; from: string; hex: { q: number; r: number } }
  /** The host gave this spectator a seat (the invite is the link that returns to it), or took it back. */
  | { type: 'seated'; seat: number; invite?: string }
  | { type: 'chat'; lines: ChatLine[]; replace?: boolean }
  | { type: 'mark-ack'; id: string }
  | { type: 'replay'; id: string; before: V | null; after: V | null }
  | { type: 'superseded' } | { type: 'refused' } | { type: 'ping' };
/** The most a mark may weigh on the wire (JSON characters): a screenshot at most, never a journal. */
export const MAX_MARK_CHARS = 150_000;
/** `ended` marks a message that ends the flow (a refused invitation, a seat taken over): the page shows it as a dialog, not a passing notice. */
export type Render<V> = (view: V | null, message?: string, ended?: boolean) => void;

const MAX_GUESTS = 3;
const MAX_CHAT = 200;
export const playKey = (room: string) => `libregloom-play:${room}`;
const cleanName = (name: unknown) => (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 24) : '');

/** room.secret1.secret2.secret3[.password].watch — one secret per guest seat, and one for everyone who only watches. */
export function tableCode(online = false) {
  const secrets = Array.from({ length: MAX_GUESTS + 1 + (online ? 1 : 0) }, () => crypto.randomUUID());
  return [...secrets, `w${crypto.randomUUID().replace(/-/g, '')}`].join('.');
}
export const roomOf = (code: string) => code.split('.')[0];
const WATCH = /^w[\da-f]{32}$/;
/** The parts of a table code. Codes made before spectators have no `watch`. */
export function codeParts(code: string) {
  const parts = code.split('.');
  const watch = parts.length > MAX_GUESTS + 1 && WATCH.test(parts[parts.length - 1]) ? parts[parts.length - 1] : undefined;
  return { room: parts[0], password: parts[MAX_GUESTS + 1] && !WATCH.test(parts[MAX_GUESTS + 1]) ? parts[MAX_GUESTS + 1] : undefined, watch };
}
/** Whether a table code is for the online relay (it carries a password). */
export const isOnline = (code: string) => codeParts(code).password !== undefined;

export function seatInvite(code: string, seat: number, hostIdentity?: string) {
  const parts = code.split('.');
  const token = `${parts[0]}.${seat}.${parts[seat]}`;
  const { password } = codeParts(code);
  return password && hostIdentity ? `${token}.${password}.${hostIdentity}` : token;
}
/** The link for anyone who only watches (null for a code made before spectators). */
export function spectatorInvite(code: string, hostIdentity?: string) {
  const { room, watch, password } = codeParts(code);
  if (!watch) return null;
  const token = `${room}.w.${watch}`;
  return password && hostIdentity ? `${token}.${password}.${hostIdentity}` : token;
}

export interface HostOptions<A, S, V, C> {
  /** The table to run; absent while the session is in camp. */
  table?: TableParts<A, S, V>;
  camp?: CampHooks<C>;
  /** The host's table view (and a message), as `render` always was. Not called in camp, where there is no table. */
  render: Render<V>;
  /** The host's own session info (phase, camp, players), after every change. */
  onInfo?: (info: SessionInfo<C>) => void;
  /** New chat lines for the host's own screen; `replace` carries the whole log. */
  onChat?: (lines: ChatLine[], replace: boolean) => void;
  hostName?: string;
  /** Chat kept for the session (the camp keeps it in this browser). */
  chatStore?: { load(): ChatLine[]; save(lines: ChatLine[]): void };
  onHostIdentity?: (identity: string) => void;
  onPresence?: (away: number[]) => void;
  /** Whether a seat still holds characters (a player who dropped out): such a seat is not given to a spectator who asks, only by the host's choice. */
  seatHeld?: (seat: number) => boolean;
  /** The spectators or the open seats changed (a table with no camp has no `onInfo` to carry them). */
  onSpectators?: (info: { spectators: SpectatorInfo[]; openSeats: OpenSeat[]; autoSeat: boolean }) => void;
  /** A seat sent a mark; the host keeps it (and answers with an acknowledgement). */
  onMark?: (seat: number, mark: unknown) => void;
}

export function hostSession<A, S, V, C = never>(code: string, options: HostOptions<A, S, V, C>) {
  const parts = code.split('.');
  const { room, password } = codeParts(code);
  const key = playKey(room);
  const { camp, render } = options;
  let table = options.table;
  const guests = new Map<number, Link>();
  const owners = new Map<number, string>();
  const retired = new Set<string>();
  const heard = new Map<number, number>();
  /** When each seat was last heard, kept after it leaves so "away 15 s" can keep counting. */
  const seen = new Map<number, number>();
  const away = new Set<number>();
  const announced = new Set<number>();
  const announcedSpec = new Set<string>();
  const campSeen = new Set<string>();
  /** People with the link and no seat, by their tab's instance id; `link` is null while they are away. */
  interface Spec { id: string; instance: string; name: string; link: Link | null; asking: boolean; want: number | null; heard: number; promote(seat: number): void }
  const spectators = new Map<string, Spec>();
  let specN = 0;
  /** Invite links are private and trusted: a spectator sits in any open seat without asking. Kept in the wire for older pages. */
  const autoSeat = true;
  let identity = '';
  const chat: ChatLine[] = options.chatStore?.load() ?? [];
  let chatN = chat.reduce((n, l) => Math.max(n, l.n), 0);
  let hostName = options.hostName ?? 'Host';
  /** What each seat is told about the host's pending GM batch (see `signals.setPending`). */
  let pendingFor: ((seat: number) => unknown) | null = null;
  /** The names guests gave when they joined (a table with no camp keeps none), and when each person last pinged. */
  const joinNames = new Map<number, string>();
  const lastPing = new Map<string, number>();
  let stop = () => {};
  let release = () => {};
  let ready = false;
  let closed = false;
  const seatCount = () => (camp ? MAX_GUESTS + 1 : table?.game.seats ?? 1);
  const phase = (): Phase => (table ? 'table' : 'camp');

  function players(): PlayerInfo[] | undefined {
    if (!camp) return undefined;
    const names = camp.names();
    const now = Date.now();
    const out: PlayerInfo[] = [{ seat: 0, name: hostName, host: true, connected: true, away: false, silentMs: 0 }];
    for (let seat = 1; seat <= MAX_GUESTS; seat++) {
      const name = names[seat];
      if (!name) continue;
      const connected = guests.has(seat);
      out.push({ seat, name, host: false, connected, away: !connected || away.has(seat), silentMs: Math.max(0, now - (seen.get(seat) ?? now)) });
    }
    return out;
  }
  const specList = (): SpectatorInfo[] => [...spectators.values()].map(x => ({ id: x.id, name: x.name, connected: x.link !== null, asking: x.asking, want: x.want }));
  function openSeats(): OpenSeat[] {
    const out: OpenSeat[] = [];
    for (let seat = 1; seat < seatCount(); seat++) if (!guests.has(seat) || away.has(seat)) out.push({ seat, name: camp?.names()[seat] ?? null, holds: Boolean(options.seatHeld?.(seat)), away: guests.has(seat) });
    return out;
  }
  function infoFor(seat: number, error?: string): SessionInfo<C> {
    return { phase: phase(), camp: camp ? camp.view(seat) : null, players: players() ?? [], you: seat, ...(error ? { error } : {}),
      spectators: specList(), openSeats: seat === 0 ? openSeats() : [], autoSeat };
  }
  const pendingOf = (seat: number) => (table && pendingFor ? pendingFor(seat) ?? undefined : undefined);
  const publish = (seat: number, ack?: string, error?: string) => {
    const view = table ? table.game.view(table.history, seat) : null;
    if (seat === 0) {
      if (table) render(view, error);
      options.onInfo?.(infoFor(0, error));
      options.onSpectators?.({ spectators: specList(), openSeats: openSeats(), autoSeat });
    } else {
      const packet: HostPacket<V, C> = { type: 'snapshot', view, seat, ack, error, spectators: specList(), pending: pendingOf(seat) };
      if (camp) { packet.phase = phase(); packet.camp = camp.view(seat); packet.players = players(); }
      guests.get(seat)?.send(packet);
    }
  };
  /** What a spectator sees: the table as a seat with no characters would, and the camp as a guest does. */
  const publishSpec = (spec: Spec, ack?: string, error?: string) => {
    if (!spec.link) return;
    const view = table ? table.game.view(table.history, SPECTATOR) : null;
    const packet: HostPacket<V, C> = { type: 'snapshot', view, seat: SPECTATOR, ack, error, spectators: specList(), openSeats: openSeats(), autoSeat, pending: pendingOf(SPECTATOR) };
    if (camp) { packet.phase = phase(); packet.camp = camp.view(SPECTATOR); packet.players = players(); }
    spec.link.send(packet);
  };
  const publishAll = (ackSeat?: number, ack?: string) => {
    for (let seat = 0; seat < seatCount(); seat++) publish(seat, seat === ackSeat ? ack : undefined);
    for (const spec of spectators.values()) publishSpec(spec);
  };

  /** The table as it was at two earlier revisions, as this seat sees it, for a replay on that seat's own screen. Nothing is changed. */
  function answerReplay(link: Link, seat: number, input: { id?: unknown; from?: unknown; to?: unknown }) {
    const id = typeof input.id === 'string' && input.id.length <= 64 ? input.id : '';
    if (!id) return;
    const { from, to } = input;
    const last = table ? table.history.length - 1 : -1;
    const ok = typeof from === 'number' && typeof to === 'number' && Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 0 && from < to && to <= last;
    link.send({ type: 'replay', id, before: ok ? table!.game.view(table!.history.slice(0, (from as number) + 1), seat) : null,
      after: ok ? table!.game.view(table!.history.slice(0, (to as number) + 1), seat) : null } satisfies HostPacket<V, C>);
  }

  // ---- chat: outside every journal, kept for the session ------------------------------------------------------------
  const saveChat = () => options.chatStore?.save(chat.slice(-MAX_CHAT));
  function say(text: string, seat: number | null = null, name = '') {
    const line: ChatLine = { n: ++chatN, at: Date.now(), seat, name, text };
    chat.push(line);
    if (chat.length > MAX_CHAT) chat.splice(0, chat.length - MAX_CHAT);
    saveChat();
    options.onChat?.([line], false);
    for (const link of guests.values()) link.send({ type: 'chat', lines: [line] } satisfies HostPacket<V, C>);
  }
  const nameOf = (seat: number) => (seat === 0 ? hostName : camp?.names()[seat] ?? joinNames.get(seat) ?? `Player ${seat + 1}`);
  /** A ping from `from` (a seat, or a spectator by id): rate-limited, then told to everyone else on the link. */
  function point(who: string, from: string, raw: unknown, except?: { seat?: number; spec?: string }) {
    const hex = pingHex(raw);
    const now = Date.now();
    if (!hex || now - (lastPing.get(who) ?? 0) < PING_GAP_MS) return;
    lastPing.set(who, now);
    const packet: HostPacket<V, C> = { type: 'pointed', from, hex };
    for (const [seat, link] of guests) if (seat !== except?.seat) link.send(packet);
    for (const spec of spectators.values()) if (spec.id !== except?.spec) spec.link?.send(packet);
    if (except?.seat !== 0) signals.ping?.({ from, hex });
  }

  let lastError = '';
  function accept(command: Command<A>): boolean {
    if (!table) { publish(command.seat, command.id, 'The party is in camp; there is no table yet.'); return false; }
    if (table.journal.commands.some(e => e.seat === command.seat && e.id === command.id)) { publish(command.seat, command.id); return true; }
    try {
      if (typeof command.id !== 'string' || !Number.isSafeInteger(command.revision)) throw Error('Invalid command.');
      const refused = signals.gate?.(command.seat, command.action);
      if (refused) throw Error(refused);
      const next = table.game.apply(table.history, command);
      const updated = { ...table.journal, commands: [...table.journal.commands, command] };
      localStorage.setItem(key, JSON.stringify(updated));
      table.journal = updated;
      table.history.push(next);
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'Command failed.';
      publish(command.seat, command.id, lastError);
      return false;
    }
    for (let seat = 0; seat < seatCount(); seat++) publish(seat, seat === command.seat ? command.id : undefined);
    for (const spec of spectators.values()) publishSpec(spec);
    return true;
  }
  /** A camp command. Camp commands do not carry a revision: each says what it wants, and the camp decides whether it still applies. */
  async function acceptCamp(seat: number, id: string, action: unknown): Promise<boolean> {
    if (!camp) return false;
    if (typeof id !== 'string' || campSeen.has(`${seat}:${id}`)) { publish(seat, id); return true; }
    try {
      await camp.apply(seat, action);
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'That did not work.';
      publish(seat, id, lastError);
      return false;
    }
    campSeen.add(`${seat}:${id}`);
    if (campSeen.size > 500) campSeen.delete(campSeen.values().next().value!);
    publishAll(seat, id);
    return true;
  }
  function supersede(link: Link) {
    link.send({ type: 'superseded' } satisfies HostPacket<V, C>);
    setTimeout(() => link.close(), 1000);
  }
  /** Gives a spectator a seat that nobody is connected to. The seat keeps whatever it held (its name, its characters). */
  function seatSpectator(id: string, seat: number): string | null {
    const spec = spectators.get(id);
    if (!spec) return 'That person has left.';
    if (!Number.isInteger(seat) || seat < 1 || seat >= seatCount()) return 'Choose one of the open seats.';
    if (guests.has(seat) && !away.has(seat)) return `Seat ${seat + 1} has someone in it.`;
    if (!spec.link) return `${spec.name} is not connected right now.`;
    // A seat whose player has gone silent is the host's to give away: the old tab is closed and its instance retired.
    guests.get(seat)?.close();
    const link = spec.link;
    spectators.delete(id);
    const owner = owners.get(seat);
    if (owner !== undefined && owner !== spec.instance) retired.add(owner);
    owners.set(seat, spec.instance);
    guests.set(seat, link); heard.set(seat, Date.now()); seen.set(seat, Date.now());
    away.delete(seat);
    spec.promote(seat);
    if (camp && spec.name && camp.names()[seat] !== spec.name) camp.joined(seat, spec.name);
    link.send({ type: 'seated', seat, invite: seatInvite(code, seat, identity || undefined) } satisfies HostPacket<V, C>);
    say(`${spec.name || nameOf(seat)} took seat ${seat + 1}.`);
    publishAll();
    return null;
  }
  /** A spectator takes a seat themselves: the one they name if it is open, else the first open one (one that holds no characters first). */
  function asked(spec: Spec, want: number | null) {
    const free = openSeats().filter(o => !o.away);
    const pick = (want !== null ? free.find(o => o.seat === want) : undefined) ?? free.find(o => !o.holds) ?? free[0];
    if (!pick) { publishSpec(spec, undefined, 'Every seat is taken right now.'); return; }
    const why = seatSpectator(spec.id, pick.seat);
    if (why) publishSpec(spec, undefined, why);
  }
  /** What a link's handler needs when the host moves its person between a seat and the spectators. */
  const demoters = new Map<Link, (to: Spec) => void>();
  const connect: Connect = link => {
    let seat: number | undefined;
    let spec: Spec | undefined;
    demoters.set(link, to => { seat = undefined; spec = to; to.promote = n => { seat = n; spec = undefined; }; });
    return {
      receive(packet) {
        const input = packet as GuestPacket<A>;
        if (spec && spec.link === link) {
          spec.heard = Date.now();
          if (input?.type === 'pong') return;
        }
        if (seat !== undefined && guests.get(seat) === link) {
          heard.set(seat, Date.now()); seen.set(seat, Date.now());
          if (away.delete(seat)) { options.onPresence?.([...away]); if (camp) { say(`${nameOf(seat)} is back.`); publishAll(); } }
          if (input?.type === 'pong') return;
        }
        if (input?.type === 'join' && seat === undefined && spec === undefined) {
          const watchToken = spectatorInvite(code);
          if (watchToken && input.token === watchToken && typeof input.instance === 'string') {
            if (retired.has(input.instance)) { supersede(link); return; }
            const name = cleanName(input.name) || 'Guest';
            let live = [...spectators.values()].find(x => x.instance === input.instance);
            if (!live) {
              live = { id: `w${++specN}`, instance: input.instance, name, link, asking: false, want: null, heard: Date.now(), promote: () => {} };
              spectators.set(live.id, live);
            } else if (live.link && live.link !== link) live.link.close();
            live.link = link; live.name = name; live.heard = Date.now();
            live.promote = n => { seat = n; spec = undefined; };
            spec = live;
            if (!announcedSpec.has(live.instance)) { announcedSpec.add(live.instance); say(`${live.name} is watching.`); }
            publishSpec(live);
            if (camp) link.send({ type: 'chat', lines: chat.slice(-MAX_CHAT), replace: true } satisfies HostPacket<V, C>);
            publishAll();
            return;
          }
          for (let candidate = 1; candidate < seatCount(); candidate++) {
            if (input.token === seatInvite(code, candidate)) seat = candidate;
          }
          if (seat === undefined || typeof input.instance !== 'string') {
            // An invitation from another table: say so, so the guest stops knocking.
            link.send({ type: 'refused' } satisfies HostPacket<V, C>);
            setTimeout(() => link.close(), 2500);
            return;
          }
          if (retired.has(input.instance)) { supersede(link); return; }
          const previous = guests.get(seat);
          const owner = owners.get(seat);
          owners.set(seat, input.instance);
          guests.set(seat, link);
          heard.set(seat, Date.now()); seen.set(seat, Date.now());
          if (away.delete(seat)) options.onPresence?.([...away]);
          if (owner !== undefined && owner !== input.instance) { retired.add(owner); if (previous) supersede(previous); }
          else previous?.close();
          const name = cleanName(input.name);
          if (name) joinNames.set(seat, name);
          if (camp && name && camp.names()[seat] !== name) camp.joined(seat, name);
          if (camp && !announced.has(seat)) { announced.add(seat); say(`${nameOf(seat)} joined.`); }
          publish(seat);
          if (camp) {
            link.send({ type: 'chat', lines: chat.slice(-MAX_CHAT), replace: true } satisfies HostPacket<V, C>);
            // The others see the new face.
            for (let other = 0; other < seatCount(); other++) if (other !== seat) publish(other);
          }
          for (const s of spectators.values()) publishSpec(s);
        } else if (spec !== undefined && spec.link === link) {
          // Someone who only watches: they may chat and ask for a seat; nothing else is theirs to send.
          if (input?.type === 'join') publishSpec(spec);
          if (input?.type === 'command') {
            // A spectator may start a character of their own on the bench; nothing else is theirs.
            const act = input.action as { type?: string; action?: { type?: string } } | undefined;
            if (input.scope === 'camp' && camp && act?.type === 'edit' && act.action?.type === 'recruit') {
              const from = spec;
              void (async () => { try { await camp.apply(SPECTATOR, { type: 'edit', action: { ...act.action, player: from.name } }); publishAll(); } catch (e) { publishSpec(from, input.id, e instanceof Error ? e.message : 'That did not work.'); } })();
            } else publishSpec(spec, input.id, 'You are watching. Take an open seat to play.');
          }
          if (input?.type === 'ask-seat') asked(spec, Number.isInteger(input.seat) ? input.seat! : null);
          if (input?.type === 'replay') answerReplay(link, SPECTATOR, input);
          if (input?.type === 'point') point(`w${spec.id}`, spec.name, input.hex, { spec: spec.id });
          if (input?.type === 'chat') {
            const text = typeof input.text === 'string' ? input.text.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
            if (text) say(text, SPECTATOR, `${spec.name} (watching)`);
          }
        } else if (seat !== undefined && guests.get(seat) === link) {
          if (input?.type === 'join') publish(seat);
          if (input?.type === 'leave-seat') { api.unseat(seat); return; }
          if (input?.type === 'replay') answerReplay(link, seat, input);
          if (input?.type === 'point') point(`s${seat}`, nameOf(seat), input.hex, { seat });
          if (input?.type === 'command') {
            if (input.scope === 'camp') void acceptCamp(seat, input.id, input.action);
            else accept({ id: input.id, revision: input.revision, action: input.action, seat });
          }
          if (input?.type === 'mark' && input.mark && typeof input.mark === 'object') {
            const id = (input.mark as { id?: unknown }).id;
            let size = Infinity;
            try { size = JSON.stringify(input.mark).length; } catch { /* not JSON */ }
            if (typeof id === 'string' && size <= MAX_MARK_CHARS) { options.onMark?.(seat, input.mark); link.send({ type: 'mark-ack', id } satisfies HostPacket<V, C>); }
          }
          if (input?.type === 'chat' && camp) {
            const text = typeof input.text === 'string' ? input.text.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
            if (text) say(text, seat, nameOf(seat));
          }
        }
      },
      closed() {
        demoters.delete(link);
        if (spec && spec.link === link) {
          // Someone who closed the tab is gone; one whose link dropped comes back as the same person (the page's instance) and is listed again.
          spectators.delete(spec.id);
          publishAll();
          return;
        }
        if (seat !== undefined && guests.get(seat) === link) {
          guests.delete(seat); heard.delete(seat);
          if (away.delete(seat)) options.onPresence?.([...away]);
          if (camp && !closed) publishAll(); else for (const s of spectators.values()) publishSpec(s);
        }
      },
    };
  };
  const beat = setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const [seat, link] of guests) {
      link.send({ type: 'ping' } satisfies HostPacket<V, C>);
      if (!away.has(seat) && now - (heard.get(seat) ?? now) > heartbeat.lostMs) { away.add(seat); changed = true; }
    }
    for (const [id, spec] of spectators) {
      spec.link?.send({ type: 'ping' } satisfies HostPacket<V, C>);
      // A spectator who stopped answering is dropped from the list: they come back by themselves when the link does.
      if (now - spec.heard > heartbeat.lostMs * 3) { spectators.delete(id); spec.link?.close(); changed = true; }
    }
    if (changed) { options.onPresence?.([...away]); if (camp) publishAll(); }
  }, heartbeat.pingMs);

  void navigator.locks.request(key, { ifAvailable: true }, async lock => {
    if (closed) return;
    if (!lock) { render(null, 'This table is already hosted in another tab.', true); return; }
    if (table) localStorage.setItem(key, JSON.stringify(table.journal));
    stop = password
      ? transport.remote({ room, password, onHostIdentity: id => { identity = id; options.onHostIdentity?.(id); }, onError: message => publish(0, undefined, message) }, connect)
      : transport.local(room, true, connect);
    ready = true;
    publish(0);
    await new Promise<void>(resolve => { release = resolve; });
  });
  const api = {
    /** The host's own table command; false when the table refused it (see `error`). */
    submit(action: A) { return ready && !!table && accept({ id: crypto.randomUUID(), seat: 0, revision: table.history.length - 1, action }); },
    /** The host's own camp command. Resolves false when the camp refused it (see `error`). */
    async submitCamp(action: unknown) {
      if (!ready) return false;
      const id = crypto.randomUUID();
      const ok = await acceptCamp(0, id, action);
      if (!ok) options.onInfo?.(infoFor(0, lastError));
      return ok;
    },
    error: () => lastError,
    connected: () => [...guests.keys()],
    /** Seats that are joined but have been silent past the heartbeat window. */
    away: () => [...away],
    players,
    /** Chat from the host's seat. */
    chat(text: string) { const t = text.replace(/\s+/g, ' ').trim().slice(0, 300); if (t) say(t, 0, hostName); },
    chatLog: () => chat.slice(),
    /** Everyone watching without a seat, and the seats that could take one. */
    spectators: specList,
    openSeats,
    /** The host gives a spectator an open seat. Returns why not, or null. */
    seatSpectator,
    /** The host turns a connected seat back into a spectator (it keeps its name and characters until they are moved). */
    unseat(seat: number): string | null {
      const link = guests.get(seat);
      const instance = owners.get(seat);
      if (!link || instance === undefined) return 'Nobody is connected to that seat.';
      guests.delete(seat); heard.delete(seat); away.delete(seat);
      owners.delete(seat);
      const name = camp?.names()[seat] ?? `Player ${seat + 1}`;
      const spec: Spec = { id: `w${++specN}`, instance, name, link, asking: false, want: null, heard: Date.now(), promote: () => {} };
      spectators.set(spec.id, spec);
      demoters.get(link)?.(spec);
      link.send({ type: 'seated', seat: SPECTATOR, invite: spectatorInvite(code, identity || undefined) ?? undefined } satisfies HostPacket<V, C>);
      say(`${name} is watching now.`);
      publishAll();
      return null;
    },
    /** A system line in the chat ("Vessa took the Brute"). */
    note(text: string) { say(text); },
    setHostName(name: string) { hostName = cleanName(name) || hostName; if (ready) publishAll(); },
    /** A table starts (or the session reopens at one): every seat gets its view. The caller has saved the journal. */
    startTable(next: TableParts<A, S, V>) { table = next; localStorage.setItem(key, JSON.stringify(next.journal)); },
    /** The table is over: the session is back in camp. */
    endTable() { table = undefined; },
    /** Sends every seat the current camp, players and table. Call after anything the camp changed behind the session's back. */
    refresh() { if (ready) publishAll(); },
    phase,
    close() { closed = true; clearInterval(beat); stop(); release(); },
    /** The host removes someone: a spectator, or whoever holds a seat. They are told to stop, and their link no longer works. */
    kick(target: { spectator: string } | { seat: number }) {
      let link: Link | undefined; let instance: string | undefined;
      if ('spectator' in target) { const spec = spectators.get(target.spectator); if (!spec) return; link = spec.link ?? undefined; instance = spec.instance; spectators.delete(spec.id); }
      else { link = guests.get(target.seat); instance = owners.get(target.seat); guests.delete(target.seat); heard.delete(target.seat); away.delete(target.seat); owners.delete(target.seat); }
      if (instance) retired.add(instance);
      if (link) { link.send({ type: 'superseded' } satisfies HostPacket<V, C>); setTimeout(() => link!.close(), 500); }
      publishAll();
    },
  };
  // Signals for this page: the pending batch the seats are told about, and the host's own pings.
  signals.setPending = compute => { pendingFor = compute; if (ready) publishAll(); };
  signals.sendPing = hex => { if (!ready) return false; point('s0', hostName, hex, { seat: 0 }); return true; };
  return api;
}

export function hostTable<A, S, V>(
  code: string, game: Game<A, S, V>, history: S[], journal: StoredJournal<A>,
  render: Render<V>, onHostIdentity?: (identity: string) => void, onPresence?: (away: number[]) => void, extra: Partial<HostOptions<A, S, V, never>> = {},
) {
  return hostSession<A, S, V>(code, { table: { game, history, journal }, render, onHostIdentity, onPresence, ...extra });
}

export function parseInvite(invite: string) {
  const [room, seatText, secret, password, hostId, ...extra] = invite.split('.');
  const uuid = /^[\da-f-]{36}$/i;
  // `room.w.<secret>` is the link for watching: no seat, whatever the table holds.
  const spectator = seatText === 'w';
  const seat = spectator ? SPECTATOR : Number(seatText);
  if (!uuid.test(room) || !(spectator ? WATCH.test(secret ?? '') : uuid.test(secret ?? '')) || !Number.isInteger(seat) || (!spectator && (seat < 1 || seat > MAX_GUESTS)) || extra.length
    || (password !== undefined && (!uuid.test(password) || !hostId || !/^[\w-]+$/.test(hostId)))) {
    throw Error('Invalid seat invitation.');
  }
  return { room, seat, spectator, token: [room, seatText, secret].join('.'), password, hostId };
}

export interface JoinOptions<V, C> {
  render: Render<V>;
  /** The seat's session info after every snapshot; null while the link is down, with what to tell the person. */
  onInfo?: (info: SessionInfo<C> | null, message?: string) => void;
  onChat?: (lines: ChatLine[], replace: boolean) => void;
  /** The name the person gave; sent with every join. */
  name?: string;
  /** The host gave this spectator a seat (`seat` is its number; `invite` is the link that returns to it), or put the seat back to watching (SPECTATOR). */
  onSeated?: (seat: number, invite?: string) => void;
  /** After every snapshot: this person's seat (SPECTATOR while watching) and the seats a spectator could sit in. */
  onSeats?: (info: { seat: number; openSeats: OpenSeat[]; spectators: SpectatorInfo[] }) => void;
  /** The host kept a mark this seat sent. */
  onMarkAck?: (id: string) => void;
  /** A session that only stands in for a person (the bench's peers) does not take over the page's signals. */
  quiet?: boolean;
}

export function joinSession<A, V extends { revision: number }, C = never>(invite: string, options: JoinOptions<V, C>) {
  const { render } = options;
  const parsed = parseInvite(invite);
  const { room, password, hostId } = parsed;
  // The host can move this person between watching and a seat; the token follows so a reconnection lands where they are.
  let seat = parsed.seat;
  let token = parsed.token;
  const instance = crypto.randomUUID();
  const name = cleanName(options.name);
  let active: Link | undefined;
  let view: V | null = null;
  /** True from the first snapshot until the link goes. The view is null in camp, where there is no table. */
  let linked = false;
  let pending: GuestPacket<A> | undefined;
  /** Camp commands the host has not acknowledged, sent again until it does. */
  const campPending = new Map<string, GuestPacket<A>>();
  let joinRetry: ReturnType<typeof setInterval> | undefined;
  /** Replay requests waiting for the host's answer, by id. */
  const replays = new Map<string, (views: { before: V; after: V } | null) => void>();
  // Nobody answering is not an error the transports report: say so after a while.
  let lastHeard = Date.now();
  let lost = false;
  /** When the host was last heard, from the moment the link went quiet or closed until a table comes back. */
  let lostAt: number | null = null;
  /** Whether a table was ever shown: after that, trouble is "lost the host", not a first connection that never came. */
  let everSeen = false;
  /** The reconnection attempts made since the connection went down, and when the last one went out. */
  let tries = { count: 0, at: 0 };
  /** When the guest noticed the host was gone (the first retry comes a beat after that). */
  let noticed = 0;
  const silence = setTimeout(() => {
    if (linked) return;
    const text = 'No answer from the host yet. If this goes on, check the invitation or ask the host for a new link.';
    render(null, text); options.onInfo?.(null, text);
  }, 8000);
  const connect: Connect = link => {
    active = link;
    const requestSeat = () => link.send({ type: 'join', token, instance, ...(name ? { name } : {}) } satisfies GuestPacket<A>);
    requestSeat();
    clearInterval(joinRetry);
    joinRetry = setInterval(requestSeat, 900);
    return {
      receive(packet) {
        const next = packet as HostPacket<V, C>;
        lastHeard = Date.now();
        if (next?.type === 'ping') {
          link.send({ type: 'pong' } satisfies GuestPacket<A>);
          if (lost) { lost = false; requestSeat(); }
          return;
        }
        if (next?.type === 'chat') { if (Array.isArray(next.lines)) options.onChat?.(next.lines, Boolean(next.replace)); return; }
        if (next?.type === 'seated') {
          seat = next.seat;
          if (next.invite) { try { token = parseInvite(next.invite).token; } catch { /* the old token stays */ } }
          options.onSeated?.(seat, next.invite);
          return;
        }
        if (next?.type === 'replay') { const done = replays.get(next.id); if (done) { replays.delete(next.id); done(next.before && next.after ? { before: next.before, after: next.after } : null); } return; }
        if (next?.type === 'mark-ack') { if (typeof next.id === 'string') options.onMarkAck?.(next.id); return; }
        if (next?.type === 'pointed') { const hex = pingHex(next.hex); if (hex && !options.quiet) signals.ping?.({ from: cleanName(next.from) || 'Someone', hex }); return; }
        if (next?.type === 'superseded') {
          active = undefined; view = null; linked = false; pending = undefined; campPending.clear();
          clearInterval(joinRetry); clearTimeout(silence); stop();
          render(null, 'This seat was opened in another tab.', true);
          return;
        }
        if (next?.type === 'refused') {
          active = undefined; view = null; linked = false; pending = undefined; campPending.clear();
          clearInterval(joinRetry); clearTimeout(silence); stop();
          render(null, 'This invitation is no longer valid. Ask the host for a new link.', true);
          return;
        }
        if (next?.type !== 'snapshot' || next.seat !== seat) return;
        clearInterval(joinRetry); clearTimeout(silence);
        const reconnect = !linked;
        lost = false; lostAt = null; linked = true; everSeen = true; tries = { count: 0, at: 0 };
        view = next.view ?? null;
        options.onSeats?.({ seat, openSeats: next.openSeats ?? [], spectators: next.spectators ?? [] });
        if (pending?.type === 'command' && next.ack === pending.id) pending = undefined;
        if (next.ack) campPending.delete(next.ack);
        if (reconnect) { if (pending) link.send(pending); for (const p of campPending.values()) link.send(p); }
        // A snapshot with no phase is a table, as it was before there was a camp.
        const phase: Phase = next.phase ?? 'table';
        if (phase === 'camp' || next.camp !== undefined) {
          options.onInfo?.({ phase, camp: next.camp ?? null, players: next.players ?? [], you: seat, ...(next.error ? { error: next.error } : {}),
            spectators: next.spectators ?? [], openSeats: next.openSeats ?? [], autoSeat: Boolean(next.autoSeat) });
        }
        if (!options.quiet) signals.pending?.(phase === 'table' ? next.pending ?? null : null);
        if (phase === 'table') render(view, next.error);
        else render(null, '');
      },
      closed() {
        if (active !== link) return;
        clearInterval(joinRetry);
        view = null; linked = false; active = undefined;
        lostAt ??= lastHeard; noticed = Date.now();
        render(null, everSeen ? LOST : 'Reconnecting…');
        options.onInfo?.(null, everSeen ? LOST : 'Reconnecting…');
      },
    };
  };
  // The network's own complaints (a relay that is down, a host that turns us away for a moment) are not shown once a table has been:
  // the banner already says the host is lost and the retries say what is being done. Only a refusal from the host's own packet ends the flow.
  const open = () => password && hostId
    ? transport.remote({ room, password, hostId, onError: message => { if (lostAt === null && !everSeen) render(view, message); } }, connect)
    : transport.local(room, false, connect);
  let stop = open();
  if (!options.quiet) signals.sendPing = hex => { if (!linked || !active) return false; active.send({ type: 'point', hex } satisfies GuestPacket<A>); return true; };
  const retry = (reopen: boolean) => {
    tries = { count: tries.count + 1, at: Date.now() };
    if (reopen) { stop(); stop = open(); }
    else active?.send({ type: 'join', token, instance, ...(name ? { name } : {}) } satisfies GuestPacket<A>);
    render(view, LOST);
    options.onInfo?.(null, LOST);
  };
  // A command the host has not acknowledged goes out again; the host drops
  // duplicates by id, so a lost packet cannot wedge the seat.
  const watch = setInterval(() => {
    if (lostAt !== null && everSeen) {
      // Every few seconds while the host is out of reach: knock again on the open link, or open the connection afresh if it closed.
      if (Date.now() - Math.max(tries.at, noticed) >= heartbeat.retryMs) retry(!active);
      return;
    }
    if (!linked || lost || Date.now() - lastHeard <= heartbeat.lostMs) return;
    lost = true; lostAt = lastHeard; noticed = Date.now();
    render(view, LOST);
    options.onInfo?.(null, LOST);
  }, 1000);
  const resend = setInterval(() => { if (pending) active?.send(pending); for (const p of campPending.values()) active?.send(p); }, 3000);
  return {
    seat,
    submit(action: A) {
      if (seat === SPECTATOR) return false;
      if (!view || pending) return false;
      pending = { type: 'command', id: crypto.randomUUID(), revision: view.revision, action };
      active?.send(pending);
      return true;
    },
    /** A camp command: sent at once and again until the host acknowledges it. */
    submitCamp(action: unknown) {
      if (!linked || (seat === SPECTATOR && (action as { type?: string; action?: { type?: string } })?.action?.type !== 'recruit')) return false;
      const packet: GuestPacket<A> = { type: 'command', id: crypto.randomUUID(), revision: 0, action: action as A, scope: 'camp' };
      campPending.set((packet as { id: string }).id, packet);
      active?.send(packet);
      return true;
    },
    chat(text: string) { if (linked) active?.send({ type: 'chat', text } satisfies GuestPacket<A>); },
    /** The table as it was at revisions `from` and `to`, for a replay on this screen; null when the host does not answer. */
    replay(from: number, to: number): Promise<{ before: V; after: V } | null> {
      if (!linked || !active) return Promise.resolve(null);
      const id = crypto.randomUUID();
      return new Promise(resolve => {
        const timer = setTimeout(() => { replays.delete(id); resolve(null); }, 8000);
        replays.set(id, views => { clearTimeout(timer); resolve(views); });
        active!.send({ type: 'replay', id, from, to } satisfies GuestPacket<A>);
      });
    },
    /** True while this person only watches. */
    spectating: () => seat === SPECTATOR,
    /** A spectator asks the host for a seat (a given one, or any that is open). */
    /** A seated guest gives up their seat and watches. */
    leaveSeat() { if (!linked || seat === SPECTATOR) return false; active?.send({ type: 'leave-seat' } satisfies GuestPacket<A>); return true; },
    askSeat(want?: number) { if (!linked || seat !== SPECTATOR) return false; active?.send({ type: 'ask-seat', ...(want !== undefined ? { seat: want } : {}) } satisfies GuestPacket<A>); return true; },
    /** Sends a mark to the host; false when there is no link now (the page sends it again when there is). */
    mark(mark: { id: string }) { if (!linked || !active) return false; active.send({ type: 'mark', mark } satisfies GuestPacket<A>); return true; },
    linked: () => linked,
    lost: () => lost,
    /** How many times the guest has tried to get the host back since the connection went down, and when it last did (epoch ms). */
    retries: () => (lostAt === null ? null : tries),
    /** Epoch milliseconds when the host was last heard, while the connection is down; null otherwise. */
    lostSince: () => lostAt,
    close() { clearInterval(joinRetry); clearInterval(resend); clearInterval(watch); clearTimeout(silence); stop(); },
  };
}

export function joinTable<A, V extends { revision: number }>(invite: string, render: Render<V>, extra: Partial<JoinOptions<V, never>> = {}) {
  return joinSession<A, V>(invite, { render, ...extra });
}
