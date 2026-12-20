import { expect, test, type BrowserContext, type Page, type WebSocketRoute } from '@playwright/test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The host's game files in browser storage, and their transfer to a guest over the session link. Synthetic packs only:
// invented files with no game content in them.
const shots = process.env.LIBREGLOOM_ASSETS_SCREENSHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

const noise = (n: number, seed: number) => { const b = Buffer.alloc(n); let x = seed; for (let i = 0; i < n; i++) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; b[i] = x >>> 24; } return b; };
/** A folder on disk the way the importers and the art bake leave them, with invented contents. */
function folders() {
  const root = mkdtempSync(join(tmpdir(), 'lg-assets-'));
  const imp = join(root, 'zed'); mkdirSync(join(imp, 'scenarios'), { recursive: true });
  writeFileSync(join(imp, 'manifest.json'), JSON.stringify({ format: 'libregloom-ghs-import', edition: 'zed', gameplayFingerprint: 'spec-0001' }));
  writeFileSync(join(imp, 'cards.json'), '[]'); writeFileSync(join(imp, 'scenarios', '1.json'), '{"invented":true}');
  const art = join(root, 'art'); mkdirSync(art);
  writeFileSync(join(art, 'camp.json'), '{}'); writeFileSync(join(art, 'standees.zip'), noise(900_000, 5)); writeFileSync(join(art, 'SHA256SUMS'), 'x');
  const junk = join(root, 'junk'); mkdirSync(junk); writeFileSync(join(junk, 'notes.txt'), 'hello');
  return { root, imp, art, junk };
}

test('the host imports a folder, sees it listed with size and version, keeps it across a reload and deletes it per pack', async ({ page }) => {
  const f = folders();
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/camp.html');
  const panel = page.getByTestId('game-files');
  await expect(panel).toContainText('No game files in this browser yet');
  // Something that is not game files is turned down in words.
  await page.getByTestId('gf-folder').setInputFiles(f.junk);
  await expect(page.getByTestId('gf-status')).toContainText('Nothing there looks like game files');
  await page.getByTestId('gf-folder').setInputFiles(f.imp);
  await expect(page.locator('[data-pack="zed"]')).toContainText('shared with guests');
  await expect(page.locator('[data-pack="zed"]')).toContainText('2 files'.replace('2', '3'));
  await expect(page.locator('[data-pack="zed"]')).toContainText('v spec-0001');
  await page.getByTestId('gf-folder').setInputFiles(f.art);
  const art = page.locator('[data-pack="gh2e-art"]');
  await expect(art).toContainText('shared with guests');
  await expect(art).toContainText('2 files');
  await expect(art).toContainText('879 KB');
  await shot(page, 'game-files-host');
  // Kept in this browser.
  await page.reload();
  await expect(page.locator('[data-pack]')).toHaveCount(2);
  // The app reads it from the store; a file the store lacks is not invented.
  const read = await page.evaluate(async () => {
    const { assetFetch } = await import('/src/assets/fetch.ts');
    const hit = await assetFetch('/private/zed/scenarios/1.json');
    return { ok: hit.ok, via: hit.headers.get('X-Libregloom-Source'), body: await hit.text() };
  });
  expect(read).toEqual({ ok: true, via: 'store', body: '{"invented":true}' });
  // Delete asks twice, and removes only that pack.
  await page.getByTestId('gf-delete-zed').click();
  await expect(page.getByTestId('gf-delete-zed')).toContainText('for good');
  await page.getByTestId('gf-delete-zed').click();
  await expect(page.locator('[data-pack]')).toHaveCount(1);
  await expect(page.locator('[data-pack="gh2e-art"]')).toBeVisible();
  const left = await page.evaluate(async () => (await (await import('/src/assets/store.ts')).assetStore().statFile('zed', 'cards.json')) ?? null);
  expect(left).toBeNull();
  expect(errors).toEqual([]);
});

test('the dev server\'s private routes stay a source: the store is read first, the route second', async ({ page, request }) => {
  const listing = await request.get('/private-list/');
  expect(listing.ok()).toBeTruthy();
  const files = (await listing.json()).files as { path: string }[];
  test.skip(!files.length, 'no private imports on this machine');
  await page.goto('/camp.html');
  const first = files.find(x => x.path.endsWith('/manifest.json'))!.path;
  const via = await page.evaluate(async p => (await (await import('/src/assets/fetch.ts')).assetFetch(`/private/${p}`)).headers.get('X-Libregloom-Source'), first);
  expect(via).toBeNull();
  // Pulling from the dev server fills the store.
  await expect(page.getByTestId('gf-dev')).toBeVisible();
  await page.getByTestId('gf-dev').click();
  await expect(page.locator('[data-pack]').first()).toBeVisible({ timeout: 60_000 });
  const stored = await page.evaluate(async p => (await (await import('/src/assets/fetch.ts')).assetFetch(`/private/${p}`)).headers.get('X-Libregloom-Source'), first);
  expect(stored).toBe('store');
});

// ---- over the link ------------------------------------------------------------------------------------------------------

interface Event { id: string; kind: number; created_at: number; tags: string[][] }
interface Filter { kinds?: number[]; since?: number; '#x'?: string[] }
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
        if (action === 'REQ') { subscriptions.set(arg, filter); for (const event of history.values()) deliver(socket, arg, filter, event); socket.send(JSON.stringify(['EOSE', arg])); }
        else if (action === 'CLOSE') subscriptions.delete(arg);
        else if (action === 'EVENT') {
          const event: Event = arg;
          socket.send(JSON.stringify(['OK', event.id, true, '']));
          if (history.has(event.id)) return;
          history.set(event.id, event);
          for (const [client, filters] of sockets) for (const [id, wanted] of filters) deliver(client, id, wanted, event);
        }
      });
    });
  };
}
const inStore = (page: Page) => page.evaluate(async () => {
  const s = (await import('/src/assets/store.ts')).assetStore();
  const pack = await s.getPack('gh2e-art');
  return pack ? { hash: pack.hash, size: pack.size, files: pack.files.map(f => f.path) } : null;
});

