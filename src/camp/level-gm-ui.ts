// The character modal's two special modes: level up (choose the new card and, if you like, spend the new perk mark) and,
// for the host only, GM mode (every field of the character, edited as one draft and saved as one logged change).
// They draw one member as the host sent it (src/camp/view.ts) and send campaign actions; they own nothing but the draft.
import type { CampaignAction, GmFields } from '../campaign/state';
import { cardEl } from '../play/card-view';
import { btn, h } from './dom';
import type { GmView, MemberView } from './view';

export interface ModeIO { edit(action: CampaignAction): void; done(): void; say(text: string, warn?: boolean): void }

/** 18 boxes in six sets of three: each full set is a perk mark (GH2E rulebook p. 15, p. 54). */
export function checkTrack(m: MemberView): HTMLElement {
  const sets = Array.from({ length: m.maxChecks / 3 }, (_, g) => h('span', { class: `chk-set${m.checksTotal >= (g + 1) * 3 ? ' full' : ''}`, title: m.checksTotal >= (g + 1) * 3 ? 'Three checkmarks: a perk mark' : '' },
    ...[0, 1, 2].map(i => h('i', { class: `chk-box${m.checksTotal > g * 3 + i ? ' on' : ''}`, 'aria-hidden': 'true' }, m.checksTotal > g * 3 + i ? '✓' : ''))));
  return h('div', { class: 'chk-track', 'data-testid': 'check-track', role: 'img', 'aria-label': `${m.checksTotal} of ${m.maxChecks} battle-goal checkmarks; every three give a perk mark` },
    h('span', { class: 'chk-label' }, 'Checkmarks'), ...sets, h('span', { class: 'muted chk-count' }, `${m.checksTotal} / ${m.maxChecks}`));
}

// ---- level up ------------------------------------------------------------------------------------------------------------

export function levelUpPanel(m: MemberView, io: ModeIO, edit: boolean): HTMLElement {
  const lu = m.levelUp!;
  let card: number | null = lu.choices.length === 1 ? lu.choices[0].id : null;
  let perk: string | null = null;
  const confirm = btn(`Level up to ${lu.newLevel}`, () => {
    if (card === null) { io.say('Choose the new ability card first.', true); return; }
    io.edit({ type: 'level-up', member: m.id, card, perk });
    io.done();
  }, 'btn primary', { 'data-testid': 'level-confirm', disabled: !edit || card === null });
  const refresh = () => { confirm.disabled = !edit || card === null; };
  const tiles = lu.choices.map(c => {
    const el = h('button', { type: 'button', class: `lu-card${card === c.id ? ' picked' : ''}`, 'aria-pressed': String(card === c.id), data: { card: String(c.id) }, 'aria-label': `${c.name}, level ${c.level}, initiative ${c.initiative}`,
      onclick: () => { card = c.id; tiles.forEach(t => { const on = t.dataset.card === String(card); t.classList.toggle('picked', on); t.setAttribute('aria-pressed', String(on)); }); refresh(); } }, cardEl(c.face, { size: 'list' }), h('span', { class: 'lu-name' }, `${c.name} · level ${c.level}`));
    return el;
  });
  const open = m.perks.filter(p => p.ticked < p.available);
  const perkSel = h('select', { 'aria-label': 'Spend the new perk mark on', 'data-testid': 'level-perk', onchange: () => { perk = perkSel.value || null; } },
    h('option', { value: '' }, 'Keep the mark for later'), ...open.map(p => h('option', { value: p.id }, p.text)));
  return h('div', { class: 'lu-panel', 'data-testid': 'level-panel' },
    h('h3', {}, `${m.name} levels up to ${lu.newLevel}`),
    h('ul', { class: 'lu-steps' },
      h('li', {}, h('b', {}, 'Experience: '), lu.byProsperity ? `${m.xp} XP is short of the ${m.nextXp} the level asks, but the prosperity level lets ${m.name} level up anyway; the total is then set to ${m.nextXp}.` : `${m.xp} of ${m.nextXp}: enough. The total does not reset.`),
      h('li', {}, h('b', {}, 'Hit points: '), `${m.maxHp} → ${lu.newHp}.`),
      h('li', {}, h('b', {}, 'Ability card: '), lu.choices.length ? 'add one new card of your class, of level ' + lu.newLevel + ' or lower. It joins the pool; it does not make the hand any larger.' : 'there is no new card left to add.'),
      h('li', {}, h('b', {}, 'Perk mark: '), 'you gain one. Spend it now on a perk, or keep it.')),
    lu.choices.length ? h('div', { class: 'lu-cards', role: 'group', 'aria-label': 'New ability card' }, ...tiles) : null,
    h('label', { class: 'lu-perk' }, 'Perk mark ', perkSel),
    h('p', { class: 'muted' }, 'Rulebook: Level Up, p. 53-54.'),
    h('div', { class: 'row' }, btn('Not yet', io.done, 'btn'), confirm));
}

