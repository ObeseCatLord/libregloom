import { expect, test } from '@playwright/test';
import { newEncounter, playEncounter } from '../src/encounter';
import { replay, viewFor, type Journal } from '../src/session';

test('the original encounter reaches victory with a reconnect and a revised ruling', async ({ page, context }) => {
  const codes = Array.from({ length: 3 }, () => globalThis.crypto.randomUUID());
  await context.addInitScript(room => {
    const key = 'libregloom-session:' + room;
    if (location.hash.startsWith('#host=') && !localStorage.getItem(key)) {
      localStorage.setItem(key, JSON.stringify({ seed: 3, mode: 'encounter', commands: [] }));
    }
  }, codes[0]);
  await page.goto('/?encounter=1#host=' + codes.join('.'));
  const panel = (tab: typeof page) => tab.locator('#multiplayer');
  const hostUrl = page.url();
  await expect(panel(page)).toContainText('Defeat the two vault guardians');
  const seatUrl = async (seat: number) =>
    new URL((await page.getByRole('link', { name: 'Open seat ' + seat }).getAttribute('href'))!, hostUrl).href;
  const adeptUrl = await seatUrl(2);
  let adept = await context.newPage();
  const runner = await context.newPage();
  await Promise.all([adept.goto(adeptUrl), runner.goto(await seatUrl(3))]);
  for (const tab of [page, adept, runner]) {
    await panel(tab).getByLabel('Strike').selectOption('1');
    await panel(tab).getByLabel('Stride').selectOption('0');
    await panel(tab).getByRole('button', { name: 'Commit two cards' }).click();
  }
  await panel(page).getByRole('button', { name: 'Strike Vault Sentinel' }).click();
  await expect(page.getByRole('button', { name: 'Vault Sentinel · 1 HP' })).toBeVisible();
  await panel(page).getByRole('button', { name: 'End turn' }).click();
  await panel(adept).getByRole('button', { name: 'Strike Vault Sentinel' }).click();
  await expect(panel(adept)).toContainText('Assign or waive 4 overflow (draw 1).');
  await adept.close();
  adept = await context.newPage();
  await adept.goto(adeptUrl);
  await expect(panel(adept)).toContainText('Assign or waive 4 overflow (draw 1).');
  await panel(adept).getByRole('button', { name: 'Waive overflow' }).click();
  await panel(page).getByRole('button', { name: 'Rewind overflow ruling' }).click();
  await expect(panel(adept)).toContainText('Assign or waive 4 overflow (draw 1).');
  await panel(adept).getByRole('button', { name: 'Overflow to Ash Husk' }).click();
  await panel(adept).getByRole('button', { name: 'End turn' }).click();
  await panel(runner).getByRole('button', { name: 'Strike Ash Husk' }).click();
  for (const tab of [page, adept, runner]) await expect(panel(tab)).toContainText('Victory · Vault secured');
  const stored = await page.evaluate(room => localStorage.getItem('libregloom-session:' + room), codes[0]);
  const journal: Journal = JSON.parse(stored!);
  expect(viewFor(replay(journal), 0).encounter).toMatchObject({ result: 'victory', hp: [9, 8, 8, 0, 0] });
  await page.reload();
  await expect(panel(page)).toContainText('Victory · Vault secured');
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
