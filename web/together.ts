// Playing together, the page's part of it: the room, and the connections to the other browsers in it.
//
// Nothing here runs until the person opens or joins a room. Then the page connects to UGM's rooms service
// (rooms/relay.ts), which only passes on the messages by which browsers set up direct WebRTC connections to each
// other, and every browser in the room connects to every other. Over those connections the browsers send each other
// what PeerMessage lists: what they are running, by SHA-256 (never a file), how long a message takes, the plan when
// the game starts, and then each seat's inputs and digests (src/together.ts). A game's files never leave a browser.

import type { Description, HostInfo } from '../src/index.ts';
import type { Message, Plan } from '../src/together.ts';

// The rooms service, which the page's content security policy (web/index.html) lets it reach and nothing else.
export const ROOMS = 'wss://ugm-rooms.daventry.io/rooms/';

// What a browser runs, as the others check it before they play together: the description, and the SHA-256 of the
// content loaded into each of its media (null for none). turnTicks: the length of a turn for it (TURNS_PER_SECOND).
export type Manifest = { description: Description; media: { name: string; sha256: string | null }[]; turnTicks: number };

// The turns of a second (src/together.ts): the inputs that each seat gives take effect at the start of a turn.
export const TURNS_PER_SECOND = 60;

export function turnTicksOf(info: HostInfo): number | null {
  const c = info.clock;
  return c ? Math.max(1, Math.round(Number(c.num) / Number(c.den) / TURNS_PER_SECOND)) : null;
}

// Why two browsers that run what these manifests say cannot play together, or null when they can.
export function mismatch(mine: Manifest, theirs: Manifest): string | null {
  if (mine.description.root !== theirs.description.root || mine.description.sources !== theirs.description.sources) return 'this page runs a different machine, or a different version of it';
  for (const m of theirs.media) {
    const own = mine.media.find((x) => x.name === m.name);
    if (own?.sha256 !== m.sha256) {
      return m.sha256 === null ? `${m.name} holds a file here, and none in the room's game`
        : own?.sha256 ? `${m.name} holds a different file here (SHA-256 ${own.sha256}) from the room's game (SHA-256 ${m.sha256})`
        : `${m.name} needs the file whose SHA-256 is ${m.sha256}`;
    }
  }
  return mine.media.length === theirs.media.length && mine.turnTicks === theirs.turnTicks ? null : 'this page runs a different machine, or a different version of it';
}

// game: names this start of the game among the room's starts. seatOf: the seat of each browser by its id in the room; a
// browser with none watches.
export type StartPlan = Omit<Plan, 'seat'> & { game: string; seatOf: Record<string, number> };

export type PeerMessage =
  // From the browser that opened the room, to each browser that connects: what the room's game is. machine and setup
  // name the description among the site's and the setup chosen for it, for a page to open the same.
  | { t: 'hello'; manifest: Manifest; machine: string | null; setup: string | null }
  // A browser's answer to 'hello': it runs the same, or why not.
  | { t: 'ready'; manifest: Manifest }
  | { t: 'unready'; why: string }
  | { t: 'ping'; at: number }
  | { t: 'pong'; at: number }
  // From the browser that opened the room: the game starts, with this plan.
  | { t: 'start'; plan: StartPlan }
  // A message of the lockstep, in the game that `game` names.
  | { t: 'play'; game: string; message: Message };

export type RoomEvents = {
  // This browser is in the room, with this id.
  welcome(id: string): void;
  // The browsers this one is connected to, by id, in the order in which they connected.
  peers(ids: string[]): void;
  message(from: string, m: PeerMessage): void;
  // The room has closed for this browser, and why.
  closed(why: string): void;
};

// attempt: which try at connecting to the other browser this is, from 1.
type Connection = { pc: RTCPeerConnection; channel: RTCDataChannel | null; pending: RTCIceCandidateInit[]; attempt: number };

// A try at connecting that is not open after this long is given up for a new one, up to the last: now and then a
// browser on a busy computer never finishes making its offer or its answer (seen in Chromium).
const TRY_MS = 8000;
const TRIES = 4;

// What two browsers send each other to connect. attempt: the try that it belongs to.
type Signal = { attempt?: number; description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };

export class Room {
  readonly code: string;
  id = '';
  private readonly socket: WebSocket;
  private readonly connections = new Map<string, Connection>();
  private readonly order: string[] = [];
  private iceServers: RTCIceServer[] = [];
  private ended = false;
  private readonly on: RoomEvents;

  constructor(code: string, as: 'open' | 'join', on: RoomEvents) {
    this.code = code;
    this.on = on;
    this.socket = new WebSocket(`${ROOMS}${code}?as=${as}`);
    this.socket.onmessage = (e) => this.signalled(JSON.parse(String(e.data)));
    this.socket.onclose = (e) => {
      if (!this.ended && this.order.length === 0) this.end(e.reason || 'the room service could not be reached');
    };
  }

