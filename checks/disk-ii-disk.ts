// Apple's Disk II (machines/disk-ii): the controller card (disk_ii) with a drive (gcr_drive), joined as BOARD joins them, on the
// WebAssembly tier (src/wasm.ts). The corpus is UGM's own: the cases below set the card's switches as a program would, read and
// write its data register at the times at which a 6502 can, and state what comes of it by "Beneath Apple DOS" (Worth and
// Lechner, 1981, chapter 3: the switches, the sectors' headers, the 6-and-2 code, the order of the sectors) and, for WOZ
// images, by the WOZ Disk Image Reference 1.0 and 2.1 (Applesauce). `decode` is written from that book too, and shares no
// table with the description. An item is one case.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const FILES = ['machines/disk-ii/disk-ii.ugm'];

const BOARD = `component board(FORMAT: u2 = 0) {
  in access: u1;
  in a: u4;
  in rw: u1;
  in din: u8;
  out dout: u8;
  out drives: u1;
  out motor: u1;
  inst card: disk_ii(SECOND = 100000);
  inst drive: gcr_drive(FORMAT = FORMAT);
  comb {
    card.access = access;
    card.a = a;
    card.rw = rw;
    card.din = din;
    card.protected = card.drive == 1 ? 1'b0 : drive.protected;
    card.cell = drive.cell;
    card.bit = drive.bit;
    dout = card.dout;
    drives = card.drives;
    motor = card.motor;
    drive.motor = card.motor == 1 && card.drive == 0;
    drive.magnets = card.magnets;
    drive.write = card.write;
    drive.wcell = card.wcell;
    drive.wbit = card.wbit;
  }
}
`;
const SECOND = 100000;
const TURN = 51090 * 4; // the ticks of a turn of a plain image's disk

// The 64 codes: bit 7 is 1, two 1s stand side by side in bits 0 to 6, and at most one pair of 0s does in bits 0 to 7.
const pairsOf = (x: number, v: number, bits: number): number => Array.from({ length: bits - 1 }, (_, k) => ((x >> k) & 3) === v ? 1 : 0).reduce<number>((a, b) => a + b, 0);
const CODES = Array.from({ length: 128 }, (_, k) => k + 128).filter((x) => pairsOf(x, 3, 7) > 0 && pairsOf(x, 0, 8) < 2);
// DOS's sector and ProDOS's half block of each number that a header has.
const DOS = [0, 7, 14, 6, 13, 5, 12, 4, 11, 3, 10, 2, 9, 1, 8, 15];
const PRODOS = [0, 8, 1, 9, 2, 10, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];

type Sector = { volume: number; track: number; sector: number; data: number[] | null };

// The sectors of a stream of bytes, as the book reads them.
function decode(bytes: number[]): Sector[] {
  const out: Sector[] = [];
  const odd = (i: number): number => ((bytes[i] << 1) | 1) & bytes[i + 1];
  for (let i = 0; i + 11 < bytes.length; i++) {
    if (bytes[i] !== 0xd5 || bytes[i + 1] !== 0xaa || bytes[i + 2] !== 0x96) continue;
    const [volume, track, sector, sum] = [0, 1, 2, 3].map((k) => odd(i + 3 + 2 * k));
    if ((volume ^ track ^ sector) !== sum || bytes[i + 11] !== 0xde || bytes[i + 12] !== 0xaa) { out.push({ volume, track, sector, data: null }); continue; }
    let d = i + 13;
    while (d < i + 40 && !(bytes[d] === 0xd5 && bytes[d + 1] === 0xaa && bytes[d + 2] === 0xad)) d++;
    if (d + 3 + 343 > bytes.length) break;
    const six: number[] = [];
    let last = 0;
    for (let k = 0; k < 343; k++) { last ^= CODES.indexOf(bytes[d + 3 + k]); six.push(last); }
    const swapped = (v: number): number => ((v & 1) << 1) | ((v >> 1) & 1);
    const data = Array.from({ length: 256 }, (_, k) => (six[86 + k] << 2) | swapped((six[k % 86] >> (2 * Math.floor(k / 86))) & 3));
    out.push({ volume, track, sector, data: six[342] === 0 ? data : null });
  }
  return out;
}
// The bytes of a sector's data as it stands on the disk, from D5 AA AD to DE AA EB.
function encode(data: number[]): number[] {
  const six = new Array<number>(342).fill(0);
  for (let k = 0; k < 256; k++) {
    six[86 + k] = data[k] >> 2;
    six[k % 86] |= (((data[k] & 1) << 1) | ((data[k] >> 1) & 1)) << (2 * Math.floor(k / 86));
  }
  return [0xd5, 0xaa, 0xad, ...six.map((v, k) => CODES[v ^ (k === 0 ? 0 : six[k - 1])]), CODES[six[341]], 0xde, 0xaa, 0xeb];
}

