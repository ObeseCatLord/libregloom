// Attack modifier decks, shown as cards and pips: what is left to draw and what has been drawn, for a monster set or a
// character, and the cards an attack drew (advantage shows both draws, a rolling card chains into the next).
import { iconHtml } from '../ui/icons';
import '../ui/icons/pack';
import { readRows } from '../ui/card-text';
import { partEl } from './card-view';
import { h, svgBox } from './dom';
import { BASE_DECK, parseModifier, type Draw } from './rules';

/** What a deck shows of itself: how many cards remain, which, and which have been drawn since the last shuffle. */
export interface DeckView { draw: number; pool: Record<string, number>; discard: string[]; reshuffle: boolean; bless: number; curse: number }

/** The columns every deck has, in the order the printed cards sort; any other card a deck holds follows. */
const ORDER = ['null', '-2', '-1', '+0', '+1', '+2', 'x2', 'bless', 'curse'];
const KNOWN = new Set(BASE_DECK);

/** A card's face: the value large, anything else it does small beneath. */
export function modFace(card: string) {
  const { rolling, value, manual, conditions, infuse } = parseModifier(card);
  const lower = card.toLowerCase();
  const kind = lower === 'bless' ? 'bless' : lower === 'curse' ? 'curse' : value === 'null' ? 'null' : value === 'x2' ? 'x2' : value.startsWith('-') ? 'minus' : value === '+0' ? 'zero' : 'plus';
  const main = kind === 'bless' ? '×2' : kind === 'curse' ? '∅' : value === 'null' ? '∅' : value === 'x2' ? '×2' : value === '+0' ? '0' : value.replace('-', '−');
  const extra = [...conditions, ...infuse, manual].filter(Boolean).join(' ');
  return { kind, main: rolling ? `↻${main === '0' ? '' : main}` : main, extra, rolling, label: card };
}

/** What a card of the attack modifier deck does, for its tooltip (the card's own value; its extras have icons with tooltips of their own). */
export function modTip(card: string): { name: string; text: string } {
  const { rolling, value } = parseModifier(card);
  const lower = card.toLowerCase();
  const roll = rolling ? ' It is a rolling card: its effect applies and you draw another modifier card.' : '';
  if (lower === 'null' || lower === 'curse' || value === 'null') return { name: lower === 'curse' ? 'Curse card' : 'Null card', text: `A drawn null card makes the attack miss: no damage.${lower === 'curse' ? ' A curse card is removed from the deck once drawn.' : ''}${roll}` };
  if (value === 'x2') return { name: lower === 'bless' ? 'Bless card' : 'Double card', text: `Doubles the attack value.${lower === 'bless' ? ' A bless card is removed from the deck once drawn.' : ''}${roll}` };
  const n = Number(value);
  if (n === 0) return { name: '+0 card', text: `The attack value does not change.${roll}` };
  return { name: `${value.replace('-', '−')} card`, text: `${n > 0 ? 'Adds' : 'Subtracts'} ${Math.abs(n)} ${n > 0 ? 'to' : 'from'} the attack value.${roll}` };
}

/**
 * A modifier card as a small symbol chip: its value (the null card is the null set, the double card ×2), then an icon for each
 * condition, element or action it carries, and a mark for a sentence of card text. Every part has a tooltip. `count` shows ×n.
 */
export function modChipEl(label: string, count = 1, className = '') {
  const prose: string[] = [];
  const bare = label.replace(/“([^”]*)”/g, (_, t: string) => { prose.push(t); return ' '; });
  const { rolling, value, conditions, infuse, manual } = parseModifier(bare);
  const lower = bare.trim().toLowerCase();
  const kind = lower === 'bless' ? 'bless' : lower === 'curse' ? 'curse' : value === 'null' ? 'null' : value === 'x2' ? 'x2' : value.startsWith('-') ? 'minus' : value === '+0' ? 'zero' : 'plus';
  const symbol = kind === 'null' || kind === 'curse' ? '∅' : kind === 'x2' || kind === 'bless' ? '×2' : value.replace('-', '−');
  const tip = modTip(bare);
  const ic = (name: string) => { const html = iconHtml(name); return html ? svgBox(html, 'mc-ic') : null; };
  const extras = [
    ...conditions.map(c => { const i = ic(c); if (i) i.dataset.tip = c; return i; }),
    ...infuse.map(e => { const i = ic(e); if (i) i.dataset.tip = e; return i; }),
    ...(manual ? manual.split(/(?<=\d)\s+(?=[A-Za-z])/).filter(m => !prose.includes(m)).flatMap(m => readRows([m]).flatMap(l => l.parts.map(partEl))) : []),
    ...prose.map(t => h('span', { className: 'mc-prose', textContent: '✦', data: { tip: 'prose', tipName: 'Card text', tipText: t } })),
  ];
  return h('span', { className: `mod-chip ${kind}${rolling ? ' roll' : ''} ${className}`.trim(), data: { tip: 'mod', tipName: tip.name, tipText: tip.text }, aria: { label: `${count > 1 ? `${count} × ` : ''}${label}` } },
    rolling ? h('span', { className: 'mc-roll', textContent: '↻', data: { tip: 'rolling', tipName: 'Rolling', tipText: 'Its effect applies, then you draw another modifier card.' } }) : null,
    h('b', { className: 'mc-val', textContent: symbol }), kind === 'curse' || kind === 'bless' ? ic(kind) : null, ...extras,
    count > 1 ? h('sub', { className: 'mc-n', textContent: `×${count}` }) : null);
}

