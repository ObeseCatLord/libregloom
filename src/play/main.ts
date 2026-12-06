// Play an imported scenario at a three-seat table. The host loads the private
// import, owns the journal and sends each seat a filtered view; every seat
// (host included) renders only that view and sends commands back.
import { hexKey, type Hex } from '../hex';
import { browserFetch, loadCatalog, loadContent, NEEDS_IMPORTER } from './content';
import { hostTable, joinTable, playKey, roomOf, seatInvite, tableCode } from './net';
import { conditionNames, createRules, elementNames, type Action, type CardFace, type Condition, type FigureView, type Journal, type PlayView, type SeatMember, type Zone } from './rules';
import { PlayScene, type Pick } from './scene';
import { loadParty } from '../campaign/api';
import '../style.css';
import './play.css';

const $ = <E extends HTMLElement = HTMLElement>(s: string) => document.querySelector<E>(s)!;
type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { aria?: Record<string, string>; data?: Record<string, string> } = {}, ...children: (Child | Child[])[]) {
  const el = document.createElement(tag);
  const { aria, data, ...rest } = props;
  Object.assign(el, rest);
  for (const [k, v] of Object.entries(aria ?? {})) el.setAttribute(`aria-${k}`, v);
  for (const [k, v] of Object.entries(data ?? {})) el.dataset[k] = v;
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}
const nodes = (...list: Child[]) => list.filter((c): c is Node | string => c !== null && c !== undefined && c !== false);
const button = (text: string, onclick: () => void, props: Partial<HTMLButtonElement> & { aria?: Record<string, string> } = {}) => h('button', { textContent: text, onclick, ...props });

const get = browserFetch();
const stage = $('#stage');
const scene = new PlayScene(stage);
Object.assign(window, { playScene: scene, playView: () => view });
const topView = $<HTMLButtonElement>('#top-view');
topView.onclick = () => {
  const top = topView.getAttribute('aria-pressed') !== 'true';
  topView.setAttribute('aria-pressed', String(top));
  scene.setTopView(top);
};

let view: PlayView | null = null;
let submit: (action: Action) => void = () => {};
let isHost = false;
let hostCode = '';
let hostIdentity = '';
// Local, per-seat interface state; never shared.
const ui = {
  picked: [] as number[], lead: null as number | null,
  actor: undefined as string | undefined, inspect: undefined as string | undefined, prop: undefined as string | undefined,
  zones: {} as Record<string, Zone>, attack: { value: '', pierce: '0', mode: '', conditions: new Set<Condition>() }, attackFor: '',
};

// ---- boot ---------------------------------------------------------------------

const params = new URLSearchParams(location.hash.slice(1));
if (params.get('host')) void bootHost(params.get('host')!);
else if (params.get('seat')) bootGuest(params.get('seat')!);
else void lobby();

async function lobby() {
  const panel = $('#lobby');
  panel.hidden = false;
  stage.dataset.ready = 'lobby';
  $('#title').textContent = 'Choose a scenario';
  try {
    const { manifest, index, party: imported } = await loadCatalog(get);
    // The campaign's party (hands, max HP, perk decks) when the party page has
    // one; otherwise the import's party as Digital saved it.
    const loadout = await loadParty().catch(() => null);
    const party = loadout?.members.length
      ? { campaign: loadout.campaign, members: loadout.members.map((m): SeatMember => ({
        classId: m.classId, name: m.name, level: m.level, xp: m.xp, gold: m.gold, ownedCards: [], perks: [],
        handCards: m.hand.map(c => c.id), items: m.items.map(i => i.id), maxHp: m.maxHp, modifiers: m.modifierLabels })) }
      : imported ? { campaign: imported.campaign, members: imported.members as SeatMember[] } : null;
    const old = (manifest.importer ?? 1) < NEEDS_IMPORTER;
    const select = h('select', { id: 'scenario-choice' }, ...index.map(s => new Option(s.title, s.id)));
    const wanted = new URLSearchParams(location.search).get('scenario');
    select.value = wanted && index.some(s => s.id === wanted) ? wanted : index.find(s => /Hidden Tumor/.test(s.title))?.id ?? index[0].id;
    const members = (party?.members ?? []).map((m, i) => h('label', { className: 'check' },
      h('input', { type: 'checkbox', checked: true, value: String(i) }), ` ${m.name} · ${m.classId.replace(/ID$/, '')} ${m.level}`));
    const online = h('input', { type: 'checkbox', id: 'online' });
    panel.replaceChildren(
      h('h2', { textContent: 'Host a scenario' }),
      h('p', { className: 'help', textContent: `Private import · build ${manifest.buildId}${old ? ' · this import is older than the table: run npm run import-digital again' : ''}` }),
      h('label', {}, 'Scenario', select),
      h('fieldset', {}, h('legend', { textContent: party ? `Party · ${party.campaign}` : 'No campaign save imported' }), ...members),
      h('label', { className: 'check' }, online, ' Online (friends on other networks)'),
      button('Host this scenario', () => {
        const chosen = members.map((l, i) => (l.querySelector('input')!.checked ? party!.members[i] : null)).filter(Boolean) as SeatMember[];
        if (!chosen.length) { $('#message').textContent = 'Choose at least one character.'; return; }
        const code = tableCode(online.checked);
        const journal: Journal = { seed: crypto.getRandomValues(new Uint32Array(1))[0], setup: { scenario: select.value, members: chosen.slice(0, 4) }, commands: [] };
        localStorage.setItem(playKey(roomOf(code)), JSON.stringify(journal));
        location.hash = `host=${code}`;
        location.reload();
      }, { className: 'primary' }),
    );
  } catch (error) {
    console.error(error);
    panel.replaceChildren(h('p', { textContent: 'No private import found. Run "npm run import-digital" on a machine with Gloomhaven installed, then reload.' }));
    stage.dataset.ready = 'missing';
  }
}

