// The rooms service's one job, the same in the deployed service (rooms/worker.ts) and in the checks that stand in for it:
// it lets browsers that want to play one game together find each other, by passing the messages with which they set
// up direct connections (WebRTC offers, answers and ICE candidates) from one to another. A room is named by a code
// that the browser opening it chooses; it lasts while any browser is in it. The service keeps nothing, and sees
// nothing of a game: the browsers send each other their inputs over the connections they set up, never through it.
//
// A browser connects with a WebSocket to /rooms/<code>?as=open (to open the room, which must have no one in it) or
// ?as=join (to join it, which must have someone in it). Every message is a JSON object:
//   to a browser   {t: 'welcome', id, peers, iceServers}  its own id in the room, the ids of those already in it, and
//                                                         the ICE servers to set up connections with
//                  {t: 'joined', id}, {t: 'left', id}     someone came into the room or left it
//                  {t: 'signal', from, data}              a message to it from another browser in the room
//   from a browser {t: 'signal', to, data}                a message for another browser in the room

export const ROOM_CODE = /^[A-HJ-NP-Z2-9]{6}$/; // six of the letters and digits that no one reads as another
export const MOST_PEERS = 8;
export const MOST_MESSAGE_CHARACTERS = 16384;
// Cloudflare's public STUN service, by which a browser learns the address by which others can reach it.
export const ICE_SERVERS = [{ urls: 'stun:stun.cloudflare.com:3478' }];

export type Peer = { id: string; send(text: string): void };

// Why a browser may not come into a room in which `count` browsers are, or null when it may.
export function refusal(count: number, as: string | null): string | null {
  if (as === 'open') return count === 0 ? null : 'that room is open already';
  if (as === 'join') return count === 0 ? 'no room has that code' : count >= MOST_PEERS ? 'that room is full' : null;
  return 'a browser comes into a room to open it or to join it';
}

// The browsers whose pages may use the service: the site, its previews, and the site served on this computer.
export function allowedOrigin(origin: string | null): boolean {
  return origin !== null && /^(https:\/\/ugm\.daventry\.io|https:\/\/([a-z0-9-]+\.)?ugm-8py\.pages\.dev|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?)$/.test(origin);
}

export const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

// `peer` has come into a room in which `others` are.
export function arrived(others: Peer[], peer: Peer, iceServers: unknown[] = ICE_SERVERS): void {
  peer.send(JSON.stringify({ t: 'welcome', id: peer.id, peers: others.map((p) => p.id), iceServers }));
  for (const p of others) p.send(JSON.stringify({ t: 'joined', id: peer.id }));
}

// `peer` has left a room in which `others` still are.
export function departed(others: Peer[], peer: Peer): void {
  for (const p of others) p.send(JSON.stringify({ t: 'left', id: peer.id }));
}

// A message from `from`, in a room in which `others` also are: a signal to one of them is passed on, and anything
// else is refused with the reason.
export function received(others: Peer[], from: Peer, text: string): string | null {
  if (text.length > MOST_MESSAGE_CHARACTERS) return 'the message is too long';
  let m: { t?: unknown; to?: unknown; data?: unknown };
  try {
    m = JSON.parse(text);
  } catch {
    return 'the message is not JSON';
  }
  const to = others.find((p) => p.id === m.to);
  if (m?.t !== 'signal' || !to) return 'the message is not a signal to someone in the room';
  to.send(JSON.stringify({ t: 'signal', from: from.id, data: m.data }));
  return null;
}
