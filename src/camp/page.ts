// The camp on the play page: hosts or joins a session whose home is the camp, opens the table from it and brings the
// party back. src/play/main.ts hands this module its few page hooks (draw a table view, learn that a table opened) and
// otherwise stays out of the way; the camp draws over the table until a scenario starts.
import { fetchImport, buildRules, type CampaignRules } from '../campaign/data';
import { loadJournal, saveJournal } from '../campaign/store';
import { seedFromImport, type CampaignJournal } from '../campaign/state';
import { browserFetch, loadContent } from '../play/content';
import { importBase } from '../edition';
import type { Mark } from '../feedback/store';
import { guestAssets, hostAssets } from '../assets/session';
import { currentLink } from '../assets/files-link';
import { type OpenSeat, hostSession, isOnline, joinSession, parseInvite, roomOf, seatInvite, spectatorInvite, type Render, type SessionInfo } from '../play/net';
import { createRules, type Action, type Journal, type PlayState, type PlayView } from '../play/rules';
import { bundledJournal, bundledReopen, bundledRules, bundledTable } from './bundled';
import { openCamp, type Table } from './host';
import { outcomeOf } from './result';
import { campKey, chatKey, nameKey, readSave, type CampAction, type CampSave } from './state';
import { importedJournal, seatMembers } from './table';
import { newCampaignKind, newCampaignState } from './new-campaign';
import { askName, createCamp, type CampIO } from './ui';
import type { FilesIO } from './files-ui';
import type { PeopleInfo, PeopleIO } from './people';
import type { CampView } from './view';

/** What the camp needs from the table page. */
export interface PageHooks {
  render: Render<PlayView>;
  /** The way back to camp from a finished scenario (the table offers it in its decision bar). */
  back(go: () => void): void;
  /** The host's table opened (with a way to send commands to it) or closed (null). */
  host(handle: HostHandle | null): void;
  /** A guest's link to the host, for the table's connection banner. */
  guest(handle: { submit(action: Action): boolean; lostSince(): number | null; retries(): { count: number; at: number } | null; mark?(mark: Mark): boolean }): void;
  /** A seat's mark (production annotate mode) reached the host. */
  mark?(seat: number, mark: unknown): void;
  /** The host kept a mark this guest sent. */
  markAck?(id: string): void;
  identity(identity: string): void;
  presence(away: number[]): void;
  edition(edition: string): void;
  /** The host's spectators and open seats changed (and how to act on them), so the table's seats drawer can show them. */
  people?(info: PeopleInfo, io: PeopleIO): void;
  /** The host's party files, for the table's drawer. */
  files?(files: FilesIO): void;
  /** A guest's seat state after each snapshot, and how to sit or give the seat up. */
  seats?(seat: number, openSeats: OpenSeat[], guest: { askSeat(seat?: number): boolean; leaveSeat(): boolean }): void;
}
export interface HostHandle { code: string; submit(action: Action): boolean; error(): string; table: Table | null }

export const partyKey = (room: string) => `libregloom-camp-party:${room}`;

/** Which room a stored camp belongs to, or null when this host code is a plain table. */
export const campSaveOf = (code: string): CampSave | null => readSave(localStorage.getItem(campKey(roomOf(code))));

const absolute = (invite: string, edition: string) => {
  const url = new URL(location.href);
  const files = currentLink();
  url.search = `?edition=${edition}${files ? `&files=${encodeURIComponent(files)}` : ''}`;
  url.hash = `seat=${invite}&camp=1`;
  return url.href;
};

async function rulesAndParty(room: string, save: CampSave): Promise<{ rules: CampaignRules; party: { load(): CampaignJournal; save(j: CampaignJournal): void }; limits: string[] }> {
  if (save.meta?.bundled) {
    const rules = bundledRules();
    return {
      rules, limits: ['This is the bundled demo party: invented characters on the bundled encounters.'],
      party: {
        load: () => { const raw = localStorage.getItem(partyKey(room)); return raw ? JSON.parse(raw) as CampaignJournal : bundledJournal(); },
        save: j => localStorage.setItem(partyKey(room), JSON.stringify(j)),
      },
    };
  }
  const files = await fetchImport(importBase(save.meta?.edition));
  const rules = buildRules(files);
  if (save.meta?.newCampaign) {
    const kind = newCampaignKind(save.meta.edition);
    if (!kind) throw Error('This game has no new-campaign start yet.');
    return {
      rules, limits: [`A new ${kind.label} campaign, kept with this camp. ${kind.shopNote}`],
      party: {
        load: () => { const raw = localStorage.getItem(partyKey(room)); return raw ? JSON.parse(raw) as CampaignJournal : { base: newCampaignState(rules, kind), commands: [] }; },
        save: j => localStorage.setItem(partyKey(room), JSON.stringify(j)),
      },
    };
  }
  let first = loadJournal();
  if (!first) {
    if (!files.party) throw Error('The import has no party and this browser has no campaign yet. Make one on the party page.');
    first = { base: seedFromImport(files.party, files.campaign, files.importedAt), commands: [] };
    saveJournal(first);
  }
  return {
    rules,
    party: { load: () => loadJournal() ?? first!, save: saveJournal },
    limits: [
      'Characters come from the party page’s campaign, which starts from the Digital import: its roster (party and bench) with ticked perks, equipped and owned items, owned cards and the chosen hand.',
      'The import records retired characters by name and class only, so a retired character shows up only if the party page recorded it.',
      'Battle-goal checkmarks are kept in the campaign but the table does not earn them yet, so results carry XP, gold, resources and numbered treasures.',
      'Perks and items the import lists but this version does not know show as ids.',
    ],
  };
}