async function bootHost(code: string) {
  isHost = true;
  hostCode = code;
  const raw = localStorage.getItem(playKey(roomOf(code)));
  if (!raw) { $('#message').textContent = 'This table is not stored in this browser.'; return; }
  const journal = JSON.parse(raw) as Journal;
  const content = await loadContent(get, journal.setup.scenario);
  const rules = createRules(content);
  const history = rules.replay(journal);
  const table = hostTable(code, { seats: journal.setup.members.length, apply: rules.apply, view: rules.view }, history, journal, render,
    identity => { hostIdentity = identity; if (view) show(view); });
  submit = action => table.submit(action);
  Object.assign(window, { playHost: { journal: () => JSON.parse(localStorage.getItem(playKey(roomOf(code)))!) } });
}

function bootGuest(invite: string) {
  try {
    const guest = joinTable<Action, PlayView>(invite, render);
    submit = action => { if (!guest.submit(action)) $('#message').textContent = 'Waiting for the host to confirm the last action…'; };
    $('#message').textContent = 'Connecting to the host…';
  } catch (error) {
    $('#message').textContent = (error as Error).message;
  }
}

function render(next: PlayView | null, message?: string) {
  $('#message').textContent = message ?? (next ? '' : 'Reconnecting…');
  if (!next) return;
  view = next;
  show(next);
}

// ---- derived helpers ---------------------------------------------------------

const me = (v: PlayView) => v.heroes.find(x => x.seat === v.seat);
const figureById = (v: PlayView, id?: string) => v.figures.find(f => f.id === id);
const sideOf = (f: FigureView) => (f.kind === 'monster' ? 'monster' : 'party');
const myTurn = (v: PlayView) => v.current?.kind === 'hero' && v.heroes.find(x => x.id === (v.current as { id: string }).id)?.seat === v.seat;
function canControl(v: PlayView, f: FigureView) {
  return v.seat === 0 || f.kind === 'monster' || f.controller === v.seat;
}
function onTurn(v: PlayView, f: FigureView) {
  const c = v.current;
  if (!c) return false;
  return c.kind === 'hero' ? f.id === c.id || f.owner === c.id : f.kind === 'monster' && f.classId === c.classId;
}
function turnHero(v: PlayView) { return v.current?.kind === 'hero' ? v.heroes.find(x => x.id === (v.current as { id: string }).id) : undefined; }
function usedFaces(v: PlayView) {
  const hero = turnHero(v);
  if (!hero?.plan || !('cards' in hero.plan)) return [];
  const cards = hero.plan.cards;
  return hero.used.map(u => (u.card === 'basic' ? { attack: u.half === 'top' ? 2 : undefined, move: u.half === 'bottom' ? 2 : undefined, range: undefined } : cards.find(c => c.id === u.card)?.[u.half])).filter(Boolean);
}
/** Default attack value for the actor: the played card's Attack, or the monster card's. */
function defaultAttack(v: PlayView, actor: FigureView) {
  if (actor.kind === 'monster' && actor.base) {
    const card = v.monsterClasses.find(c => c.classId === actor.classId)?.card;
    return Math.max(0, actor.base.attack + (onTurn(v, actor) ? card?.deltas.attack ?? 0 : 0));
  }
  const faces = usedFaces(v);
  return [...faces].reverse().find(f => f?.attack !== undefined)?.attack ?? 2;
}
function moveBudget(v: PlayView, actor: FigureView) {
  if (actor.kind === 'monster' && actor.base) {
    const card = v.monsterClasses.find(c => c.classId === actor.classId)?.card;
    return card?.deltas.move === null || card?.deltas.move === undefined ? 0 : Math.max(0, actor.base.move + card.deltas.move);
  }
  return [...usedFaces(v)].reverse().find(f => f?.move !== undefined)?.move ?? 0;
}
/** Hexes reachable on revealed floor within a move budget, around obstacles and enemies. */
function reach(v: PlayView, actor: FigureView, budget: number): Hex[] {
  if (!budget) return [];
  const floor = new Set(v.board.rooms.filter(r => r.revealed).flatMap(r => r.tiles.map(hexKey)));
  for (const p of v.board.props) if (p.kind === 'door' && p.open) floor.add(hexKey(p.hex));
  const blocked = new Set(v.board.props.filter(p => p.kind === 'obstacle').flatMap(p => p.hexes.map(hexKey)));
  const occupied = new Map(v.figures.map(f => [hexKey(f.hex), f]));
  const out: Hex[] = [];
  const seen = new Set([hexKey(actor.hex)]);
  let frontier = [actor.hex];
  for (let d = 1; d <= budget; d++) {
    const next: Hex[] = [];
    for (const hx of frontier) for (const [dq, dr] of [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]]) {
      const n = { q: hx.q + dq, r: hx.r + dr };
      const k = hexKey(n);
      if (seen.has(k) || !floor.has(k) || blocked.has(k)) continue;
      const o = occupied.get(k);
      if (o && sideOf(o) !== sideOf(actor)) continue;
      seen.add(k);
      next.push(n);
      if (!o) out.push(n);
    }
    frontier = next;
  }
  return out;
}

