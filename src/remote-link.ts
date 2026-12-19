import type { Connect, Link } from './link';
import { relayLinks } from './relay-link';

export interface RemoteOptions {
  room: string;
  password: string;
  hostId?: string;
  onHostIdentity?: (identity: string) => void;
  onError: (message: string) => void;
}

export function remoteLinks(options: RemoteOptions, connected: Connect) {
  // A deployed WebSocket relay (relay/) replaces peer-to-peer when the build names one.
  const relayUrl = import.meta.env.VITE_RELAY_URL;
  if (relayUrl) return relayLinks(relayUrl, options, connected);
  let stopped = false;
  let release = () => {};
  // TURN credentials from the site's own /api/ice (functions/api/ice.ts), when it has them: STUN alone cannot connect two
  // peers behind strict NATs. Any failure or a slow answer leaves the default STUN servers.
  const turn = fetch('/api/ice', { signal: AbortSignal.timeout(2500) })
    .then(r => (r.ok ? r.json() : null)).then(j => (Array.isArray(j?.iceServers) ? j.iceServers as RTCIceServer[] : []), () => [] as RTCIceServer[]);
  void Promise.all([import('trystero'), turn]).then(([{ joinRoom }, turnConfig]) => {
    if (stopped) return;
    const relay = import.meta.env.VITE_TRYSTERO_RELAY;
    const room = joinRoom({
      appId: 'libregloom-table-v1',
      password: options.password,
      identity: options.hostId ? 'none' : 'local',
      ...(turnConfig.length ? { turnConfig } : {}),
      ...(relay ? { relayConfig: { urls: [relay], redundancy: 1 } } : {}),
    }, options.room);
    const wire = room.makeAction<string>('table-v1');
    const peers = new Map<string, ReturnType<Connect>>();
    const blocked = new Set<string>();
    const allowed = (userId: string) => !options.hostId || options.hostId === userId;

    function forget(peerId: string) {
      const callbacks = peers.get(peerId);
      peers.delete(peerId);
      callbacks?.closed();
    }

    function peer(peerId: string, userId: string) {
      if (stopped || !allowed(userId) || blocked.has(peerId)) return;
      if (!peers.has(peerId)) {
        const link: Link = {
          send(packet) {
            void wire.send(JSON.stringify(packet), { target: peerId }).catch(() => forget(peerId));
          },
          close() {
            blocked.add(peerId);
            forget(peerId);
          },
        };
        peers.set(peerId, connected(link));
      }
      return peers.get(peerId);
    }

    wire.onMessage((message, { peerId, userId }) => {
      if (typeof message !== 'string' || message.length > 524_288) return;
      try { peer(peerId, userId)?.receive(JSON.parse(message)); } catch { /* Ignore malformed packets. */ }
    });
    room.onPeerJoin(({ peerId, userId }) => { peer(peerId, userId); });
    room.onPeerLeave(({ peerId }) => { blocked.delete(peerId); forget(peerId); });
    room.onError(error => {
      if (!stopped && error.code === 'relay-failed') options.onError('Waiting for the signaling relay…');
    });
    release = () => {
      for (const id of peers.keys()) forget(id);
      void room.leave().catch(() => {});
    };
    void room.getSelf().then(self => {
      if (!stopped) options.onHostIdentity?.(self.userId);
    }).catch(() => { if (!stopped) options.onError('Could not initialize the online table.'); });
  }).catch(() => { if (!stopped) options.onError('Could not start online signaling.'); });
  return () => {
    stopped = true;
    release();
  };
}