// ---- GM mode --------------------------------------------------------------------------------------------------------------

export function gmPanel(m: MemberView, gm: GmView, io: ModeIO): HTMLElement {
  const own = new Set(m.ownedIds);
  const hand = new Set(m.hand);
  const perks: Record<string, number> = Object.fromEntries(m.perks.filter(p => p.ticked).map(p => [p.id, p.ticked]));
  const items: string[] = m.items.flatMap(i => Array<string>(i.count).fill(i.id));
  const worn = new Set(m.items.filter(i => i.equipped).map(i => i.id));
  const num = (label: string, value: number, min: number, max: number | undefined, key: string) =>
    h('label', { class: 'gm-num' }, label, h('input', { type: 'number', min, ...(max !== undefined ? { max } : {}), value: String(value), 'data-gm': key, 'aria-label': label }));
  const name = h('input', { type: 'text', maxLength: 40, value: m.name, 'data-gm': 'name', 'aria-label': 'Name' });
  const notes = h('textarea', { rows: 2, maxLength: 4000, 'data-gm': 'notes', 'aria-label': 'Notes' }, gm.notes[m.id] ?? '');
  const retired = h('input', { type: 'checkbox', checked: m.retired, 'data-gm': 'retired' });
  const read = (key: string) => (document.querySelector(`.char-modal [data-gm="${key}"]`) as HTMLInputElement | null);
  const numberOf = (key: string, fallback: number) => { const v = read(key)?.value; return v === undefined || v === '' ? fallback : Number(v); };

  // perks
  const perkRows = m.perks.map(p => {
    const out = h('b', { class: 'gm-count' }, String(perks[p.id] ?? 0));
    const step = (d: number) => { const n = Math.max(0, Math.min(p.available, (perks[p.id] ?? 0) + d)); if (n) perks[p.id] = n; else delete perks[p.id]; out.textContent = String(n); };
    return h('li', { class: 'gm-perk', data: { perk: p.id } }, h('span', { class: 'gm-ptext' }, p.text),
      btn('−', () => step(-1), 'btn tiny', { 'aria-label': `Fewer ticks of ${p.text}` }), out, `/${p.available}`, btn('+', () => step(1), 'btn tiny', { 'aria-label': `More ticks of ${p.text}` }));
  });
  // cards
  const classCards = gm.cards[m.classId] ?? [];
  const cardRows = classCards.map(c => {
    const o = h('input', { type: 'checkbox', checked: own.has(c.id), 'aria-label': `Owns ${c.name}`, onchange: () => { if (o.checked) own.add(c.id); else { own.delete(c.id); hand.delete(c.id); hd.checked = false; } hd.disabled = !o.checked; } });
    const hd = h('input', { type: 'checkbox', checked: hand.has(c.id), disabled: !own.has(c.id), 'aria-label': `${c.name} in hand`, onchange: () => { if (hd.checked) hand.add(c.id); else hand.delete(c.id); } });
    return h('li', { class: 'gm-card', data: { card: String(c.id) } }, o, hd, h('span', {}, `${c.name}`), h('span', { class: 'muted' }, ` L${c.level} · ${c.initiative}`));
  });
  // items
  const itemList = h('ul', { class: 'gm-items' });
  const drawItems = () => itemList.replaceChildren(...items.map((id, i) => {
    const it = gm.items.find(x => x.id === id);
    const w = h('input', { type: 'checkbox', checked: worn.has(id), 'aria-label': `${it?.name ?? id} equipped`, onchange: () => { if (w.checked) worn.add(id); else worn.delete(id); } });
    return h('li', {}, w, h('span', {}, it?.name ?? id), h('span', { class: 'muted' }, ` ${it?.slot ?? ''}`), btn('×', () => { items.splice(i, 1); if (!items.includes(id)) worn.delete(id); drawItems(); }, 'btn tiny', { 'aria-label': `Take away ${it?.name ?? id}` }));
  }));
  drawItems();
  const add = h('select', { 'aria-label': 'Item to give', 'data-testid': 'gm-item-pick' }, ...gm.items.map(i => h('option', { value: i.id }, `${i.name} (${i.slot})`)));

  const save = () => {
    const fields: GmFields = {};
    const nm = name.value.trim(); if (nm !== m.name) fields.name = nm;
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const nums: [keyof GmFields, number, number][] = [['level', m.level, 1], ['xp', m.xp, 0], ['gold', m.gold, 0], ['checksTotal', m.checksTotal, 0], ['perkPoints', m.perkPoints, 0]];
    for (const [k, cur] of nums) { const v = numberOf(k, cur); if (v !== cur) (fields as Record<string, unknown>)[k] = v; }
    if (fields.checksTotal !== undefined) fields.checks = fields.checksTotal % 3;
    const before = Object.fromEntries(m.perks.filter(p => p.ticked).map(p => [p.id, p.ticked]));
    if (!same(perks, before)) fields.perks = { ...perks };
    const owned = [...own].sort((a, b) => a - b);
    if (!same(owned, [...m.ownedIds].sort((a, b) => a - b))) fields.ownedCards = owned;
    const hnd = m.hand.filter(id => hand.has(id)).concat([...hand].filter(id => !m.hand.includes(id)));
    if (!same(hnd, m.hand)) fields.hand = hnd;
    const mine = m.items.flatMap(i => Array<string>(i.count).fill(i.id));
    if (!same(items, mine)) fields.items = [...items];
    const eq = items.filter((id, i) => worn.has(id) && items.indexOf(id) === i);
    if (!same(eq, m.items.filter(i => i.equipped).map(i => i.id))) fields.equipped = eq;
    if (notes.value !== (gm.notes[m.id] ?? '')) fields.notes = notes.value;
    if (retired.checked !== m.retired) fields.retired = retired.checked;
    if (!Object.keys(fields).length) { io.say('Nothing is changed.'); return; }
    io.edit({ type: 'gm-member', member: m.id, fields });
    io.say('GM changes sent.');
  };
  return h('div', { class: 'gm-panel', 'data-testid': 'gm-panel' },
    h('p', { class: 'cm-note' }, 'GM mode: you set any field of this character. Changes are logged and can be rolled back from the campaign history. Max HP follows the level on the class’s track (' + m.maxHp + ' now); it has no field of its own.'),
    h('div', { class: 'gm-cols' },
      h('section', { class: 'gm-col' }, h('h3', {}, 'Character'),
        h('label', { class: 'gm-num' }, 'Name', name), num('Level', m.level, 1, 9, 'level'), num('XP', m.xp, 0, undefined, 'xp'), num('Gold', m.gold, 0, undefined, 'gold'),
        num('Checkmarks earned (of 18)', m.checksTotal, 0, 18, 'checksTotal'), num('Perk marks to spend', m.perkPoints, 0, 99, 'perkPoints'),
        h('label', { class: 'check' }, retired, ' Retired'), h('label', { class: 'gm-num' }, 'Notes', notes)),
      h('section', { class: 'gm-col' }, h('h3', {}, 'Perks'), h('ul', { class: 'gm-list' }, ...perkRows)),
      h('section', { class: 'gm-col' }, h('h3', {}, 'Cards (owned, in hand)'), h('ul', { class: 'gm-list' }, ...cardRows),
        h('h3', {}, 'Items (equipped)'), itemList, h('div', { class: 'row' }, add, btn('Give', () => { if (add.value) { items.push(add.value); drawItems(); } }, 'btn tiny', { 'data-testid': 'gm-item-give' })))),
    h('div', { class: 'row' }, btn('Save changes', save, 'btn primary', { 'data-testid': 'gm-save' }), btn('Close GM mode', io.done, 'btn')));
}