// ---- rendering -----------------------------------------------------------------

function show(v: PlayView) {
  if (ui.actor && !figureById(v, ui.actor)) ui.actor = undefined;
  if (ui.inspect && !figureById(v, ui.inspect)) ui.inspect = undefined;
  // Default actor: your character on your turn.
  const turnFig = v.current?.kind === 'hero' ? figureById(v, v.current.id) : undefined;
  if (turnFig && myTurn(v) && (!ui.actor || !onTurn(v, figureById(v, ui.actor)!))) ui.actor = turnFig.id;
  if (v.current?.kind === 'monster' && ui.actor && !onTurn(v, figureById(v, ui.actor)!)) ui.actor = undefined;
  if (v.phase === 'select') ui.zones = {};
  document.title = `Libregloom · ${v.title}`;
  $('#title').textContent = v.title;
  $('#round').textContent = v.result ? `Scenario ${v.result}` : `Round ${v.round} · ${v.phase === 'select' ? 'choose cards' : `${v.current?.name ?? ''}'s turn`}`;
  const result = $('#result');
  result.hidden = !v.result;
  result.textContent = v.result === 'won' ? 'Scenario won' : v.result === 'lost' ? 'Scenario lost' : '';
  result.className = v.result ?? '';
  showElements(v);
  showOrder(v);
  showSeats(v);
  showYou(v);
  showTurn(v);
  showInspect(v);
  showMonsters(v);
  showParty(v);
  showTray(v);
  showLog(v);
  const actor = figureById(v, ui.actor);
  const budget = actor && onTurn(v, actor) ? moveBudget(v, actor) : 0;
  $('#hint').textContent = actor ? `${actor.label}${budget ? ` · move ${budget}` : ''} · click a hex to move, click an enemy to attack` : '';
  stage.dataset.ready = 'loading';
  void scene.show(v, { actor: ui.actor, target: ui.inspect !== ui.actor ? ui.inspect : undefined, reach: actor && canControl(v, actor) ? reach(v, actor, budget) : [] })
    .then(() => { if (view === v) stage.dataset.ready = 'ready'; });
}

function showElements(v: PlayView) {
  const states = ['inert', 'waning', 'strong'];
  $('#elements').replaceChildren(...elementNames.map(e => {
    const level = v.elements[e];
    return button(e, () => submit({ type: 'element', element: e, level: level ? 0 : 2 }), {
      className: `element ${e} ${states[level]}`, title: `${e}: ${states[level]}. Click to ${level ? 'consume' : 'infuse'}.`,
      aria: { label: `${e}: ${states[level]}` },
    });
  }));
}

function showOrder(v: PlayView) {
  const list = $('#order');
  list.replaceChildren(...v.order.map((e, i) => {
    const next = v.order[i + 1];
    const swap = next && i > v.order.findIndex(x => x.current) && v.phase === 'turns'
      ? button('⇄', () => submit({ type: 'swap-order', index: i, reason: next.initiative === e.initiative ? undefined : 'table ruling' }), {
        className: 'swap', title: next.initiative === e.initiative ? 'Break this tie' : 'Swap (table ruling)', aria: { label: `Swap ${e.name} and ${next.name}` } }) : null;
    return h('li', { className: `${e.kind} ${e.current ? 'current' : ''} ${e.done ? 'done' : ''}` },
      h('span', { className: 'init', textContent: String(e.initiative) }), ` ${e.name}`, swap);
  }));
  list.hidden = !v.order.length;
}

