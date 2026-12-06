import { expect, test } from '@playwright/test';
import { replay, viewFor, type Journal } from '../src/session';

test('three seats can reconnect, rewind and restore a committed table over WebRTC', async ({ page, context }) => {
  await context.addInitScript(() => {
    const nativeSend = RTCDataChannel.prototype.send;
    let oldChoice: { channel: RTCDataChannel; packet: Record<string, unknown> } | undefined;
    RTCDataChannel.prototype.send = function (data: string) {
      nativeSend.call(this, data);
      const packet = JSON.parse(data);
      if (packet.action?.type === 'resolve') {
        oldChoice = { channel: this, packet };
        nativeSend.call(this, data);
      }
    };
    Object.assign(window, { sendOldChoice() {
      if (!oldChoice) throw Error('No previous choice captured.');
      const { channel, packet } = oldChoice;
      nativeSend.call(channel, JSON.stringify({ ...packet, id: crypto.randomUUID() }));
    } });
  });
  const panel = (tab: typeof page) => tab.locator('#multiplayer');
  await page.goto('/');
  await page.getByRole('button', { name: 'Host a local table' }).click();
  await expect(panel(page)).toContainText('Revision 0');
  const hostUrl = page.url();
  const guestUrl = new URL((await page.getByRole('link', { name: 'Open seat 2' }).getAttribute('href'))!, hostUrl).href;
  const thirdUrl = new URL((await page.getByRole('link', { name: 'Open seat 3' }).getAttribute('href'))!, hostUrl).href;
  let guest = await context.newPage();
  const third = await context.newPage();
  await Promise.all([guest.goto(guestUrl), third.goto(thirdUrl)]);
  await expect(panel(guest)).toContainText('Revision 0');
  await expect(panel(third)).toContainText('Revision 0');
  await Promise.all([
    panel(page).getByRole('button', { name: 'Commit Advance' }).click(),
    panel(guest).getByRole('button', { name: 'Commit Guard' }).click(),
    panel(third).getByRole('button', { name: 'Commit Advance' }).click(),
  ]);
  await expect(panel(page)).toContainText('3/3 ready');
  await expect(panel(guest)).toContainText('Your card: Guard');
  await expect(panel(third)).not.toContainText('Guard');
  await panel(page).getByRole('button', { name: 'Ask seat 2 for a target' }).click();
  const prompt = panel(guest).getByText(/Seat 2 chooses/);
  await expect(prompt).toBeVisible();
  const draw = await prompt.textContent();
  await guest.close();
  guest = await context.newPage();
  await guest.goto(guestUrl);
  await expect(panel(guest).getByText(/Seat 2 chooses/)).toHaveText(draw!);
  await panel(guest).getByRole('button', { name: 'Target Ash Husk' }).click();
  await expect(panel(page)).toContainText('Target: Ash Husk');
  await panel(page).getByRole('button', { name: 'Rewind to target choice' }).click();
  await expect(panel(guest).getByText(/Seat 2 chooses/)).toHaveText(draw!);
  await guest.evaluate(() => (window as unknown as { sendOldChoice(): void }).sendOldChoice());
  await expect(panel(guest)).toContainText('The table has advanced.');
  await expect(panel(guest)).toContainText('Revision 6');
  await panel(guest).getByRole('button', { name: 'Target Vault Sentinel' }).click();
  await expect(panel(third)).toContainText('Target: Vault Sentinel');
  const readJournal = () => page.evaluate(() => {
    const room = new URLSearchParams(location.hash.slice(1)).get('host')!.split('.')[0];
    return JSON.parse(localStorage.getItem('libregloom-session:' + room)!);
  }) as Promise<Journal>;
  const journal = await readJournal();
  expect(journal.commands).toHaveLength(7);
  const view = viewFor(replay(journal), 0);
  expect(view.outcome?.target).toBe(2);
  await page.reload();
  await expect(panel(page)).toContainText('Target: Vault Sentinel');
  expect(await readJournal()).toEqual(journal);
  expect(viewFor(replay(await readJournal()), 0)).toEqual(view);
  await panel(page).getByRole('button', { name: 'Rewind to target choice' }).click();
  await expect(panel(guest)).toContainText('Revision 8', { timeout: 12000 });
  await expect(panel(guest).getByText(/Seat 2 chooses/)).toHaveText(draw!);
  expect(viewFor(replay(journal), 1)).not.toHaveProperty('plans');
  expect(viewFor(replay(journal), 1)).not.toHaveProperty('rng');
});

test('reopening a seat while the former tab lingers gives it one stable owner', async ({ page, context }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Host a local table' }).click();
  await expect(page.locator('#multiplayer')).toContainText('Revision 0');
  const openSeat = async () => {
    const popup = page.waitForEvent('popup');
    await page.getByRole('link', { name: 'Open seat 2' }).click();
    const tab = await popup;
    await expect(tab.locator('#multiplayer')).toContainText('Revision 0');
    return tab;
  };
  const former = await openSeat();
  const replacement = await openSeat();
  await expect(former.locator('#multiplayer')).toContainText('This seat was opened in another tab.');
  await replacement.getByRole('button', { name: 'Commit Guard' }).click();
  await expect(replacement.locator('#multiplayer')).toContainText('Your card: Guard');
  await expect(page.locator('#multiplayer')).toContainText('Revision 1');
});
