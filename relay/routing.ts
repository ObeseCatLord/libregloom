// Routing rules for one table room of the WebSocket relay. Pure: the Durable Object (worker.ts) wraps each live socket as a
// Sock and calls these on its events, and tests/engine/relay-routing.test.ts drives them with fakes.
//
// Frames. Guest sockets carry bare payload strings both ways. The host socket carries tagged frames:
//   relay -> host:  j|<peer>  a guest joined      l|<peer>  a guest left      m|<peer>|<payload>  a guest's message
//   host -> relay:  m|<peer>|<payload>  send to that guest      d|<peer>  drop that guest
export const MAX_MESSAGE = 524_288;
export const MAX_GUESTS = 16;
export const CLOSE = { replaced: 4001, noHost: 4004, hostGone: 4005, full: 4008, dropped: 4000, tooBig: 1009 } as const;
export const PEER_ID = /^[A-Za-z0-9_-]{6,64}$/;

export interface Sock {
  ref: unknown;
  role: 'host' | 'guest';
  peer: string;
  /** Host identity: a host's own, or the one a guest expects. */
  host: string;
  send(frame: string): void;
  close(code: number, reason: string): void;
}

const hostOf = (socks: Sock[]) => socks.find(s => s.role === 'host');
const guests = (socks: Sock[]) => socks.filter(s => s.role === 'guest');

/** `socks` holds the live sockets without `incoming`. Returns whether `incoming` stays. */
export function join(socks: Sock[], incoming: Sock): boolean {
  if (incoming.role === 'host') {
    // A new host replaces the old one, and the guests start over against it.
    for (const s of socks) s.close(s.role === 'host' ? CLOSE.replaced : CLOSE.hostGone, s.role === 'host' ? 'replaced' : 'host changed');
    return true;
  }
  const host = hostOf(socks);
  if (!host || host.host !== incoming.host) { incoming.close(CLOSE.noHost, 'no such host'); return false; }
  const same = guests(socks).find(s => s.peer === incoming.peer);
  if (!same && guests(socks).length >= MAX_GUESTS) { incoming.close(CLOSE.full, 'room full'); return false; }
  if (same) { same.close(CLOSE.replaced, 'replaced'); host.send(`l|${incoming.peer}`); }
  host.send(`j|${incoming.peer}`);
  return true;
}

/** `socks` holds every live socket including `from`. */
export function message(socks: Sock[], from: Sock, data: string): void {
  if (data.length > MAX_MESSAGE + 128) { from.close(CLOSE.tooBig, 'message too big'); return; }
  if (from.role === 'guest') {
    if (data.length > MAX_MESSAGE) { from.close(CLOSE.tooBig, 'message too big'); return; }
    hostOf(socks)?.send(`m|${from.peer}|${data}`);
    return;
  }
  const kind = data[0];
  const rest = data.slice(2);
  if (data[1] !== '|') return;
  if (kind === 'm') {
    const cut = rest.indexOf('|');
    if (cut < 1) return;
    guests(socks).find(s => s.peer === rest.slice(0, cut))?.send(rest.slice(cut + 1));
  } else if (kind === 'd') {
    guests(socks).find(s => s.peer === rest)?.close(CLOSE.dropped, 'dropped by host');
  }
}

/** `socks` holds the live sockets without `from`. */
export function leave(socks: Sock[], from: Sock): void {
  if (from.role === 'guest') {
    if (guests(socks).some(s => s.peer === from.peer)) return; // a newer socket of the same peer took over
    hostOf(socks)?.send(`l|${from.peer}`);
  } else if (!hostOf(socks)) {
    for (const s of guests(socks)) s.close(CLOSE.hostGone, 'host left');
  }
}
