// The character's modal: a figure on a turntable inside a paper doll of equip slots, an inventory to drag items from,
// the attack modifier deck as rows of pips, a shelf of active perks to drag perk tiles onto, and the hand as a strip
// of cards to fill and rearrange. Everything draggable also works by click or keyboard. It draws one member as the
// host sent it (src/camp/view.ts) and sends campaign edits; the layout is fixed so a change never moves what you are
// pointing at.
import type { CampaignAction } from '../campaign/state';
import { cardEl } from '../play/card-view';
import { modChipEl } from '../play/mod-deck';
import { deckDelta, deckRows, isEmptyDelta, type DeckDelta, type DeckGroup } from './deck';
import { btn, crest, h } from './dom';
import { turntable, type Turntable } from './figure';
import { moveCard } from './hand';
import { canApply, canRemove, tiles } from './perks';
import { autoTarget, canEquip, doll, kindLabel, type SlotItem, type Target } from './slots';
import { checkTrack, gmPanel, levelUpPanel } from './level-gm-ui';
import type { CardLine, GmView, ItemLine, MemberView, PerkLine } from './view';

export interface ModalIO { edit(action: CampaignAction): void }
export interface ModalOptions {
  /** May this seat change the character (right seat, camp phase). */
  edit: boolean;
  holder: string;
  /** Why nobody here can change it, when that is so. */
  note: string | null;
  close(): void;
  /** Opens the shop for this character, when the camp has one. */
  shop?: () => void;
  /** The owner or the host may rename; the host's own data for GM mode (absent for everyone else). */
  rename?: boolean;
  gm?: GmView | null;
}

type Drag =
  | { kind: 'card'; id: number; from: 'hand' | 'pool' }
  | { kind: 'item'; id: string; from: 'inv' | 'slot' }
  | { kind: 'perk'; id: string; applied: boolean };

const FLASH_MS = 2600;
const signClass = (label: string) => (/^(null|-)/.test(label) ? 'neg' : /^x2/.test(label) ? 'dbl' : /^\+0/.test(label) ? 'zero' : 'pos');
const GROUP_NAME: Record<DeckGroup, string> = { value: '', element: 'element', condition: 'condition', rolling: 'rolling', other: 'special' };

