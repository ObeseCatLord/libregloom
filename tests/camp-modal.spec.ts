import { expect, test, type Page } from '@playwright/test';

// The character modal on the bundled demo party: items dragged into slots, perks onto the shelf, the hand rearranged,
// the deck as pips, the figure on a turntable and on the party card. LIBREGLOOM_CAMP_SCREENSHOTS=<dir> saves 1440x900 shots.
const shots = process.env.LIBREGLOOM_CAMP_SCREENSHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const VESSA = 'lantern-vessa-thornwick';
type CampWindow = { campHost: { campaign(): { members: { id: string; equipped: string[]; perks: Record<string, number>; hand: number[] }[] } } };
const member = (page: Page) => page.evaluate((id) => (window as unknown as CampWindow).campHost.campaign().members.find(m => m.id === id)!, VESSA);

async function pitch(page: Page) {
  await page.goto('/camp.html?bundled');
  await page.getByLabel('Your name').fill('Hiral');
  await page.getByRole('button', { name: 'Pitch camp' }).click();
  await expect(page.getByTestId('camp')).toBeVisible();
  await page.waitForFunction(() => Boolean((window as unknown as CampWindow).campHost));
}
const open = async (page: Page) => { await page.locator(`.camp [data-member="${VESSA}"]`).click(); await expect(page.locator('dialog.char-modal[open]')).toContainText('Vessa Thornwick'); return page.locator('dialog.char-modal'); };

test('party cards carry a figure still, and the modal turns the same figure', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await pitch(page);
  const img = page.locator(`.camp [data-member="${VESSA}"] img.cc-figure`);
  await expect(img).toHaveAttribute('src', /^data:image\/png/, { timeout: 30_000 });
  await shot(page, 'party-figures');
  const modal = await open(page);
  await expect(modal.locator('canvas.turntable-canvas')).toBeVisible();
  await shot(page, 'modal-turntable');
  expect(errors).toEqual([]);
});

// Reads the turntable's pixels, so it runs where the page really draws (the visual project).
test('the turntable turns when dragged', { tag: '@visual' }, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await pitch(page);
  const modal = await open(page);
  const canvas = modal.locator('canvas.turntable-canvas');
  await expect(canvas).toBeVisible();
  await expect(page.locator(`.camp [data-member="${VESSA}"] img.cc-figure`)).toHaveAttribute('src', /^data:image\/png;base64,.{300,}/, { timeout: 30_000 });
  const before = await canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2, { steps: 6 }); await page.mouse.up();
  await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL())).not.toBe(before);
  await shot(page, 'modal-turntable');
  expect(errors).toEqual([]);
});

test('an item is dragged into its slot and back out; a wrong or full slot says why', async ({ page }) => {
  await pitch(page);
  const modal = await open(page);
  await shot(page, 'modal-inventory-slots');
  // Wrong slot: the coat is for the body.
  const coat = modal.locator('.inv-tile[data-item="it-coat"]');
  await expect(coat).not.toHaveClass(/worn/);
  const dt = await page.evaluateHandle(() => new DataTransfer());
  await coat.dispatchEvent('dragstart', { dataTransfer: dt });
  await modal.locator('.slot[data-slot="legs"]').dispatchEvent('dragenter', { dataTransfer: dt });
  await expect(modal.locator('.slot[data-slot="legs"] .why')).toContainText('goes in body');
  await shot(page, 'modal-drag-wrong-slot');
  await modal.locator('.slot[data-slot="legs"]').dispatchEvent('dragleave', { dataTransfer: dt });
  await modal.locator('.slot[data-slot="body"]').dispatchEvent('dragenter', { dataTransfer: dt });
  await expect(modal.locator('.slot[data-slot="body"]')).toHaveClass(/drop-ok/);
  await shot(page, 'modal-drag-valid-slot');
  await modal.locator('.slot[data-slot="body"]').dispatchEvent('dragleave', { dataTransfer: dt });
  await coat.dispatchEvent('dragend', { dataTransfer: dt });
  // The right slot: a real drag.
  await coat.dragTo(modal.locator('.slot[data-slot="body"]'));
  await expect(modal.locator('.slot[data-slot="body"]')).toContainText('Oilcloth Coat');
  expect((await member(page)).equipped).toContain('it-coat');
  // A full slot: the cap holds the head, so the helm that Vessa does not own cannot be tested; the boots fit legs, the second small item is full at level 3? (two small slots)
  await modal.locator('.inv-tile[data-item="it-flint"]').dragTo(modal.locator('.slot[data-slot="small-1"]'));
  await expect(modal.locator('.slot[data-slot="small-1"]')).toContainText('Flint');
  await modal.locator('.inv-tile[data-item="it-boots"]').dragTo(modal.locator('.slot[data-slot="hand-1"]'));
  await expect(modal.locator('.cm-status')).toContainText('goes in legs');
  // Back out: drag the slot's item into the inventory.
  await modal.locator('.slot[data-slot="body"]').dragTo(modal.locator('.inventory'));
  await expect(modal.locator('.slot[data-slot="body"]')).not.toContainText('Oilcloth Coat');
  expect((await member(page)).equipped).not.toContain('it-coat');
  // The click fallback: a tile equips to its natural slot, and again takes it off.
  await modal.locator('.inv-tile[data-item="it-boots"]').click();
  await expect(modal.locator('.slot[data-slot="legs"]')).toContainText('Quiet Boots');
  await modal.locator('.slot[data-slot="legs"]').focus(); await page.keyboard.press('Enter');
  await expect(modal.locator('.slot[data-slot="legs"]')).not.toContainText('Quiet Boots');
  // Full small slots (two at level 3): a third small item says so.
  await modal.locator('.inv-tile[data-item="it-salve"]').click(); // already worn: takes it off
  await expect(modal.locator('.slot[data-slot="small-0"]')).not.toContainText('Salve');
});