function showSeats(v: PlayView) {
  const panel = $('#seats');
  const parts: Child[] = [];
  if (isHost) {
    const links = v.heroes.map((_, i) => i).filter(i => i > 0).map(i => {
      const online = hostCode.split('.').length > 4;
      const invite = seatInvite(hostCode, i, online ? hostIdentity : undefined);
      const ready = !online || hostIdentity;
      const href = `${location.pathname}#seat=${invite}`;
      return ready ? h('a', { href, target: '_blank', textContent: `Open seat ${i + 1}` }) : h('span', { textContent: `Seat ${i + 1}: waiting for the relay…` });
    });
    parts.push(h('div', { className: 'invites' }, 'Invite: ', ...links.flatMap((l, i) => (i ? [' · ', l] : [l]))));
  }
  const mine = me(v);
  if (!mine) {
    parts.push(h('p', { textContent: `You are seat ${v.seat + 1}. Choose your character:` }),
      h('div', { className: 'claims' }, ...v.heroes.filter(x => x.seat === null || isHost).map(x => button(`Play ${x.name}`, () => submit({ type: 'claim', hero: x.id }), {
        title: `${x.className} level ${x.level}${x.seat !== null ? ` (seat ${x.seat + 1})` : ''}` }))));
  } else if (isHost && v.heroes.some(x => x.seat === null)) {
    parts.push(h('p', { className: 'help', textContent: `Waiting for ${v.heroes.filter(x => x.seat === null).map(x => x.name).join(', ')} to be claimed.` }));
  }
  if (isHost && v.players > 1) {
    // The host can hand a character to any seat, e.g. back to a player who reconnected.
    parts.push(h('details', { className: 'assign' }, h('summary', { textContent: 'Seat assignments' }),
      ...v.heroes.map(x => {
        const pick = h('select', { aria: { label: `Seat for ${x.name}` } },
          h('option', { value: '', textContent: 'nobody', selected: x.seat === null }),
          ...Array.from({ length: v.players }, (_, i) => h('option', { value: String(i), textContent: `seat ${i + 1}`, selected: x.seat === i })));
        pick.onchange = () => { if (pick.value) submit({ type: 'claim', hero: x.id, seat: Number(pick.value) }); };
        return h('label', { className: 'row' }, `${x.name} → `, pick);
      })));
  }
  panel.replaceChildren(...parts.filter(Boolean) as Node[]);
}

function conditionChips(f: FigureView) {
  return f.conditions.length ? h('span', { className: 'conditions' }, ...f.conditions.map(c => h('span', { className: `cond ${c}`, textContent: c }))) : null;
}
function fill(percent: number) {
  const el = h('span', { className: 'fill' });
  el.style.width = `${percent}%`;
  return el;
}
function hpBar(f: { hp: number; maxHp: number }) {
  return h('span', { className: 'hp', aria: { label: `${f.hp} of ${f.maxHp} hit points` } },
    fill(Math.round(100 * f.hp / Math.max(1, f.maxHp))), h('span', { className: 'num', textContent: `${f.hp}/${f.maxHp}` }));
}

function showYou(v: PlayView) {
  const panel = $('#you');
  const x = me(v);
  if (!x) { panel.replaceChildren(); return; }
  const f = figureById(v, x.id);
  const zoneList = (name: 'discard' | 'lost' | 'active') => {
    const cards = x[name];
    return h('details', { className: 'zone' }, h('summary', { textContent: `${name} · ${cards.length}` }),
      ...cards.map(c => h('div', { className: 'zone-card' }, h('span', { textContent: `${c.name} (${c.initiative})` }),
        h('select', { aria: { label: `Move ${c.name}` }, onchange: (e: Event) => {
          const to = (e.target as HTMLSelectElement).value as Zone;
          if (to) submit({ type: 'zone', hero: x.id, card: c.id, to, reason: 'manual card move' });
        } } as Partial<HTMLSelectElement>, new Option('move to…', ''), ...(['hand', 'discard', 'lost', 'active'] as Zone[]).filter(z => z !== name).map(z => new Option(z, z))))));
  };
  panel.replaceChildren(...nodes(
    h('h2', {}, `${x.name} `, h('small', { textContent: `${x.className} ${x.level}` })),
    x.exhausted ? h('p', { className: 'warn', textContent: 'Exhausted' }) : null,
    f ? h('div', { className: 'statline' }, hpBar(f), conditionChips(f)) : null,
    h('div', { className: 'statline' },
      h('span', { textContent: `XP ${x.xp}` }),
      button('+', () => submit({ type: 'xp', hero: x.id, delta: 1 }), { className: 'mini', aria: { label: 'Gain 1 XP' } }),
      button('−', () => submit({ type: 'xp', hero: x.id, delta: -1, reason: 'correction' }), { className: 'mini', aria: { label: 'Lose 1 XP' } }),
      h('span', { textContent: ` · ${x.coins} gold · hand ${x.counts.hand}` }),
      h('span', { className: 'deck', title: `Modifier deck: ${x.modifiers.draw} to draw; discarded ${x.modifiers.discard.join(' ') || 'none'}`, textContent: ` · modifiers ${x.modifiers.draw}/${x.modifiers.draw + x.modifiers.discard.length}${x.modifiers.reshuffle ? ' (reshuffle at round end)' : ''}` })),
    zoneList('discard'), zoneList('lost'), zoneList('active'),
  ));
}

