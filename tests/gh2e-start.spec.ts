import { expect, test, type Page } from '@playwright/test';

// A new Gloomhaven Second Edition campaign from the camp: an empty party, characters made in camp, scenario 1 open,
// and the first scenario at the table on its authored map. Needs the private GH2E import with authored layouts
// (npm run import-ghs -- --edition gh2e); skips without it. Screenshots go to GH2E_SHOTS when it is set.
const shots = process.env.GH2E_SHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
type CampWindow = { campHost: { send(a: unknown): void; session(): { assign: Record<string, number>; phase: string; scenario: string | null }; campaign(): { members: { id: string; gold: number; level: number; hand: number[]; items: string[] }[]; scenarios: Record<string, string> } } };

test.beforeEach(async ({ request }) => {
  const res = await request.get('/private/gh2e/scenarios/1.json');
  test.skip(!res.ok() || (await res.json()).layout !== 'book', 'no private GH2E import with authored maps');
});

async function newCampaign(page: Page, heroes: { name: string; cls: string }[]) {
  await page.goto('/camp.html?edition=gh2e&new');
  await page.getByLabel('Your name').fill('Hiral');
  await expect(page.getByLabel(/New campaign/)).toBeChecked();
  await page.getByRole('button', { name: 'Pitch camp' }).click();
  await expect(page.getByTestId('camp')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => Boolean((window as unknown as CampWindow).campHost));
  for (const h of heroes) {
    await page.getByTestId('new-character').click();
    const dlg = page.locator('dialog.new-char');
    await dlg.getByLabel('Class').selectOption({ label: h.cls });
    await dlg.getByLabel('Name').fill(h.name);
    await dlg.getByRole('button', { name: 'Create' }).click();
    await expect(page.locator(`.camp .char-card`, { hasText: h.name })).toBeVisible();
  }
}

test('a new campaign starts empty with scenario 1 open; characters get level 1, a hand and starting gold', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/camp.html?edition=gh2e');
  await shot(page, 'pitch');
  await newCampaign(page, []);
  await expect(page.locator('.camp .char-card:not(.new)')).toHaveCount(0);
  await expect(page.getByRole('option')).toHaveCount(1);
  await expect(page.getByRole('option', { name: /Bandit Camp/ })).toBeVisible();
  await shot(page, 'camp-empty');
  // Only the six starting classes are offered.
  await page.getByTestId('new-character').click();
  const classes = await page.locator('dialog.new-char select option').allTextContents();
  expect(classes.sort()).toEqual(['Bruiser', 'Cragheart', 'Mindthief', 'Silent Knife', 'Spellweaver', 'Tinkerer']);
  await page.keyboard.press('Escape');
  for (const [i, h] of [['Brin', 'Bruiser'], ['Tessa', 'Spellweaver'], ['Pike', 'Silent Knife']].entries()) {
    await page.getByTestId('new-character').click();
    const dlg = page.locator('dialog.new-char');
    await dlg.getByLabel('Class').selectOption({ label: h[1] });
    await dlg.getByLabel('Name').fill(h[0]);
    await dlg.getByRole('button', { name: 'Create' }).click();
    await expect(page.locator('.camp .char-card', { hasText: h[0] })).toBeVisible();
    expect(i).toBeLessThan(3);
  }
  const camp = await page.evaluate(() => (window as unknown as CampWindow).campHost.campaign());
  expect(camp.members).toHaveLength(3);
  for (const m of camp.members) { expect(m.level).toBe(1); expect(m.gold).toBe(25); expect(m.items).toEqual([]); expect(m.hand.length).toBeGreaterThanOrEqual(8); }
  expect(camp.scenarios).toEqual({ 1: 'available' });
  await shot(page, 'camp-three-characters');
  expect(errors).toEqual([]);
});

test('scenario 1 plays on its authored map for three characters: start, then after the first door', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await newCampaign(page, [{ name: 'Brin', cls: 'Bruiser' }, { name: 'Tessa', cls: 'Spellweaver' }, { name: 'Pike', cls: 'Silent Knife' }]);
  const ids = (await page.evaluate(() => (window as unknown as CampWindow).campHost.campaign())).members.map(m => m.id);
  for (const id of ids) await page.evaluate(m => (window as unknown as CampWindow).campHost.send({ type: 'assign', member: m, to: 0 }), id);
  await page.getByRole('option', { name: /Bandit Camp/ }).click();
  await page.getByTestId('ready-0').click();
  await shot(page, 'camp-ready');
  await page.getByTestId('start').click();
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 60_000 });
  await expect(page.locator('.camp')).toBeHidden();
  type V = { level: number; title: string; heroes: unknown[]; monsters?: unknown[] };
  const view = () => page.evaluate(() => (window as unknown as { playView(): V }).playView());
  expect((await view()).heroes).toHaveLength(3);
  await page.waitForTimeout(1500);
  await shot(page, 'scenario1-start-3p');
  // Open door 1 (a ruling from the host): the next room and its monsters appear.
  const door = await page.evaluate(() => {
    const v = (window as unknown as { playView(): { props?: { id: string; kind: string; open?: boolean }[] } }).playView();
    return v.props?.find(p => p.kind === 'door' && !p.open)?.id ?? null;
  });
  expect(door).not.toBeNull();
  await page.evaluate(d => (window as unknown as { playSubmit(a: unknown): void }).playSubmit({ type: 'door', prop: d, reason: 'screenshot' }), door);
  await page.waitForTimeout(1500);
  await shot(page, 'scenario1-after-door-3p');
  expect(errors).toEqual([]);
});

test('scenario 2 opens on its authored map', async ({ page }) => {
  test.setTimeout(180_000);
  await newCampaign(page, [{ name: 'Brin', cls: 'Bruiser' }, { name: 'Tessa', cls: 'Spellweaver' }, { name: 'Pike', cls: 'Silent Knife' }]);
  const ids = (await page.evaluate(() => (window as unknown as CampWindow).campHost.campaign())).members.map(m => m.id);
  for (const id of ids) await page.evaluate(m => (window as unknown as CampWindow).campHost.send({ type: 'assign', member: m, to: 0 }), id);
  // Scenario 2 is locked in a new campaign until scenario 1 is won; play 1, win it, and return.
  await page.getByRole('option', { name: /Bandit Camp/ }).click();
  await page.getByTestId('ready-0').click();
  await page.getByTestId('start').click();
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 60_000 });
  await page.locator('[data-drawer="table-panel"]').click();
  await page.getByRole('button', { name: 'Scenario won' }).click();
  await page.getByTestId('return-to-camp').click();
  await expect(page.getByTestId('camp')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('camp-result')).toContainText('won');
  const after = await page.evaluate(() => (window as unknown as CampWindow).campHost.campaign());
  expect(after.scenarios['1']).toBe('completed');
  expect(after.scenarios['2']).toBe('available');
  await page.getByRole('option', { name: /Ruinous Crypt/ }).click();
  await page.getByTestId('ready-0').click();
  await page.getByTestId('start').click();
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  await shot(page, 'scenario2-start-3p');
});