  send(to: string, m: PeerMessage): void {
    const c = this.connections.get(to);
    if (c?.channel?.readyState === 'open') c.channel.send(JSON.stringify(m));
  }

  broadcast(m: PeerMessage): void {
    const text = JSON.stringify(m);
    for (const c of this.connections.values()) if (c.channel?.readyState === 'open') c.channel.send(text);
  }

  // Leaves the room: every connection and the room service's closes.
  leave(): void {
    this.end('you left the room');
  }

  private end(why: string): void {
    if (this.ended) return;
    this.ended = true;
    this.socket.close();
    for (const c of this.connections.values()) c.pc.close();
    this.connections.clear();
    this.on.closed(why);
  }

  private signal(to: string, data: Signal): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ t: 'signal', to, data }));
  }

  private signalled(m: { t: string; id?: string; peers?: string[]; iceServers?: RTCIceServer[]; from?: string; data?: Signal }): void {
    if (m.t === 'welcome') {
      this.id = m.id!;
      this.iceServers = m.iceServers ?? [];
      this.on.welcome(this.id);
      // The browser that comes into the room offers a connection to each that is already in it.
      for (const id of m.peers ?? []) void this.offer(id, 1);
    } else if (m.t === 'left') {
      const c = this.connections.get(m.id!);
      if (c) this.gone(m.id!, c);
    } else if (m.t === 'signal' && m.from) {
      void this.answer(m.from, m.data ?? {});
    }
  }

  private connection(id: string, attempt: number): Connection {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const c: Connection = { pc, channel: null, pending: [], attempt };
    this.connections.set(id, c);
    pc.onicecandidate = (e) => {
      if (e.candidate) this.signal(id, { attempt, candidate: e.candidate.toJSON() });
    };
    pc.ondatachannel = (e) => this.use(id, c, e.channel);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.lost(id, c);
    };
    return c;
  }

  private use(id: string, c: Connection, channel: RTCDataChannel): void {
    c.channel = channel;
    channel.onopen = () => {
      if (this.connections.get(id) !== c) return;
      if (!this.order.includes(id)) this.order.push(id);
      this.on.peers([...this.order]);
    };
    channel.onmessage = (e) => this.on.message(id, JSON.parse(String(e.data)) as PeerMessage);
    channel.onclose = () => this.lost(id, c);
  }

  // The connection has broken off. One that never opened stays until its time is up (offer) or another try comes.
  private lost(id: string, c: Connection): void {
    if (this.order.includes(id)) this.gone(id, c);
  }

  // The connection is over; when a later try has taken its place already, nothing changes.
  private gone(id: string, c: Connection): void {
    if (this.connections.get(id) !== c) return;
    this.connections.delete(id);
    c.pc.close();
    const k = this.order.indexOf(id);
    if (k < 0) return;
    this.order.splice(k, 1);
    this.on.peers([...this.order]);
  }

  private async offer(id: string, attempt: number): Promise<void> {
    const c = this.connection(id, attempt);
    setTimeout(() => {
      if (this.connections.get(id) !== c || c.channel?.readyState === 'open') return;
      this.gone(id, c);
      if (attempt < TRIES) void this.offer(id, attempt + 1);
    }, TRY_MS);
    // Ordered and reliable: every seat's inputs for every turn arrive, in order.
    this.use(id, c, c.pc.createDataChannel('ugm'));
    await this.current(id, c, async () => {
      await c.pc.setLocalDescription();
      this.signal(id, { attempt, description: c.pc.localDescription!.toJSON() });
    });
  }

  // Runs a step of connecting; its failure counts only while no other try has taken this one's place.
  private async current(id: string, c: Connection, step: () => Promise<void>): Promise<void> {
    try {
      await step();
    } catch (e) {
      if (this.connections.get(id) === c) throw e;
    }
  }

  private async answer(from: string, { attempt = 1, description, candidate }: Signal): Promise<void> {
    const before = this.connections.get(from);
    if (before && attempt < before.attempt) return;
    if (before && attempt > before.attempt) this.gone(from, before);
    const c = this.connections.get(from) ?? this.connection(from, attempt);
    await this.current(from, c, async () => {
      if (description) {
        await c.pc.setRemoteDescription(description);
        for (const x of c.pending.splice(0)) await c.pc.addIceCandidate(x);
        if (description.type === 'offer') {
          await c.pc.setLocalDescription();
          this.signal(from, { attempt, description: c.pc.localDescription!.toJSON() });
        }
      } else if (candidate) {
        if (c.pc.remoteDescription) await c.pc.addIceCandidate(candidate);
        else c.pending.push(candidate);
      }
    });
  }
}

// A new room's code: six of the letters and digits that rooms/relay.ts allows.
export function newCode(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => letters[b % letters.length]).join('');
}