const plain = (tracks = 35): Uint8Array => Uint8Array.from({ length: tracks * 4096 }, (_, n) => (n * 7 + (n >> 8) * 29 + (n >> 12) * 3) & 0xff);

class Board {
  readonly s: Session;
  readonly wrong: string[] = [];
  constructor(design: ReturnType<typeof elaborate>, image: Uint8Array | null, size: number) {
    this.s = new Session(design, wasm);
    const m = this.s.machine;
    if (image) {
      const words = new Uint32Array(size);
      words.set(image);
      m.writeMemory(m.memSlot('drive.disk'), words);
      m.setReg('drive.size', BigInt(image.length));
    }
    this.s.run(4);
  }
  // An access by a read (or a write) to the card's address, and what it reads.
  touch(a: number, write?: number): number {
    const s = this.s;
    s.setInput('a', BigInt(a)); s.setInput('rw', write === undefined ? 1n : 0n); s.setInput('din', BigInt(write ?? 0)); s.setInput('access', 1n);
    s.machine.settle();
    const v = Number(s.machine.signal('dout'));
    s.run(1);
    s.setInput('access', 0n);
    return v;
  }
  // The next bytes that pass, read as a loop of 7 cycles reads them.
  bytes(count: number): number[] {
    const out: number[] = [];
    for (let t = 0; out.length < count && t < count * 20; t++) {
      const v = this.touch(0xc);
      this.s.run(6);
      if (v & 0x80) { out.push(v); this.s.run(14); }
    }
    return out;
  }
  quarter(): number { return Number(this.s.machine.reg('drive.quarter')); }
  // Magnet n on, then off after 5 ms.
  pull(...magnets: number[]): void { for (const n of magnets) { this.touch(n * 2 + 1); this.s.run(500); this.touch(n * 2); } }
  // Moves the arm from track to track inwards.
  to(track: number): void { for (let h = Math.round(this.quarter() / 2); h < track * 2; h++) this.pull((h + 1) & 3); }
  disk(from: number, count: number): number[] {
    const m = this.s.machine;
    return Array.from({ length: count }, (_, k) => Number(m.memValue(m.memSlot('drive.disk'), from + k)));
  }
  // Writes bytes one every 32 ticks, as a program's loop does, from the next tick on.
  writes(bytes: number[]): void {
    this.touch(0xd); this.touch(0xe);
    this.touch(0xf, bytes[0]);
    this.touch(0xc);
    for (const b of bytes.slice(1)) { this.s.run(30); this.touch(0xd, b); this.touch(0xc); }
    this.s.run(30);
    this.touch(0xe);
  }
  is(what: string, got: unknown, want: unknown): void {
    const text = (v: unknown): string => (typeof v === 'number' ? `0x${v.toString(16)}` : JSON.stringify(v));
    if (text(got) !== text(want)) this.wrong.push(`${what}: ${text(got)}, not ${text(want)}`.slice(0, 300));
  }
  // All sixteen sectors of the track under the head, by the numbers of their headers.
  sectors(): Map<number, Sector> { return new Map(decode(this.bytes(13200)).filter((x) => x.data !== null).map((x) => [x.sector, x])); }
}