test('a guest in another browser receives the host\'s art over the link, keeps it, and uses it next session', async ({ browser }) => {
  test.setTimeout(120_000);
  const f = folders();
  const [host, guest] = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    if (!process.env.LIBREGLOOM_PUBLIC_RELAYS) { const relay = testRelay(); await Promise.all([host, guest].map(relay)); }
    const hostPage = await host.newPage();
    const errors: string[] = []; hostPage.on('pageerror', e => errors.push(e.message));
    // The host imports their art, then pitches an online camp.
    await hostPage.goto('/camp.html?bundled');
    await hostPage.getByTestId('gf-folder').setInputFiles(f.imp);
    await expect(hostPage.locator('[data-pack="zed"]')).toBeVisible();
    await hostPage.getByTestId('gf-folder').setInputFiles(f.art);
    await expect(hostPage.locator('[data-pack="gh2e-art"]')).toBeVisible();
    const mine = (await inStore(hostPage))!;
    await hostPage.getByLabel('Your name').fill('Hiral');
    await hostPage.getByLabel('Online').check();
    await hostPage.getByRole('button', { name: 'Pitch camp' }).click();
    await expect(hostPage.getByTestId('camp')).toBeVisible();
    await hostPage.waitForFunction(() => Boolean((window as unknown as { campHost?: unknown }).campHost));
    const invite = () => hostPage.evaluate(() => { try { return (window as unknown as { campHost: { room(): string | null } }).campHost.room(); } catch { return null; } });
    await expect.poll(invite, { timeout: 30_000 }).not.toBeNull();
    const url = (await invite())!;

    // The guest has no /private routes at all (a static site): any request for one is refused and counted.
    const privateRequests: string[] = [];
    await guest.route(/\/private(-books)?\/[^?]/, r => { privateRequests.push(r.request().url()); return r.abort(); });
    const guestPage = await guest.newPage();
    guestPage.on('pageerror', e => errors.push(e.message));
    expect(await (async () => { await guestPage.goto('/camp.html'); return inStore(guestPage); })()).toBeNull();
    await guestPage.goto(url);
    await guestPage.getByLabel('Your name').fill('Vessa');
    await guestPage.getByRole('button', { name: 'Join' }).click();
    await expect(guestPage.locator('.camp .player-area.mine')).toContainText('Vessa', { timeout: 45_000 });
    await expect.poll(() => inStore(guestPage), { timeout: 45_000 }).toEqual(mine);
    // The game data came too, and the guest needed no /private route to be in camp (it renders from the host's view).
    await expect.poll(() => guestPage.evaluate(async () => (await (await import('/src/assets/store.ts')).assetStore().getPack('zed'))?.files.length ?? 0), { timeout: 45_000 }).toBe(3);
    expect(privateRequests).toEqual([]);
    // The chip says it is done and goes away; nothing in the page offers the cache as a download.
    await shot(guestPage, 'guest-received');
    await expect(guestPage.locator('a[download], [data-testid="gf-folder"]')).toHaveCount(0);

    // Next session: the guest reloads, asks again and is told it has everything (nothing is fetched).
    await guestPage.reload();
    await expect(guestPage.locator('.camp .player-area.mine')).toContainText('Vessa', { timeout: 45_000 });
    await expect.poll(() => guestPage.evaluate(async () => (await import('/src/assets/status.ts')).transferStatus.get().state), { timeout: 30_000 }).toBe('done');
    expect(await guestPage.evaluate(async () => (await import('/src/assets/status.ts')).transferStatus.get().bytesTotal)).toBe(0);
    expect(errors).toEqual([]);
  } finally { await Promise.all([host.close(), guest.close()]); }
});

test('a files link: ?files=<https zip> fetches once, unzips and imports like a picked folder; other schemes are refused', async ({ page }) => {
  const f = folders();
  const { zipSync } = await import('fflate');
  const { readFileSync } = await import('node:fs');
  const zip = zipSync({ 'zed/manifest.json': readFileSync(join(f.imp, 'manifest.json')), 'zed/cards.json': readFileSync(join(f.imp, 'cards.json')), 'art/camp.json': readFileSync(join(f.art, 'camp.json')), 'art/standees.zip': readFileSync(join(f.art, 'standees.zip')) });
  let served = 0;
  await page.route('http://127.0.0.1:4999/files.zip', r => { served++; return r.fulfill({ status: 200, contentType: 'application/zip', body: Buffer.from(zip), headers: { 'access-control-allow-origin': '*' } }); });
  await page.goto('/camp.html?files=' + encodeURIComponent('http://127.0.0.1:4999/files.zip'));
  await expect(page.locator('[data-pack="zed"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-pack="gh2e-art"]')).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-pack]')).toHaveCount(2);
  await page.waitForTimeout(500);
  expect(served).toBe(1);
  const refused = await page.evaluate(async () => { const m = await import('/src/assets/files-link.ts'); return [m.cleanLink('http://example.com/x.zip'), m.cleanLink('javascript:alert(1)'), m.cleanLink('https://example.com/x.zip')]; });
  expect(refused).toEqual([null, null, 'https://example.com/x.zip']);
});
