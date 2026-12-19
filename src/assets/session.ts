// The two ends of the game-file transfer, as the options a session takes (src/play/net.ts), so a page adds one spread.
import { classify, devEntries, importPacks } from './import';
import { assetStore, type AssetStore } from './store';
import { transferStatus } from './status';
import { AssetHost, AssetReceiver, type AssetPacket } from './transfer';
import { ART_PACK } from './import';
import { mountTransferChip } from './progress-ui';

let devPulled: Promise<void> | null = null;
/** On a dev server the host's art sits behind the /private routes: copy it into the store once, so guests can be offered it. */
export function pullDevArt(): Promise<void> {
  devPulled ??= (async () => {
    const store = assetStore();
    if (await store.getPack(ART_PACK)) return;
    const found = await classify(await devEntries());
    await importPacks(store, found.packs.filter(p => p.kind === 'art'));
  })().catch(() => { /* no dev routes: nothing to offer */ });
  return devPulled;
}

/** The host side: answers guests' file requests from this browser's store. */
export function hostAssets(store: AssetStore = assetStore(), opts: { dev?: boolean } = {}) {
  const host = new AssetHost(store, { prepare: opts.dev === false ? undefined : pullDevArt });
  return { onAsset: (packet: AssetPacket, reply: (p: AssetPacket) => void) => { void host.handle(packet, reply).catch(() => {}); } };
}

/** The guest side: pass `options` to the session, then `attach` the handle it returns. */
export function guestAssets(store: AssetStore = assetStore()) {
  let session: { sendAsset(packet: AssetPacket): boolean } | undefined;
  const receiver = new AssetReceiver(store, p => session?.sendAsset(p) ?? false);
  transferStatus.set({ state: 'waiting', note: '' });
  const unmount = mountTransferChip();
  // A host that never offers (an older page) must not hold the table for good.
  const giveUp = setTimeout(() => { if (transferStatus.get().state === 'waiting') transferStatus.set({ state: 'failed', note: 'The host did not answer about game files.' }); }, 20_000);
  const fail = (error: unknown) => transferStatus.set({ state: 'failed', note: error instanceof Error ? error.message : 'The game files could not be saved.' });
  return {
    options: {
      onAsset: (packet: AssetPacket) => { void receiver.handle(packet).catch(fail); },
      onLink: (up: boolean) => { if (up) receiver.start(); else void receiver.pause(); },
    },
    attach(handle: { sendAsset(packet: AssetPacket): boolean }) { session = handle; },
    close() { clearTimeout(giveUp); receiver.stop(); unmount(); },
  };
}