function showTurn(v: PlayView) {
  const panel = $('#turn');
  const parts: Child[] = [];
  if (v.lastDraw) parts.push(h('p', { className: 'draw', textContent: v.lastDraw.text }));
  if (v.proposal) {
    parts.push(h('div', { className: 'proposal' },
      h('p', { textContent: `Seat ${v.proposal.seat + 1} proposes going back to revision ${v.proposal.to}${v.proposal.text ? `: ${v.proposal.text}` : ''}.` }),
      isHost ? button('Accept and restore', () => submit({ type: 'rollback', to: v.proposal!.to }), { className: 'primary' }) : null,
      button('Dismiss', () => submit({ type: 'dismiss' }))));
  }
  if (v.phase === 'select' && !v.result) {
    const waiting = v.heroes.filter(x => !x.exhausted && !x.ready).map(x => x.name);
    parts.push(h('p', { textContent: waiting.length ? `Choosing cards: waiting for ${waiting.join(', ')}.` : 'Revealing…' }));
  }
  const c = v.result ? null : v.current;
  if (c?.kind === 'monster') {
    const cls = v.monsterClasses.find(m => m.classId === c.classId);
    const standees = v.figures.filter(f => f.kind === 'monster' && f.classId === c.classId).sort((a, b) => Number(b.elite) - Number(a.elite) || a.standee - b.standee);
    parts.push(h('h2', { textContent: `${c.name} · ${c.initiative}` }),
      cls?.card ? h('ul', { className: 'card-lines' }, ...cls.card.lines.map(l => h('li', { textContent: l }))) : null,
      h('p', { className: 'help', textContent: 'Elites act first, then by number. Click a standee to act with it, then a hex to move or a character to attack.' }),
      h('div', { className: 'standees' }, ...standees.map(f => button(`${f.elite ? '★ ' : ''}${f.label} · ${f.hp}/${f.maxHp}`, () => { ui.actor = f.id; ui.inspect = f.id; show(v); }, {
        className: ui.actor === f.id ? 'chosen' : '', aria: { label: `Act with ${f.label}` } }))),
      button(`End ${c.name} turn`, () => { ui.actor = undefined; submit({ type: 'end-turn' }); }, { className: 'primary' }));
  } else if (c?.kind === 'hero') {
    const x = turnHero(v)!;
    parts.push(h('h2', { textContent: `${x.name} · ${c.initiative}` }));
    if (x.plan && 'rest' in x.plan) {
      if (myTurn(v) || isHost) {
        if (!x.rested) {
          const choose = h('select', { aria: { label: 'Card to lose' } }, ...x.discard.map(card => new Option(card.name, String(card.id))));
          parts.push(h('p', { textContent: 'Long rest: lose one card from your discard pile, heal 2 and take the rest back.' }), choose,
            button('Lose it and rest', () => submit({ type: 'long-rest', lose: Number(choose.value) }), { className: 'primary' }));
        } else parts.push(button('End turn', () => submit({ type: 'end-turn' }), { className: 'primary' }));
      } else parts.push(h('p', { textContent: `${x.name} is long resting.` }));
    } else if (myTurn(v) || isHost) {
      const plan = x.plan && 'cards' in x.plan ? x.plan.cards : [];
      const zoneFor = (card: CardFace) => {
        const u = x.used.find(e => e.card === card.id);
        const half = u ? card[u.half as 'top' | 'bottom'] : undefined;
        return ui.zones[card.id] ?? (half?.lost ? 'lost' : half?.active ? 'active' : 'discard');
      };
      parts.push(h('p', { className: 'help', textContent: x.used.length === 2 ? 'Both halves played. Resolve them on the board, then end your turn.'
        : 'Play one top half and one bottom half from your two cards (or a basic Attack 2 / Move 2). The cards are in the tray below.' }),
        h('div', { className: 'zones' }, ...plan.map(card => h('label', {}, `${card.name} → `, h('select', { aria: { label: `${card.name} goes to` }, onchange: (e: Event) => { ui.zones[card.id] = (e.target as HTMLSelectElement).value as Zone; } } as Partial<HTMLSelectElement>,
          ...(['discard', 'lost', 'active'] as Zone[]).map(z => { const o = new Option(z, z); o.selected = zoneFor(card) === z; return o; }))))),
        h('div', { className: 'row' },
          x.used.length ? button('Take back last half', () => submit({ type: 'unuse' })) : null,
          button('End turn', () => { const zones: Record<string, Zone> = {}; for (const card of plan) zones[card.id] = zoneFor(card); submit({ type: 'end-turn', zones }); }, { className: 'primary' })));
    } else parts.push(h('p', { textContent: `${x.name} is taking their turn.` }));
  }
  if (isHost && !v.result) {
    const note = h('input', { placeholder: 'Ruling or note…', aria: { label: 'Note' } });
    parts.push(h('div', { className: 'host-tools' },
      h('form', { onsubmit: (e: Event) => { e.preventDefault(); if (note.value.trim()) submit({ type: 'note', text: note.value }); } } as Partial<HTMLFormElement>, note),
      button('Scenario won', () => submit({ type: 'result', result: 'won', reason: 'Declared by the table.' })),
      button('Scenario lost', () => submit({ type: 'result', result: 'lost', reason: 'Declared by the table.' }))));
  } else if (isHost && v.result) parts.push(button('Reopen scenario', () => submit({ type: 'result', result: null })));
  parts.push(h('p', { className: 'objectives', textContent: `Goal: ${v.objectives.win.join('; ') || '—'}${v.objectives.lose.length ? ` · Lose: ${v.objectives.lose.join('; ')}` : ''}` }));
  panel.replaceChildren(...parts.filter(Boolean) as Node[]);
}