/** Opens a table from its journal on this page: its content, rules and replayed history. */
async function openJournal(journal: Journal, edition: string): Promise<Table> {
  const get = browserFetch(importBase(journal.setup.edition ?? edition));
  const { fixtureContent } = await import('../engine/table');
  const { zooDeck } = await import('../debug/zoo');
  const content = journal.setup.fixture ? fixtureContent(journal.setup.fixture, zooDeck) : await loadContent(get, journal.setup.scenario);
  const rules = createRules(content);
  const history = rules.replay(journal);
  return { game: { seats: 4, apply: rules.apply, view: rules.view }, history, journal, content, rules };
}

/** A screen that does nothing: a camp host that runs without drawing (the bench plays the host for a visible guest). */
const noScreen = (): ReturnType<typeof createCamp> => ({ open() {}, update() {}, chatLines() {}, phase() {}, paint() {}, root: document.createElement('div'), chat: {} } as unknown as ReturnType<typeof createCamp>);

export async function hostCamp(code: string, hooks: PageHooks, opts: { headless?: boolean } = {}) {
  const room = roomOf(code);
  const save = campSaveOf(code)!;
  const edition = save.meta?.edition ?? 'digital';
  hooks.edition(edition);
  const { rules, party, limits } = await rulesAndParty(room, save);
  const bundled = Boolean(save.meta?.bundled);
  let net: ReturnType<typeof hostSession<Action, PlayState, PlayView, CampView>> | null = null;
  let current: Table | null = null;
  let identity = '';
  const handle = (): HostHandle => ({ code, submit: a => net!.submit(a), error: () => net!.error(), table: current });
  const camp = openCamp({
    room, edition, rules, party, limits, hostName: save.base.players['0'], newCampaign: Boolean(save.meta?.newCampaign),
    openTable: async (plan, seed) => {
      if (bundled) { const opened = bundledTable(plan, seed); current = opened.table; return opened; }
      const state = camp.campaign;
      const members = seatMembers(state, rules, plan.members);
      current = await openJournal(importedJournal(plan, members, edition, seed), edition);
      return { table: current, members: plan.members };
    },
    reopenTable: async journal => { current = bundled ? bundledReopen(journal) : await openJournal(journal, edition); return current; },
    outcome: () => (current ? outcomeOf(current.game.view(current.history, 0)) : null),
    closeTable: () => {
      current = null; hooks.host(null);
      // The table's scene and interface start clean for the next scenario: the page loads again, into camp.
      setTimeout(() => location.reload(), 500);
    },
  });
  const io: CampIO = {
    send: a => { void net!.submitCamp(a); },
    edit: action => { void net!.submitCamp({ type: 'edit', action }); },
    chat: (text: string) => net!.chat(text),
    invites: () => [1, 2, 3].map(seat => {
      const online = isOnline(code);
      const url = online && !identity ? null : absolute(seatInvite(code, seat, online ? identity : undefined), edition);
      return { seat, url };
    }),
    files: { state: () => camp.campaign, rules, apply: action => { void net!.submitCamp({ type: 'edit', action }); } },
    people: {
      give: (id, seat) => { const why = net!.seatSpectator(id, seat); if (why) net!.note(why); },
      unseat: seat => { const why = net!.unseat(seat); if (why) net!.note(why); },
      kick: who => net!.kick(who),
      watchLink: () => { const online = isOnline(code); const invite = online && !identity ? null : spectatorInvite(code, online ? identity : undefined); return invite ? absolute(invite, edition) : null; },
      copy: text => { void navigator.clipboard?.writeText(text).catch(() => {}); net!.note('Watch link copied.'); },
    },
  };
  const ui = opts.headless ? noScreen() : createCamp(io);
  hooks.files?.(io.files!);
  hooks.back(() => io.send({ type: 'return' }));
  const resumed = await camp.resume();
  current = resumed ?? null;
  const settle = (v: PlayView | null) => ui.phase(net?.phase() === 'table' ? 'table' : 'camp', v ? { result: v.result, title: v.title } : null);
  net = hostSession<Action, PlayState, PlayView, CampView>(code, {
    table: resumed, camp: camp.hooks, hostName: camp.hostName(),
    // A seat that holds characters is not handed to whoever asks first: only the host gives it away.
    seatHeld: seat => Object.values(camp.session.assign).includes(seat),
    render: (v, message, ended) => { hooks.render(v, message, ended); if (v) settle(v); },
    onInfo: info => { ui.update(info as SessionInfo<CampView>); hooks.people?.(info, io.people!); if (info.phase === 'camp') settle(null); else if (current) settle(current.game.view(current.history, 0)); },
    onChat: (lines, replace) => ui.chatLines(lines, replace),
    chatStore: {
      load: () => { try { return JSON.parse(localStorage.getItem(chatKey(room)) ?? '[]'); } catch { return []; } },
      save: lines => localStorage.setItem(chatKey(room), JSON.stringify(lines)),
    },
    onHostIdentity: id => { identity = id; hooks.identity(id); ui.paint(); },
    onMark: (seat, mark) => hooks.mark?.(seat, mark),
    onPresence: away => hooks.presence(away),
    ...hostAssets(),
  });
  camp.attach(net);
  // A table that opens on the page: the page learns how to send it commands.
  const open = camp.hooks.apply;
  camp.hooks.apply = async (seat, action) => { await open(seat, action); hooks.host(current ? handle() : null); };
  hooks.host(current ? handle() : null);
  ui.chatLines(net.chatLog(), true);
  // Replay what the chat had before this page loaded.
  if (!resumed) ui.phase('camp');
  if (!opts.headless) Object.assign(window, { campUi: ui, campHost: { chat: (t: string) => net!.chat(t), send: (a: CampAction) => io.send(a), session: () => camp.session, campaign: () => camp.campaign, invites: () => io.invites!(), watch: () => io.people!.watchLink() } });
  return { net, camp };
}