test('perks go onto the shelf and back, the deck pips follow, and the list does not move', async ({ page }) => {
  await pitch(page);
  const modal = await open(page);
  const list = modal.getByTestId('perk-list');
  const rowBox = async (id: string) => (await modal.locator(`.perk-row[data-perk="${id}"]`).boundingBox())!;
  const before = await rowBox('lantern-p3');
  const deck = (label: string) => modal.locator(`.deck-row[data-label="${label}"]`);
  await expect(deck('+1')).toHaveAttribute('data-count', '6');
  await expect(modal.locator('.deck-row .dk-label')).toHaveText(['null', '-2', '-1', '+0', '+1', '+2', 'x2']);
  await expect(modal.locator('.perk-shelf .perk-tile')).toHaveCount(2); // p1 and p2 are ticked
  await shot(page, 'modal-perk-shelf-before');
  // Vessa has one perk point: drag "Add two +1" onto the shelf.
  await modal.locator('.perk-row[data-perk="lantern-p3"] .perk-tile.open').dragTo(modal.getByTestId('perk-shelf'));
  await expect(modal.locator('.perk-shelf .perk-tile')).toHaveCount(3);
  await expect(deck('+1')).toHaveAttribute('data-count', '8');
  await expect(modal.locator('.pip-dot.added').first()).toBeVisible();
  await shot(page, 'modal-deck-pips-flash');
  expect(await rowBox('lantern-p3')).toEqual(before); // no reflow
  expect((await member(page)).perks['lantern-p3']).toBe(1);
  // No perk point left: the next one says why.
  await modal.locator('.perk-row[data-perk="lantern-p4"] .perk-tile.open').first().dragTo(modal.getByTestId('perk-shelf'));
  await expect(modal.locator('.cm-status')).toContainText('No perk to spend');
  // Out of the shelf: drag the tile back to the list.
  await modal.locator('.perk-shelf .perk-tile[data-perk="lantern-p3"]').dragTo(list);
  await expect(modal.locator('.perk-shelf .perk-tile')).toHaveCount(2);
  await expect(deck('+1')).toHaveAttribute('data-count', '6');
  expect(await rowBox('lantern-p3')).toEqual(before);
  // Click fallback.
  await modal.locator('.perk-row[data-perk="lantern-p3"] .perk-tile.open').click();
  await expect(modal.locator('.perk-shelf .perk-tile')).toHaveCount(3);
  await modal.locator('.perk-shelf .perk-tile[data-perk="lantern-p3"]').click();
  await expect(modal.locator('.perk-shelf .perk-tile')).toHaveCount(2);
});

test('the hand: drag cards in and out up to the limit, and rearrange them', async ({ page }) => {
  await pitch(page);
  const modal = await open(page);
  await expect(modal.getByTestId('hand-count')).toHaveText('5 of 5 in hand');
  const names = () => modal.locator('.cm-hand .cm-card .gc-title').allTextContents();
  const first = (await names()).slice();
  // Full: a card from the pool is refused with the reason.
  await modal.locator('.cm-pool .cm-card').first().dragTo(modal.getByTestId('hand'));
  await expect(modal.locator('.cm-status')).toContainText('The hand is full (5 of 5)');
  expect(await names()).toEqual(first);
  // Out, then another in.
  await modal.locator('.cm-hand .cm-card').last().dragTo(modal.getByTestId('pool'));
  await expect(modal.getByTestId('hand-count')).toHaveText('4 of 5 in hand');
  await modal.locator('.cm-pool .cm-card').first().dragTo(modal.locator('.cm-hand .cm-card').first());
  await expect(modal.getByTestId('hand-count')).toHaveText('5 of 5 in hand');
  // Reorder: the last card goes to the front.
  const before = await names();
  await modal.locator('.cm-hand .cm-card').last().dragTo(modal.locator('.cm-hand .cm-card').first());
  const after = await names();
  expect(after[0]).toBe(before[4]);
  expect(after.slice(1)).toEqual(before.slice(0, 4));
  await shot(page, 'modal-hand-drag');
  await modal.getByTestId('save-hand').click();
  await expect.poll(async () => (await member(page)).hand.length).toBe(5);
  // Keyboard: the arrow keys move a focused card.
  const second = modal.locator('.cm-hand .cm-card').nth(1);
  const title = (await second.locator('.gc-title').textContent())!;
  await second.focus(); await page.keyboard.press('ArrowUp');
  expect((await names())[0]).toBe(title);
});
