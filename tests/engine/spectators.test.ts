// Spectators and seats: anyone with the watch link joins without a seat, sees the camp and the table and acts on
// nothing; they may ask for a seat, and the host (or the open-seat switch) gives one; the host can seat, unseat and
// move characters on so the game goes on. Headless, over the bench's fake transport.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeNet } from '../../src/bench/fake-net';
import { bundledJournal, bundledReopen, bundledRules, bundledTable } from '../../src/camp/bundled';
import { openCamp, type Table } from '../../src/camp/host';
import type { CampView } from '../../src/camp/view';
import { SPECTATOR, codeParts, heartbeat, hostSession, isOnline, joinSession, parseInvite, seatInvite, spectatorInvite, tableCode, transport, useTransport, type SessionInfo } from '../../src/play/net';
import type { Action, PlayState, PlayView } from '../../src/play/rules';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request: (_k: string, _o: unknown, fn: (l: unknown) => Promise<void>) => fn({}) } } });
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (check: () => boolean, ms = 3000) => { const end = Date.now() + ms; while (!check()) { if (Date.now() > end) throw Error('timed out'); await sleep(10); } };

test('a table code carries a watch secret; the invites parse', () => {
  const offline = tableCode(), online = tableCode(true);
  assert.equal(isOnline(offline), false);
  assert.equal(isOnline(online), true);
  assert.ok(codeParts(offline).watch && codeParts(online).watch);
  assert.equal(codeParts(online).password, online.split('.')[4]);
  const watch = spectatorInvite(offline)!;
  const parsed = parseInvite(watch);
  assert.deepEqual([parsed.spectator, parsed.seat], [true, SPECTATOR]);
  assert.equal(parseInvite(seatInvite(offline, 2)).spectator, false);
  assert.equal(parseInvite(spectatorInvite(online, 'hostid')!).hostId, 'hostid');
  assert.throws(() => parseInvite(`${offline.split('.')[0]}.w.not-a-secret`), /Invalid seat invitation/);
  // A code made before spectators has no watch link, and still works as it did.
  const old = offline.split('.').slice(0, 4).join('.');
  assert.equal(spectatorInvite(old), null);
  assert.equal(isOnline(old), false);
  assert.equal(parseInvite(seatInvite(old, 1)).seat, 1);
});

async function camp(open?: (net: ReturnType<typeof fakeNet>) => void) {
  const saved = { ...heartbeat }, wire = { ...transport };
  Object.assign(heartbeat, { pingMs: 30, lostMs: 200 });
  const net = fakeNet('normal', { random: () => 0.5 });
  useTransport({ local: net.local, remote: net.remote });
  open?.(net);
  const code = tableCode();
  const room = code.split('.')[0];
  const rules = bundledRules();
  let party = bundledJournal();
  let current: Table | null = null;
  const c = openCamp({ room, edition: 'bundled', rules, hostName: 'Hiral', party: { load: () => party, save: j => { party = j; } },
    openTable: async (plan, seed) => { const o = bundledTable(plan, seed); current = o.table; return o; }, reopenTable: async j => { current = bundledReopen(j); return current; },
    outcome: () => null, closeTable: () => { current = null; } });
  const hostInfo: SessionInfo<CampView>[] = [];
  const host = hostSession<Action, PlayState, PlayView, CampView>(code, { camp: c.hooks, render: () => {}, onInfo: i => hostInfo.push(i), hostName: 'Hiral',
    seatHeld: seat => Object.values(c.session.assign).includes(seat) });
  c.attach(host);
  const watcher = (name: string) => {
    const infos: (SessionInfo<CampView> | null)[] = [];
    const seated: { seat: number; invite?: string }[] = [];
    const handle = joinSession<Action, PlayView, CampView>(spectatorInvite(code)!, { render: () => {}, onInfo: i => infos.push(i), name, onSeated: (seat, invite) => seated.push({ seat, invite }) });
    return { handle, infos, seated };
  };
  const player = (seat: number, name: string) => {
    const infos: (SessionInfo<CampView> | null)[] = [];
    const handle = joinSession<Action, PlayView, CampView>(seatInvite(code, seat), { render: () => {}, onInfo: i => infos.push(i), name });
    return { handle, infos };
  };
  const done = () => { host.close(); net.close(); Object.assign(heartbeat, saved); useTransport(wire); };
  return { net, code, camp: c, host, hostInfo, watcher, player, done, current: () => current };
}