/** A guest of a camp: a name first (kept in this browser for the room), then the camp, or straight to the table when one is running. */
export async function joinCamp(invite: string, hooks: PageHooks) {
  const { room, seat } = parseInvite(invite);
  let name = localStorage.getItem(nameKey(room, seat)) ?? '';
  if (!name) {
    name = await askName({ title: 'Join the camp', button: 'Join', note: 'Your friends see this name by your characters and in chat.' });
    localStorage.setItem(nameKey(room, seat), name);
  }
  let guest: ReturnType<typeof joinSession<Action, PlayView, CampView>> | null = null;
  const io: CampIO = {
    send: a => { guest?.submitCamp(a); },
    edit: action => { guest?.submitCamp({ type: 'edit', action }); },
    chat: text => guest?.chat(text),
    askSeat: seat => guest?.askSeat(seat) ?? false,
    leaveSeat: () => guest?.leaveSeat() ?? false,
  };
  const ui = createCamp(io);
  let atTable = false;
  const assets = guestAssets();
  guest = joinSession<Action, PlayView, CampView>(invite, {
    name,
    render: (v, message, ended) => { hooks.render(v, message, ended); if (v) { atTable = true; ui.phase('table', { result: v.result, title: v.title }); } },
    onInfo: (info, message) => {
      ui.update(info as SessionInfo<CampView> | null, message);
      if (info && guest) hooks.seats?.(info.you, info.openSeats, guest);
      // Back in camp after a table: load again so the table's scene and interface start clean for the next one.
      if (info?.phase === 'camp') { if (atTable) { location.reload(); return; } ui.phase('camp'); }
    },
    onChat: (lines, replace) => ui.chatLines(lines, replace),
    // The host gave this spectator a seat (or took it back): the address follows, so a reload comes back to where they are.
    onSeated: (seat, next) => { if (next) { if (seat >= 0) localStorage.setItem(nameKey(room, seat), name); location.replace(`${location.pathname}${location.search}#seat=${next}&camp=1`); } },
    onMarkAck: id => hooks.markAck?.(id),
    ...assets.options,
  });
  assets.attach(guest);
  hooks.guest(guest);
  hooks.back(() => io.send({ type: 'return' }));
  ui.phase('camp');
  Object.assign(window, { campUi: ui });
}
