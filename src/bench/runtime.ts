// The bench inside the play page (play.html#bench=<id>): turns a state into the table the page boots, installs
// the fake network, plays a session state's script against the real host and guest code, and mounts the dev
// overlay. main.ts calls `openBench` before it boots and `rendered` after each draw.
import { zooDeck } from '../content/zoo';
import { fixtureTable } from '../engine/table';
import type { AssetPacket } from '../assets/transfer';
import { hostAssets } from '../assets/session';
import { MemoryStore, useAssetStore } from '../assets/store';
import { seedArt } from './assets';
import { hostTable, joinTable, playKey, roomOf, seatInvite, signals, tableCode, useTransport } from '../play/net';
import { attachStage, stageEdit, staged } from '../play/gm-stage';
import { createRules, type Action, type Journal } from '../play/rules';
import { buildJournal, journalOf, NET_MODES, splitLeadIn, type BenchSession, type BenchState, type BenchUi, type NetMode } from './state';
import { benchState } from './states';
import { hasImport, importedTable, privateStates } from './private';
import { FAKE_HOST_ID, fakeNet, type FakeNet } from './fake-net';
import { loadBenchState } from './store';
import { openCampState, type CampBoot, type CampGuestBoot } from './camp';

export type BenchBoot =
  | { kind: 'host'; code: string }
  | { kind: 'guest'; invite: string }
  | CampBoot | CampGuestBoot
  | { kind: 'lobby'; fault?: 'import' }
  | { kind: 'assets' }
  | { kind: 'message'; text: string };

export interface OpenBench {
  state: BenchState;
  net: FakeNet;
  boot: BenchBoot;
  /** The interface flags to apply once the first view is drawn. */
  ui: BenchUi;
  /** Commands held back from the journal, to be played after the first draw (see BenchTable.leadIn). */
  lead: Action[];
  close(): void;
}

