// The rooms service as a Cloudflare Worker (rooms/wrangler.jsonc): each room is a Durable Object, named by its code,
// that holds the WebSockets of the browsers in it and passes their signals on (rooms/relay.ts). The object sleeps
// between messages (Cloudflare's WebSocket hibernation), and keeps nothing once its last browser leaves.

import { allowedOrigin, arrived, departed, newId, received, refusal, ROOM_CODE, type Peer } from './relay.ts';

// The parts of the Workers runtime that this file uses (Cloudflare's own type definitions are not a dependency of UGM).
type Socket = WebSocket & { accept(): void; serializeAttachment(value: unknown): void; deserializeAttachment(): unknown };
type State = { acceptWebSocket(ws: WebSocket): void; getWebSockets(): Socket[] };
type Namespace = { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
declare const WebSocketPair: { new (): { 0: WebSocket; 1: Socket } };

const peerOf = (ws: Socket): Peer => ({ id: (ws.deserializeAttachment() as { id: string }).id, send: (text) => ws.send(text) });

export class Room {
  private readonly state: State;

  constructor(state: State) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    const others = this.inRoom();
    const why = refusal(others.length, new URL(request.url).searchParams.get('as'));
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    if (why) {
      // The refusal is given as the WebSocket closes, so that the browser can say why.
      server.accept();
      server.close(4000, why);
    } else {
      this.state.acceptWebSocket(server);
      server.serializeAttachment({ id: newId() });
      arrived(others.map(peerOf), peerOf(server));
    }
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }

  private inRoom(except?: WebSocket): Socket[] {
    return this.state.getWebSockets().filter((w) => w !== except && w.readyState === WebSocket.OPEN);
  }

  webSocketMessage(ws: Socket, message: string | ArrayBuffer): void {
    const others = this.inRoom(ws);
    const why = typeof message === 'string' ? received(others.map(peerOf), peerOf(ws), message) : 'the message is not text';
    if (why) ws.close(4000, why);
  }

  webSocketClose(ws: Socket, code: number): void {
    departed(this.inRoom(ws).map(peerOf), peerOf(ws));
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code); // completes the closing handshake
    } catch {
      // already closed
    }
  }

  webSocketError(ws: Socket): void {
    this.webSocketClose(ws, 1011);
  }
}

export default {
  async fetch(request: Request, env: { ROOMS: Namespace }): Promise<Response> {
    const code = /^\/rooms\/([^/]+)$/.exec(new URL(request.url).pathname)?.[1];
    if (!code || !ROOM_CODE.test(code)) return new Response('Not found\n', { status: 404 });
    if (request.headers.get('upgrade') !== 'websocket') return new Response('A room is joined with a WebSocket.\n', { status: 426 });
    if (!allowedOrigin(request.headers.get('origin'))) return new Response('Forbidden\n', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
  },
};