test('a spectator sees the camp, acts on nothing, and may chat', async () => {
  const t = await camp();
  const w = t.watcher('  Mira  ');
  try {
    await until(() => w.infos.some(i => i?.camp));
    const info = w.infos.filter(Boolean).at(-1)!;
    assert.equal(info.you, SPECTATOR);
    assert.equal(info.camp!.members.length, 6, 'the whole party is in view');
    assert.equal(w.handle.spectating(), true);
    assert.equal(w.handle.submitCamp({ type: 'assign', member: 'lantern-vessa-thornwick', to: 1 }), false, 'a camp command is not sent');
    assert.equal(w.handle.submit({ type: 'note', text: 'hi' } as Action), false, 'a table command is not sent');
    await until(() => t.hostInfo.at(-1)?.spectators.length === 1);
    assert.deepEqual(t.hostInfo.at(-1)!.spectators.map(s => [s.name, s.asking, s.connected]), [['Mira', false, true]]);
    assert.deepEqual(t.camp.session.assign, {});
    w.handle.chat('hello from the back');
    await until(() => t.host.chatLog().some(l => l.text === 'hello from the back'));
    assert.equal(t.host.chatLog().find(l => l.text === 'hello from the back')!.name, 'Mira (watching)');
    // Everyone is told who watches (names only).
    await until(() => (w.infos.at(-1)?.spectators.length ?? 0) === 1);
  } finally { w.handle.close(); t.done(); }
});

test('a spectator sits in an open seat by themselves, starts a character, gives the seat up; the host can seat, unseat and remove anyone', async () => {
  const t = await camp();
  const w = t.watcher('Mira');
  try {
    await until(() => w.infos.some(i => i?.camp));
    await until(() => t.hostInfo.at(-1)?.spectators.length === 1);
    assert.deepEqual(w.infos.at(-1)!.openSeats.map(o => o.seat), [1, 2, 3], 'a spectator is told which seats are open');
    // A character of their own, on the bench, while still watching.
    assert.equal(w.handle.submitCamp({ type: 'edit', action: { type: 'recruit', name: 'Pip', classId: 'lantern' } }), true);
    await until(() => t.camp.campaign.members.some(m => m.name === 'Pip'));
    assert.equal(t.camp.campaign.members.find(m => m.name === 'Pip')!.player, 'Mira');
    assert.equal(w.handle.submitCamp({ type: 'assign', member: 'lantern-vessa-thornwick', to: 1 }), false, 'but nothing else');
    // They sit by themselves: no approval.
    assert.equal(w.handle.askSeat(2), true);
    await until(() => w.seated.length === 1);
    assert.equal(w.seated[0].seat, 2);
    assert.match(w.seated[0].invite!, /\.2\./, 'the link that returns to the seat');
    await until(() => w.infos.at(-1)?.you === 2);
    assert.deepEqual(t.hostInfo.at(-1)!.spectators, []);
    assert.deepEqual(t.hostInfo.at(-1)!.players.map(p => [p.seat, p.name]), [[0, 'Hiral'], [2, 'Mira']]);
    w.handle.submitCamp({ type: 'assign', member: 'lantern-vessa-thornwick', to: 2 });
    await until(() => t.camp.session.assign['lantern-vessa-thornwick'] === 2);
    // Giving the seat up: back to watching; the character stays with the seat until the host moves it.
    assert.equal(w.handle.leaveSeat(), true);
    await until(() => w.handle.spectating());
    await until(() => w.infos.at(-1)?.you === SPECTATOR);
    assert.equal(t.camp.session.assign['lantern-vessa-thornwick'], 2);
    assert.equal(await t.host.submitCamp({ type: 'assign', member: 'lantern-vessa-thornwick', to: 0 }), true, 'the host takes the character over');
    // The host seats them, and unseats them.
    await until(() => t.hostInfo.at(-1)?.spectators.length === 1);
    assert.match(t.host.seatSpectator(t.hostInfo.at(-1)!.spectators[0].id, 9) ?? '', /open seats/);
    assert.equal(t.host.seatSpectator(t.hostInfo.at(-1)!.spectators[0].id, 3), null);
    await until(() => w.infos.at(-1)?.you === 3);
    assert.equal(t.host.unseat(3), null);
    await until(() => w.infos.at(-1)?.you === SPECTATOR);
    // Taking a seat someone is connected to is refused; the host can remove people, and a removed tab cannot come back.
    const p = t.player(1, 'Vessa');
    await until(() => p.infos.some(i => i?.camp));
    const before = w.seated.length;
    w.handle.askSeat(1);
    await until(() => w.seated.length > before);
    assert.equal(w.handle.spectating(), false, 'asking for a named seat that is taken lands in another open one');
    assert.notEqual(w.seated.at(-1)!.seat, 1);
    t.host.kick({ seat: 1 });
    await until(() => !t.hostInfo.at(-1)!.players.some(x => x.seat === 1 && x.connected));
    p.handle.close();
    t.host.kick({ seat: w.seated.at(-1)!.seat });
    await sleep(100);
    assert.equal(t.hostInfo.at(-1)!.players.some(x => x.name === 'Mira' && x.connected), false);
  } finally { w.handle.close(); t.done(); }
});

