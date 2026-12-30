// Takes the pictures that the library shows of the games that UGM serves (setup.ts, `games`) and of the games made in UGM
// (listing.ts, `picture`): each a frame that the game itself showed on its machine, run as the page runs it, at the moment
// that its Shot names. None is in the repository, since most show the work of others: they are made where the site is
// built, kept in the gitignored .cache/pictures by everything that they depend on, and served by the site beside the games.
// Usage: node web/pictures.ts [machine [game]]   makes the pictures that are not kept yet, and prints where each is

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { deflateSync } from 'node:zlib';
import { elaborate } from '../src/elaborate.ts';
import { Session, type VideoFrame } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { readMachines, root, servedMedium, type Machine } from './build.ts';
import { chooseRoot, filesForGame, makeStorages, pinnedFiles, rootWith, takesFolder, zipFolder, type ServedGame, type Setups } from './setup.ts';
import { whole } from './files.ts';
import { pictureOf, type Pictures } from './listing.ts';
import { appIcons } from './site/pages.ts';
import { pressed, type Shot } from './shot.ts';
import { unzipFile } from './zip.ts';

export type Shown = { machine: Machine; id: string; name: string; shot: Shot; game: ServedGame | null };

// Every game that has a picture: those that UGM serves, and those made in UGM, with what new games start from, each by an id that is its own on its machine.
export const shownGames = (list: Machine[]): Shown[] => list.flatMap((machine) => [
  ...(machine.about.picture ? [{ machine, id: machine.name, name: machine.about.name, shot: machine.about.picture, game: null }] : []),
  ...machine.about.starts.flatMap((s) => (s.picture && s.id !== machine.name ? [{ machine, id: s.id, name: s.name, shot: s.picture, game: null }] : [])),
  ...(machine.setups?.games ?? []).map((game) => ({ machine, id: game.id, name: game.name, shot: game.picture, game }))]);

// The path of a game's picture from the app's directory.
export const picturePath = (s: Shown): string => pictureOf(s.machine.name, s.id);

// What fills the storages of a game made in UGM: the machine's own content, but for what a game to start from has instead.
const contentOf = ({ machine, id }: Shown): Machine['content'] => machine.content && { ...machine.content,
  storages: Object.fromEntries(Object.entries(machine.content.storages).map(([name, x]) => [name, { ...x, base64: machine.starts[id]?.[name] ?? x.base64 }])) };

// Where a game's picture is kept: by the machine's sources, the root and what fills its storages, and the shot.
export function keptPicture(s: Shown): string {
  const setups = s.machine.setups;
  const setup = s.game && setups!.setups.find((x) => x.name === s.game!.setup)!;
  const media = s.game === null ? contentOf(s) : [setup, setups!.served[s.game.served].file.sha256, s.game.command, s.game.values,
    Object.values(setups!.served).flatMap(pinnedFiles).map((p) => p.sha256), Object.entries(setups!.made).map(([id, m]) => [id, sha256(m.bytes as Uint8Array)])];
  const key = sha256(new TextEncoder().encode(JSON.stringify([s.machine.sources, s.machine.roots[0], media, s.shot])));
  return join(root, '.cache', 'pictures', `${key}.png`);
}

