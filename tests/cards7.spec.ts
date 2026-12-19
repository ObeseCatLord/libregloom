// Cards round 7: one card renderer at every size, selection by dragging only into two freeform full-size slots, Ready that can be
// taken back, rests that ask before they draw, turn halves that pair up and grey out, and symbols on the modifier deck and the
// perks. Set LIBREGLOOM_CARDS7=<dir> to save 1440x900 screenshots of every surface.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import type { PlayView } from '../src/play/rules';

const out = process.env.LIBREGLOOM_CARDS7;
if (out) mkdirSync(out, { recursive: true });
const shot = async (page: Page, name: string) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
const viewOf = (page: Page) => page.evaluate(() => (window as unknown as { playView(): PlayView | null }).playView());
/** Two cards into the discard by hand: only GM mode does that, and its edits wait for a commit. */
async function toDiscardByHand(page: Page) {
  await page.locator('#gm-toggle').click();
  await drag(page, hand(page).first(), page.locator('.pile.discard'));
  await drag(page, hand(page).first(), page.locator('.pile.discard'));
  await page.getByRole('button', { name: 'Commit changes' }).click();
  await page.locator('#gm-toggle').click();
  await expect(page.locator('#gm-toggle')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await viewOf(page))!.heroes[0].counts.discard).toBe(2);
}
const ready = (page: Page) => expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 30_000 });
const open = async (page: Page, bench: string) => { await page.goto(`/play.html#bench=${bench}`); await ready(page); };