function showInspect(v: PlayView) {
  const panel = $('#inspect');
  const prop = v.board.props.find(p => p.id === ui.prop);
  if (prop && !ui.inspect) {
    panel.replaceChildren(...nodes(h('h2', { textContent: `${prop.prefab}` }), h('p', { className: 'help', textContent: `${prop.kind} at ${prop.hex.q},${prop.hex.r}` }),
      prop.kind === 'door' && !prop.open ? button('Open door', () => submit({ type: 'door', prop: prop.id, reason: 'opened by hand' })) : null,
      prop.kind === 'trap' && figureById(v, ui.actor) ? button(`Spring trap on ${figureById(v, ui.actor)!.label}`, () => submit({ type: 'trap', figure: ui.actor!, prop: prop.id })) : null,
      (prop.kind === 'loot' || prop.kind === 'chest') && figureById(v, ui.actor)?.kind === 'hero' ? button(`Loot with ${figureById(v, ui.actor)!.label}`, () => submit({ type: 'loot', figure: ui.actor!, prop: prop.id, reason: 'looted by hand' })) : null));
    return;
  }
  const f = figureById(v, ui.inspect);
  if (!f) { panel.replaceChildren(h('p', { className: 'help', textContent: 'Click a figure to see it, or a door to open it.' })); return; }
  const actor = figureById(v, ui.actor);
  const attackForm = () => {
    if (!actor || actor.id === f.id || sideOf(actor) === sideOf(f) || !canControl(v, actor)) return null;
    const key = `${actor.id}>${f.id}@${v.revision}`;
    if (ui.attackFor !== key.split('@')[0]) {
      ui.attackFor = key.split('@')[0];
      ui.attack = { value: String(defaultAttack(v, actor)), pierce: String(actor.base?.pierce ?? 0), mode: '',
        conditions: new Set((actor.base?.conditions ?? []).filter((c): c is Condition => conditionNames.includes(c as Condition))) };
    }
    const value = h('input', { type: 'number', min: '0', value: ui.attack.value, aria: { label: 'Attack value' }, oninput: () => { ui.attack.value = value.value; } } as Partial<HTMLInputElement>);
    const pierce = h('input', { type: 'number', min: '0', value: ui.attack.pierce, aria: { label: 'Pierce' }, oninput: () => { ui.attack.pierce = pierce.value; } } as Partial<HTMLInputElement>);
    const mode = h('select', { aria: { label: 'Advantage' }, onchange: () => { ui.attack.mode = mode.value; } } as Partial<HTMLSelectElement>,
      new Option('normal draw', ''), new Option('advantage', 'advantage'), new Option('disadvantage', 'disadvantage'));
    mode.value = ui.attack.mode;
    return h('form', { className: 'attack', onsubmit: (e: Event) => {
      e.preventDefault();
      submit({ type: 'attack', attacker: actor.id, target: f.id, value: Number(value.value) || 0, pierce: Number(pierce.value) || 0,
        conditions: [...ui.attack.conditions], ...(mode.value ? { mode: mode.value as 'advantage' | 'disadvantage' } : {}) });
    } } as Partial<HTMLFormElement>,
      h('h3', { textContent: `${actor.label} attacks` }),
      h('div', { className: 'row' }, h('label', {}, 'Attack ', value), h('label', {}, 'Pierce ', pierce), mode),
      h('div', { className: 'conds' }, ...conditionNames.map(c => h('label', { className: 'check' },
        h('input', { type: 'checkbox', checked: ui.attack.conditions.has(c), aria: { label: `Add ${c}` }, onchange: (e: Event) => {
          if ((e.target as HTMLInputElement).checked) ui.attack.conditions.add(c); else ui.attack.conditions.delete(c);
        } } as Partial<HTMLInputElement>), ` ${c}`))),
      h('button', { type: 'submit', className: 'primary', textContent: `Attack ${f.label}` }));
  };
  panel.replaceChildren(...nodes(
    h('h2', { textContent: f.label }),
    h('div', { className: 'statline' }, hpBar(f),
      button('−1', () => submit({ type: 'hp', figure: f.id, delta: -1 }), { className: 'mini', aria: { label: `Damage ${f.label} 1` } }),
      button('+1', () => submit({ type: 'hp', figure: f.id, delta: 1 }), { className: 'mini', aria: { label: `Heal ${f.label} 1` } }),
      f.shield || f.retaliate ? h('span', { textContent: ` shield +${f.shield} · retaliate +${f.retaliate} this round` }) : null),
    f.stats ? h('p', { className: 'help', textContent: f.stats }) : null,
    h('div', { className: 'conds' }, ...conditionNames.map(c => button(c, () => submit({ type: 'condition', figure: f.id, condition: c, on: !f.conditions.includes(c), reason: 'set by hand' }), {
      className: `cond-toggle ${c}`, aria: { pressed: String(f.conditions.includes(c)), label: `${c} on ${f.label}` } }))),
    attackForm(),
  ));
}