/** One card, as the face the table knows it by. */
export function modCardEl(card: string, extra: { className?: string } = {}) {
  const f = modFace(card);
  const tip = modTip(card);
  return h('span', { className: `mod-card ${f.kind}${f.rolling ? ' roll' : ''} ${extra.className ?? ''}`.trim(), data: { tip: 'mod', tipName: tip.name, tipText: tip.text }, aria: { label: card } }, f.main);
}

const columns = (deck: DeckView) => {
  const seen = new Set([...Object.keys(deck.pool), ...deck.discard]);
  const known = ORDER.filter(c => seen.has(c) || KNOWN.has(c));
  const others = [...seen].filter(c => !ORDER.includes(c)).sort();
  return [...known, ...others];
};

/**
 * The deck as a row of columns, one per card: the card's face, then a filled pip for each still to draw and a ring for each
 * drawn since the last shuffle. Bless and curse show only while the deck holds one.
 */
export function deckPips(deck: DeckView, className = '') {
  const drawn: Record<string, number> = {};
  for (const c of deck.discard) drawn[c] = (drawn[c] ?? 0) + 1;
  const cols = columns(deck).filter(c => (c !== 'bless' && c !== 'curse') || (deck.pool[c] ?? 0) + (drawn[c] ?? 0) > 0);
  const total = deck.draw + deck.discard.length;
  return h('div', { className: `deck-pips ${className}`.trim(), role: 'img', aria: { label: `Modifier deck: ${deck.draw} to draw, ${deck.discard.length} drawn` } },
    ...cols.map(c => {
      const left = deck.pool[c] ?? 0, gone = drawn[c] ?? 0;
      return h('div', { className: `pip-col${left + gone === 0 ? ' none' : ''}`, data: { card: c } },
        modCardEl(c, { className: 'mini' }),
        h('div', { className: 'pips' },
          ...Array.from({ length: left }, () => h('i', { className: 'pip left' })),
          ...Array.from({ length: gone }, () => h('i', { className: 'pip gone' }))),
        h('span', { className: 'pip-n', textContent: String(left) }));
    }),
    h('div', { className: 'pip-sum', textContent: `${deck.draw} of ${total} left${deck.reshuffle ? ' · reshuffles at the end of the round' : ''}` }));
}

/** The pop over an attacker: what the attack drew, which draw it kept, and what that came to. */
export function drawPopEl(d: Draw, targetName: string) {
  const chains = d.cards.map(c => c.split(' then '));
  const kept = Math.max(0, d.cards.indexOf(d.chosen));
  const versus = chains.length > 1;
  const damage = d.damage > 0 ? `${d.damage} damage to ${targetName}` : `no damage to ${targetName}`;
  return h('div', { className: `draw-pop${versus ? ' versus' : ''}`, role: 'status', aria: { label: `Drew ${d.cards.join(' and ')}: ${d.result}, ${damage}` }, data: { testid: 'draw-pop' } },
    h('div', { className: 'draw-rows' }, ...chains.map((chain, i) => h('div', { className: `draw-chain${versus && i === kept ? ' kept' : ''}` },
      ...chain.flatMap((c, j) => [j ? h('span', { className: 'draw-then', textContent: '›' }) : null, modCardEl(c)])))),
    h('div', { className: 'draw-note' }, `${d.value} → `, h('b', { textContent: String(d.result) }), ` · ${damage}`));
}

/**
 * Hovering anything marked data-deck shows that deck as pips in a popover beside it. `resolve` turns the mark ("monster",
 * "hero:h0") into the deck and a title.
 */
export function installDeckHover(resolve: (key: string) => { title: string; deck: DeckView } | null) {
  const pop = h('div', { className: 'deck-pop', role: 'tooltip' });
  pop.hidden = true;
  document.body.append(pop);
  let on: HTMLElement | null = null;
  const hide = () => { on = null; pop.hidden = true; };
  const showFor = (el: HTMLElement) => {
    const got = resolve(el.dataset.deck ?? '');
    if (!got) { hide(); return; }
    on = el;
    pop.replaceChildren(h('div', { className: 'deck-pop-title', textContent: got.title }), deckPips(got.deck));
    pop.hidden = false;
    const r = el.getBoundingClientRect();
    const w = pop.offsetWidth, ht = pop.offsetHeight;
    let left = r.left; let top = r.bottom + 6;
    if (left + w > innerWidth - 8) left = r.right - w;
    if (top + ht > innerHeight - 8) top = r.top - ht - 6;
    pop.style.left = `${Math.max(8, Math.round(left))}px`; pop.style.top = `${Math.max(8, Math.round(top))}px`;
  };
  document.addEventListener('mouseover', e => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-deck]');
    if (el && el !== on) showFor(el); else if (!el && on) hide();
  });
  document.addEventListener('focusin', e => { const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-deck]'); if (el) showFor(el); });
  document.addEventListener('focusout', hide);
  // A redraw replaces the element under the pointer: keep the popover only while its anchor is still on the page.
  new MutationObserver(() => { if (on && !on.isConnected) hide(); }).observe(document.body, { childList: true, subtree: true });
}
