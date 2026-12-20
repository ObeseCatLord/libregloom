// libregloom-relay: one Durable Object per table room. The room key is a hash of the room code and password, computed by the
// client, so the code alone is not enough to reach a table. The relay keeps no storage; it only forwards between live sockets
// (rules in routing.ts). Connect: wss://<relay>/room/<hash>?role=host|guest&peer=<id>&host=<host identity>
import { DurableObject } from 'cloudflare:workers';
import { PEER_ID, join, leave, message, type Sock } from './routing';

interface Env { ROOM: DurableObjectNamespace }
interface Tag { role: 'host' | 'guest'; peer: string; host: string }

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = /^\/room\/([0-9a-f]{64})$/.exec(url.pathname);
    if (!match) return new Response('libregloom relay', { status: url.pathname === '/' ? 200 : 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected a websocket', { status: 426 });
    const role = url.searchParams.get('role');
    const peer = url.searchParams.get('peer') ?? '';
    const host = url.searchParams.get('host') ?? '';
    if ((role !== 'host' && role !== 'guest') || !PEER_ID.test(peer) || !PEER_ID.test(host)) return new Response('bad request', { status: 400 });
    return env.ROOM.get(env.ROOM.idFromName(match[1])).fetch(request);
  },
};

export class Room extends DurableObject {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Keepalives never wake the object: the clients ping every 30 s so idle proxies keep the socket.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  private socks(except?: WebSocket): Sock[] {
    return this.ctx.getWebSockets().filter(ws => ws !== except && ws.readyState === WebSocket.OPEN).map(ws => this.wrap(ws));
  }

  private wrap(ws: WebSocket): Sock {
    const tag = ws.deserializeAttachment() as Tag;
    return { ref: ws, ...tag, send: frame => { try { ws.send(frame); } catch { /* closing */ } }, close: (code, reason) => { try { ws.close(code, reason); } catch { /* closed */ } } };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const tag: Tag = {
      role: url.searchParams.get('role') as Tag['role'],
      peer: url.searchParams.get('peer')!,
      host: url.searchParams.get('host')!,
    };
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(tag);
    // join() may close the new socket at once (no such host, room full); the client sees the close code.
    join(this.socks(server), this.wrap(server));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): void {
    if (typeof data !== 'string') return;
    message(this.socks(), this.wrap(ws), data);
  }

  webSocketClose(ws: WebSocket): void { leave(this.socks(ws), this.wrap(ws)); }
  webSocketError(ws: WebSocket): void { leave(this.socks(ws), this.wrap(ws)); }
}
