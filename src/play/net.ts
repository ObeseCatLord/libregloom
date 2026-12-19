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
/** A line of chat. `seat` is null for a line from the session itself ("Vessa joined"). Chat is not in any journal. */
export interface ChatLine { n: number; at: number; seat: number | null; name: string; text: string }
/** What a seat knows of the session besides the table. */
export interface SessionInfo<C> { phase: Phase; camp: C | null; players: PlayerInfo[]; you: number; error?: string }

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
  | { type: 'command'; id: string; revision: number; action: A; scope?: 'camp' }
  | { type: 'chat'; text: string }
  /** A player's mark ("something is wrong here", src/feedback): kept by the host, never part of a journal. */
  | { type: 'mark'; mark: unknown };
type HostPacket<V, C> =
  | { type: 'snapshot'; view: V | null; seat: number; ack?: string; error?: string; phase?: Phase; camp?: C; players?: PlayerInfo[] }
  | { type: 'chat'; lines: ChatLine[]; replace?: boolean }
  | { type: 'mark-ack'; id: string }
  | { type: 'superseded' } | { type: 'refused' } | { type: 'ping' };
/** The most a mark may weigh on the wire (JSON characters): a screenshot at most, never a journal. */
export const MAX_MARK_CHARS = 150_000;
/** `ended` marks a message that ends the flow (a refused invitation, a seat taken over): the page shows it as a dialog, not a passing notice. */
export type Render<V> = (view: V | null, message?: string, ended?: boolean) => void;

const MAX_GUESTS = 3;
const MAX_CHAT = 200;
export const playKey = (room: string) => `libregloom-play:${room}`;
const cleanName = (name: unknown) => (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 24) : '');

/** room.secret1.secret2.secret3[.password] — one secret per guest seat. */
export function tableCode(online = false) {
  return Array.from({ length: MAX_GUESTS + 1 + (online ? 1 : 0) }, () => crypto.randomUUID()).join('.');
}
export const roomOf = (code: string) => code.split('.')[0];

export function seatInvite(code: string, seat: number, hostIdentity?: string) {
  const parts = code.split('.');
  const token = `${parts[0]}.${seat}.${parts[seat]}`;
  const password = parts[MAX_GUESTS + 1];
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
  /** A seat sent a mark; the host keeps it (and answers with an acknowledgement). */
  onMark?: (seat: number, mark: unknown) => void;
}

