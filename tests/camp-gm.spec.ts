import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Round 7 camp surfaces on the bundled demo party: level up, GM mode, rename, save and load files, and spectators who
// sit by themselves. LIBREGLOOM_CAMP_SCREENSHOTS=<dir> saves 1440x900 shots (run the @visual ones with the GPU project).
const shots = process.env.LIBREGLOOM_CAMP_SCREENSHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const VESSA = 'lantern-vessa-thornwick';
const TALLOW = 'ember-tallow';
type Member = { id: string; name: string; level: number; xp: number; gold: number; checksTotal?: number };
type CampWindow = { campHost: { campaign(): { members: Member[] }; session(): { assign: Record<string, number> }; watch(): string | null } };
const member = (page: Page, who = VESSA) => page.evaluate((id) => (window as unknown as CampWindow).campHost.campaign().members.find(m => m.id === id)!, who);

async function pitch(page: Page) {
  await page.goto('/camp.html?bundled');
  await page.getByLabel('Your name').fill('Hiral');
  await page.getByRole('button', { name: 'Pitch camp' }).click();
  await expect(page.getByTestId('camp')).toBeVisible();
  await page.waitForFunction(() => Boolean((window as unknown as CampWindow).campHost));
}
const open = async (page: Page, who = VESSA) => { await page.locator(`.camp [data-member="${who}"]`).click(); const modal = page.locator('dialog.char-modal[open]'); await expect(modal).toBeVisible(); return modal; };

async function gmSet(page: Page, fields: Record<string, string>) {
  const modal = page.locator('dialog.char-modal');
  if (!await modal.getByTestId('gm-panel').isVisible()) await modal.getByTestId('gm-mode').click();
  for (const [key, value] of Object.entries(fields)) await modal.locator(`[data-gm="${key}"]`).fill(value);
  await modal.getByTestId('gm-save').click();
}

test('the host edits a character in GM mode, levels it up, and renames it', { tag: '@visual' }, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await pitch(page);
  const modal = await open(page, TALLOW);
  await expect(modal.getByTestId('check-track')).toBeVisible();
  await gmSet(page, { xp: '500', gold: '77', checksTotal: '7' });
  await expect.poll(async () => (await member(page, TALLOW)).gold).toBe(77);
  expect((await member(page, TALLOW)).checksTotal).toBe(7);
  await shot(page, 'gm-panel');
  // Back to the sheet: the level-up button is offered now.
  await modal.getByTestId('gm-mode').click();
  await expect(modal.getByTestId('level-up')).toBeVisible();
  await modal.getByTestId('level-up').click();
  await expect(modal.getByTestId('level-panel')).toBeVisible();
  await shot(page, 'level-up-panel');
  const before = (await member(page, TALLOW)).level;
  const tile = modal.locator('.lu-card').first();
  await tile.click();
  await modal.getByTestId('level-confirm').click();
  await expect.poll(async () => (await member(page, TALLOW)).level).toBe(before + 1);
  await shot(page, 'modal-after-level-up');
  // Rename by the owner or host.
  await modal.getByTestId('rename').click();
  await modal.getByTestId('rename-input').fill('Vessa the Lamp');
  await modal.getByTestId('rename-save').click();
  await expect.poll(async () => (await member(page, TALLOW)).name).toBe('Vessa the Lamp');
  await shot(page, 'modal-renamed');
  expect(errors).toEqual([]);
});

test('save to a zip, change the camp, load the file back with a diff preview, and refuse a bad file', { tag: '@visual' }, async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await pitch(page);
  const original = (await member(page)).gold;
  await page.getByTestId('open-save').click();
  await shot(page, 'save-dialog');
  await page.getByTestId('save-zip').check();
  const download = page.waitForEvent('download');
  await page.getByTestId('save-go').click();
  const file = info.outputPath('party.zip');
  await (await download).saveAs(file);
  await expect(page.locator('dialog.files[open], .files-dialog')).toHaveCount(0);

  // Change the gold in GM mode, then load the file and take only the gold back.
  const modal = await open(page);
  await gmSet(page, { gold: String(original + 40) });
  await expect.poll(async () => (await member(page)).gold).toBe(original + 40);
  await modal.press('Escape');
  await page.getByTestId('open-load').click();
  await page.getByTestId('load-file').setInputFiles(file);
  await expect(page.getByTestId(`pick-${VESSA}-gold`)).toBeVisible();
  await expect(page.getByTestId('load-apply')).toBeDisabled();
  await page.getByTestId(`pick-${VESSA}-gold`).check();
  await expect(page.getByTestId('load-apply')).toBeEnabled();
  await shot(page, 'load-diff');
  await page.getByTestId('load-apply').click();
  await expect.poll(async () => (await member(page)).gold).toBe(original);

  // A file that does not parse is refused with a message and changes nothing.
  await page.getByTestId('open-load').click();
  await page.getByTestId('load-file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"not":"a party"') });
  await expect(page.getByTestId('load-error').or(page.getByTestId('load-problems'))).toBeVisible();
  await shot(page, 'load-refused');
  expect(readFileSync(file).length).toBeGreaterThan(100);
  expect(errors).toEqual([]);
});

test('a spectator opens the watch link, sits, gives up the seat, and the host removes another', { tag: '@visual' }, async ({ page: host, context }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  host.on('pageerror', e => errors.push(e.message));
  await pitch(host);
  const link = await host.evaluate(() => (window as unknown as CampWindow).campHost.watch());
  expect(link).toBeTruthy();
  const guest = await context.newPage();
  guest.on('pageerror', e => errors.push(e.message));
  await guest.goto(link!);
  await guest.getByLabel('Your name').fill('Wren');
  await guest.getByRole('button', { name: 'Join' }).click();
  await expect(guest.getByTestId('watch-banner')).toBeVisible();
  await expect(host.getByTestId('people')).toContainText('Wren');
  await shot(host, 'people-panel');
  await shot(guest, 'watch-banner');
  // Sit in an open seat without anyone's approval, then give it up.
  await guest.locator('[data-testid^="sit-"]').first().click();
  await expect(guest.locator('.camp .player-area.mine')).toContainText('Wren');
  await guest.getByTestId('leave-seat').click();
  await expect(guest.getByTestId('watch-banner')).toBeVisible();
  // The host removes the spectator.
  await host.locator('[data-testid^="kick-"]').first().click();
  await expect(host.getByTestId('people')).not.toContainText('Wren');
  expect(errors).toEqual([]);
});
