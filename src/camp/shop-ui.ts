// The camp's shop: a dialog where a character buys from the supply and sells what they own. It draws what the host sent
// (the shop in src/camp/view.ts and each character's items) and sends `buy` and `sell`; the prices and the supply are
// the host's, so nothing here decides them. A bought item lands in the character's items, where the character's modal
// equips it as before. Item text is whatever the import says, drawn the way the table draws card lines.
import type { CampaignAction } from '../campaign/state';
import { lineEl } from '../play/card-view';
import { readRows } from '../ui/card-text';
import { btn, crest, h } from './dom';
import { FILTERS, canBuy, matches, type ShopFilter, type ShopItem } from './shop';
import { kindLabel } from './slots';
import type { CampView, ItemLine, MemberView } from './view';

export interface ShopHost {
  view(): CampView | null;
  /** May this seat change the character (right seat, camp phase). */
  mayEdit(m: MemberView): boolean;
  /** Why not, when it may not. */
  whyNot(m: MemberView): string;
  /** Opens the character's own modal (to equip what was bought). */
  openCharacter(id: string): void;
}

export function createShop(io: { edit(action: CampaignAction): void }, host: ShopHost) {
  let dialog: HTMLDialogElement | null = null;
  let who = '';
  let filter: ShopFilter = 'all';
  let said: { text: string; member: string } | null = null;

  const shoppers = (v: CampView) => v.members.filter(m => !m.retired && (host.mayEdit(m) || v.session.assign[m.id] !== undefined));
  const itemFace = (rows: string[]) => h('div', { class: 'sh-lines' }, ...readRows(rows).map(lineEl));

  function stockCard(item: ShopItem, m: MemberView, may: boolean) {
    const v = canBuy(item, m, item.id);
    const blocked = !may ? host.whyNot(m) : v.ok ? '' : v.reason;
    const short = may && !v.ok && m.gold < item.cost && !m.items.some(i => i.id === item.id);
    return h('article', { class: `sh-card${blocked ? ' blocked' : ''}`, data: { item: item.id }, 'aria-label': `${item.name}, ${kindLabel(item.slot)}, ${item.cost} gold` },
      h('div', { class: 'sh-head' }, h('b', { class: 'sh-name' }, item.name), h('span', { class: 'sh-no', title: 'Item number' }, item.no)),
      h('div', { class: 'sh-kind' }, kindLabel(item.slot), item.left < item.total ? h('span', { class: 'muted', title: `${item.total - item.left} of ${item.total} copies are held` }, ` · ${item.left} of ${item.total} left`) : h('span', { class: 'muted' }, ` · ${item.total} in the box`)),
      itemFace(item.rows),
      h('div', { class: 'sh-foot' },
        h('span', { class: `sh-cost${short ? ' short' : ''}`, title: 'Price' }, h('b', {}, String(item.cost)), ' gold'),
        h('span', { class: 'pa-spacer' }),
        h('button', { type: 'button', class: 'btn small primary', 'data-testid': `buy-${item.id}`, disabled: Boolean(blocked), title: blocked || `Buy for ${item.cost} gold`,
          onclick: () => { said = { member: m.id, text: `${m.name} bought ${item.name} for ${item.cost} gold. It is in ${m.name}’s items, ready to equip.` }; io.edit({ type: 'buy', member: m.id, item: item.id }); } }, 'Buy')));
  }

  function ownedRow(i: ItemLine, m: MemberView, may: boolean) {
    return h('li', { class: 'sh-own', data: { item: i.id } },
      h('div', { class: 'sh-own-main' }, h('b', {}, i.name), h('span', { class: 'muted' }, ` ${kindLabel(i.slot)}${i.equipped ? ' · worn' : ''}`)),
      h('button', { type: 'button', class: 'btn tiny', 'data-testid': `sell-${i.id}`, disabled: !may || !i.known, title: !may ? host.whyNot(m) : `Sell for ${i.sell} gold (half the price, rounded down)`,
        onclick: () => { said = { member: m.id, text: `${m.name} sold ${i.name} for ${i.sell} gold. It is back in the supply.` }; io.edit({ type: 'sell', member: m.id, item: i.id }); } }, `Sell ${i.sell}`));
  }

  function fill() {
    const v = host.view();
    if (!dialog || !v?.shop) { if (dialog?.open) dialog.close(); return; }
    const people = shoppers(v);
    if (!people.some(m => m.id === who)) who = people[0]?.id ?? '';
    const m = people.find(x => x.id === who);
    const keep = dialog.querySelector<HTMLElement>('.sh-stock')?.scrollTop ?? 0;
    const may = !!m && host.mayEdit(m);
    const stock = v.shop.items.filter(i => matches(i, filter));
    const counts = new Map(FILTERS.map(f => [f.id, v.shop!.items.filter(i => matches(i, f.id)).length]));
    const note = !m ? 'Nobody has a character yet. Give a character to a player in the camp first.'
      : !may ? host.whyNot(m) : v.session.phase !== 'camp' ? 'The party is at a table.' : (said?.member === m.id ? said.text : 'Buy from the supply, or sell what you own for half its price (rounded down).');
    dialog.replaceChildren(h('div', { class: 'cm shop' },
      h('div', { class: 'cm-head' }, m ? crest(m.classId) : null,
        h('div', { class: 'cc-id' }, h('h2', {}, 'The shop'), h('span', { class: 'cc-class', 'data-testid': 'shop-prosperity' }, `Prosperity ${v.shop.prosperity} · ${v.shop.items.length} items in the supply`)),
        h('span', { class: 'pa-spacer' }), btn('Close', () => dialog!.close(), 'btn', { 'data-testid': 'shop-close' })),
      h('div', { class: 'sh-people', role: 'tablist', 'aria-label': 'Who is shopping' },
        ...people.map(p => h('button', { type: 'button', role: 'tab', class: `sh-person${p.id === who ? ' on' : ''}`, 'aria-selected': String(p.id === who), data: { member: p.id },
          onclick: () => { who = p.id; said = null; fill(); } }, h('b', {}, p.name), h('span', { class: 'muted' }, ` ${p.className} · `), h('span', { class: 'sh-gold' }, `${p.gold} gold`)))),
      h('div', { class: 'sh-body' },
        h('section', { class: 'sh-main', 'aria-label': 'Supply' },
          h('div', { class: 'sh-filters', role: 'group', 'aria-label': 'Kind of item' },
            ...FILTERS.map(f => h('button', { type: 'button', class: `sh-filter${f.id === filter ? ' on' : ''}`, 'aria-pressed': String(f.id === filter), disabled: !counts.get(f.id),
              onclick: () => { filter = f.id; fill(); } }, `${f.label} ${counts.get(f.id) ?? 0}`))),
          h('div', { class: 'sh-stock', 'data-testid': 'shop-stock' }, ...(m ? stock.map(i => stockCard(i, m, may)) : []),
            stock.length ? null : h('p', { class: 'muted sh-empty' }, 'Nothing of this kind is in the supply.'))),
        h('aside', { class: 'sh-side', 'aria-label': 'Items owned' },
          h('div', { class: 'deck-head' }, h('h3', {}, m ? `${m.name}’s items` : 'Items'), h('span', { class: 'muted' }, m ? `${m.items.length} owned` : '')),
          h('ul', { class: 'sh-owned', 'data-testid': 'shop-owned' }, ...(m ? m.items.map(i => ownedRow(i, m, may)) : []),
            m && !m.items.length ? h('li', { class: 'muted sh-empty' }, 'No items yet.') : null),
          m ? btn(`Open ${m.name} to equip`, () => { dialog!.close(); host.openCharacter(m.id); }, 'btn small', { 'data-testid': 'shop-open-character' }) : null,
          h('p', { class: 'muted sh-note' }, v.shop.note))),
      h('p', { class: 'cm-status', role: 'status', 'data-testid': 'shop-status' }, note)));
    const el = dialog.querySelector<HTMLElement>('.sh-stock');
    if (el) el.scrollTop = keep;
  }

  return {
    /** Opens the shop for a character (or the first one the seat may shop for). */
    open(member?: string) {
      if (!dialog) {
        dialog = h('dialog', { class: 'camp-dialog shop-modal', 'aria-label': 'Shop' });
        dialog.addEventListener('click', e => { if (e.target === dialog) dialog!.close(); });
        dialog.addEventListener('close', () => { said = null; });
        document.body.append(dialog);
      }
      if (member) who = member;
      said = null;
      fill();
      if (!dialog.open) dialog.showModal();
    },
    /** The camp changed: the stock, prices and purses are redrawn if the shop is open. */
    refresh() { if (dialog?.open) fill(); },
    get isOpen() { return Boolean(dialog?.open); },
  };
}
export type Shop = ReturnType<typeof createShop>;