// The session of a game as the page starts it: its machine at the first tick, with its storages filled. medium: in place of
// the served one, to try a game that is not served yet.
export async function startGame(s: Shown, medium?: { path: string; bytes: Uint8Array }): Promise<Session> {
  const { machine, game } = s;
  if (game === null) {
    const session = new Session(elaborate(machine.sources, machine.roots[0]), wasm);
    for (const [name, x] of Object.entries(contentOf(s)?.storages ?? {})) session.load(name, new Uint8Array(Buffer.from(x.base64, 'base64')));
    return session;
  }
  const setups = machine.setups as Setups;
  const setup = setups.setups.find((x) => x.name === game.setup)!;
  const { path, bytes } = medium ?? { path: setups.served[game.served].file.path, bytes: servedMedium(setups, game.served) };
  const chosen = rootWith(setup, chooseRoot(setup, path, bytes) ?? setup.roots[0], game.values);
  const session = new Session(elaborate(machine.sources, chosen), wasm);
  const folder = takesFolder(setup) ? zipFolder(path, await Promise.all((await unzipFile(bytes)).files.map(async (f) => ({ name: f.name, bytes: await whole(f.bytes) })))).files : null;
  const given = Object.fromEntries((folder ? [] : filesForGame(setup)).map((name) => [name, bytes]));
  const made = await makeStorages(setups, setup, () => null, async (id) => servedMedium(setups, id), folder, game.command, Object.fromEntries(session.info.media.map((m) => [m.name, m.bytes])), given);
  for (const [name, b] of Object.entries(made)) session.load(name, b);
  return session;
}

// Runs a started game to the moment of its shot, and returns the last frame it showed, and the one it showed when the first
// of the shot's presses began.
export function takeShot(session: Session, shot: Shot): { frame: VideoFrame; before: VideoFrame | null } {
  const { clock, video, inputs } = session.info;
  if (!clock || video.length === 0) throw new Error('the machine shows no picture, or has no clock');
  const tick = (seconds: number) => Math.round((seconds * Number(clock.num)) / Number(clock.den));
  const events = shot.press.flatMap((p) => {
    const bits = pressed(session.info, p.what);
    if (bits.length === 0) throw new Error(`the machine has no key or button "${p.what}"`);
    return [{ at: tick(p.from), by: 1, bits }, { at: tick(p.from + p.seconds), by: -1, bits }];
  }).sort((a, b) => a.at - b.at);
  const held = new Map<string, number>(); // how many presses hold each bit now
  let frame: VideoFrame | null = null;
  let before: VideoFrame | null = null;
  const PIECE = Math.max(1, tick(1 / 20)); // so that not every frame of the run is held at once
  const until = (at: number) => {
    while (session.tick < at) frame = session.run(Math.min(PIECE, at - session.tick)).frames.filter((f) => f.name === video[0].name).at(-1) ?? frame;
  };
  for (const e of events) {
    until(Math.min(e.at, tick(shot.at)));
    before ??= frame;
    for (const { input, bit } of e.bits) {
      held.set(`${input} ${bit}`, (held.get(`${input} ${bit}`) ?? 0) + e.by);
      const value = Array.from({ length: inputs.find((x) => x.name === input)!.width }, (_, b) => ((held.get(`${input} ${b}`) ?? 0) > 0 ? 1n << BigInt(b) : 0n)).reduce((a, b) => a | b, 0n);
      session.setInput(input, value);
    }
  }
  until(tick(shot.at));
  if (!frame) throw new Error(`the machine showed no picture in ${shot.at} seconds`);
  return { frame, before };
}

// A frame as a PNG image, of 8-bit indices of a palette where it has at most 256 colours, with its pixels' shape in the
// chunk pHYs (their number across and down one unit of length that the image does not name).
export function png(f: Pick<VideoFrame, 'width' | 'height' | 'rgba' | 'pixelShape'>): Uint8Array {
  const words = new Uint32Array(f.rgba.buffer, f.rgba.byteOffset, f.width * f.height);
  const colours = new Map<number, number>();
  for (const w of words) if (!colours.has(w)) colours.set(w, colours.size);
  const indexed = colours.size <= 256;
  const per = indexed ? 1 : 3;
  const rows = new Uint8Array(f.height * (1 + f.width * per)); // each row starts with its filter, 0: none
  for (let y = 0, at = 0; y < f.height; y++) {
    at++;
    for (let x = 0; x < f.width; x++) {
      const p = y * f.width + x;
      if (indexed) rows[at++] = colours.get(words[p])!;
      else for (let c = 0; c < 3; c++) rows[at++] = f.rgba[4 * p + c];
    }
  }
  const palette = new Uint8Array(3 * colours.size);
  if (indexed) for (const [w, k] of colours) for (let c = 0; c < 3; c++) palette[3 * k + c] = (w >>> (8 * c)) & 255;
  const u32 = (...n: number[]) => n.flatMap((v) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
  const chunk = (type: string, data: Uint8Array | number[]) => {
    const body = Uint8Array.from([...new TextEncoder().encode(type), ...data]);
    return [...u32(data.length), ...body, ...u32(crc32(body))];
  };
  return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...chunk('IHDR', [...u32(f.width, f.height), 8, indexed ? 3 : 2, 0, 0, 0]),
    ...chunk('pHYs', [...u32(f.pixelShape.down, f.pixelShape.across), 0]), ...(indexed ? chunk('PLTE', palette) : []), ...chunk('IDAT', deflateSync(rows, { level: 9 })), ...chunk('IEND', [])]);
}