async function drag(page: Page, from: Locator, to: Locator, o: { hold?: () => Promise<void> } = {}) {
  const a = (await from.boundingBox())!, b = (await to.boundingBox())!;
  const ax = a.x + a.width / 2, ay = a.y + a.height / 2;
  await page.mouse.move(ax, ay);
  await page.mouse.down();
  await page.mouse.move(ax + 12, ay + 12, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  if (o.hold) await o.hold();
  await page.mouse.up();
}
const hand = (page: Page) => page.locator('.card-list.hand .gcard.list');
const slot = (page: Page, which: 'primary' | 'secondary') => page.locator(`.pick-zone.${which}`);
const names = (loc: Locator) => loc.locator('.gc-title').allTextContents();

/** Every part of a card must sit inside its frame, whatever its size. */
async function inside(card: Locator, label: string) {
  const frame = (await card.boundingBox())!;
  for (const sel of ['.gc-use', '.gc-basic', '.gc-badge', '.gc-marks', '.gc-title', '.gc-flag', '.gc-line', '.gc-strip']) {
    for (const el of await card.locator(sel).all()) {
      const b = (await el.boundingBox())!;
      if (!b) continue;
      expect(b.x, `${label} ${sel}`).toBeGreaterThanOrEqual(frame.x - 0.5);
      expect(b.x + b.width, `${label} ${sel}`).toBeLessThanOrEqual(frame.x + frame.width + 0.5);
      expect(b.y, `${label} ${sel}`).toBeGreaterThanOrEqual(frame.y - 0.5);
      expect(b.y + b.height, `${label} ${sel}`).toBeLessThanOrEqual(frame.y + frame.height + 0.5);
    }
  }
}
/** The band's three parts (a basic strip, the initiative, a basic strip) must not overlap each other. */
async function bandClear(card: Locator, label: string) {
  const boxes = [] as { x: number; width: number }[];
  for (const el of await card.locator('.gc-band > *').all()) boxes.push((await el.boundingBox())!);
  for (let i = 1; i < boxes.length; i++) expect(boxes[i].x, `${label} band part ${i}`).toBeGreaterThanOrEqual(boxes[i - 1].x + boxes[i - 1].width - 0.5);
}

test.describe('selection: dragging only, into two freeform full-size slots', () => {
  test('a click only shows the card; cards go to the slots by dragging, in any order, and Ready needs both', async ({ page }) => {
    test.slow(); // several drags: slow on a busy machine
    await open(page, 'cards-three-heroes');
    const all = await names(hand(page));
    await shot(page, '1-select-empty');
    // A click on a card shows it larger and chooses nothing.
    await hand(page).nth(1).click();
    await expect(page.locator('#card-peek .gcard.full')).toBeVisible();
    await expect(page.locator('.pick-zone.filled')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Ready/ })).toBeDisabled();
    // The secondary slot first, with the primary still empty.
    await drag(page, hand(page).nth(0), slot(page, 'secondary'));
    await expect(slot(page, 'secondary').locator('.gc-title')).toHaveText(all[0]);
    await expect(slot(page, 'primary').locator('.pz-empty')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Ready/ })).toBeDisabled();
    await shot(page, '2-select-secondary-first');
    await drag(page, hand(page).nth(0), slot(page, 'primary'), { hold: () => shot(page, '3-select-dragging') });
    await expect(slot(page, 'primary').locator('.gc-title')).toHaveText(all[1]);
    await expect(page.getByRole('button', { name: /^Ready/ })).toBeEnabled();
    // Side by side, full-size and not overlapping; the hand did not reflow.
    const a = (await slot(page, 'primary').locator('.gcard').boundingBox())!, b = (await slot(page, 'secondary').locator('.gcard').boundingBox())!;
    expect(a.width).toBeGreaterThanOrEqual(198);
    expect(a.width).toBeCloseTo(b.width, 0);
    expect(a.y).toBeCloseTo(b.y, 0);
    expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
    await inside(slot(page, 'primary').locator('.gcard'), 'primary');
    await inside(slot(page, 'secondary').locator('.gcard'), 'secondary');
    await bandClear(slot(page, 'primary').locator('.gcard'), 'primary');
    // The slots preview the turn: pointing at a top half lights the other card's bottom half and its basic move.
    const cards = page.locator('.pick-slots .gcard.full');
    await cards.nth(0).locator('.gc-half.top').hover({ position: { x: 30, y: 12 } });
    await expect(cards.nth(0).locator('.gc-half.top')).toHaveClass(/hl-self/);
    await expect(cards.nth(1).locator('.gc-half.bottom')).toHaveClass(/hl-lit/);
    await expect(cards.nth(1).locator('.gc-basic.bottom')).toHaveClass(/hl-lit/);
    await expect(cards.nth(1).locator('.gc-half.top')).toHaveClass(/hl-dim/);
    await expect(cards.nth(0).locator('.gc-half.bottom')).toHaveClass(/hl-dim/);
    await page.waitForTimeout(200);
    await shot(page, '4-select-two-preview');
    await page.mouse.move(900, 40);
    // Swapping and taking a card back to the hand.
    await page.getByRole('button', { name: 'Swap lead and second card' }).click();
    await expect(slot(page, 'primary').locator('.gc-title')).toHaveText(all[0]);
    await drag(page, slot(page, 'secondary').locator('.gcard'), page.locator('.card-list.hand'));
    await expect(slot(page, 'secondary').locator('.pz-empty')).toBeVisible();
    await expect(names(hand(page))).resolves.toContain(all[1]);
    // The keyboard: 1 and 2 choose a slot for the focused card, Delete returns a card from a slot.
    await hand(page).nth(0).focus();
    await page.keyboard.press('2');
    await expect(slot(page, 'secondary').locator('.gcard')).toHaveCount(1);
    await slot(page, 'secondary').locator('.gcard').focus();
    await page.keyboard.press('Delete');
    await expect(slot(page, 'secondary').locator('.pz-empty')).toBeVisible();
    await shot(page, '5-select-one');
    // Reordering the hand still works (a grid of rows).
    const before = await names(hand(page));
    await drag(page, hand(page).last(), hand(page).first());
    const after = await names(hand(page));
    expect(after).not.toEqual(before);
    expect([...after].sort()).toEqual([...before].sort());
    // Ready sends the primary as the lead.
    await drag(page, hand(page).nth(0), slot(page, 'secondary'));
    await page.getByRole('button', { name: /^Ready/ }).click();
    const v = (await viewOf(page))!;
    const me = v.heroes.find(x => x.name === 'Ropewright')!;
    expect(me.plan && 'cards' in me.plan ? me.plan.lead === me.plan.cards[0].id : null).toBe(true);
  });
});

test.describe('Ready can be taken back', () => {
  test('Cancel Ready returns to choosing with the slots as they were; a long rest can be cancelled too', async ({ page }) => {
    test.slow(); // several drags: slow on a busy machine
    await open(page, 'cards-three-heroes');
    await drag(page, hand(page).nth(0), slot(page, 'primary'));
    await drag(page, hand(page).nth(0), slot(page, 'secondary'));
    const chosen = await names(page.locator('.pick-slots .gcard'));
    await page.getByRole('button', { name: /^Ready/ }).click();
    await page.locator('.hero-tab', { hasText: 'Ropewright' }).click();
    await expect(page.locator('#decision')).toContainText('until the round starts');
    await expect(page.locator('.pick-slots .gcard.full')).toHaveCount(2);
    await shot(page, '6-ready-waiting');
    await page.getByRole('button', { name: 'Cancel Ready and choose again' }).click();
    await expect(page.getByRole('button', { name: /^Ready/ })).toBeEnabled();
    await expect(names(page.locator('.pick-slots .gcard'))).resolves.toEqual(chosen);
    expect((await viewOf(page))!.heroes[0].plan).toBeNull();
    // A long rest: ready, then cancelled.
    await toDiscardByHand(page);
    await page.getByRole('button', { name: 'Long rest' }).click();
    await page.getByRole('button', { name: 'Confirm long rest' }).click();
    await expect.poll(async () => (await viewOf(page))!.heroes[0].plan).toEqual({ rest: true });
    await page.locator('.hero-tab', { hasText: 'Ropewright' }).click();
    await shot(page, '7-long-rest-ready');
    await page.getByRole('button', { name: 'Cancel the long rest and choose again' }).click();
    await expect.poll(async () => (await viewOf(page))!.heroes[0].plan).toBeNull();
  });
});

