import { expect, test, type Page } from '@playwright/test';

// The camp's shop over the private GH2E import (skips without it): the supply at prosperity 1, buying into the
// character's items, selling back for half, the reasons a button is off, and a seat that names its own price. Screenshots
// go to LIBREGLOOM_CAMP_SCREENSHOTS when it is set (never into the repository).
const shots = process.env.LIBREGLOOM_CAMP_SCREENSHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
type Member = { id: string; name: string; classId: string; gold: number; items: string[]; equipped: string[] };
type CampWindow = { campHost: { send(a: unknown): void; campaign(): { members: Member[] } } };
const members = (page: Page) => page.evaluate(() => (window as unknown as CampWindow).campHost.campaign().members);

test.beforeEach(async ({ request }) => {
  const res = await request.get('/private/gh2e/manifest.json');
  test.skip(!res.ok(), 'no private GH2E import');
});

async function newCampaign(page: Page, heroes: { name: string; cls: string }[]) {
  await page.goto('/camp.html?edition=gh2e&new');
  await page.getByLabel('Your name').fill('Hiral');
  await page.getByRole('button', { name: 'Pitch camp' }).click();
  await expect(page.getByTestId('camp')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => Boolean((window as unknown as CampWindow).campHost));
  for (const h of heroes) {
    await page.getByTestId('new-character').click();
    const dlg = page.locator('dialog.new-char[open]');
    await expect(dlg.getByLabel('Starting gold')).toHaveValue('25');
    await dlg.getByLabel('Class').selectOption({ label: h.cls });
    await dlg.getByLabel('Name').fill(h.name);
    await dlg.getByRole('button', { name: 'Create' }).click();
    await expect(page.locator('.camp .char-card', { hasText: h.name })).toBeVisible();
  }
  for (const m of await members(page)) await page.evaluate(id => (window as unknown as CampWindow).campHost.send({ type: 'assign', member: id, to: 0 }), m.id);
}
const shop = (page: Page) => page.locator('dialog.shop-modal[open]');

test('the shop sells the prosperity 1 supply into a character’s items and buys it back for half', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await newCampaign(page, [{ name: 'Brin', cls: 'Bruiser' }, { name: 'Tessa', cls: 'Spellweaver' }]);
  await page.getByTestId('open-shop').click();
  await expect(shop(page)).toBeVisible();
  await expect(page.getByTestId('shop-prosperity')).toContainText('Prosperity 1 · 16 items');
  await expect(shop(page).locator('.sh-card')).toHaveCount(16);
  await shot(page, 'shop-open');
  // Kinds filter the supply.
  await shop(page).getByRole('button', { name: /^Head / }).click();
  const heads = await shop(page).locator('.sh-card .sh-kind').allTextContents();
  expect(heads.length).toBeGreaterThan(0);
  for (const k of heads) expect(k).toMatch(/^Head/);
  await shop(page).getByRole('button', { name: /^All / }).click();
  // Buy the first card Brin can afford.
  const before = (await members(page)).find(m => m.name === 'Brin')!;
  expect(before.gold).toBe(25);
  const card = shop(page).locator('.sh-card:not(.blocked)').first();
  const id = (await card.getAttribute('data-item'))!;
  const cost = Number((await card.locator('.sh-cost b').textContent())!);
  await card.getByRole('button', { name: 'Buy' }).click();
  await expect.poll(async () => (await members(page)).find(m => m.name === 'Brin')!.items).toEqual([id]);
  const after = (await members(page)).find(m => m.name === 'Brin')!;
  expect(after.gold).toBe(25 - cost);
  expect(after.equipped).toEqual([]);
  await expect(page.getByTestId('shop-owned').locator(`[data-item="${id}"]`)).toBeVisible();
  await expect(page.getByTestId('shop-status')).toContainText('bought');
  await shot(page, 'shop-bought');
  // Sell it: half the cost, rounded down, and it is back in the supply.
  await page.getByTestId(`sell-${id}`).click();
  await expect.poll(async () => (await members(page)).find(m => m.name === 'Brin')!.gold).toBe(25 - cost + Math.floor(cost / 2));
  expect((await members(page)).find(m => m.name === 'Brin')!.items).toEqual([]);
  await expect(shop(page).locator(`.sh-card[data-item="${id}"]`)).toBeVisible();
  // The other character's purse is separate.
  await shop(page).getByRole('tab', { name: /Tessa/ }).click();
  await expect(shop(page).locator('.sh-person.on')).toContainText('Tessa');
  expect(errors).toEqual([]);
});