// A WOZ image of the tracks given, each its bits, at the quarter tracks given.
export function woz(version: 1 | 2, tracks: { quarters: number[]; bits: number[] }[], guarded = false): Uint8Array {
  const out = new Uint8Array(version === 1 ? 256 + tracks.length * 6656 : 1536 + tracks.length * 13 * 512);
  const text = (at: number, t: string): void => { for (let i = 0; i < t.length; i++) out[at + i] = t.charCodeAt(i); };
  const long = (at: number, v: number): void => { for (let i = 0; i < 4; i++) out[at + i] = (v >>> (8 * i)) & 255; };
  text(0, `WOZ${version}`); out.set([0xff, 0x0a, 0x0d, 0x0a], 4);
  text(12, 'INFO'); long(16, 60); out[20] = version; out[21] = 1; out[22] = guarded ? 1 : 0;
  text(80, 'TMAP'); long(84, 160); out.fill(0xff, 88, 248);
  text(248, 'TRKS'); long(252, out.length - 256);
  tracks.forEach((t, n) => {
    for (const q of t.quarters) out[88 + q] = n;
    const from = version === 1 ? 256 + n * 6656 : 1536 + n * 13 * 512;
    t.bits.forEach((b, k) => { if (b) out[from + (k >> 3)] |= 0x80 >> (k & 7); });
    if (version === 1) { out[from + 6646] = 0x00; out[from + 6647] = 0x1a; out[from + 6648] = t.bits.length & 255; out[from + 6649] = t.bits.length >> 8; }
    else { const e = 256 + n * 8; out[e] = 3 + n * 13; out[e + 2] = 13; long(e + 4, t.bits.length); }
  });
  return out;
}
const bitsOf = (bytes: number[]): number[] => bytes.flatMap((b) => Array.from({ length: 8 }, (_, k) => (b >> (7 - k)) & 1));
// Eight bytes of ten bits, by which a reader finds the start of the next, then bytes to know again.
const known = (seed: number, count: number): number[] => Array.from({ length: count }, (_, k) => CODES[(k * 13 + seed) & 63]);
const wozTrack = (seed: number, count: number): number[] => [...Array.from({ length: 8 }, () => [1, 1, 1, 1, 1, 1, 1, 1, 0, 0]).flat(), ...bitsOf([0xd5, 0xaa, 0x96, ...known(seed, count)])];
const after = (bytes: number[], count: number): number[] => {
  const at = bytes.findIndex((b, i) => b === 0xd5 && bytes[i + 1] === 0xaa && bytes[i + 2] === 0x96);
  return at < 0 ? [] : bytes.slice(at + 3, at + 3 + count);
};

type Make = (format: number, image: Uint8Array | null) => Board;
const read = (make: Make, format: number, order: number[]): Board => {
  const image = plain();
  const b = make(format, image);
  b.touch(0x9);
  for (const track of [0, 1, 17, 34]) {
    b.to(track);
    const found = b.sectors();
    b.is(`sectors of track ${track}`, found.size, 16);
    for (const [n, sector] of found) {
      const from = track * 4096 + order[n] * 256;
      b.is(`header of track ${track}, sector ${n}`, [sector.volume, sector.track], [254, track]);
      b.is(`data of track ${track}, sector ${n}`, sector.data, [...image.subarray(from, from + 256)]);
    }
  }
  return b;
};
const write = (make: Make, format: number, order: number[]): Board => {
  const image = plain();
  const b = make(format, image);
  b.touch(0x9);
  b.to(3);
  const data = Array.from({ length: 256 }, (_, k) => (k * 59 + 17) & 255);
  // The program waits for the header of sector 9, passes its end, and writes a gap and the data.
  const last: number[] = [];
  for (let t = 0; t < 14000; t++) {
    last.push(...b.bytes(1));
    const i = last.length - 11;
    if (i >= 0 && last[i] === 0xd5 && last[i + 1] === 0xaa && last[i + 2] === 0x96 && ((((last[i + 7] << 1) | 1) & last[i + 8]) === 9)) break;
  }
  b.bytes(3);
  b.writes([0xff, 0xff, 0xff, 0xff, 0xff, ...encode(data), 0xff]);
  const at = 3 * 4096 + order[9] * 256;
  const want = [...image];
  want.splice(at, 256, ...data);
  const got = b.disk(0, image.length);
  b.is('the bytes of the image that are wrong', got.flatMap((v, k) => (v === want[k] ? [] : [k])).slice(0, 8), []);
  b.is('the sector, read again', b.sectors().get(9)?.data, data);
  return b;
};