function showMonsters(v: PlayView) {
  $('#monsters').replaceChildren(
    ...v.monsterClasses.map(m => h('div', { className: 'monster-class' },
      h('h3', {}, m.name, m.card ? h('span', { className: 'init', textContent: ` ${m.card.initiative}` }) : null),
      h('p', { className: 'help', textContent: `${m.hasNormal ? `Normal: ${m.normal}` : ''}${m.hasElite ? `${m.hasNormal ? ' | ' : ''}Elite: ${m.elite}` : ''}` }),
      m.card ? h('ul', { className: 'card-lines' }, ...m.card.lines.map(l => h('li', { textContent: l }))) : h('p', { className: 'help', textContent: `Deck ${m.draw} cards · discard ${m.discard}` }))),
    h('p', { className: 'help', textContent: `${v.figures.filter(f => f.kind === 'monster').length} monsters on the board${v.hiddenMonsters ? `, ${v.hiddenMonsters} behind closed doors` : ''} · monster level ${v.level} · monster modifiers ${v.monsterModifiers.draw} left` }),
  );
}

function showParty(v: PlayView) {
  $('#party').replaceChildren(...v.heroes.map(x => {
    const f = figureById(v, x.id);
    return h('div', { className: 'party-row' },
      h('strong', { textContent: `${x.name}` }), ` ${x.className} ${x.level} · seat ${x.seat === null ? '—' : x.seat + 1}${x.exhausted ? ' · exhausted' : ''}`,
      f ? h('div', { className: 'statline' }, hpBar(f), conditionChips(f)) : null,
      h('div', { className: 'help', textContent: `hand ${x.counts.hand} · discard ${x.counts.discard} · lost ${x.counts.lost} · active ${x.counts.active} · ${x.xp} XP · ${x.coins} gold${v.phase === 'select' ? (x.ready ? ' · ready' : ' · choosing') : ''}` }));
  }));
}

function faceEl(card: CardFace, opts: { pick?: () => void; picked?: boolean; lead?: boolean; halves?: (half: 'top' | 'bottom') => HTMLElement | null } = {}) {
  const half = (which: 'top' | 'bottom') => {
    const x = card[which];
    const tags = [x.lost ? 'lost' : '', x.active ? `active (${x.active.toLowerCase()})` : ''].filter(Boolean).join(' · ');
    return h('div', { className: `half ${which}` },
      ...x.rows.map(r => h('div', { textContent: r })),
      tags ? h('div', { className: 'tags', textContent: tags }) : null,
      opts.halves?.(which) ?? null);
  };
  const face = h('article', { className: `card-face${opts.picked ? ' picked' : ''}${opts.lead ? ' lead' : ''}`, onclick: opts.pick, aria: opts.pick ? { label: `Select ${card.name}`, pressed: String(Boolean(opts.picked)) } : {}, tabIndex: opts.pick ? 0 : -1 } as Partial<HTMLElement>,
    h('h3', {}, h('span', { className: 'init', textContent: String(card.initiative) }), ` ${card.name}`),
    half('top'), h('hr'), half('bottom'));
  if (opts.pick) {
    // A pickable card behaves as a toggle button.
    const pick = opts.pick;
    face.setAttribute('role', 'button');
    face.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(); } };
  }
  return face;
}