test.describe('short rest asks before it draws', () => {
  test('the first click only asks; confirming loses the card; the change for 1 damage is offered once', async ({ page }) => {
    test.slow(); // several drags: slow on a busy machine
    await open(page, 'cards-three-heroes');
    await toDiscardByHand(page);
    await page.getByRole('button', { name: 'Short rest' }).click();
    await expect(page.locator('#decision')).toContainText('take a short rest');
    let v = (await viewOf(page))!;
    expect(v.heroes[0].shortRest).toBeNull();
    expect(v.heroes[0].counts.discard).toBe(2);
    await shot(page, '8-short-rest-confirm');
    await page.getByRole('button', { name: 'Not now' }).click();
    expect((await viewOf(page))!.heroes[0].shortRest).toBeNull();
    await page.getByRole('button', { name: 'Short rest' }).click();
    await page.getByRole('button', { name: 'Confirm short rest' }).click();
    await expect(page.locator('#decision')).toContainText('was lost at random');
    await expect(page.locator('#decision-notes .gcard')).toHaveCount(1);
    await shot(page, '9-short-rest-card');
    await page.getByRole('button', { name: /^Suffer 1 damage/ }).click();
    await expect(page.getByRole('button', { name: /^Suffer 1 damage/ })).toHaveCount(0);
    v = (await viewOf(page))!;
    expect(v.heroes[0].shortRest!.redrawn).toBe(true);
    await page.getByRole('button', { name: /^Accept: lose/ }).click();
    await expect(page.getByRole('button', { name: 'Short rest' })).toHaveCount(0);
  });
});

test.describe('the turn: halves pair up and grey out', () => {
  test('a basic action lights the other card’s bottom and its basic move; a played half is grey, icons included', async ({ page }) => {
    await open(page, 'committed-cards');
    await page.reload();
    await ready(page);
    const cards = page.locator('.committed-cards .gcard.full');
    await expect(cards).toHaveCount(2);
    await cards.nth(0).locator('.gc-basic.top').hover();
    await expect(cards.nth(0).locator('.gc-basic.top')).toHaveClass(/hl-self/);
    await expect(cards.nth(1).locator('.gc-half.bottom')).toHaveClass(/hl-lit/);
    await expect(cards.nth(1).locator('.gc-basic.bottom')).toHaveClass(/hl-lit/);
    await expect(cards.nth(0).locator('.gc-half.bottom')).toHaveClass(/hl-dim/);
    await expect(cards.nth(1).locator('.gc-half.top')).toHaveClass(/hl-dim/);
    await page.waitForTimeout(200);
    await shot(page, '10-turn-basic-hover');
    // ...and the other way round: the bottom half lights the other card's top and its basic attack.
    await cards.nth(1).locator('.gc-half.bottom').hover({ position: { x: 30, y: 12 } });
    await expect(cards.nth(0).locator('.gc-half.top')).toHaveClass(/hl-lit/);
    await expect(cards.nth(0).locator('.gc-basic.top')).toHaveClass(/hl-lit/);
    await page.mouse.move(900, 40);
    // Play the first card's top: it, and what it rules out, go grey (icons and numbers too).
    await cards.nth(0).locator('.gc-half.top').click({ position: { x: 30, y: 30 } });
    await expect(cards.nth(0).locator('.gc-half.top .gc-use')).toHaveText('played');
    await page.mouse.move(900, 40);
    const grey = (loc: Locator) => loc.evaluate(el => ({ filter: getComputedStyle(el).filter, opacity: Number(getComputedStyle(el).opacity) }));
    for (const which of [cards.nth(0).locator('.gc-half.top .gc-body'), cards.nth(0).locator('.gc-half.bottom .gc-body'), cards.nth(1).locator('.gc-half.top .gc-body')]) {
      const g = await grey(which);
      expect(g.filter).toContain('grayscale(1)');
      expect(g.opacity).toBeLessThan(0.7);
    }
    expect((await grey(cards.nth(1).locator('.gc-half.bottom .gc-body'))).filter).toBe('none');
    await shot(page, '11-turn-played-greyed');
    for (const [i, c] of (await cards.all()).entries()) { await inside(c, `turn ${i}`); await bandClear(c, `turn ${i}`); }
  });
});