// The app's icons (pages.ts, appIcons), as the site holds them.
export const iconFiles = (): { path: string; bytes: Uint8Array }[] => appIcons().map(({ path, size, rgba }) => ({ path, bytes: png({ width: size, height: size, rgba, pixelShape: { across: 1, down: 1 } }) }));

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = (b: Uint8Array): number => (b.reduce((c, x) => CRC[(c ^ x) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;

// The size in which a picture's PNG shows it: its columns and rows, each times its pixels' shape (picture.ts, shownSize).
export function pngSize(b: Uint8Array): { width: number; height: number } {
  const v = new DataView(b.buffer, b.byteOffset);
  return { width: v.getUint32(16) * v.getUint32(8 + 25 + 8 + 4), height: v.getUint32(20) * v.getUint32(8 + 25 + 8) };
}

// The pictures that the site holds: each one's path, with the width and height that show it; and the module that says so.
export const pictureSizes = (kept: { path: string; bytes: Uint8Array }[]): Pictures => Object.fromEntries(kept.map((p) => [p.path, pngSize(p.bytes)] as const).sort(([a], [b]) => (a < b ? -1 : 1)));
export const pictureIndex = (sizes: Pictures): string => `export const pictures = ${JSON.stringify(sizes)};\n`;

async function makePicture(s: Shown): Promise<void> {
  const file = keptPicture(s);
  const image = png(takeShot(await startGame(s), s.shot).frame);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.partial`, image);
  renameSync(`${file}.partial`, file);
}

// Makes the pictures of these games that are not kept, several at once. The served media must be in the build's cache
// (build.ts, servedBytes).
export async function makePictures(games: Shown[]): Promise<void> {
  const todo = games.filter((s) => !existsSync(keptPicture(s)));
  const work = async (): Promise<void> => {
    if (todo.length === 0) return;
    const worker = new Worker(fileURLToPath(import.meta.url));
    try {
      for (let next = todo.shift(); next; next = todo.shift()) {
        const failed = await new Promise<string | null>((resolve, reject) => {
          worker.removeAllListeners();
          worker.once('error', reject).once('message', resolve);
          worker.postMessage(next);
        });
        if (failed !== null) throw new Error(`the picture of ${next.name} (${next.machine.name}): ${failed}`);
      }
    } finally {
      await worker.terminate();
    }
  };
  await Promise.all(Array.from({ length: Math.min(todo.length, availableParallelism()) }, work));
}

if (!isMainThread) {
  parentPort!.on('message', (s: Shown) => {
    makePicture(s).then(() => parentPort!.postMessage(null), (e: Error) => parentPort!.postMessage(e.message));
  });
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , machine, id] = process.argv;
  const { servedBytes } = await import('./build.ts');
  const list = shownGames(readMachines((name) => !machine || name === machine)).filter((s) => !id || s.id === id);
  for (const m of new Set(list.map((s) => s.machine))) if (m.setups) await servedBytes(m.setups);
  await makePictures(list);
  for (const s of list) console.log(`${s.machine.name} ${s.id} ${readFileSync(keptPicture(s)).length} ${keptPicture(s)}`);
}
