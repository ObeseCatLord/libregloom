// Ability cards drawn like cards: a playing-card frame, the title, a large initiative badge in the middle with the top
// and bottom halves either side of it, an icon and a number for each action, conditions and elements inline (a consume is
// the element crossed out), a burn mark on halves that are lost, a persistent mark on halves that stay, and XP pips.
// `list` is the compact row of the hand list; `full` is the card itself (hover, the committed cards, the monster's card).
import { consumeHtml, iconHtml } from '../ui/icons';
import '../ui/icons/pack';
import { glossOf } from '../ui/glossary';
import { readRows, type Line, type Part } from '../ui/card-text';
import { h, svgBox, type Child } from './dom';
import type { CardFace } from './rules';

type Half = CardFace['top'];

const icon = (name: string) => svgBox(iconHtml(name) ?? '', 'gc-ic');

/** One part of a line: icon and value, the crossed-out element of a consume, or plain text. */
function partEl(p: Part): Child {
  if (p.kind === 'icon') {
    const ic = iconHtml(p.icon);
    return ic ? h('span', { className: `gc-part ${p.value !== undefined ? 'valued' : ''}`, ...(glossOf(p.icon) ? { data: { tip: p.icon } } : { title: p.icon }), aria: { label: `${glossOf(p.icon)?.name ?? p.icon}${p.value ? ` ${p.value}` : ''}` } }, svgBox(ic, 'gc-ic'), p.value !== undefined ? h('span', { className: 'gc-val', textContent: p.value }) : null)
      : h('span', { className: 'gc-text', textContent: `${p.icon}${p.value ? ` ${p.value}` : ''}` });
  }
  if (p.kind === 'consume') return h('span', { className: 'gc-part consume', data: { tip: 'consume' }, aria: { label: `Consume ${p.elements.join(' or ')}` } }, ...p.elements.map((e, i) => [i ? h('span', { className: 'gc-or', textContent: '/' }) : null, svgBox(consumeHtml(e), 'gc-ic')]).flat(), h('span', { className: 'gc-colon', textContent: ':' }));
  if (p.kind === 'infuse') return h('span', { className: 'gc-part infuse', data: { tip: 'infuse' }, aria: { label: `Infuse ${p.element}` } }, svgBox(iconHtml(p.element) ?? '', 'gc-ic'), h('span', { className: 'gc-plus', textContent: '+' }));
  return h('span', { className: 'gc-text', textContent: p.text });
}
export const lineEl = (line: Line) => h('div', { className: 'gc-line' }, ...line.parts.map(partEl));

function halfEl(which: 'top' | 'bottom', half: Half, use: Child, state: string | null = null) {
  const lines = readRows(half.rows);
  const marks = [
    half.xp ? h('span', { className: 'gc-pips', data: { tip: 'xp' }, aria: { label: `${half.xp} XP` } }, ...Array.from({ length: half.xp }, () => h('i', { className: 'gc-pip' }))) : null,
    half.active ? h('span', { className: 'gc-mark persist', data: { tip: 'persistent' }, aria: { label: `Stays in play: ${half.active}` } }, icon('persistent'), /^persistent$/i.test(half.active) ? null : h('b', { textContent: half.active.toLowerCase() })) : null,
    half.lost ? h('span', { className: 'gc-mark burn', data: { tip: 'lost' }, aria: { label: 'Lost when played' } }, icon('lost')) : null,
  ].filter(Boolean) as Child[];
  return h('section', { className: `gc-half ${which}${half.lost ? ' lost' : ''}${half.active ? ' persists' : ''}${state === 'ready' ? ' playable' : ''}`, aria: { label: `${which === 'top' ? 'Top' : 'Bottom'} action: ${half.rows.join(' ')}` } },
    h('div', { className: 'gc-body' },
      h('div', { className: 'gc-lines' }, ...(lines.length ? lines.map(lineEl) : [h('div', { className: 'gc-line empty', textContent: '—' })])),
      marks.length ? h('div', { className: 'gc-marks' }, ...marks) : null),
    use ? h('div', { className: 'gc-foot' }, use) : null);
}

export interface CardOptions {
  size: 'list' | 'full';
  picked?: boolean; lead?: boolean;
  /** The whole card is a button (picking cards). */
  pick?: () => void;
  /** A half is a button (playing it): its state, and what clicking does. */
  half?: (which: 'top' | 'bottom') => { state: 'ready' | 'played' | 'blocked'; use?: () => void } | null;
  /** The table's basic action in place of this half (Attack 2 for a top, Move 2 for a bottom): a strip on the half you can pick. */
  basic?: (which: 'top' | 'bottom') => { state: 'ready' | 'played' | 'blocked'; use?: () => void } | null;
  /** Marks the card as the one being previewed larger. */
  extra?: string;
}