test('a spectator is not given a seat someone is connected to; with every seat taken they are told so', async () => {
  const t = await camp();
  const ps = [1, 2, 3].map(n => t.player(n, `P${n}`));
  const w = t.watcher('Mira');
  try {
    await until(() => w.infos.some(i => i?.camp) && ps.every(p => p.infos.some(i => i?.camp)));
    await until(() => (w.infos.at(-1)?.openSeats.length ?? 9) === 0);
    w.handle.askSeat();
    await until(() => w.infos.some(i => /Every seat is taken/.test(i?.error ?? '')));
    assert.equal(w.handle.spectating(), true);
    const r = t.host.kick({ spectator: t.hostInfo.at(-1)!.spectators[0].id });
    void r;
    await until(() => t.hostInfo.at(-1)!.spectators.length === 0);
  } finally { for (const p of ps) p.handle.close(); w.handle.close(); t.done(); }
});

test('at a table: a spectator sees the board with no hand and no controls, and their commands are turned away', async () => {
  const t = await camp();
  const w = t.watcher('Mira');
  const views: (PlayView | null)[] = [];
  const table = joinSession<Action, PlayView, CampView>(spectatorInvite(t.code)!, { render: v => views.push(v), onInfo: () => {}, name: 'Second' });
  try {
    await until(() => w.infos.some(i => i?.camp));
    for (const m of ['lantern-vessa-thornwick', 'grave-orrin-ashgrove']) assert.equal(await t.host.submitCamp({ type: 'assign', member: m, to: 0 }), true);
    assert.equal(await t.host.submitCamp({ type: 'scenario', id: 'salt-vault' }), true);
    assert.equal(await t.host.submitCamp({ type: 'start', anyway: true }), true);
    await until(() => views.some(Boolean));
    const v = views.filter(Boolean).at(-1)!;
    assert.equal(v.seat, SPECTATOR);
    assert.deepEqual(v.controls, []);
    assert.ok(v.heroes.every(h => h.hand === null), 'no hand is shown');
    assert.equal(table.submit({ type: 'note', text: 'x' } as Action), false);
    // The host still plays, and the spectator follows.
    const before = v.revision;
    assert.equal(t.host.submit({ type: 'note', text: 'a ruling' }), true);
    await until(() => (views.filter(Boolean).at(-1)?.revision ?? 0) > before);
  } finally { table.close(); w.handle.close(); t.done(); }
});