const CASES: [string, (make: Make) => Board][] = [
  ['every sector of four tracks of an image in DOS\'s order', (make) => read(make, 0, DOS)],
  ['every sector of four tracks of an image in ProDOS\'s order', (make) => read(make, 1, PRODOS)],
  ['a sector written to an image in DOS\'s order', (make) => write(make, 0, DOS)],
  ['a sector written to an image in ProDOS\'s order', (make) => write(make, 1, PRODOS)],
  ['the bytes between two sectors', (make) => {
    const b = make(0, plain());
    b.touch(0x9);
    const bytes = b.bytes(1000);
    const at = bytes.findIndex((v, i) => i > 400 && v === 0xd5 && bytes[i + 1] === 0xaa && bytes[i + 2] === 0x96);
    b.is('the end of a sector, and a gap', bytes.slice(at - 8, at), [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
    b.is('the end of a header', bytes.slice(at + 11, at + 14), [0xde, 0xaa, 0xeb]);
    b.is('the end of the data', bytes.slice(at - 24, at - 21), [0xde, 0xaa, 0xeb]);
    return b;
  }],
  ['the bytes of a turn', (make) => {
    const b = make(0, plain());
    b.touch(0x9);
    const place = (): number[] => ['sector', 'unit', 'place'].map((r) => Number(b.s.machine.reg(`drive.${r}`)));
    b.s.run(5000);
    const from = place();
    b.s.run(TURN);
    b.is('the place after a turn', place(), from);
    b.s.run(1000);
    b.is('the place has moved', JSON.stringify(place()) === JSON.stringify(from), false);
    return b;
  }],
  ['the arm follows its magnets', (make) => {
    const b = make(0, plain());
    b.pull(1);
    b.is('without the motor', b.quarter(), 0);
    b.touch(0x9);
    b.pull(1); b.is('magnet 1', b.quarter(), 2);
    b.pull(2); b.is('magnet 2', b.quarter(), 4);
    b.pull(0); b.is('the magnet on the far side', b.quarter(), 4);
    b.pull(3, 0, 1); b.is('magnets 3, 0 and 1', b.quarter(), 10);
    b.touch(3); b.touch(5); b.s.run(500);
    b.is('magnets 1 and 2 together', b.quarter(), 11);
    b.touch(2); b.touch(4);
    b.pull(1, 0, 3, 2, 1, 0); b.is('outwards', b.quarter(), 0);
    b.pull(3, 2, 1, 0); b.is('outwards from track 0', b.quarter(), 0);
    return b;
  }],
  ['the arm between two tracks finds nothing', (make) => {
    const b = make(0, plain());
    b.touch(0x9);
    b.pull(1);
    b.is('bytes read', b.bytes(20), []);
    return b;
  }],
  ['the motor stops a second after its switch', (make) => {
    const b = make(0, plain());
    const runs = (): number => { b.s.machine.settle(); return Number(b.s.machine.signal('motor')); };
    b.is('at the start', runs(), 0);
    b.touch(0x9); b.is('on', runs(), 1);
    b.touch(0x8); b.s.run(SECOND - 10); b.is('just before a second', runs(), 1);
    b.s.run(20); b.is('after a second', runs(), 0);
    const before = b.s.machine.reg('drive.unit');
    b.s.run(5000); b.is('the disk stands', b.s.machine.reg('drive.unit') === before, true);
    b.touch(0x9); b.touch(0x8); b.s.run(1000); b.touch(0x9); b.s.run(2 * SECOND);
    b.is('on again within the second', runs(), 1);
    return b;
  }],
  ['reads of odd addresses give nothing', (make) => {
    const b = make(0, plain());
    b.touch(0x9);
    const gives = [0, 1].map((a) => { b.s.setInput('a', BigInt(a)); b.s.machine.settle(); return Number(b.s.machine.signal('drives')); });
    b.is('addresses 0 and 1', gives, [1, 0]);
    return b;
  }],
  ['the second drive has no disk', (make) => {
    const b = make(0, plain());
    b.touch(0x9); b.touch(0xb);
    b.is('bytes read', b.bytes(20), []);
    b.touch(0xa);
    b.is('the first again', b.sectors().size, 16);
    return b;
  }],
  ['the write protection', (make) => {
    const b = make(0, plain());
    b.touch(0x9); b.touch(0xd);
    b.is('a plain image', b.touch(0xe), 0);
    const track = [{ quarters: [0], bits: wozTrack(5, 300) }];
    const open = make(2, woz(2, track));
    open.touch(0x9); open.touch(0xd);
    b.is('a WOZ image that may be written', open.touch(0xe), 0);
    const image = woz(2, track, true);
    const guarded = make(2, image);
    guarded.touch(0x9); guarded.touch(0xd);
    b.is('a protected WOZ image', guarded.touch(0xe), 0xff);
    guarded.touch(0xc); guarded.writes(known(9, 40));
    b.is('its bytes that a write changed', guarded.disk(0, image.length).flatMap((v, k) => (v === image[k] ? [] : [k])), []);
    return b;
  }],
  ...([1, 2] as const).map((version): [string, (make: Make) => Board] => [`tracks of a WOZ image of version ${version}`, (make) => {
    const b = make(2, woz(version, [
      { quarters: [0, 1], bits: wozTrack(1, 900) }, { quarters: [3, 4, 5], bits: wozTrack(2, 731) }, { quarters: [139, 140], bits: wozTrack(3, 1200) },
    ]));
    b.touch(0x9);
    b.is('track 0', after(b.bytes(2000), 900), known(1, 900));
    b.to(1);
    b.is('track 1', after(b.bytes(2000), 731), known(2, 731));
    b.to(35);
    b.is('track 35', after(b.bytes(3000), 1200), known(3, 1200));
    return b;
  }]),
  ['bytes written to a WOZ image', (make) => {
    const b = make(2, woz(2, [{ quarters: [0], bits: wozTrack(1, 900) }]));
    b.touch(0x9);
    b.bytes(200);
    const text = [0xd5, 0xaa, 0x96, ...known(40, 60)];
    b.writes([...text, 0xff, 0xff]);
    // A program that reads would need bytes of ten bits before them, so the image's bits are compared.
    b.is('the bits are there', bitsOf(b.disk(1536, 1200)).join('').includes(bitsOf(text).join('')), true);
    return b;
  }],
  ['a WOZ image without the track gives bits by chance', (make) => {
    const b = make(2, woz(2, [{ quarters: [0], bits: wozTrack(1, 900) }]));
    b.touch(0x9);
    b.to(5);
    const bytes = b.bytes(400);
    b.is('some bytes come', bytes.length > 50, true);
    b.is('they differ', new Set(bytes).size > 10, true);
    return b;
  }],
  ['a drive without a disk gives bits by chance', (make) => {
    const b = make(0, null);
    b.touch(0x9);
    const bytes = b.bytes(400);
    b.is('some bytes come', bytes.length > 50, true);
    b.is('no sector does', decode(bytes).length, 0);
    return b;
  }],
];

export const diskIiDisk: Check = {
  id: 'disk-ii-disk',
  machine: 'disk-ii',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = [...await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), { file: 'checks/disk-ii-disk.ts', text: BOARD }];
    const designs = [0, 1, 2].map((format) => elaborate(files, `board(FORMAT = ${format})`));
    const items = CASES.map(([id, run]): ItemResult => {
      const { wrong } = run((format, image) => new Board(designs[format], image, format === 2 ? 524288 : 163840));
      return { id, passed: wrong.length === 0 ? 1 : 0, total: 1, failures: wrong.slice(0, 5) };
    });
    return { check: this.id, unit: 'case', items };
  },
};