/** A state by id: bundled, or saved in this browser (local/<id> or the bare id). */
export function findBenchState(id: string): BenchState | null {
  return benchState(id) ?? privateStates.find(s => s.id === id) ?? loadBenchState(id.replace(/^local\//, ''));
}

/** Stores a journal as a table saved in this browser and returns its code. */
export function storeTable(journal: Journal, online = false) {
  const code = tableCode(online);
  localStorage.setItem(playKey(roomOf(code)), JSON.stringify(journal));
  return code;
}

function journalFor(session: BenchSession): Journal | null {
  const t = session.table;
  if (!t) return null;
  return buildJournal(t.source, t.steps, { seed: t.seed, monsters: t.monsters }).journal;
}

/** A host that runs in the page without a screen, so the visible guest talks to the real host code over the fake wire. */
function backgroundHost(code: string, journal: Journal, extra: { onAsset?: (packet: AssetPacket, reply: (packet: AssetPacket) => void) => void } = {}) {
  const fixture = journal.setup.fixture!;
  const { rules } = fixtureTable(fixture, zooDeck);
  const history = rules.replay(journal);
  const host = hostTable(code, { apply: rules.apply, view: rules.view, allows: rules.allows }, history, journal, () => {}, undefined, undefined, extra);
  return Object.assign(host, { history, rules });
}

/** A background host that adjusts the table on a script: it enters GM mode, stages edits, and commits or discards them while the guest on screen watches. */
function gmHost(host: ReturnType<typeof backgroundHost>, beats: NonNullable<BenchSession['gm']>, timers: ReturnType<typeof setTimeout>[]) {
  const { history, rules } = host;
  let on = false;
  const tell = () => signals.setPending?.(on ? seat => (seat === 0 ? null : staged.pendingFor(seat, rules.view(history, seat))) : null);
  attachStage({ table: () => ({ history, rules, cardName: id => `card ${id}` }), changed: tell, refused: () => {} });
  for (const b of beats) timers.push(setTimeout(() => {
    if ('enter' in b) { on = true; tell(); }
    else if ('stage' in b) { for (const a of b.stage) stageEdit(a); }
    else if ('commit' in b) { const taken = staged.take(); if (taken) host.submit({ type: 'gm-commit', actions: taken.actions, summary: taken.summary, ...(b.commit ? { note: b.commit } : {}) }); tell(); }
    else if ('discard' in b) { staged.clear(); tell(); }
    else if ('leave' in b) { on = false; staged.clear(); tell(); }
  }, b.at));
}

export async function openBench(id: string): Promise<OpenBench> {
  const state = findBenchState(id);
  if (!state) throw Error(`No bench state named ${id}. The bench page lists them.`);
  const net = fakeNet(state.kind === 'session' ? state.net.mode : 'normal');
  useTransport({ local: net.local, remote: net.remote });
  const timers: ReturnType<typeof setTimeout>[] = [];
  const closers: (() => void)[] = [() => net.close()];
  const done = (boot: BenchBoot, lead: Action[] = []): OpenBench => ({ state, net, boot, ui: state.ui ?? {}, lead, close: () => { for (const t of timers) clearTimeout(t); for (const c of closers) c(); } });

  if (state.kind === 'table' && 'import' in state.source) {
    // Built from the import this machine serves; with none, the lobby says so.
    const journal = await importedTable(state.source.import, state.seed);
    if (!journal) return done({ kind: 'lobby', fault: 'import' });
    const { journal: head, lead } = splitLeadIn(journal, state.leadIn);
    return done({ kind: 'host', code: storeTable(head) }, lead);
  }
  if (state.kind === 'table') {
    const { journal, lead } = splitLeadIn(journalOf(state), state.leadIn);
    return done({ kind: 'host', code: storeTable(journal) }, lead);
  }

  for (const e of state.net.script ?? []) timers.push(setTimeout(() => net.setMode(e.mode), e.at));
  if (state.scenario === 'camp' && state.camp?.newCampaign && !await hasImport(state.camp.newCampaign)) return done({ kind: 'lobby', fault: 'import' });
  if (state.scenario === 'camp') return done(await openCampState(state.camp!, timers, closers));
  const journal = journalFor(state);
  switch (state.scenario) {
    case 'host-invite': return done({ kind: 'host', code: storeTable(journal!, true) });
    case 'saved-table': return done({ kind: 'host', code: storeTable(journal!) });
    case 'old-save': {
      // A table saved before monsters and characters played themselves has neither flag in its setup.
      delete journal!.setup.monsters; delete journal!.setup.heroes;
      return done({ kind: 'host', code: storeTable(journal!) });
    }
    case 'unreplayable-save': {
      journal!.commands.push({ id: 'old-1', revision: journal!.commands.length, seat: 0, action: { type: 'use', card: 99999, half: 'top' } });
      return done({ kind: 'host', code: storeTable(journal!) });
    }
    case 'missing-import': return done({ kind: 'lobby', fault: 'import' });
    case 'assets-panel': useAssetStore(await seedArt(new MemoryStore(), { panel: true })); return done({ kind: 'assets' });
    case 'assets-receive': {
      // The host keeps a small art pack; the guest has an empty store of its own and receives it over the (slow, then dropping) link.
      const code = tableCode(true);
      const host = backgroundHost(code, journal!, hostAssets(await seedArt(new MemoryStore()), { dev: false }));
      closers.push(() => host.close());
      useAssetStore(new MemoryStore());
      return done({ kind: 'guest', invite: seatInvite(code, 1, FAKE_HOST_ID) });
    }
    case 'wrong-code': return done({ kind: 'guest', invite: 'this-is-not-an-invitation' });
    case 'guest-joins': case 'expired-invite': case 'host-drops': case 'host-silent': case 'seat-reopened': case 'gm-paused': {
      const code = tableCode(true);
      const host = backgroundHost(code, journal!);
      closers.push(() => host.close());
      if (state.scenario === 'gm-paused') gmHost(host, state.gm ?? [], timers);
      let invite = seatInvite(code, 1, FAKE_HOST_ID);
      if (state.scenario === 'expired-invite') invite = seatInvite(`${code.split('.')[0]}.${crypto.randomUUID()}.${crypto.randomUUID()}.${crypto.randomUUID()}.${code.split('.')[4]}`, 1, FAKE_HOST_ID);
      if (state.scenario === 'seat-reopened') {
        timers.push(setTimeout(() => { const other = joinTable(invite, () => {}, { quiet: true }); closers.push(() => other.close()); }, 3000));
      }
      return done({ kind: 'guest', invite });
    }
  }
}

// ---- overlay ----------------------------------------------------------------------------------------------------

const MODE_HELP: Record<NetMode, string> = {
  normal: 'Messages arrive at once.',
  slow: 'Every message takes about a second and a half.',
  drop: 'Half of the messages are lost.',
  refuse: 'The host closes every link and turns guests away.',
  vanish: 'Messages go nowhere and nobody is told.',
  down: 'The host is gone: links close and nobody answers until it is back.',
};

/** The dev overlay: a Bench button in the toolbar that opens the fake network switch, saving and the way back. */
export function mountOverlay(open: OpenBench, actions: { save?: () => void }) {
  const bar = document.querySelector('.toolbar-cluster');
  if (!bar) return;
  const pop = document.createElement('section');
  pop.className = 'bench-pop';
  pop.hidden = true;
  pop.setAttribute('aria-label', 'State bench');
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'tool-btn'; btn.textContent = 'Bench'; btn.id = 'bench-toggle';
  btn.setAttribute('aria-expanded', 'false');
  btn.onclick = () => { pop.hidden = !pop.hidden; btn.setAttribute('aria-expanded', String(!pop.hidden)); };
  // Not in the toolbar itself: the seats panel sits over its left end. The bench controls get their own place beside the elements.
  const holder = document.createElement('div');
  holder.id = 'bench-bar'; holder.className = 'bench-bar';
  document.body.append(holder);
  holder.append(btn);
  // One click back to the start of this moment, on the plain bench (a flight has its own button under the table).
  let quick: HTMLButtonElement | null = null;
  if (!/flight=1/.test(location.hash)) {
    quick = document.createElement('button');
    quick.type = 'button'; quick.className = 'tool-btn'; quick.id = 'bench-reset'; quick.textContent = 'Reset';
    quick.title = 'Reload this bench state from the start';
    quick.onclick = () => location.reload();
    holder.append(quick);
  }

  const heading = document.createElement('h3');
  heading.textContent = open.state.title;
  const label = document.createElement('p');
  label.className = 'bench-label';
  label.textContent = open.state.label;
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'bench-net';
  const legend = document.createElement('legend');
  legend.textContent = 'Fake network';
  fieldset.append(legend);
  const stats = document.createElement('p');
  stats.className = 'bench-stats';
  const help = document.createElement('p');
  help.className = 'bench-help';
  const refresh = () => {
    const s = open.net.stats();
    stats.textContent = `${s.connections} connection${s.connections === 1 ? '' : 's'} · ${s.sent} sent · ${s.lost} lost`;
    help.textContent = MODE_HELP[open.net.mode()];
    for (const input of Array.from(fieldset.querySelectorAll('input'))) input.checked = input.value === open.net.mode();
  };
  for (const mode of NET_MODES) {
    const input = document.createElement('input');
    input.type = 'radio'; input.name = 'bench-net'; input.value = mode;
    input.onchange = () => open.net.setMode(mode);
    const l = document.createElement('label');
    l.className = 'bench-mode';
    l.append(input, ` ${mode}`);
    fieldset.append(l);
  }
  fieldset.append(help, stats);
  const row = document.createElement('div');
  row.className = 'bench-row';
  const make = (text: string, onclick: () => void) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = onclick; return b; };
  const back = document.createElement('a');
  back.href = './bench.html'; back.textContent = 'All states'; back.className = 'bench-link';
  row.append(make('Reset this moment', () => location.reload()), ...(actions.save ? [make('Save this moment', actions.save)] : []), ...(/flight=1/.test(location.hash) ? [] : [back]));
  pop.append(heading, label, fieldset, row);
  document.body.append(pop);
  open.net.onMode(refresh);
  const poll = setInterval(refresh, 700);
  refresh();
  return () => { clearInterval(poll); pop.remove(); holder.remove(); };
}
