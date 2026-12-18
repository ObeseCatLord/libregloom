// The camp's screen: the party as large character cards, one player area per person at the fire, a bench, the next
// scenario and a chat dock. Drag a card into a player area to give it to them (or onto the bench to put it back); a
// small menu on every card does the same without a mouse. Clicking a card opens it. It draws what the host sent
// (src/camp/view.ts) and sends camp commands; it owns no state of the session.
import type { CampaignAction } from '../campaign/state';
import { ago } from '../play/clock';
import type { ChatLine, PlayerInfo, SessionInfo } from '../play/net';
import { heroCrestSvg } from '../ui/crests';
import { formatAbilityRow } from '../ui-tokens';
import { startCheck, type CampAction } from './state';
import type { CampView, MemberView } from './view';
import './camp.css';

export interface CampIO {
  send(action: CampAction): void;
  edit(action: CampaignAction): void;
  chat(text: string): void;
  /** Host only: the seat links, null for a seat whose link is not ready yet (an online table waits for its network identity). */
  invites?: () => { seat: number; url: string | null }[];
}

type Child = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'data') for (const [d, x] of Object.entries(v as Record<string, string>)) el.dataset[d] = x;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k in el) (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...kids.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return el;
}
const btn = (text: string, onclick: () => void, cls = 'btn', extra: Record<string, unknown> = {}) => h('button', { type: 'button', class: cls, onclick, ...extra }, text);
const crest = (classId: string) => { const d = h('span', { class: 'crest', 'aria-hidden': 'true' }); d.innerHTML = heroCrestSvg(classId); return d; };
const row = (text: string) => h('span', { class: 'abil-row' }, ...formatAbilityRow(text));
const SLOT: Record<string, string> = { Head: 'Head', Body: 'Body', Legs: 'Legs', OneHand: 'One hand', TwoHand: 'Two hands', SmallItem: 'Small', QuestItem: 'Quest' };

// ---- the name card: a guest asks for a name before joining -----------------------------------------------------------