test.describe('one card renderer', () => {
  test('the list row, the slot, the turn and the hover card are the same component, tooltips and all, and nothing overlaps or clips', async ({ page }) => {
    await open(page, 'cards-three-heroes');
    const tip = page.locator('#gloss-tip');
    // The hover card, beside a row.
    await hand(page).nth(2).hover();
    const peek = page.locator('#card-peek .gcard.full');
    await expect(peek).toBeVisible();
    await inside(peek, 'hover');
    await bandClear(peek, 'hover');
    await peek.locator('.gc-badge').hover();
    await expect(tip.locator('.gt-name')).toHaveText('Initiative');
    await shot(page, '12-hover-card');
    // The slot card and the turn card are the same size.
    await page.mouse.move(900, 40);
    await drag(page, hand(page).nth(0), slot(page, 'primary'));
    const slotW = (await page.locator('.pick-slots .gcard.full').boundingBox())!.width;
    expect(slotW).toBeCloseTo(200, 0);
    // Every icon has a tooltip everywhere in the tray.
    const bare = await page.evaluate(() => Array.from(document.querySelectorAll('#tray .gcard .icon[data-icon]')).filter(i => !i.closest('[data-tip]')).map(i => i.getAttribute('data-icon')));
    expect(bare).toEqual([]);
    await open(page, 'committed-cards');
    await page.reload();
    await ready(page);
    expect((await page.locator('.committed-cards .gcard.full').first().boundingBox())!.width).toBeCloseTo(slotW, 0);
  });
});

const VESSA = 'lantern-vessa-thornwick';
async function pitch(page: Page) {
  await page.goto('/camp.html?bundled');
  await page.getByLabel('Your name').fill('Hiral');
  await page.getByRole('button', { name: 'Pitch camp' }).click();
  await expect(page.getByTestId('camp')).toBeVisible();
}

test.describe('camp: the same cards and symbols', () => {
  test('camp hand cards have icon tooltips; the deck and the perks show symbols, with explanations on hover', async ({ page }) => {
    await pitch(page);
    await page.locator(`.camp [data-member="${VESSA}"]`).click();
    const modal = page.locator('dialog.char-modal');
    await expect(modal).toContainText('Vessa Thornwick');
    const tip = page.locator('#gloss-tip');
    // A small card in the camp answers the pointer like the one on the table.
    const card = modal.locator('.cm-card .gcard.list').first();
    await inside(card, 'camp row');
    await card.locator('.gc-part[data-tip="attack"]').first().hover();
    await expect(tip.locator('.gt-name')).toHaveText('Attack');
    await expect(tip).toBeVisible();
    await shot(page, '14-camp-card-tooltip');
    await modal.locator('.cm-card').nth(1).hover();
    await expect(modal.locator('.cm-peek .gcard.full')).toBeVisible();
    await inside(modal.locator('.cm-peek .gcard.full'), 'camp peek');
    await shot(page, '15-camp-peek');
    // The null card is the null set.
    await page.mouse.move(700, 4);
    await expect(modal.locator('.deck-row .dk-label')).toHaveText(['∅', '−2', '−1', '+0', '+1', '+2', '×2']);
    await modal.locator('.deck-row .dk-label .mod-chip.null').hover();
    await expect(tip.locator('.gt-name')).toHaveText('Null card');
    // Perks as symbols: a replace perk is chip, arrow, chip; an add perk has the plus; every symbol explains itself.
    const row = (id: string) => modal.locator(`.perk-row[data-perk="${id}"]`);

    // The fire card carries its element as an icon, not a word.
    const fire = modal.locator('.perk-list .mod-chip', { has: page.locator('.mc-ic') }).first();
    await expect(fire.locator('.mc-ic svg')).toHaveCount(1);
    expect((await fire.locator('.mc-ic').boundingBox())!.width).toBeGreaterThanOrEqual(12);
    await expect(modal.locator('.perk-list .perk-row .pk-text').filter({ hasText: /Add|Remove|Replace/ })).toHaveCount(0);
    const rep = modal.locator('.perk-list .pk-effect', { has: modal.page().locator('.pt-arrow') }).first();
    await rep.locator('.mod-chip').first().hover();
    await expect(tip.locator('.gt-name')).toContainText('card');
    await rep.locator('.pt-arrow').hover();
    await expect(tip.locator('.gt-name')).toHaveText('Replace');
    await expect(modal.locator('.perk-list .pe-op.add').first()).toBeVisible();
    await modal.locator('.perk-list .pe-op.add').first().hover();
    await expect(tip.locator('.gt-name')).toHaveText('Add to the deck');
    void row;
    await page.mouse.move(700, 4);
    await shot(page, '13-camp-perks-symbols');
    if (out) { await modal.locator('.perks-panel').evaluate(e => { (e as HTMLElement).style.zoom = '2'; }); await modal.locator('.perks-panel').screenshot({ path: `${out}/13b-perks-zoom.png` }); }
  });
});
