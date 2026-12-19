// A tile action in the browser (the `hexes` choice): the board lights the legal hexes, a click picks one, and confirming places the
// obstacle. The rules are checked headlessly in tests/engine/rules4.test.ts. Functional tier: no screenshots.
import { expect, test, type Page } from '@playwright/test';
import { zooDeck, bundledFixture } from '../src/content/zoo';
import type { Action, PlayView } from '../src/play/rules';
import type { Hex } from '../src/hex';

const viewOf = (page: Page) => page.evaluate(() => (window as unknown as { playView(): PlayView | null }).playView());
const submit = (page: Page, action: Action) => page.evaluate(a => (window as unknown as { playSubmit(a: unknown): void }).playSubmit(a), action);
async function clickHex(page: Page, hex: Hex) {
  const at = await page.evaluate(h => (window as unknown as { playScene: { screenOf(h: Hex): { x: number; y: number } } }).playScene.screenOf(h), hex);
  await page.mouse.click(at.x, at.y);
}

test('create an obstacle: the legal hexes are offered, one is picked on the board and confirmed', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/play.html?fixture=zoo/hero-tiles&host=1&monsterDelay=0');
  await expect(page.locator('#stage')).toHaveAttribute('data-ready', 'ready', { timeout: 30_000 });
  const fixture = bundledFixture('zoo/hero-tiles')!;
  const cardOf = (key: string) => [...zooDeck, ...(fixture.cards ?? [])].filter((c, i, all) => all.findIndex(x => x.id === c.id) === i).findIndex(c => c.id === key) + 1;
  for (const hero of fixture.figures.filter(f => f.kind === 'hero')) {
    const hand = fixture.hands![hero.id]!.hand!;
    const cards = (hero.id === 'rope' ? ['hero-grasp', 'hero-pause'] : hand.slice(0, 2)).map(cardOf) as [number, number];
    await submit(page, { type: 'plan', plan: { cards, lead: cards[0] }, hero: hero.id });
  }
  for (let guard = 0; guard < 8; guard++) {
    const v = (await viewOf(page))!;
    if (v.current?.kind === 'hero' && v.current.id === 'rope') break;
    await submit(page, { type: 'end-turn' });
    await page.waitForFunction(n => (window as unknown as { playView(): PlayView }).playView().revision > n, v.revision);
  }
  await page.getByRole('button', { name: 'Use bottom of Grasp' }).click();
  await expect(page.locator('#decision')).toContainText('obstacle');
  const v = (await viewOf(page))!;
  const c = v.hero!.choice as Extract<NonNullable<NonNullable<PlayView['hero']>['choice']>, { kind: 'hexes' }>;
  expect(c.kind).toBe('hexes');
  expect(c.hexes.length).toBeGreaterThan(0);
  const taken = new Set(v.figures.map(f => `${f.hex.q},${f.hex.r}`));
  expect(c.hexes.every(h => !taken.has(`${h.q},${h.r}`)), 'no figure stands on a legal hex').toBe(true);
  const before = v.board.props.filter(p => p.kind === 'obstacle').length;
  await clickHex(page, c.hexes[0]);
  await page.getByRole('button', { name: 'Confirm create' }).click();
  await page.waitForFunction(n => (window as unknown as { playView(): PlayView }).playView().board.props.filter(p => p.kind === 'obstacle').length > n, before);
  expect(errors).toEqual([]);
});