/** A card, as the table draws every one of them. */
export function cardEl(card: CardFace, o: CardOptions): HTMLElement {
  const classes = `gcard ${o.size}${o.picked ? ' picked' : ''}${o.lead ? ' lead' : ''}${o.extra ? ` ${o.extra}` : ''}`;
  const badge = h('span', { className: 'gc-badge', data: { tip: 'initiative' }, aria: { label: `Initiative ${card.initiative}` } }, h('span', { textContent: String(card.initiative) }));
  const mark = o.lead ? h('span', { className: 'gc-flag lead', textContent: 'LEAD' }) : o.picked ? h('span', { className: 'gc-flag second', textContent: '2ND' }) : null;
  let el: HTMLElement;
  if (o.size === 'list') {
    const strip = (half: Half) => h('span', { className: `gc-strip${half.lost ? ' lost' : ''}` },
      ...readRows(half.rows).flatMap(l => l.parts.map(partEl)),
      half.xp || half.lost ? h('span', { className: 'gc-tail' },
        half.xp ? h('span', { className: 'gc-pips', data: { tip: 'xp' }, aria: { label: `${half.xp} XP` } }, ...Array.from({ length: half.xp }, () => h('i', { className: 'gc-pip' }))) : null,
        half.lost ? h('span', { className: 'gc-mark burn', data: { tip: 'lost' }, aria: { label: 'Lost when played' } }, icon('lost')) : null) : null);
    el = h('article', { className: classes, aria: o.pick ? { label: `Select ${card.name}, initiative ${card.initiative}`, pressed: String(Boolean(o.picked)) } : {} },
      badge, h('div', { className: 'gc-rowbody' }, h('h3', { className: 'gc-title', textContent: card.name }), strip(card.top), strip(card.bottom)), mark);
  } else {
    const use = (which: 'top' | 'bottom') => {
      const st = o.half?.(which);
      if (!st) return null;
      const btn = h('button', { type: 'button', className: `gc-use ${st.state}`, disabled: st.state !== 'ready', aria: { label: `Use ${which} of ${card.name}` },
        onclick: (e: Event) => { e.stopPropagation(); st.use?.(); } } as Partial<HTMLButtonElement>,
        h('span', { textContent: st.state === 'played' ? 'played' : `play ${which}` }));
      return btn;
    };
    const strip = (which: 'top' | 'bottom') => {
      const st = o.basic?.(which);
      if (!st) return null;
      const label = which === 'top' ? 'Attack 2' : 'Move 2';
      return h('button', { type: 'button', className: `gc-basic ${which} ${st.state}`, disabled: st.state !== 'ready', data: { tip: 'basic' }, aria: { label: `Basic ${label} instead of the ${which}` },
        onclick: (e: Event) => { e.stopPropagation(); st.use?.(); } } as Partial<HTMLButtonElement>,
        h('span', { className: 'gc-basic-tag', textContent: 'basic' }), svgBox(iconHtml(which === 'top' ? 'attack' : 'move') ?? '', 'gc-ic'), h('span', { className: 'gc-val', textContent: '2' }));
    };
    el = h('article', { className: classes, aria: o.pick ? { label: `Select ${card.name}`, pressed: String(Boolean(o.picked)) } : {} },
      h('header', { className: 'gc-head' }, h('h3', { className: 'gc-title', textContent: card.name })),
      halfEl('top', card.top, use('top'), o.half?.('top')?.state ?? null),
      h('div', { className: 'gc-band' }, strip('top'), badge, strip('bottom')),
      halfEl('bottom', card.bottom, use('bottom'), o.half?.('bottom')?.state ?? null), mark);
  }
  // A playable half is itself a button: clicking anywhere on it plays it (the Use button is the same click, for the keyboard).
  if (o.half && o.size === 'full') el.addEventListener('click', e => (e.target as Element).closest<HTMLElement>('.gc-half.playable')?.querySelector<HTMLButtonElement>('.gc-use.ready')?.click());
  if (o.pick) {
    const pick = o.pick;
    el.onclick = pick;
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(); } };
  }
  return el;
}

/** A monster group's ability card for this round, drawn like the heroes' cards: the initiative badge and its lines (no halves). */
export function monsterCardEl(title: string, card: { initiative: number; lines: string[] }, size: 'full' | 'mini' = 'full'): HTMLElement {
  const lines = readRows(card.lines.filter(l => l !== '(no card data)'));
  return h('article', { className: `gcard monster ${size}`, aria: { label: `${title}: ability card, initiative ${card.initiative}` } },
    h('header', { className: 'gc-head' }, h('h3', { className: 'gc-title', textContent: title })),
    h('section', { className: 'gc-half top monster-lines' }, h('div', { className: 'gc-lines' }, ...(lines.length ? lines.map(lineEl) : [h('div', { className: 'gc-line empty', textContent: '—' })]))),
    h('span', { className: 'gc-badge', data: { tip: 'initiative' }, aria: { label: `Initiative ${card.initiative}` } }, h('span', { textContent: String(card.initiative) })));
}

/**
 * With the cards locked in, hovering a half you can play shows what you would be locking into: the half under the pointer
 * lights, the same half of the other card (and the other half of this card) dims, and the opposite half of the other card lights,
 * since that is the one that goes with it. A basic strip (in the band between the halves) lights only itself.
 */
export function linkHalves(root: HTMLElement) {
  const classes = ['hl-self', 'hl-lit', 'hl-dim'];
  const clear = () => root.querySelectorAll('.gc-half, .gc-basic').forEach(n => n.classList.remove(...classes));
  root.addEventListener('mouseout', e => { if (!(e.relatedTarget instanceof Node) || !root.contains(e.relatedTarget)) clear(); });
  root.addEventListener('mouseover', e => {
    const target = e.target as Element;
    clear();
    const basic = target.closest<HTMLElement>('.gc-basic:not(:disabled)');
    if (basic) { basic.classList.add('hl-self'); return; }
    if (target.closest('.gc-basic')) return;
    const half = target.closest<HTMLElement>('.gc-half.playable');
    if (!half) return;
    const which = half.classList.contains('top') ? 'top' : 'bottom';
    const mine = half.closest<HTMLElement>('.gcard');
    const other = which === 'top' ? 'bottom' : 'top';
    root.querySelectorAll<HTMLElement>('.gcard.full').forEach(card => {
      const same = card.querySelector<HTMLElement>(`.gc-half.${which}`);
      const opposite = card.querySelector<HTMLElement>(`.gc-half.${other}`);
      if (card === mine) { same?.classList.add('hl-self'); opposite?.classList.add('hl-dim'); } else { same?.classList.add('hl-dim'); opposite?.classList.add('hl-lit'); }
    });
  });
}
