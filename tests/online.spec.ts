import { expect, test, type BrowserContext, type WebSocketRoute } from '@playwright/test';

interface Event {
  id: string;
  kind: number;
  created_at: number;
  tags: string[][];
}
interface Filter {
  kinds?: number[];
  since?: number;
  '#x'?: string[];
}
function testRelay() {
  const history = new Map<string, Event>();
  const sockets = new Map<WebSocketRoute, Map<string, Filter>>();
  function deliver(socket: WebSocketRoute, id: string, filter: Filter, event: Event) {
    if (filter.kinds && !filter.kinds.includes(event.kind)) return;
    if (filter.since && event.created_at < filter.since) return;
    if (filter['#x'] && !event.tags.some(([key, val]) => key === 'x' && filter['#x']!.includes(val))) return;
    socket.send(JSON.stringify(['EVENT', id, event]));
  }
  return async (context: BrowserContext) => {
    await context.routeWebSocket('ws://127.0.0.1:4189/', socket => {
      const subscriptions = new Map<string, Filter>();
      sockets.set(socket, subscriptions);
      socket.onClose(() => { sockets.delete(socket); });
      socket.onMessage(msg => {
        const [action, arg, filter] = JSON.parse(String(msg));
        if (action === 'REQ') {
          subscriptions.set(arg, filter);
          for (const event of history.values()) deliver(socket, arg, filter, event);
          socket.send(JSON.stringify(['EOSE', arg]));
        } else if (action === 'CLOSE') {
          subscriptions.delete(arg);
        } else if (action === 'EVENT') {
          const event: Event = arg;
          socket.send(JSON.stringify(['OK', event.id, true, '']));
          if (history.has(event.id)) return;
          history.set(event.id, event);
          for (const [client, filters] of sockets) {
            for (const [id, wanted] of filters) deliver(client, id, wanted, event);
          }
        }
      });
    });
  };
}

test('online invitations reconnect isolated browser profiles through Trystero', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const relay = testRelay();
  const [host, guest, third] = await Promise.all(Array.from({ length: 3 }, () => browser.newContext()));
  try {
    if (!process.env.LIBREGLOOM_PUBLIC_RELAYS) await Promise.all([host, guest, third].map(relay));
    const hostPage = await host.newPage();
    await hostPage.goto(baseURL!);
    await hostPage.getByRole('button', { name: 'Host an online table' }).click();
    const invite = async (seat: number) => {
      const link = hostPage.getByRole('link', { name: 'Open seat ' + seat });
      await expect(link).toBeVisible({ timeout: 10_000 });
      return new URL((await link.getAttribute('href'))!, hostPage.url()).href;
    };
    const guestInvite = await invite(2);
    const thirdInvite = await invite(3);
    let guestPage = await guest.newPage();
    const thirdPage = await third.newPage();
    await Promise.all([guestPage.goto(guestInvite), thirdPage.goto(thirdInvite)]);
    await expect(guestPage.getByRole('region', { name: 'Your hand' }).getByRole('heading')).toHaveCount(6, { timeout: 20_000 });
    for (const tab of [guestPage, thirdPage]) {
      await tab.getByRole('button', { name: 'Use Salt Lance to strike' }).click();
      await tab.getByRole('button', { name: 'Use Quickstep to stride' }).click();
      await tab.getByRole('button', { name: 'Commit two cards' }).click();
    }
    await expect(hostPage.getByText('2/3 ready')).toBeVisible();
    await guestPage.close();
    // A guest opened from the host's browser must have its own identity too.
    guestPage = await host.newPage();
    await guestPage.goto(guestInvite);
    await expect(guestPage.getByText('Committed: Salt Lance and Quickstep')).toBeVisible({ timeout: 20_000 });
    await hostPage.reload();
    expect(await invite(2)).toBe(guestInvite);
    await hostPage.getByRole('button', { name: 'Use Salt Lance to strike' }).click();
    await hostPage.getByRole('button', { name: 'Use Quickstep to stride' }).click();
    await hostPage.getByRole('button', { name: 'Commit two cards' }).click();
    await expect(guestPage.getByText('Turn: Salt Warden')).toBeVisible({ timeout: 20_000 });
    await expect(thirdPage.getByText('Turn: Salt Warden')).toBeVisible({ timeout: 20_000 });
  } finally {
    await Promise.all([host.close(), guest.close(), third.close()]);
  }
});
