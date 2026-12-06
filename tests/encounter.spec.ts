import { expect, test } from '@playwright/test';
import { newEncounter, playEncounter } from '../src/encounter';
import { parsePack, saltVault } from '../src/content/pack';
import { replay, viewFor, type Journal } from '../src/session';

test('the original encounter reaches victory with a reconnect and a revised ruling', async ({ page, context }) => {
  test.setTimeout(60_000);
  const codes = Array.from({ length: 3 }, () => globalThis.crypto.randomUUID());
  await context.addInitScript(room => {
    const key = 'libregloom-session:' + room;
    if (location.hash.startsWith('#host=') && !localStorage.getItem(key)) {
      localStorage.setItem(key, JSON.stringify({ seed: 3, mode: 'encounter', commands: [] }));
    }
  }, codes[0]);
  await context.addInitScript(() => {
    if (!location.hash.includes('.1.')) return;
    const native = RTCDataChannel.prototype.send;
    let dropped = false;
    RTCDataChannel.prototype.send = function (value: string) {
      if (!dropped && typeof value === 'string' && JSON.parse(value).type === 'join') {
        dropped = true;
        return;
      }
      native.call(this, value);
    };
  });
  await page.goto('/?encounter=1#host=' + codes.join('.'));
  await expect(page.locator('#stage')).toHaveAttribute('data-prop', 'loaded');
  const panel = (tab: typeof page) => tab.locator('#multiplayer');
  const actionPreview = (tab: typeof page) => tab.getByRole('region', { name: 'Action preview' });
  async function pickHex(tab: typeof page, q: number, r: number) {
    const point = await tab.evaluate(hex => (
      window as unknown as { boardPoint(hex: { q: number; r: number }): { x: number; y: number } }
    ).boardPoint(hex), { q, r });
    await tab.mouse.click(point.x, point.y);
  }
  const hostUrl = page.url();
  await expect(panel(page)).toContainText('Defeat the two vault guardians');
  const seatUrl = async (seat: number) =>
    new URL((await page.getByRole('link', { name: 'Open seat ' + seat }).getAttribute('href'))!, hostUrl).href;
  const adeptUrl = await seatUrl(2);
  let adept = await context.newPage();
  const runner = await context.newPage();
  await Promise.all([adept.goto(adeptUrl), runner.goto(await seatUrl(3))]);
  await expect(panel(page).getByRole('button', { name: 'Commit two cards' })).toBeDisabled();
  await page.getByRole('button', { name: 'Use Salt Lance to strike' }).click();
  await page.getByRole('button', { name: 'Use Salt Lance to stride' }).click();
  await expect(page.getByRole('button', { name: 'Use Salt Lance to strike' })).toHaveAttribute('aria-pressed', 'false');
  await expect(panel(page).getByRole('button', { name: 'Commit two cards' })).toBeDisabled();
  for (const tab of [page, adept, runner]) {
    await tab.getByRole('button', { name: 'Use Salt Lance to strike' }).click();
    await tab.getByRole('button', { name: 'Use Quickstep to stride' }).click();
    if (tab === page && process.env.LIBREGLOOM_HAND_SCREENSHOT) {
      await page.screenshot({ path: process.env.LIBREGLOOM_HAND_SCREENSHOT });
    }
    await panel(tab).getByRole('button', { name: 'Commit two cards' }).click();
  }
  await page.getByRole('button', { name: 'Preview Quickstep stride' }).click();
  await expect(actionPreview(page).getByRole('button', { name: 'Confirm move' })).toBeDisabled();
  await pickHex(page, -1, 1);
  await expect(actionPreview(page)).toContainText('Move 1 hex to (-1, 1)');
  await expect(panel(page)).toContainText('Revision 3');
  if (process.env.LIBREGLOOM_MOVE_SCREENSHOT) {
    await page.screenshot({ path: process.env.LIBREGLOOM_MOVE_SCREENSHOT });
  }
  await page.keyboard.press('Escape');
  await expect(actionPreview(page)).toBeHidden();
  await expect(panel(page)).toContainText('Revision 3');
  await page.getByRole('button', { name: 'Preview Quickstep stride' }).click();
  await pickHex(page, -1, 1);
  await actionPreview(page).getByRole('button', { name: 'Confirm move' }).click();
  await expect(panel(adept)).toContainText('Salt Warden moved');
  await page.getByRole('button', { name: 'Preview Salt Lance strike' }).click();
  await pickHex(page, 1, -1);
  await expect(actionPreview(page)).toContainText('Strike Vault Sentinel · 5 HP · range 2');
  await expect(actionPreview(page)).toContainText('Draw a modifier on confirmation.');
  await expect(page.getByRole('button', { name: 'Vault Sentinel · 5 HP' })).toBeVisible();
  await actionPreview(page).getByRole('button', { name: 'Confirm strike' }).click();
  await expect(page.getByRole('button', { name: 'Vault Sentinel · 1 HP' })).toBeVisible();
  await panel(page).getByRole('button', { name: 'End turn' }).click();
  await panel(adept).getByRole('button', { name: 'Strike Vault Sentinel' }).click();
  await actionPreview(adept).getByRole('button', { name: 'Confirm strike' }).click();
  await expect(panel(adept)).toContainText('Assign or waive 4 overflow (draw 1).');
  await adept.close();
  adept = await context.newPage();
  await adept.goto(adeptUrl);
  await expect(panel(adept)).toContainText('Assign or waive 4 overflow (draw 1).', { timeout: 16_000 });
  await panel(adept).getByRole('button', { name: 'Waive overflow' }).click();
  await panel(page).getByRole('button', { name: 'Rewind overflow ruling' }).click();
  await expect(panel(adept)).toContainText('Assign or waive 4 overflow (draw 1).');
  await panel(adept).getByRole('button', { name: 'Overflow to Ash Husk' }).click();
  await expect(actionPreview(adept)).toContainText('Assign 4 overflow to Ash Husk');
  await actionPreview(adept).getByRole('button', { name: 'Confirm ruling' }).click();
  await panel(adept).getByRole('button', { name: 'End turn' }).click();
  await panel(runner).getByRole('button', { name: 'Strike Ash Husk' }).click();
  await actionPreview(runner).getByRole('button', { name: 'Confirm strike' }).click();
  for (const tab of [page, adept, runner]) await expect(panel(tab)).toContainText('Victory · Vault secured');
  const stored = await page.evaluate(room => localStorage.getItem('libregloom-session:' + room), codes[0]);
  const journal: Journal = JSON.parse(stored!);
  expect(viewFor(replay(journal), 0).encounter).toMatchObject({ result: 'victory', hp: [9, 8, 8, 0, 0] });
  await page.reload();
  await expect(panel(page)).toContainText('Victory · Vault secured');
  await page.getByText('Game log', { exact: true }).click();
  const log = page.getByRole('list', { name: 'Game log' });
  await expect(log).toContainText('Lantern Adept committed a plan.');
  await expect(log).toContainText('Lantern Adept hits Vault Sentinel');
  await expect(log).not.toContainText('Quickstep');
  await log.getByRole('button', { name: 'Restore revision 7', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore table' }).click();
  await expect(panel(adept)).toContainText('Assign or waive 4 overflow (draw 1).');
  await expect(log).toContainText('Host restored revision 7.');
  await expect(log.locator('.undone')).toHaveCount(5);
  if (process.env.LIBREGLOOM_LOG_SCREENSHOT) {
    await log.evaluate(element => { element.scrollTop = element.scrollHeight; });
    await page.screenshot({ path: process.env.LIBREGLOOM_LOG_SCREENSHOT });
  }
});

test('content validation preserves card order and rejects unknown schemas and duplicate IDs', () => {
  expect(parsePack(structuredClone(saltVault))).toEqual(saltVault);
  expect(() => parsePack({ ...saltVault, schema: 2 })).toThrow('Unsupported content pack');
  expect(() => parsePack({ ...saltVault, cards: [saltVault.cards[0], saltVault.cards[0]] })).toThrow('duplicate card');
  expect(() => parsePack({ ...saltVault, room: { ...saltVault.room, tiles: [saltVault.room.tiles[0]] } }))
    .toThrow('five distinct starting positions');
});

test('movement, enemy initiative, resting and exhaustion advance deterministically', () => {
  const seed = 3;
  const opening = newEncounter(seed);
  expect(() => playEncounter(opening, 0, { type: 'encounter-move', hex: { q: -1, r: 1 } })).toThrow();
  let state = opening;
  for (const seat of [0, 1, 2]) state = playEncounter(state, seat, { type: 'encounter-plan', plan: { strike: 1, stride: 0 } });
  expect(state.order).toEqual([0, 1, 2, 3, 4]);
  state = playEncounter(state, 0, { type: 'encounter-move', hex: { q: -1, r: 0 } });
  expect(state.positions[0]).toEqual({ q: -1, r: 0 });
  expect(() => playEncounter(state, 0, { type: 'encounter-move', hex: { q: -2, r: 0 } })).toThrow();
  for (const seat of [0, 1, 2]) state = playEncounter(state, seat, { type: 'encounter-end' });
  expect(state.round).toBe(2);
  expect(state.heroes[0].discard).toEqual([1, 0]);
  for (const seat of [0, 1, 2]) state = playEncounter(state, seat, { type: 'encounter-plan', plan: 'rest' });
  expect(state.order.every(seat => seat < 3)).toBe(true);
  for (const seat of [...state.order]) state = playEncounter(state, seat, { type: 'encounter-end' });
  expect(state.heroes[0].hand).toContain(0);
  expect(state.heroes[0].hand).not.toContain(1);
  let defeat = opening;
  for (let round = 0; round < 12 && !defeat.result; round++) {
    for (const [seat, hero] of defeat.heroes.entries()) {
      if (!defeat.hp[seat]) continue;
      const plan = hero.hand.length < 2 ? 'rest' : { strike: hero.hand[0], stride: hero.hand[1] };
      defeat = playEncounter(defeat, seat, { type: 'encounter-plan', plan });
    }
    while (defeat.order.length && !defeat.result) defeat = playEncounter(defeat, defeat.order[0], { type: 'encounter-end' });
  }
  expect(defeat.result).toBe('defeat');
});