/** A small centered card asking for a name. Resolves with it when the person joins. */
export function askName(options: { title: string; button: string; prefill?: string; note?: string }): Promise<string> {
  return new Promise(resolve => {
    const input = h('input', { type: 'text', maxLength: 24, placeholder: 'Your name', value: options.prefill ?? '', 'aria-label': 'Your name', autocomplete: 'nickname' });
    const go = () => { const name = input.value.replace(/\s+/g, ' ').trim(); if (!name) { input.focus(); return; } veil.remove(); resolve(name); };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    const veil = h('div', { class: 'camp-veil', role: 'dialog', 'aria-modal': 'true', 'aria-label': options.title },
      h('form', { class: 'camp-card name-card', onsubmit: (e: Event) => { e.preventDefault(); go(); } },
        h('h2', {}, options.title), options.note ? h('p', { class: 'muted' }, options.note) : null,
        h('label', {}, 'Name', input), h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn primary' }, options.button))));
    document.body.append(veil);
    input.focus();
  });
}

// ---- chat --------------------------------------------------------------------------------------------------------------

export function createChat(send: (text: string) => void) {
  const log = h('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite', 'aria-label': 'Chat' });
  const input = h('input', { type: 'text', maxLength: 300, placeholder: 'Say something…', 'aria-label': 'Message' });
  const unread = h('span', { class: 'unread', hidden: true });
  const form = h('form', { class: 'chat-form', onsubmit: (e: Event) => { e.preventDefault(); const t = input.value.trim(); if (t) { send(t); input.value = ''; } } }, input, h('button', { type: 'submit', class: 'btn small' }, 'Send'));
  const toggle = h('button', { type: 'button', class: 'chat-head', 'aria-expanded': 'true' }, 'Chat ', unread);
  const root = h('section', { class: 'chat', 'aria-label': 'Chat' }, toggle, log, form);
  let open = true; let docked = false; let count = 0; let seenCount = 0;
  const setOpen = (on: boolean) => { open = on; root.classList.toggle('closed', !open); toggle.setAttribute('aria-expanded', String(open)); if (open) { seenCount = count; unread.hidden = true; log.scrollTop = log.scrollHeight; } };
  toggle.onclick = () => { if (docked) setOpen(!open); };
  return {
    root, input,
    lines(lines: ChatLine[], replace: boolean) {
      if (replace) { log.replaceChildren(); count = 0; }
      const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      for (const l of lines) {
        log.append(l.seat === null ? h('p', { class: 'msg sys' }, l.text) : h('p', { class: 'msg' }, h('b', {}, l.name), ' ', l.text));
        count++;
      }
      if (stick || open) log.scrollTop = log.scrollHeight;
      if (docked && !open) { unread.hidden = false; unread.textContent = String(count - seenCount); }
    },
    /** In camp the chat is part of the page; at the table it is a panel that folds away. */
    dock(into: HTMLElement | null, collapsed = false) {
      docked = into === null || into === document.body;
      root.classList.toggle('docked', docked);
      (into ?? document.body).append(root);
      setOpen(!docked || !collapsed);
    },
  };
}

// ---- the camp ----------------------------------------------------------------------------------------------------------

export function createCamp(io: CampIO, mountAt: HTMLElement = document.body) {
  const root = h('div', { class: 'camp', 'data-testid': 'camp' });
  const chat = createChat(text => io.chat(text));
  mountAt.append(root);
  let info: SessionInfo<CampView> | null = null;
  let lastInfo: SessionInfo<CampView> | null = null;
  let receivedAt = Date.now();
  let notice = '';
  let dragging: string | null = null;
  let deferred = false;
  let openMember: string | null = null;
  let showing = true;
  let chatSlot: HTMLElement | null = null;
  const draft = { hand: null as Set<number> | null, member: '' };
  const resultCard = h('div', { class: 'camp-result-card', hidden: true });
  document.body.append(resultCard);

  const view = () => info?.camp ?? null;
  const me = () => info?.you ?? 0;
  const isHost = () => me() === 0;
  const nameOf = (seat: number) => info?.players.find(p => p.seat === seat)?.name ?? `Player ${seat + 1}`;
  const owned = (m: MemberView) => view()?.session.assign[m.id] ?? null;
  const mayEdit = (m: MemberView) => !!view() && view()!.session.phase === 'camp' && (isHost() || owned(m) === me());

  /** Drops a card on a seat (null: the bench). The camp decides whether it is allowed and says so. */
  const give = (member: string, to: number | null) => io.send({ type: 'assign', member, to });

  function presence(p: PlayerInfo) {
    const since = receivedAt - p.silentMs;
    if (p.connected && !p.away) return h('span', { class: 'presence here' }, h('span', { class: 'dot' }), 'here');
    return h('span', { class: `presence ${p.connected ? 'away' : 'gone'}` }, h('span', { class: `dot ${p.connected ? 'away' : 'gone'}` }),
      h('span', { data: { since: String(since) } }, `${p.connected ? 'away' : 'left'} ${ago(Date.now() - since)}`));
  }

  // ---- cards ------------------------------------------------------------------------------------------------------------
  function menu(m: MemberView) {
    const v = view()!;
    const items: [string, () => void][] = [];
    const seat = owned(m);
    const people = info!.players;
    for (const p of people) {
      const allowed = isHost() || (p.seat === me() && seat === null);
      if (allowed && seat !== p.seat) items.push([p.seat === me() ? 'Play this character' : `Give to ${p.name}`, () => give(m.id, p.seat)]);
    }
    if (seat !== null && (isHost() || seat === me())) items.push(['Back to the bench', () => give(m.id, null)]);
    items.push(['Open', () => open(m.id)]);
    void v;
    const list = h('div', { class: 'card-menu', role: 'menu' }, ...items.map(([t, f]) => h('button', { type: 'button', role: 'menuitem', class: 'btn tiny', onclick: (e: Event) => { e.stopPropagation(); f(); } }, t)));
    list.hidden = true;
    const trigger = h('button', { type: 'button', class: 'card-more', 'aria-label': `Options for ${m.name}`, 'aria-haspopup': 'menu', 'aria-expanded': 'false',
      onclick: (e: Event) => { e.stopPropagation(); list.hidden = !list.hidden; trigger.setAttribute('aria-expanded', String(!list.hidden)); if (!list.hidden) (list.querySelector('button') as HTMLElement)?.focus(); } }, '⋯');
    list.addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Escape') { list.hidden = true; trigger.focus(); } });
    return h('div', { class: 'card-menu-wrap' }, trigger, list);
  }

  function card(m: MemberView, compact = false) {
    const seat = owned(m);
    const xp = m.nextXp ? Math.min(100, Math.round((m.xp / m.nextXp) * 100)) : 100;
    const mine = seat === me();
    const draggable = !m.retired && view()!.session.phase === 'camp' && (isHost() || seat === null || mine);
    const el = h('article', {
      class: `char-card${m.retired ? ' retired' : ''}${mine && seat !== null ? ' mine' : ''}${compact ? ' compact' : ''}`, draggable, tabindex: 0, role: 'button',
      'aria-label': `${m.name}, ${m.className}, level ${m.level}. Open`, data: { member: m.id },
      onclick: () => open(m.id),
      onkeydown: (e: Event) => { const k = (e as KeyboardEvent).key; if ((k === 'Enter' || k === ' ') && e.target === el) { e.preventDefault(); open(m.id); } },
      ondragstart: (e: Event) => {
        const d = (e as DragEvent).dataTransfer;
        if (d) { d.setData('text/plain', m.id); d.effectAllowed = 'move'; }
        dragging = m.id; el.classList.add('dragging'); root.classList.add('is-dragging');
      },
      ondragend: () => { dragging = null; el.classList.remove('dragging'); root.classList.remove('is-dragging'); root.querySelectorAll('.drop-ok').forEach(z => z.classList.remove('drop-ok')); if (deferred) { deferred = false; paint(); } },
    },
    h('div', { class: 'cc-top' }, crest(m.classId), h('div', { class: 'cc-id' }, h('b', { class: 'cc-name' }, m.name), h('span', { class: 'cc-class' }, `${m.className} · level ${m.level}`))),
    h('div', { class: 'cc-xp', title: `${m.xp} XP${m.nextXp ? ` of ${m.nextXp} for level ${m.level + 1}` : ''}` },
      h('span', { class: 'bar' }, h('span', { style: `width:${xp}%` })), h('span', { class: 'num' }, m.nextXp ? `${m.xp} / ${m.nextXp} XP` : `${m.xp} XP`)),
    h('div', { class: 'cc-stats' }, h('span', { title: 'Gold' }, `${m.gold} gold`), h('span', { title: 'Hit points' }, `${m.maxHp} HP`),
      m.perkPoints ? h('span', { class: 'tag good', title: 'Perks to spend' }, `${m.perkPoints} perk${m.perkPoints > 1 ? 's' : ''}`) : null,
      m.problems.length ? h('span', { class: 'tag warn', title: m.problems.join(' ') }, '!') : null),
    m.retired ? h('span', { class: 'tag' }, 'Retired') : menu(m));
    return el;
  }

  function dropZone(el: HTMLElement, to: number | null) {
    const ok = () => dragging !== null;
    el.addEventListener('dragenter', e => { if (ok()) { e.preventDefault(); el.classList.add('drop-ok'); } });
    el.addEventListener('dragover', e => { if (ok()) { e.preventDefault(); (e as DragEvent).dataTransfer!.dropEffect = 'move'; el.classList.add('drop-ok'); } });
    el.addEventListener('dragleave', e => { if (!el.contains((e as DragEvent).relatedTarget as Node | null)) el.classList.remove('drop-ok'); });
    el.addEventListener('drop', e => {
      e.preventDefault(); el.classList.remove('drop-ok');
      const id = (e as DragEvent).dataTransfer?.getData('text/plain') || dragging;
      if (id) give(id, to);
    });
    return el;
  }

  // ---- the screen -------------------------------------------------------------------------------------------------------
  function playerArea(p: PlayerInfo, v: CampView) {
    const mine = p.seat === me();
    const chars = v.members.filter(m => !m.retired && v.session.assign[m.id] === p.seat);
    const ready = Boolean(v.session.ready[String(p.seat)]);
    const canMark = (mine || isHost()) && v.session.phase === 'camp';
    const head = h('div', { class: 'pa-head' },
      h('b', { class: 'pa-name' }, p.name, mine ? ' (you)' : ''), p.host ? h('span', { class: 'tag host' }, 'host') : null, presence(p),
      h('span', { class: 'pa-spacer' }),
      chars.length || ready ? (canMark
        ? h('button', { type: 'button', class: `btn small ready${ready ? ' on' : ''}`, 'aria-pressed': String(ready), 'data-testid': `ready-${p.seat}`,
          onclick: () => io.send({ type: 'ready', on: !ready, seat: p.seat }) }, ready ? (mine ? 'Ready ✓' : 'Ready ✓ (set)') : (mine ? 'Ready' : 'Mark ready'))
        : h('span', { class: `tag${ready ? ' good' : ''}` }, ready ? 'Ready' : 'Not ready'))
        : h('span', { class: 'tag' }, 'No character'));
    const body = h('div', { class: 'pa-body' }, ...chars.map(m => card(m)),
      chars.length ? null : h('p', { class: 'pa-empty' }, mine ? 'Drag a character here, or open a card’s menu and choose “Play this character”.' : 'Drop a character here.'));
    return dropZone(h('section', { class: `player-area${mine ? ' mine' : ''}${ready ? ' is-ready' : ''}`, 'aria-label': `${p.name}'s area`, data: { seat: String(p.seat) } }, head, body), p.seat);
  }

  function emptySeat(seat: number) {
    const link = io.invites?.().find(i => i.seat === seat);
    return h('section', { class: 'player-area empty', 'aria-label': `Seat ${seat + 1}, empty` },
      h('div', { class: 'pa-head' }, h('b', { class: 'pa-name' }, `Seat ${seat + 1}`), h('span', { class: 'tag' }, 'open')),
      h('div', { class: 'pa-body' }, h('p', { class: 'pa-empty' }, 'Nobody yet.'),
        link?.url ? btn('Copy invite link', () => copy(link.url!), 'btn small', { 'data-testid': `invite-${seat}` })
          : h('span', { class: 'muted' }, 'The link appears when the table is on the network.')));
  }
  let copyNote: HTMLElement | null = null;
  function copy(text: string) {
    void navigator.clipboard?.writeText(text).catch(() => {});
    notice = 'Invite link copied.'; if (copyNote) copyNote.textContent = notice;
    setTimeout(() => { if (notice === 'Invite link copied.') { notice = ''; if (copyNote) copyNote.textContent = ''; } }, 2500);
  }

  function newCharacterCard(v: CampView) {
    return h('button', { type: 'button', class: 'char-card new', onclick: () => recruit(v), 'aria-label': 'New character', 'data-testid': 'new-character' },
      h('span', { class: 'plus' }, '+'), h('b', {}, 'New character'), h('span', { class: 'muted' }, 'Pick a class and a name'));
  }

  function recruit(v: CampView) {
    const cls = h('select', { 'aria-label': 'Class' }, ...v.classes.map(c => h('option', { value: c.id }, c.name)));
    const name = h('input', { type: 'text', maxLength: 40, placeholder: 'Name', 'aria-label': 'Name' });
    const gold = h('input', { type: 'number', min: 0, max: 200, value: '0', 'aria-label': 'Starting gold' });
    const err = h('p', { class: 'err', role: 'alert' });
    const dlg = h('dialog', { class: 'camp-dialog new-char' },
      h('form', { method: 'dialog', onsubmit: (e: Event) => {
        e.preventDefault();
        if (!name.value.trim()) { err.textContent = 'Give the character a name.'; name.focus(); return; }
        io.edit({ type: 'recruit', name: name.value.trim(), classId: cls.value, gold: Math.max(0, Math.floor(Number(gold.value) || 0)) });
        dlg.close(); dlg.remove();
      } },
      h('h2', {}, 'New character'), h('p', { class: 'muted' }, 'Level 1, with the class’s first cards. It starts on the bench: drag it to your area to play it.'),
      h('label', {}, 'Class', cls), h('label', {}, 'Name', name), h('label', {}, 'Starting gold', gold), err,
      h('div', { class: 'row' }, btn('Cancel', () => { dlg.close(); dlg.remove(); }), h('button', { type: 'submit', class: 'btn primary' }, 'Create'))));
    document.body.append(dlg);
    dlg.showModal(); name.focus();
  }

  function scenarioPanel(v: CampView) {
    const s = v.session;
    const check = startCheck(s);
    const host = isHost();
    const list = h('ul', { class: 'scn-list', role: 'listbox', 'aria-label': 'Next scenario' }, ...v.scenarios.map(sc => h('li', {},
      h('button', { type: 'button', role: 'option', 'aria-selected': String(s.scenario === sc.id), class: `scn${s.scenario === sc.id ? ' picked' : ''}`, disabled: !host || s.phase !== 'camp',
        onclick: () => io.send({ type: 'scenario', id: s.scenario === sc.id ? null : sc.id }), data: { scenario: sc.id } },
      h('span', { class: 'scn-title' }, sc.title), h('span', { class: `tag ${sc.status}` }, sc.status)))));
    const waiting = check.waiting.map(nameOf);
    const lit = check.ok && check.everyoneReady;
    const start = host
      ? h('button', { type: 'button', class: `btn big start${lit ? ' primary lit' : ''}`, 'data-testid': 'start', disabled: !check.ok,
        title: check.ok ? '' : check.reason, onclick: () => io.send({ type: 'start', anyway: !check.everyoneReady }) }, check.everyoneReady || !check.ok ? 'Start' : 'Start anyway')
      : h('p', { class: 'muted' }, s.scenario ? 'The host starts the scenario when everyone is ready.' : 'The host picks the next scenario.');
    return h('section', { class: 'panel next', 'aria-label': 'Next scenario' },
      h('h3', {}, 'Next scenario'), list,
      h('p', { class: 'start-note', 'data-testid': 'start-note' }, !check.ok ? (check.reason ?? '') : check.everyoneReady ? 'Everyone is ready.' : `Waiting for ${waiting.join(', ')}.`),
      start);
  }

  function resultBanner(v: CampView) {
    const last = v.session.last;
    if (!last) return null;
    if (dismissedFor === JSON.stringify(last)) return null;
    return h('section', { class: `panel camp-result ${last.success ? 'won' : 'lost'}`, 'data-testid': 'camp-result' },
      h('div', {}, h('b', {}, `${last.title}: ${last.success ? 'won' : 'lost'}`), h('span', { class: 'muted' }, last.success ? ' The party is back at camp.' : ' The party limps back to camp.')),
      h('ul', { class: 'result-rows' }, ...last.members.map(r => h('li', {}, h('b', {}, r.name), ` +${r.xp} XP, +${r.gold} gold`,
        r.treasures.length ? ` · treasure ${r.treasures.join(', ')}` : '', r.resources ? ` · ${Object.entries(r.resources).map(([k, n]) => `${n} ${k}`).join(', ')}` : ''))),
      btn('Dismiss', () => { dismissedFor = JSON.stringify(last); paint(); }, 'btn tiny'));
  }
  let dismissedFor = '';

  function paint() {
    if (dragging) { deferred = true; return; }
    const v = view();
    const open = root.querySelector<HTMLElement>('.card-menu:not([hidden])');
    void open;
    if (!info || !v) {
      root.replaceChildren(h('div', { class: 'camp-wait' }, h('div', { class: 'panel' }, h('h2', {}, 'Joining the camp…'), h('p', { class: 'muted' }, notice || 'Looking for the host.'))));
      return;
    }
    const s = v.session;
    const players = info.players;
    const seatsShown = [0, 1, 2, 3];
    const areas = seatsShown.map(seat => {
      const p = players.find(x => x.seat === seat);
      return p ? playerArea(p, v) : isHost() ? emptySeat(seat) : null;
    });
    const live = v.members.filter(m => !m.retired);
    const bench = live.filter(m => !(m.id in s.assign));
    const retired = v.members.filter(m => m.retired);
    const benchEl = dropZone(h('section', { class: 'bench', 'aria-label': 'Bench' },
      h('div', { class: 'pa-head' }, h('b', {}, 'Bench'), h('span', { class: 'muted' }, 'Characters nobody is playing')),
      h('div', { class: 'pa-body' }, ...bench.map(m => card(m)), newCharacterCard(v))), null);
    copyNote = h('span', { class: 'muted', role: 'status' }, notice);
    const banner = info.error ? h('p', { class: 'banner err', role: 'alert' }, info.error) : null;
    root.replaceChildren(...[
      h('div', { class: 'camp-head' },
        h('h1', {}, `${info.players.find(p => p.host)?.name ?? 'Host'}’s camp`), h('span', { class: 'muted' }, `${v.campaign} · ${live.length} character${live.length === 1 ? '' : 's'}`),
        h('span', { class: 'pa-spacer' }), copyNote),
      banner, resultBanner(v),
      h('div', { class: 'camp-cols' },
        h('div', { class: 'camp-main' }, h('div', { class: 'areas' }, ...areas), benchEl,
          retired.length ? h('section', { class: 'retired-row', 'aria-label': 'Retired' }, h('b', {}, 'Retired'), ...retired.map(m => card(m, true))) : null,
          v.limits.length ? h('details', { class: 'limits' }, h('summary', {}, 'What this import cannot give the camp'), h('ul', {}, ...v.limits.map(l => h('li', {}, l)))) : null),
        h('div', { class: 'camp-side' }, scenarioPanel(v), h('div', { class: 'chat-slot' })))].filter((x): x is HTMLElement => !!x));
    chatSlot = root.querySelector('.chat-slot');
    if (showing && chatSlot) chat.dock(chatSlot);
    if (openMember) refreshModal();
  }

  // ---- the character modal --------------------------------------------------------------------------------------------
  let modal: HTMLDialogElement | null = null;
  function open(id: string) {
    openMember = id; draft.hand = null; draft.member = '';
    if (!modal) {
      modal = h('dialog', { class: 'camp-dialog char-modal', 'aria-label': 'Character' });
      modal.addEventListener('close', () => { openMember = null; draft.hand = null; });
      modal.addEventListener('click', e => { if (e.target === modal) modal!.close(); });
      document.body.append(modal);
    }
    refreshModal();
    if (!modal.open) modal.showModal();
  }
  function refreshModal() {
    const v = view();
    const m = v?.members.find(x => x.id === openMember);
    if (!modal || !v || !m) { if (modal?.open) modal.close(); return; }
    const edit = mayEdit(m);
    const seat = owned(m);
    const holder = seat === null ? 'On the bench' : `Played by ${nameOf(seat)}`;
    const scroll = modal.querySelector<HTMLElement>('.cm-body')?.scrollTop ?? 0;
    // Hand: a local draft until saved.
    if (draft.member !== m.id || !draft.hand) { draft.member = m.id; draft.hand = new Set(m.cards.filter(c => c.inHand).map(c => c.id)); }
    const hand = draft.hand!;
    const saved = new Set(m.cards.filter(c => c.inHand).map(c => c.id));
    const dirty = hand.size !== saved.size || [...hand].some(c => !saved.has(c));
    const handNote = h('span', { class: hand.size === m.handSize ? 'tag good' : 'tag warn', 'data-testid': 'hand-count' }, `${hand.size} of ${m.handSize} in hand`);
    const cardsEl = h('ul', { class: 'pool' }, ...m.cards.map(c => h('li', { class: `pool-card${hand.has(c.id) ? ' in' : ''}`, data: { card: String(c.id) } },
      h('label', {}, edit ? h('input', { type: 'checkbox', checked: hand.has(c.id), 'aria-label': `${c.name} in hand`, onchange: (e: Event) => { if ((e.target as HTMLInputElement).checked) hand.add(c.id); else hand.delete(c.id); refreshModal(); } })
        : h('span', { class: `pip${hand.has(c.id) ? ' on' : ''}`, 'aria-label': hand.has(c.id) ? 'in hand' : 'not in hand' }),
      h('b', { class: 'pc-name' }, c.name), h('span', { class: 'pc-init' }, `${c.initiative}`), h('span', { class: 'pc-lvl' }, `lvl ${c.level}`)),
      h('div', { class: 'pc-halves' }, h('div', {}, ...c.top.map(row)), h('div', {}, ...c.bottom.map(row))))));
    const perks = h('ul', { class: 'perks' }, ...m.perks.map(p => {
      const boxes = Array.from({ length: p.available }, (_, i) => {
        const ticked = i < p.ticked;
        const canTick = edit && !ticked && i === p.ticked && m.perkPoints > 0;
        const canUntick = edit && ticked && i === p.ticked - 1;
        return h('button', { type: 'button', class: `box${ticked ? ' on' : ''}`, 'aria-pressed': String(ticked), 'aria-label': `${p.text}, box ${i + 1}`, disabled: !(canTick || canUntick),
          onclick: () => io.edit({ type: canTick ? 'tick-perk' : 'untick-perk', member: m.id, perk: p.id }) }, ticked ? '✓' : '');
      });
      return h('li', { class: p.ticked ? 'ticked' : '', data: { perk: p.id } }, h('span', { class: 'boxes' }, ...boxes), h('span', { class: 'pk-text' }, p.text, p.text === p.id ? null : h('span', { class: 'muted id' }, ` ${p.id}`)));
    }));
    const items = h('ul', { class: 'items' }, ...m.items.map(i => h('li', { class: i.equipped ? 'eq' : '', data: { item: i.id } },
      h('label', {}, edit ? h('input', { type: 'checkbox', checked: i.equipped, 'aria-label': `${i.name} equipped`, onchange: (e: Event) => io.edit({ type: 'equip', member: m.id, item: i.id, on: (e.target as HTMLInputElement).checked }) })
        : h('span', { class: `pip${i.equipped ? ' on' : ''}`, 'aria-label': i.equipped ? 'equipped' : 'not equipped' }),
      h('b', {}, i.name), h('span', { class: 'tag' }, SLOT[i.slot] ?? i.slot), i.known ? null : h('span', { class: 'muted' }, 'id only')),
      i.rows.length ? h('div', { class: 'it-rows' }, ...i.rows.map(row)) : null)));
    modal.replaceChildren(h('div', { class: 'cm' },
      h('div', { class: 'cm-head' }, crest(m.classId),
        h('div', { class: 'cc-id' }, h('h2', {}, m.name), h('span', { class: 'cc-class' }, `${m.className} · level ${m.level} · ${m.xp}${m.nextXp ? ` / ${m.nextXp}` : ''} XP · ${m.gold} gold · ${m.maxHp} HP`)),
        h('span', { class: 'tag' }, holder), h('span', { class: 'pa-spacer' }),
        btn('Close', () => modal!.close(), 'btn', { 'data-testid': 'modal-close' })),
      !edit ? h('p', { class: 'cm-note' }, view()!.session.phase !== 'camp' ? 'The party is at a table. Characters can be changed in camp.' : `Only ${seat === null ? 'the host' : `${nameOf(seat)} or the host`} can change ${m.name}.`) : null,
      m.known ? null : h('p', { class: 'cm-note warn' }, `The class ${m.classId} is not in the host's import, so this card shows ids only.`),
      h('div', { class: 'cm-body' },
        h('section', { class: 'cm-col cards' }, h('h3', {}, 'Ability cards'), h('div', { class: 'cm-sub' }, handNote, edit ? btn('Save hand', () => io.edit({ type: 'set-hand', member: m.id, cards: [...hand] }), 'btn small primary', { disabled: !dirty || hand.size !== m.handSize, 'data-testid': 'save-hand' }) : null,
          dirty ? btn('Undo', () => { draft.hand = null; refreshModal(); }, 'btn tiny') : null),
        m.problems.length ? h('p', { class: 'cm-note warn' }, m.problems.join(' ')) : null, cardsEl),
        h('section', { class: 'cm-col' }, h('h3', {}, 'Attack modifier deck'),
          h('ul', { class: 'deck' }, ...m.deck.map(d => h('li', {}, h('span', { class: 'n' }, `${d.count}×`), ' ', d.label))),
          m.deckProblems.length ? h('p', { class: 'cm-note warn' }, m.deckProblems.join(' ')) : null,
          h('h3', {}, 'Perks'), h('p', { class: 'muted' }, `${m.perkPoints} to spend · ${m.checks} of 3 checkmarks`), perks),
        h('section', { class: 'cm-col' }, h('h3', {}, 'Items'),
          h('p', { class: 'muted' }, `${m.items.length} owned · ${m.items.filter(i => i.equipped).length} equipped · ${m.smallSlots} small slot${m.smallSlots === 1 ? '' : 's'}`),
          m.itemProblems.length ? h('p', { class: 'cm-note warn' }, m.itemProblems.join(' ')) : null,
          m.items.length ? items : h('p', { class: 'muted' }, 'No items.')))));
    modal.querySelector<HTMLElement>('.cm-body')!.scrollTop = scroll;
  }

  // ---- the table phase: a result card and the chat panel ------------------------------------------------------------
  function tableChrome(result: { result: 'won' | 'lost' | null; title: string } | null) {
    if (!result?.result) { resultCard.hidden = true; return; }
    resultCard.hidden = false;
    resultCard.replaceChildren(
      h('b', {}, `${result.title}: ${result.result === 'won' ? 'won' : 'lost'}`),
      btn('Return to camp', () => io.send({ type: 'return' }), 'btn primary', { 'data-testid': 'return-to-camp' }));
  }

  return {
    /** Opens a character's modal (the bench and the tests use it). */
    open,
    /** The session changed (or the link dropped: null with a message). */
    update(next: SessionInfo<CampView> | null, message?: string) {
      if (next) { info = next; lastInfo = next; receivedAt = Date.now(); notice = ''; } else { info = lastInfo ? { ...lastInfo, error: undefined } : null; notice = message ?? ''; }
      if (!next) { banner(message); return; }
      paint();
    },
    chatLines: (lines: ChatLine[], replace: boolean) => chat.lines(lines, replace),
    /** Camp or table: the camp covers the page in camp; at the table the chat becomes a panel and a finished scenario offers the way back. */
    phase(phase: 'camp' | 'table', table?: { result: 'won' | 'lost' | null; title: string } | null) {
      showing = phase === 'camp';
      root.hidden = !showing;
      if (showing) { resultCard.hidden = true; if (chatSlot) chat.dock(chatSlot); } else { chat.dock(null, true); tableChrome(table ?? null); }
    },
    chat,
    root,
    paint,
  };

  function banner(message?: string) {
    if (!root.hidden && info) {
      const b = root.querySelector('.camp-head');
      b?.querySelector('.link-lost')?.remove();
      if (message) b?.append(h('span', { class: 'tag warn link-lost', role: 'status' }, message));
    } else if (!info) paint();
  }
}
export type CampUi = ReturnType<typeof createCamp>;

// The presence labels count up between snapshots.
setInterval(() => {
  for (const span of Array.from(document.querySelectorAll<HTMLElement>('.camp [data-since]'))) {
    const label = span.textContent!.split(' ')[0];
    span.textContent = `${label} ${ago(Date.now() - Number(span.dataset.since))}`;
  }
}, 1000);