export function hostSession<A, S, V, C = never>(code: string, options: HostOptions<A, S, V, C>) {
  const parts = code.split('.');
  const room = parts[0];
  const password = parts[MAX_GUESTS + 1];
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
  const campSeen = new Set<string>();
  const chat: ChatLine[] = options.chatStore?.load() ?? [];
  let chatN = chat.reduce((n, l) => Math.max(n, l.n), 0);
  let hostName = options.hostName ?? 'Host';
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
  function infoFor(seat: number, error?: string): SessionInfo<C> {
    return { phase: phase(), camp: camp ? camp.view(seat) : null, players: players() ?? [], you: seat, ...(error ? { error } : {}) };
  }
  const publish = (seat: number, ack?: string, error?: string) => {
    const view = table ? table.game.view(table.history, seat) : null;
    if (seat === 0) {
      if (table) render(view, error);
      options.onInfo?.(infoFor(0, error));
    } else {
      const packet: HostPacket<V, C> = { type: 'snapshot', view, seat, ack, error };
      if (camp) { packet.phase = phase(); packet.camp = camp.view(seat); packet.players = players(); }
      guests.get(seat)?.send(packet);
    }
  };
  const publishAll = (ackSeat?: number, ack?: string) => { for (let seat = 0; seat < seatCount(); seat++) publish(seat, seat === ackSeat ? ack : undefined); };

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
  const nameOf = (seat: number) => (seat === 0 ? hostName : camp?.names()[seat] ?? `Player ${seat + 1}`);

  let lastError = '';
  function accept(command: Command<A>): boolean {
    if (!table) { publish(command.seat, command.id, 'The party is in camp; there is no table yet.'); return false; }
    if (table.journal.commands.some(e => e.seat === command.seat && e.id === command.id)) { publish(command.seat, command.id); return true; }
    try {
      if (typeof command.id !== 'string' || !Number.isSafeInteger(command.revision)) throw Error('Invalid command.');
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
  const connect: Connect = link => {
    let seat: number | undefined;
    return {
      receive(packet) {
        const input = packet as GuestPacket<A>;
        if (seat !== undefined && guests.get(seat) === link) {
          heard.set(seat, Date.now()); seen.set(seat, Date.now());
          if (away.delete(seat)) { options.onPresence?.([...away]); if (camp) { say(`${nameOf(seat)} is back.`); publishAll(); } }
          if (input?.type === 'pong') return;
        }
        if (input?.type === 'join' && seat === undefined) {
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
          if (camp && name && camp.names()[seat] !== name) camp.joined(seat, name);
          if (camp && !announced.has(seat)) { announced.add(seat); say(`${nameOf(seat)} joined.`); }
          publish(seat);
          if (camp) {
            link.send({ type: 'chat', lines: chat.slice(-MAX_CHAT), replace: true } satisfies HostPacket<V, C>);
            // The others see the new face.
            for (let other = 0; other < seatCount(); other++) if (other !== seat) publish(other);
          }
        } else if (seat !== undefined && guests.get(seat) === link) {
          if (input?.type === 'join') publish(seat);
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
        if (seat !== undefined && guests.get(seat) === link) {
          guests.delete(seat); heard.delete(seat);
          if (away.delete(seat)) options.onPresence?.([...away]);
          if (camp && !closed) publishAll();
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
    if (changed) { options.onPresence?.([...away]); if (camp) publishAll(); }
  }, heartbeat.pingMs);

  void navigator.locks.request(key, { ifAvailable: true }, async lock => {
    if (closed) return;
    if (!lock) { render(null, 'This table is already hosted in another tab.', true); return; }
    if (table) localStorage.setItem(key, JSON.stringify(table.journal));
    stop = password
      ? transport.remote({ room, password, onHostIdentity: options.onHostIdentity, onError: message => publish(0, undefined, message) }, connect)
      : transport.local(room, true, connect);
    ready = true;
    publish(0);
    await new Promise<void>(resolve => { release = resolve; });
  });
  return {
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
  };
}

export function hostTable<A, S, V>(
  code: string, game: Game<A, S, V>, history: S[], journal: StoredJournal<A>,
  render: Render<V>, onHostIdentity?: (identity: string) => void, onPresence?: (away: number[]) => void, extra: Partial<HostOptions<A, S, V, never>> = {},
) {
  return hostSession<A, S, V>(code, { table: { game, history, journal }, render, onHostIdentity, onPresence, ...extra });
}

export function parseInvite(invite: string) {
  const [room, seatText, secret, password, hostId, ...extra] = invite.split('.');
  const seat = Number(seatText);
  const uuid = /^[\da-f-]{36}$/i;
  if (!uuid.test(room) || !uuid.test(secret ?? '') || !Number.isInteger(seat) || seat < 1 || seat > MAX_GUESTS || extra.length
    || (password !== undefined && (!uuid.test(password) || !hostId || !/^[\w-]+$/.test(hostId)))) {
    throw Error('Invalid seat invitation.');
  }
  return { room, seat, token: [room, seatText, secret].join('.'), password, hostId };
}

export interface JoinOptions<V, C> {
  render: Render<V>;
  /** The seat's session info after every snapshot; null while the link is down, with what to tell the person. */
  onInfo?: (info: SessionInfo<C> | null, message?: string) => void;
  onChat?: (lines: ChatLine[], replace: boolean) => void;
  /** The name the person gave; sent with every join. */
  name?: string;
  /** The host kept a mark this seat sent. */
  onMarkAck?: (id: string) => void;
}

export function joinSession<A, V extends { revision: number }, C = never>(invite: string, options: JoinOptions<V, C>) {
  const { render } = options;
  const { room, seat, token, password, hostId } = parseInvite(invite);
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
        if (next?.type === 'mark-ack') { if (typeof next.id === 'string') options.onMarkAck?.(next.id); return; }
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
        if (pending?.type === 'command' && next.ack === pending.id) pending = undefined;
        if (next.ack) campPending.delete(next.ack);
        if (reconnect) { if (pending) link.send(pending); for (const p of campPending.values()) link.send(p); }
        // A snapshot with no phase is a table, as it was before there was a camp.
        const phase: Phase = next.phase ?? 'table';
        if (phase === 'camp' || next.camp !== undefined) {
          options.onInfo?.({ phase, camp: next.camp ?? null, players: next.players ?? [], you: seat, ...(next.error ? { error: next.error } : {}) });
        }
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
      if (!view || pending) return false;
      pending = { type: 'command', id: crypto.randomUUID(), revision: view.revision, action };
      active?.send(pending);
      return true;
    },
    /** A camp command: sent at once and again until the host acknowledges it. */
    submitCamp(action: unknown) {
      if (!linked) return false;
      const packet: GuestPacket<A> = { type: 'command', id: crypto.randomUUID(), revision: 0, action: action as A, scope: 'camp' };
      campPending.set((packet as { id: string }).id, packet);
      active?.send(packet);
      return true;
    },
    chat(text: string) { if (linked) active?.send({ type: 'chat', text } satisfies GuestPacket<A>); },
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