export function createCharacterModal(io: ModalIO, repaint: () => void) {
  let member = '';
  let hand: number[] | null = null;
  let drag: Drag | null = null;
  let deferred = false;
  let deck: { member: string; rows: { label: string; count: number }[] } | null = null;
  let flash: { member: string; delta: DeckDelta; at: number } | null = null;
  let status = { text: '', warn: false };
  let figure: { classId: string; view: Turntable } | null = null;
  let peek: HTMLElement | null = null;
  let settleIn = 0;
  /** The modal's mode: the character as usual, the level-up choice, or (host only) GM mode. */
  let mode: 'sheet' | 'level' | 'gm' = 'sheet';
  let renaming = false;
  /** What the last fill drew, so a snapshot that changed nothing about this character does not wipe a draft being typed. */
  let lastKey = '';
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  const sayEl = () => document.querySelector<HTMLElement>('.char-modal .cm-status');
  function say(text: string, warn = false) {
    status = { text, warn };
    const el = sayEl();
    if (el) { el.textContent = text; el.classList.toggle('warn', warn); }
  }
  function endDrag() {
    drag = null;
    document.querySelectorAll('.char-modal .drop-ok, .char-modal .drop-no, .char-modal .dragging').forEach(e => e.classList.remove('drop-ok', 'drop-no', 'dragging'));
    document.querySelectorAll<HTMLElement>('.char-modal .why').forEach(e => { e.hidden = true; });
    if (deferred) { deferred = false; repaint(); }
  }
  function startDrag(e: DragEvent, payload: Drag, el: HTMLElement) {
    drag = payload;
    if (e.dataTransfer) { e.dataTransfer.setData('text/plain', JSON.stringify(payload)); e.dataTransfer.effectAllowed = 'move'; }
    el.classList.add('dragging');
    hidePeek();
  }
  /** Makes `el` a place things can be dropped. `verdict` says whether the current drag fits (and why not). */
  function zone(el: HTMLElement, verdict: (d: Drag, e: DragEvent) => string | null | undefined, onDrop: (d: Drag, e: DragEvent) => void) {
    // verdict: undefined = not a thing this zone knows; null = fits; string = does not fit, and why.
    const why = h('span', { class: 'why', role: 'status', hidden: true });
    el.append(why);
    const test = (e: DragEvent) => (drag ? verdict(drag, e) : undefined);
    const over = (e: DragEvent) => {
      const v = test(e);
      if (v === undefined) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = v === null ? 'move' : 'none';
      el.classList.toggle('drop-ok', v === null); el.classList.toggle('drop-no', v !== null);
      why.hidden = v === null; why.textContent = v ?? '';
      if (v !== null) { const r = el.getBoundingClientRect(); why.style.left = `${Math.max(8, Math.min(window.innerWidth - 208, r.left))}px`; why.style.top = `${Math.min(window.innerHeight - 70, r.bottom + 4)}px`; }
      if (v !== null) say(v, true);
    };
    el.addEventListener('dragenter', over); el.addEventListener('dragover', over);
    el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget as Node | null)) { el.classList.remove('drop-ok', 'drop-no'); why.hidden = true; } });
    el.addEventListener('drop', e => {
      const d = drag; const v = d ? verdict(d, e) : undefined;
      el.classList.remove('drop-ok', 'drop-no'); why.hidden = true;
      if (!d || v === undefined) return;
      e.preventDefault(); e.stopPropagation();
      if (v !== null) { say(v, true); return; }
      onDrop(d, e);
    });
    return el;
  }
  function hidePeek() { peek?.remove(); peek = null; }
  function showPeek(from: HTMLElement, c: CardLine) {
    hidePeek();
    const dialog = from.closest('dialog');
    if (!dialog) return;
    const box = (from.closest('.cm-col') ?? from).getBoundingClientRect();
    const at = from.getBoundingClientRect();
    peek = h('div', { class: 'cm-peek', 'aria-hidden': 'true' }, cardEl(c.face, { size: 'full' }));
    dialog.append(peek);
    const w = 236; const left = box.right + 12 + w > window.innerWidth ? box.left - 12 - w : box.right + 12;
    peek.style.left = `${Math.max(8, left)}px`;
    peek.style.top = `${Math.max(8, Math.min(window.innerHeight - 340, at.top - 40))}px`;
  }

  // ---- ability cards ---------------------------------------------------------------------------------------------------
  function cards(m: MemberView, o: ModalOptions, cur: number[]) {
    const byId = new Map(m.cards.map(c => [c.id, c]));
    const inHand = cur.map(id => byId.get(id)).filter((c): c is CardLine => !!c);
    const pool = m.cards.filter(c => !cur.includes(c.id)).sort((a, b) => a.initiative - b.initiative);
    const set = (next: number[]) => { hand = next; repaint(); };
    const change = (card: number, at: number | null) => {
      const r = moveCard(cur, card, at, m.handSize);
      if (r.error) { say(r.error, true); return; }
      set(r.hand);
    };
    const tile = (c: CardLine, where: 'hand' | 'pool', index: number) => {
      const el = h('div', { class: `cm-card ${where}`, tabindex: 0, role: 'button', draggable: o.edit, data: { card: String(c.id), where },
        'aria-label': `${c.name}, initiative ${c.initiative}, ${where === 'hand' ? 'in hand' : 'not in hand'}${o.edit ? (where === 'hand' ? '. Press Enter to put it back, arrow keys to move it' : '. Press Enter to add it to the hand') : ''}`,
        onclick: () => { if (o.edit) change(c.id, where === 'hand' ? null : cur.length); },
        onkeydown: (e: Event) => {
          const k = (e as KeyboardEvent).key;
          if (!o.edit) return;
          if (k === 'Enter' || k === ' ') { e.preventDefault(); change(c.id, where === 'hand' ? null : cur.length); }
          else if (where === 'hand' && (k === 'ArrowUp' || k === 'ArrowLeft')) { e.preventDefault(); if (index > 0) { change(c.id, index - 1); queueMicrotask(() => document.querySelector<HTMLElement>(`.cm-card[data-card="${c.id}"]`)?.focus()); } }
          else if (where === 'hand' && (k === 'ArrowDown' || k === 'ArrowRight')) { e.preventDefault(); if (index < cur.length - 1) { change(c.id, index + 2); queueMicrotask(() => document.querySelector<HTMLElement>(`.cm-card[data-card="${c.id}"]`)?.focus()); } }
        },
        ondragstart: (e: Event) => startDrag(e as DragEvent, { kind: 'card', id: c.id, from: where }, el),
        ondragend: endDrag, onmouseenter: () => { if (!drag) showPeek(el, c); }, onmouseleave: hidePeek, onfocus: () => { if (!drag) showPeek(el, c); }, onblur: hidePeek },
      cardEl(c.face, { size: 'list' }));
      if (o.edit) {
        // A card dropped on a card of the hand goes to its place; on a card of the pool, back out of the hand.
        zone(el, d => (d.kind !== 'card' ? undefined : where === 'hand' ? (d.from === 'pool' && cur.length >= m.handSize ? `The hand is full (${cur.length} of ${m.handSize}). Drag a card out first.` : null) : d.from === 'hand' ? null : undefined),
          d => { if (d.kind === 'card') change(d.id, where === 'hand' ? index : null); });
      }
      return el;
    };
    const handEl = h('div', { class: `cm-hand${cur.length >= m.handSize ? ' full' : ''}`, style: `--rows:${Math.max(1, Math.ceil(m.handSize / 2))}`, 'data-testid': 'hand', 'aria-label': 'Hand' },
      ...inHand.map((c, i) => tile(c, 'hand', i)),
      ...Array.from({ length: Math.max(0, m.handSize - inHand.length) }, (_, i) => h('div', { class: 'cm-card-slot', 'aria-hidden': 'true' }, String(inHand.length + i + 1))));
    const poolEl = h('div', { class: 'cm-pool', 'data-testid': 'pool', 'aria-label': 'Cards not in the hand' }, ...pool.map((c, i) => tile(c, 'pool', i)),
      pool.length ? null : h('p', { class: 'muted cm-empty' }, 'Every card you own is in the hand.'));
    if (o.edit) {
      zone(handEl, d => (d.kind === 'card' ? (d.from === 'pool' && cur.length >= m.handSize ? `The hand is full (${cur.length} of ${m.handSize}). Drag a card out first.` : null) : undefined),
        d => { if (d.kind === 'card') change(d.id, cur.length); });
      zone(poolEl, d => (d.kind === 'card' ? null : undefined), d => { if (d.kind === 'card') change(d.id, null); });
    }
    const saved = m.hand;
    const dirty = cur.length !== saved.length || cur.some((c, i) => c !== saved[i]);
    const handNote = h('span', { class: cur.length === m.handSize ? 'tag good' : 'tag warn', 'data-testid': 'hand-count' }, `${cur.length} of ${m.handSize} in hand`);
    return h('section', { class: 'cm-col cards' },
      h('h3', {}, 'Hand'),
      h('div', { class: 'cm-sub' }, handNote,
        o.edit ? btn('Save hand', () => io.edit({ type: 'set-hand', member: m.id, cards: cur }), 'btn small primary', { disabled: !dirty || cur.length !== m.handSize, 'data-testid': 'save-hand' }) : null,
        dirty ? btn('Undo', () => { hand = null; repaint(); }, 'btn tiny') : null),
      handEl,
      h('h3', {}, 'Ability cards'), poolEl);
  }

  // ---- the deck as pips -------------------------------------------------------------------------------------------------
  function deckPanel(m: MemberView) {
    const prev = deck && deck.member === m.id ? deck.rows : null;
    const next = m.deck.map(d => ({ label: d.label, count: d.count }));
    if (prev) {
      const d = deckDelta(prev, next);
      if (!isEmptyDelta(d)) flash = { member: m.id, delta: d, at: Date.now() };
    }
    deck = { member: m.id, rows: next };
    const live = flash && flash.member === m.id && Date.now() - flash.at < FLASH_MS ? flash : null;
    if (live) settleIn = FLASH_MS - (Date.now() - live.at);
    const labels = [...next];
    if (live) for (const [label, n] of Object.entries(live.delta.removed)) if (!labels.some(l => l.label === label)) labels.push({ label, count: 0 });
    const total = next.reduce((n, d) => n + d.count, 0);
    const rows = deckRows(labels).map(r => {
      const added = live?.delta.added[r.label] ?? 0; const removed = live?.delta.removed[r.label] ?? 0;
      const pips = Array.from({ length: r.count }, (_, i) => h('i', { class: `pip-dot ${signClass(r.label)}${i >= r.count - added ? ' added' : ''}` }));
      const ghosts = Array.from({ length: removed }, () => h('i', { class: 'pip-dot ghost' }));
      return h('li', { class: `deck-row ${r.group}`, data: { label: r.label, count: String(r.count) }, 'aria-label': `${r.count} ${r.label}${GROUP_NAME[r.group] ? ` (${GROUP_NAME[r.group]})` : ''}`, title: `${r.count} × ${r.label}` },
        h('span', { class: 'dk-label' }, modChipEl(r.label)), h('span', { class: 'dk-pips' }, ...pips, ...ghosts));
    });
    return h('div', { class: 'deck-panel', 'data-testid': 'deck' },
      h('div', { class: 'deck-head' }, h('h3', {}, 'Attack modifier deck'), h('span', { class: 'muted', 'data-testid': 'deck-total' }, `${total} cards`)),
      h('ul', { class: 'deck-rows', 'data-keep': 'deck' }, ...rows),
      m.deckProblems.length ? h('p', { class: 'cm-note warn' }, m.deckProblems.join(' ')) : null);
  }

  // ---- perks as a shelf ----------------------------------------------------------------------------------------------------
  function chips(labels: string[], cls: string) {
    const counts = new Map<string, number>();
    for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1);
    return [...counts].map(([label, n]) => modChipEl(label, n, `chip ${cls}`));
  }
  /** A perk's effect as symbols: what it takes out of the deck, an arrow, what it puts in (an effect with no cards in it stays words). The sentence is the tooltip. */
  function perkEffect(p: PerkLine) {
    const op = (kind: 'add' | 'remove') => h('span', { class: `pe-op ${kind}`, textContent: kind === 'add' ? '+' : '−', data: { tip: 'perk-op', tipName: kind === 'add' ? 'Add to the deck' : 'Remove from the deck', tipText: kind === 'add' ? 'These attack modifier cards are shuffled into the character’s deck.' : 'These attack modifier cards are taken out of the character’s deck.' } });
    if (!p.add.length && !p.remove.length) return h('span', { class: 'pk-text pk-words' }, p.text);
    return h('span', { class: 'pk-effect', data: { tip: 'perk', tipName: 'Perk', tipText: p.text }, 'aria-label': p.text },
      ...(p.remove.length ? [p.add.length ? null : op('remove'), h('span', { class: 'pt-out' }, ...chips(p.remove, 'out'))] : []),
      ...(p.remove.length && p.add.length ? [h('span', { class: 'pt-arrow', textContent: '→', data: { tip: 'perk-op', tipName: 'Replace', tipText: p.text } })] : []),
      ...(p.add.length ? [p.remove.length ? null : op('add'), h('span', { class: 'pt-in' }, ...chips(p.add, 'in'))] : []));
  }
  function perkTile(p: PerkLine, applied: boolean, where: 'list' | 'shelf', mayChange: boolean, change: () => void) {
    const el = h('div', { role: 'button', tabindex: 0, class: `perk-tile ${applied ? 'applied' : 'open'} ${where}`, data: { perk: p.id, where }, draggable: mayChange,
      onkeydown: (e: Event) => { const k = (e as KeyboardEvent).key; if (mayChange && (k === 'Enter' || k === ' ')) { e.preventDefault(); change(); } },
      'aria-label': `${p.text}. ${applied ? 'On the shelf' : 'Not applied'}${mayChange ? applied ? '. Press to take it off' : '. Press to put it on the shelf' : ''}`, title: `${p.text}${mayChange ? applied ? ' (click to take off)' : ' (click or drag onto the shelf)' : ''}`,
      onclick: () => { if (mayChange) change(); },
      ondragstart: (e: Event) => startDrag(e as DragEvent, { kind: 'perk', id: p.id, applied }, el), ondragend: endDrag },
    ...(p.remove.length ? [h('span', { class: 'pt-out' }, ...chips(p.remove, 'out'))] : []),
    ...(p.remove.length && p.add.length ? [h('span', { class: 'pt-arrow' }, '→')] : []),
    ...(p.add.length ? [h('span', { class: 'pt-in' }, ...chips(p.add, 'in'))] : []),
    ...(!p.add.length && !p.remove.length ? [h('span', { class: 'pt-text' }, p.text)] : []));
    return el;
  }
  function perksPanel(m: MemberView, o: ModalOptions) {
    const byId = new Map(m.perks.map(p => [p.id, p]));
    const tick = (p: PerkLine) => { const v = canApply(p, m.perkPoints, o.edit); if (!v.ok) { say(v.reason, true); return; } io.edit({ type: 'tick-perk', member: m.id, perk: p.id }); };
    const untick = (p: PerkLine) => { const v = canRemove(p, o.edit); if (!v.ok) { say(v.reason, true); return; } io.edit({ type: 'untick-perk', member: m.id, perk: p.id }); };
    const all = tiles(m.perks);
    const applied = all.filter(t => t.applied);
    const shelf = h('div', { class: 'perk-shelf', 'data-testid': 'perk-shelf', 'aria-label': 'Active perks' },
      ...applied.map(t => perkTile(byId.get(t.perk)!, true, 'shelf', o.edit, () => untick(byId.get(t.perk)!))),
      applied.length ? null : h('span', { class: 'shelf-empty muted' }, 'Drag a perk here to use it'));
    const list = h('ul', { class: 'perk-list', 'data-keep': 'perks', 'data-testid': 'perk-list', 'aria-label': 'Perks' }, ...m.perks.map(p => h('li', { class: `perk-row${p.ticked ? ' ticked' : ''}`, data: { perk: p.id }, 'aria-label': p.text },
      perkEffect(p),
      h('span', { class: 'pk-tiles' }, ...Array.from({ length: p.available }, (_, box) => box < p.ticked
        ? h('span', { class: 'perk-tile placeholder', 'aria-label': `${p.text}, on the shelf`, title: 'On the shelf' }, '✓')
        : perkTile(p, false, 'list', o.edit, () => tick(p)))))));
    if (o.edit) {
      zone(shelf, d => (d.kind === 'perk' ? (d.applied ? null : (() => { const v = canApply(byId.get(d.id)!, m.perkPoints, true); return v.ok ? null : v.reason; })()) : undefined),
        d => { if (d.kind === 'perk' && !d.applied) tick(byId.get(d.id)!); });
      zone(list, d => (d.kind === 'perk' ? (d.applied ? (() => { const v = canRemove(byId.get(d.id)!, true); return v.ok ? null : v.reason; })() : null) : undefined),
        d => { if (d.kind === 'perk' && d.applied) untick(byId.get(d.id)!); });
    }
    return h('div', { class: 'perks-panel' },
      h('div', { class: 'deck-head' }, h('h3', {}, 'Perks'), h('span', { class: 'muted', 'data-testid': 'perk-points' }, `${m.perkPoints} perk mark${m.perkPoints === 1 ? '' : 's'} to spend`)),
      checkTrack(m),
      shelf, list);
  }

  // ---- items: paper doll and inventory ------------------------------------------------------------------------------------
  function itemsPanel(m: MemberView, o: ModalOptions) {
    const asSlot = (i: ItemLine): SlotItem => ({ id: i.id, name: i.name, slot: i.slot });
    const owned = new Map(m.items.map(i => [i.id, i]));
    const worn = m.items.filter(i => i.equipped).map(asSlot);
    const d = doll(worn, m.level);
    const equip = (id: string, on: boolean) => io.edit({ type: 'equip', member: m.id, item: id, on });
    const tryEquip = (id: string, target: Target) => {
      const i = owned.get(id)!;
      const v = canEquip(asSlot(i), worn, m.level, target);
      if (!v.ok) { say(v.reason, true); return; }
      equip(id, true);
    };
    const itemTitle = (i: ItemLine) => `${i.name} (${kindLabel(i.slot)})${i.rows.length ? `\n${i.rows.join('\n')}` : ''}`;
    const slot = (name: string, target: Target, item: SlotItem | null, label: string, extra = '') => {
      const full = item ? owned.get(item.id)! : null;
      const el = h('div', { class: `slot ${extra}${full ? ' filled' : ''}`, data: { slot: target }, tabindex: 0, role: 'button', draggable: !!(full && o.edit),
        'aria-label': full ? `${label} slot: ${full.name}${o.edit ? '. Press Enter to take it off' : ''}` : `${label} slot, empty`, title: full ? itemTitle(full) : `${label} slot`,
        onclick: () => { if (full && o.edit) equip(full.id, false); },
        onkeydown: (e: Event) => { const k = (e as KeyboardEvent).key; if (full && o.edit && (k === 'Enter' || k === ' ')) { e.preventDefault(); equip(full.id, false); } },
        ondragstart: (e: Event) => { if (full) startDrag(e as DragEvent, { kind: 'item', id: full.id, from: 'slot' }, el); }, ondragend: endDrag },
      h('span', { class: 'slot-label' }, name), full ? h('b', { class: 'slot-item' }, full.name) : null);
      if (o.edit) {
        zone(el, dr => (dr.kind === 'item' ? (dr.from === 'slot' ? undefined : (() => { const v = canEquip(asSlot(owned.get(dr.id)!), worn, m.level, target); return v.ok ? null : v.reason; })()) : undefined),
          dr => { if (dr.kind === 'item') tryEquip(dr.id, target); });
      }
      return el;
    };
    const handSlot = (n: 0 | 1) => {
      const it = d.hands[n];
      const two = d.twoHanded && it === d.twoHanded;
      return slot(two ? 'Both hands' : 'Hand', `hand-${n}` as Target, it, 'Hand', two ? `two-handed${n === 1 ? ' echo' : ''}` : '');
    };
    const smalls = d.small.map((it, i) => slot('Small', `small-${i}` as Target, it, 'Small', 'small'));
    const extras = d.extra.map(it => h('div', { class: 'slot filled over', title: 'More equipped than the slots hold.' }, h('span', { class: 'slot-label' }, 'Over'), h('b', { class: 'slot-item' }, it.name)));
    figureSync(m);
    const paper = h('div', { class: 'paperdoll', 'data-testid': 'paperdoll' },
      h('div', { class: 'pd-left' }, slot('Head', 'head', d.head, 'Head'), slot('Body', 'body', d.body, 'Body'), slot('Legs', 'legs', d.legs, 'Legs')),
      h('div', { class: 'pd-figure', 'data-testid': 'figure' }, figure!.view.el),
      h('div', { class: 'pd-right' }, handSlot(0), handSlot(1)),
      h('div', { class: 'pd-small', 'aria-label': `Small items, ${d.small.length} slot${d.small.length === 1 ? '' : 's'} at level ${m.level}` }, ...smalls, ...extras));
    const tileFor = (i: ItemLine) => {
      const may = o.edit;
      const placed = i.equipped;
      const el = h('div', { class: `inv-tile${placed ? ' worn' : ''}`, data: { item: i.id }, tabindex: 0, role: 'button', draggable: may && !placed, title: itemTitle(i),
        'aria-label': `${i.name}, ${kindLabel(i.slot)}${placed ? ', equipped' : ''}${may ? placed ? '. Press Enter to take it off' : '. Press Enter to equip it' : ''}`,
        onclick: () => { if (!may) return; if (placed) equip(i.id, false); else { const t = autoTarget(asSlot(i), worn, m.level); if ('reason' in t) say(t.reason, true); else equip(i.id, true); } },
        onkeydown: (e: Event) => { const k = (e as KeyboardEvent).key; if (may && (k === 'Enter' || k === ' ')) { e.preventDefault(); (el as HTMLElement).click(); } },
        ondragstart: (e: Event) => startDrag(e as DragEvent, { kind: 'item', id: i.id, from: 'inv' }, el), ondragend: endDrag },
      h('b', { class: 'it-name' }, i.name), h('span', { class: 'it-kind' }, kindLabel(i.slot)), placed ? h('span', { class: 'it-worn' }, 'worn') : null, i.count > 1 ? h('span', { class: 'it-count' }, `×${i.count}`) : null);
      return el;
    };
    const inv = h('div', { class: 'inventory', 'data-keep': 'inventory', 'data-testid': 'inventory', 'aria-label': 'Items you own' }, ...m.items.map(tileFor),
      m.items.length ? null : h('p', { class: 'muted cm-empty' }, 'No items.'));
    if (o.edit) zone(inv, d2 => (d2.kind === 'item' ? (d2.from === 'slot' ? null : undefined) : undefined), d2 => { if (d2.kind === 'item') equip(d2.id, false); });
    return h('section', { class: 'cm-col things' },
      paper,
      h('div', { class: 'deck-head' }, h('h3', {}, 'Items'), o.shop ? btn('Shop', o.shop, 'btn tiny', { 'data-testid': 'modal-shop' }) : null, h('span', { class: 'muted' }, `${m.items.length} owned · ${m.items.filter(i => i.equipped).length} worn · ${m.smallSlots} small slot${m.smallSlots === 1 ? '' : 's'}`)),
      m.itemProblems.length ? h('p', { class: 'cm-note warn' }, m.itemProblems.join(' ')) : null,
      inv);
  }
  function figureSync(m: MemberView) {
    if (figure?.classId === m.classId && figure.view.el) return;
    figure?.view.dispose();
    figure = { classId: m.classId, view: turntable(m.classId, 170, 230) };
  }

  // ---- the whole modal -----------------------------------------------------------------------------------------------
  return {
    /** The hand is being dragged or a drop is in flight: the screen should wait. */
    busy(): boolean { if (drag) { deferred = true; return true; } return false; },
    reset() { clearTimeout(settleTimer); member = ''; mode = 'sheet'; renaming = false; lastKey = ''; hand = null; deck = null; flash = null; status = { text: '', warn: false }; figure?.view.dispose(); figure = null; hidePeek(); drag = null; },
    /** The pips of a perk change fade by themselves; this says when the last one is done (for a repaint). */
    flashLeft: () => (flash ? Math.max(0, FLASH_MS - (Date.now() - flash.at)) : 0),
    fill(dialog: HTMLElement, m: MemberView, o: ModalOptions) {
      const keep = new Map(Array.from(dialog.querySelectorAll<HTMLElement>("[data-keep]")).map(e => [e.dataset.keep!, e.scrollTop]));
      if (member !== m.id) { member = m.id; hand = null; deck = null; flash = null; status = { text: '', warn: false }; }
      if (!hand || (hand.length === 0 && m.hand.length)) hand = [...m.hand];
      // A saved hand that changed under us (another seat) wins over a draft that was never edited.
      const cur = hand.filter(id => m.cards.some(c => c.id === id));
      hidePeek();
      const key = JSON.stringify([m, o.edit, Boolean(o.gm), mode, renaming]);
      if (key === lastKey && dialog.firstChild && (mode !== 'sheet' || renaming)) return;
      lastKey = key;
      if (mode === 'level' && !(m.levelUp?.ok && o.edit)) mode = 'sheet';
      if (mode === 'gm' && !o.gm) mode = 'sheet';
      const back = () => { mode = 'sheet'; lastKey = ''; repaint(); };
      const modeIO = { edit: (a: CampaignAction) => io.edit(a), done: back, say };
      const nameInput = h('input', { type: 'text', maxLength: 40, value: m.name, 'aria-label': 'Name', 'data-testid': 'rename-input' });
      const doRename = () => { const v = nameInput.value.replace(/\s+/g, ' ').trim(); renaming = false; if (v && v !== m.name) io.edit({ type: 'rename', member: m.id, name: v }); else repaint(); };
      nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doRename(); } else if (e.key === 'Escape') { e.stopPropagation(); renaming = false; repaint(); } });
      const title = renaming && o.rename
        ? h('div', { class: 'rename-row' }, nameInput, btn('Save', doRename, 'btn tiny primary', { 'data-testid': 'rename-save' }), btn('Cancel', () => { renaming = false; repaint(); }, 'btn tiny'))
        : h('div', { class: 'rename-row' }, h('h2', {}, m.name), o.rename ? btn('Rename', () => { renaming = true; repaint(); queueMicrotask(() => document.querySelector<HTMLInputElement>('[data-testid="rename-input"]')?.focus()); }, 'btn tiny', { 'data-testid': 'rename', 'aria-label': `Rename ${m.name}` }) : null);
      const lu = m.levelUp;
      const body = mode === 'level' ? levelUpPanel(m, modeIO, o.edit)
        : mode === 'gm' && o.gm ? gmPanel(m, o.gm, modeIO)
          : h('div', { class: 'cm-body' }, cards(m, o, cur), h('section', { class: 'cm-col mid' }, deckPanel(m), perksPanel(m, o)), itemsPanel(m, o));
      dialog.replaceChildren(h('div', { class: 'cm' },
        h('div', { class: 'cm-head' }, crest(m.classId),
          h('div', { class: 'cc-id' }, title, h('span', { class: 'cc-class' }, `${m.className} · level ${m.level} · ${m.xp}${m.nextXp ? ` / ${m.nextXp}` : ''} XP · ${m.gold} gold · ${m.maxHp} HP`)),
          h('span', { class: 'tag' }, o.holder),
          lu?.ok && o.edit ? btn(`Level up to ${lu.newLevel}`, () => { mode = mode === 'level' ? 'sheet' : 'level'; repaint(); }, `btn small${mode === 'level' ? '' : ' primary'} level-up`, { 'data-testid': 'level-up' }) : null,
          lu && !lu.ok && lu.reason ? h('span', { class: 'tag', title: lu.reason, 'data-testid': 'level-need' }, m.nextXp ? `${Math.max(0, m.nextXp - m.xp)} XP to level ${m.level + 1}` : '') : null,
          h('span', { class: 'pa-spacer' }),
          o.gm ? btn('GM mode', () => { mode = mode === 'gm' ? 'sheet' : 'gm'; repaint(); }, `btn small${mode === 'gm' ? ' on' : ''}`, { 'data-testid': 'gm-mode', 'aria-pressed': String(mode === 'gm') }) : null,
          btn('Close', o.close, 'btn', { 'data-testid': 'modal-close' })),
        o.note ? h('p', { class: 'cm-note' }, o.note) : null,
        m.known ? null : h('p', { class: 'cm-note warn' }, `The class ${m.classId} is not in the host's import, so this card shows ids only.`),
        m.problems.length ? h('p', { class: 'cm-note warn' }, m.problems.join(' ')) : null,
        body,
        h('p', { class: `cm-status${status.warn ? ' warn' : ''}`, role: 'status' }, status.text || (o.edit ? 'Drag cards, perks and items, or click them.' : ''))));
      clearTimeout(settleTimer);
      if (settleIn > 0) {
        const left = settleIn; settleIn = 0;
        settleTimer = setTimeout(() => dialog.querySelectorAll('.pip-dot.added, .pip-dot.ghost').forEach(e => e.classList.add('settled')), left);
      }
      for (const [k, top] of keep) { const el = dialog.querySelector<HTMLElement>(`[data-keep="${k}"]`); if (el) el.scrollTop = top; }
    },
  };
}
