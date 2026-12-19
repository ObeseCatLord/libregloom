// Camp bench states: the real camp (src/camp/page.ts) on the bundled demo party, over the fake network, with a few
// scripted peers who join, chat, take characters, go away and ready up. Either the host or a guest is on screen;
// when it is a guest, the host runs in the page without a screen so the guest talks to the real host code.
import { hostCamp, partyKey, type PageHooks } from '../camp/page';
import { campKey, nameKey, newSession, type CampSave } from '../camp/state';
import type { CampView } from '../camp/view';
import { joinSession, roomOf, seatInvite, tableCode, type Render } from '../play/net';
import type { Action, PlayView } from '../play/rules';
import { FAKE_HOST_ID } from './fake-net';
import type { CampPlan, CampStep } from './state';

export const HOST_NAME = 'Hiral';
const nothing: Render<PlayView> = () => {};
const quietHooks: PageHooks = { render: nothing, back() {}, host() {}, guest() {}, identity() {}, presence() {}, edition() {} };

export interface CampBoot { kind: 'camp-host'; code: string }
export interface CampGuestBoot { kind: 'camp-guest'; invite: string }

/** Stores the camp, starts the scripted peers and the script; returns how the page boots. */
export async function openCampState(plan: CampPlan, timers: ReturnType<typeof setTimeout>[], closers: (() => void)[]): Promise<CampBoot | CampGuestBoot> {
  const code = tableCode(true);
  const room = roomOf(code);
  const save: CampSave = { version: 1, base: { ...newSession(HOST_NAME), last: plan.last ?? null }, commands: [], meta: plan.newCampaign ? { edition: plan.newCampaign, newCampaign: true } : { bundled: true, edition: 'digital' } };
  localStorage.setItem(campKey(room), JSON.stringify(save));
  localStorage.removeItem(partyKey(room));
  const guestOnScreen = plan.view === 'guest';
  let headless: Awaited<ReturnType<typeof hostCamp>> | null = null;
  if (guestOnScreen) {
    headless = await hostCamp(code, quietHooks, { headless: true });
    closers.push(() => headless!.net.close());
    if (plan.named) localStorage.setItem(nameKey(room, 1), plan.named);
  }

  type Peer = { name: string; seat: number; handle: ReturnType<typeof joinSession<Action, PlayView, CampView>> | null };
  const first = guestOnScreen ? 2 : 1;
  const peers: Peer[] = plan.peers.map((name, i) => ({ name, seat: first + i, handle: null }));
  const connect = (peer: Peer) => {
    peer.handle = joinSession<Action, PlayView, CampView>(seatInvite(code, peer.seat, FAKE_HOST_ID), { name: peer.name, render: nothing, onInfo() {}, onChat() {}, quiet: true });
  };
  peers.forEach((peer, i) => timers.push(setTimeout(() => connect(peer), 150 + 200 * i)));
  closers.push(() => peers.forEach(p => p.handle?.close()));

  const run = (step: CampStep) => {
    const peer = step.who > 0 ? peers[step.who - 1] : null;
    if ('open' in step) {
      (window as unknown as { campUi?: { open(id: string): void } }).campUi?.open(step.open);
      if (step.scroll) setTimeout(() => document.querySelector(`.char-modal .${step.scroll}`)?.scrollIntoView({ block: 'start' }), 120);
    } else if ('away' in step) { peer?.handle?.close(); }
    else if ('back' in step) { if (peer) connect(peer); }
    else if ('chat' in step) {
      if (peer) peer.handle?.chat(step.chat);
      else if (headless) headless.net.chat(step.chat);
      else (window as unknown as { campHost?: { chat(t: string): void } }).campHost?.chat(step.chat);
    } else if ('act' in step) {
      if (peer) void peer.handle?.submitCamp(step.act);
      else if (headless) void headless.net.submitCamp(step.act);
      else (window as unknown as { campHost?: { send(a: unknown): void } }).campHost?.send(step.act);
    }
  };
  for (const step of plan.steps) timers.push(setTimeout(() => run(step), step.at));

  return guestOnScreen ? { kind: 'camp-guest', invite: seatInvite(code, 1, FAKE_HOST_ID) } : { kind: 'camp-host', code };
}