test('a button that cannot buy says why: gold, a copy already owned', async ({ page }) => {
  test.setTimeout(120_000);
  await newCampaign(page, [{ name: 'Brin', cls: 'Bruiser' }]);
  await page.getByTestId('open-shop').click();
  const dear = shop(page).locator('.sh-card').filter({ has: page.locator('.sh-cost b', { hasText: /^(2[6-9]|[3-9]\d)$/ }) });
  if (await dear.count()) await expect(dear.first().getByRole('button', { name: 'Buy' })).toBeDisabled();
  const cheap = shop(page).locator('.sh-card:not(.blocked)').first();
  const id = (await cheap.getAttribute('data-item'))!;
  await cheap.getByRole('button', { name: 'Buy' }).click();
  await expect(shop(page).locator(`.sh-card[data-item="${id}"] button`)).toBeDisabled();
  await expect(shop(page).locator(`.sh-card[data-item="${id}"] button`)).toHaveAttribute('title', /already owns/);
});

test('a seat cannot name its own price, and what was bought is equipped from the character’s modal', async ({ page }) => {
  test.setTimeout(120_000);
  await newCampaign(page, [{ name: 'Brin', cls: 'Bruiser' }]);
  const brin = (await members(page))[0];
  await page.getByTestId('open-shop').click();
  const card = shop(page).locator('.sh-card:not(.blocked)').first();
  const id = (await card.getAttribute('data-item'))!;
  const cost = Number((await card.locator('.sh-cost b').textContent())!);
  await page.evaluate(([m, item]) => (window as unknown as CampWindow).campHost.send({ type: 'edit', action: { type: 'buy', member: m, item, price: 0 } }), [brin.id, id]);
  await expect.poll(async () => (await members(page))[0].gold).toBe(25 - cost);
  // Open the character from the shop and equip it as before.
  await page.getByTestId('shop-open-character').click();
  const modal = page.locator('dialog.char-modal[open]');
  await expect(modal).toBeVisible();
  await modal.locator(`.inv-tile[data-item="${id}"]`).click();
  await expect.poll(async () => (await members(page))[0].equipped).toEqual([id]);
  await shot(page, 'shop-then-modal');
  // The modal's own Shop button comes back to the shop for the same character.
  await modal.getByTestId('modal-shop').click();
  await expect(shop(page)).toBeVisible();
  await expect(shop(page).locator('.sh-person.on')).toContainText('Brin');
});

test('the figure of each starting class on its party card and in the modal', { tag: '@visual' }, async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await newCampaign(page, [{ name: 'Brin', cls: 'Bruiser' }, { name: 'Tessa', cls: 'Spellweaver' }, { name: 'Pike', cls: 'Silent Knife' }, { name: 'Rook', cls: 'Cragheart' }, { name: 'Tink', cls: 'Tinkerer' }, { name: 'Mim', cls: 'Mindthief' }]);
  for (const m of await members(page)) await page.evaluate(id => (window as unknown as CampWindow).campHost.send({ type: 'assign', member: id, to: null }), m.id);
  await expect(page.locator('.camp img.cc-figure[src^="data:image/png"]')).toHaveCount(6, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  await shot(page, 'party-six');
  for (const name of ['Brin', 'Mim']) {
    await page.locator('.camp .char-card', { hasText: name }).click();
    await expect(page.locator('dialog.char-modal[open] canvas.turntable-canvas')).toBeVisible();
    await page.waitForTimeout(2500);
    await shot(page, `modal-${name}`);
    await page.getByTestId('modal-close').click();
  }
  expect(errors).toEqual([]);
});