function showTray(v: PlayView) {
  const tray = $('#tray');
  const x = me(v);
  if (!x || x.exhausted || v.result) { tray.replaceChildren(); return; }
  if (v.phase === 'select') {
    const hand = x.hand ?? [];
    if (x.ready && x.plan) {
      const plan = x.plan;
      tray.replaceChildren(h('div', { className: 'tray-bar' },
        h('span', { textContent: 'rest' in plan ? 'You will long rest (initiative 99).' : `Ready: leading with ${plan.cards.find(c => c.id === plan.lead)?.name}.` }),
        button('Change cards', () => submit({ type: 'plan', plan: null }))),
      ...('cards' in plan ? plan.cards.map(c => faceEl(c, { lead: c.id === plan.lead })) : []));
      return;
    }
    ui.picked = ui.picked.filter(id => hand.some(c => c.id === id));
    if (ui.lead !== null && !ui.picked.includes(ui.lead)) ui.lead = ui.picked[0] ?? null;
    const lead = hand.find(c => c.id === ui.lead);
    const bar = h('div', { className: 'tray-bar' },
      h('span', { textContent: ui.picked.length < 2 ? `Choose two cards (${ui.picked.length}/2).` : `Leading with ${lead?.name} (${lead?.initiative}). Click a chosen card again to lead with it or drop it.` }),
      button(`Ready${lead && ui.picked.length === 2 ? ` · initiative ${lead.initiative}` : ''}`, () => {
        submit({ type: 'plan', plan: { cards: [ui.picked[0], ui.picked[1]], lead: ui.lead ?? ui.picked[0] } });
      }, { className: 'primary', disabled: ui.picked.length !== 2 }),
      x.counts.discard >= 2 ? button('Long rest', () => submit({ type: 'plan', plan: { rest: true } })) : null,
      x.counts.discard >= 2 && !x.shortRest ? button('Short rest', () => submit({ type: 'short-rest' })) : null,
      x.shortRest && !x.shortRest.redrawn ? button(`Keep ${x.shortRest.lost.name}: take 1 damage, lose another`, () => submit({ type: 'short-rest', redraw: true })) : null);
    tray.replaceChildren(bar, ...hand.map(c => faceEl(c, {
      picked: ui.picked.includes(c.id), lead: ui.lead === c.id,
      pick: () => {
        if (!ui.picked.includes(c.id)) { ui.picked = [...ui.picked, c.id].slice(-2); if (ui.lead === null || !ui.picked.includes(ui.lead)) ui.lead = c.id; }
        else if (ui.lead !== c.id) ui.lead = c.id;
        else { ui.picked = ui.picked.filter(id => id !== c.id); ui.lead = ui.picked[0] ?? null; }
        showTray(v);
      },
    })));
    return;
  }
  // Turns: show your two cards; on your turn their halves are playable.
  const plan = x.plan;
  if (!plan || 'rest' in plan) { tray.replaceChildren(h('div', { className: 'tray-bar' }, h('span', { textContent: plan ? 'Long resting this round.' : '' }))); return; }
  const mine = myTurn(v);
  const used = x.used;
  const halfButton = (card: CardFace) => (half: 'top' | 'bottom') => {
    if (!mine) return null;
    const done = used.find(u => u.card === card.id && u.half === half);
    const blocked = used.some(u => u.half === half) || used.some(u => u.card === card.id) || used.length >= 2;
    return done ? h('div', { className: 'played', textContent: 'played' })
      : button(`Use ${half}`, () => submit({ type: 'use', card: card.id, half }), { disabled: blocked, className: 'use', aria: { label: `Use ${half} of ${card.name}` } });
  };
  const basics = mine && used.length < 2 ? h('div', { className: 'basics' },
    button('Basic Attack 2 (top)', () => submit({ type: 'use', card: 'basic', half: 'top' }), { disabled: used.some(u => u.half === 'top') }),
    button('Basic Move 2 (bottom)', () => submit({ type: 'use', card: 'basic', half: 'bottom' }), { disabled: used.some(u => u.half === 'bottom') })) : null;
  tray.replaceChildren(h('div', { className: 'tray-bar' }, h('span', { textContent: mine ? 'Your turn.' : `Your cards this round (initiative ${plan.cards.find(c => c.id === plan.lead)?.initiative}).` }), basics),
    ...plan.cards.map(c => faceEl(c, { lead: c.id === plan.lead, halves: halfButton(c) })));
}

function showLog(v: PlayView) {
  const list = $<HTMLOListElement>('#game-log');
  const follow = list.scrollHeight - list.scrollTop - list.clientHeight < 32;
  list.replaceChildren(...v.log.map(entry => h('li', { className: entry.active ? '' : 'undone' },
    h('span', { className: 'log-revision', textContent: String(entry.revision) }),
    h('span', { textContent: entry.text }),
    entry.revision !== v.revision && entry.active ? (isHost
      ? button('Restore', () => submit({ type: 'rollback', to: entry.revision }), { aria: { label: `Restore revision ${entry.revision}` } })
      : button('Propose', () => submit({ type: 'propose', to: entry.revision, text: '' }), { aria: { label: `Propose going back to revision ${entry.revision}` } })) : null)));
  if (follow) list.scrollTop = list.scrollHeight;
  const previous = v.log.filter(e => e.active && e.revision < v.revision).at(-1);
  $('#log-tools').replaceChildren(previous ? (isHost
    ? button('Undo last', () => submit({ type: 'rollback', to: previous.revision }), { title: `Restore revision ${previous.revision}` })
    : button('Ask to undo last', () => submit({ type: 'propose', to: previous.revision, text: 'undo the last action' }))) : '');
}

// ---- board input ---------------------------------------------------------------

scene.onPick = (pick: Pick) => {
  const v = view;
  if (!v) return;
  if (pick.figure) {
    const f = figureById(v, pick.figure)!;
    const actor = figureById(v, ui.actor);
    ui.prop = undefined;
    if (canControl(v, f) && onTurn(v, f) && (!actor || sideOf(actor) === sideOf(f))) ui.actor = f.id;
    else if (!actor && canControl(v, f)) ui.actor = f.id;
    ui.inspect = f.id;
    show(v);
    return;
  }
  const prop = v.board.props.find(p => p.id === pick.prop);
  const actor = figureById(v, ui.actor);
  if (pick.hex && actor && canControl(v, actor) && (!prop || prop.kind !== 'obstacle')) {
    submit({ type: 'move', figure: actor.id, hex: pick.hex });
    return;
  }
  ui.prop = prop?.id;
  ui.inspect = undefined;
  show(v);
};
scene.onDrag = (figure, hex) => {
  if (!view) return;
  const f = figureById(view, figure);
  if (f && canControl(view, f)) submit({ type: 'move', figure, hex });
};
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && view) { ui.actor = undefined; ui.inspect = undefined; ui.prop = undefined; show(view); }
});
