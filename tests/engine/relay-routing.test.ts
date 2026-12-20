import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLOSE, MAX_GUESTS, MAX_MESSAGE, join, leave, message, type Sock } from '../../relay/routing.ts';

function fake(role: 'host' | 'guest', peer: string, host = 'hostid-1') {
  const sock = { ref: {}, role, peer, host, sent: [] as string[], closed: undefined as number | undefined,
    send(f: string) { this.sent.push(f); }, close(code: number) { this.closed = code; } };
  return sock as Sock & typeof sock;
}
class Room {
  socks: ReturnType<typeof fake>[] = [];
  add(s: ReturnType<typeof fake>) { if (join(this.socks.slice(), s)) this.socks.push(s); return s; }
  // Closed sockets drop out the way the runtime would remove them.
  live() { return this.socks.filter(s => s.closed === undefined); }
}

test('host hears joins, guest messages and leaves tagged with the peer id', () => {
  const room = new Room();
  const host = room.add(fake('host', 'host-peer', 'hostid-1'));
  const a = room.add(fake('guest', 'guest-aaaa'));
  assert.deepEqual(host.sent, ['j|guest-aaaa']);
  message(room.live(), a, '{"x":1}');
  assert.equal(host.sent[1], 'm|guest-aaaa|{"x":1}');
  const gone = room.live().filter(s => s !== a);
  leave(gone, a);
  assert.equal(host.sent[2], 'l|guest-aaaa');
});

test('host messages reach only the target guest; payloads may contain pipes', () => {
  const room = new Room();
  const host = room.add(fake('host', 'host-peer'));
  const a = room.add(fake('guest', 'guest-aaaa'));
  const b = room.add(fake('guest', 'guest-bbbb'));
  message(room.live(), host, 'm|guest-bbbb|{"a":"x|y"}');
  assert.deepEqual(b.sent, ['{"a":"x|y"}']);
  assert.deepEqual(a.sent, []);
  message(room.live(), host, 'd|guest-aaaa');
  assert.equal(a.closed, CLOSE.dropped);
});

test('a guest naming another host, or arriving before any host, is refused', () => {
  const room = new Room();
  const early = room.add(fake('guest', 'guest-aaaa'));
  assert.equal(early.closed, CLOSE.noHost);
  room.add(fake('host', 'host-peer', 'hostid-1'));
  const wrong = room.add(fake('guest', 'guest-bbbb', 'other-host'));
  assert.equal(wrong.closed, CLOSE.noHost);
  assert.equal(room.socks.length, 1);
});

test('a new host replaces the old one and resets the guests', () => {
  const room = new Room();
  const old = room.add(fake('host', 'host-peer', 'hostid-1'));
  const g = room.add(fake('guest', 'guest-aaaa'));
  const fresh = room.add(fake('host', 'host-peer2', 'hostid-1'));
  assert.equal(old.closed, CLOSE.replaced);
  assert.equal(g.closed, CLOSE.hostGone);
  assert.deepEqual(fresh.sent, []);
});

test('losing the host closes the guests; a reconnecting guest peer replaces its old socket quietly', () => {
  const room = new Room();
  const host = room.add(fake('host', 'host-peer'));
  const first = room.add(fake('guest', 'guest-aaaa'));
  const second = room.add(fake('guest', 'guest-aaaa'));
  assert.equal(first.closed, CLOSE.replaced);
  assert.deepEqual(host.sent, ['j|guest-aaaa', 'l|guest-aaaa', 'j|guest-aaaa']);
  leave(room.socks.filter(s => s !== first), first); // the stale socket's close event arrives late
  assert.equal(host.sent.length, 3);
  leave(room.socks.filter(s => s !== host), host);
  assert.equal(second.closed, CLOSE.hostGone);
});

test('size and population caps', () => {
  const room = new Room();
  const host = room.add(fake('host', 'host-peer'));
  const guests = Array.from({ length: MAX_GUESTS + 1 }, (_, i) => room.add(fake('guest', `guest-${String(i).padStart(4, '0')}`)));
  assert.equal(guests.filter(g => g.closed === CLOSE.full).length, 1);
  const g = guests[0];
  message(room.live(), g, 'x'.repeat(MAX_MESSAGE + 1));
  assert.equal(g.closed, CLOSE.tooBig);
  assert.ok(!host.sent.some(f => f.length > MAX_MESSAGE));
  message(room.live(), guests[1], 'x'.repeat(MAX_MESSAGE));
  assert.equal(host.sent.at(-1)!.length, MAX_MESSAGE + 'm|guest-0001|'.length);
});
