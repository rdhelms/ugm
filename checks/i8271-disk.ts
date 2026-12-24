// The 8271 (machines/i8271, i8271) with a drive (sector_drive), as Intel's data sheet says that the chip answers (8271/8271-6,
// AFN-00223B). The corpus is UGM's own: the cases below give commands to the two, joined as BOARD joins them, move the
// bytes that the chip asks for, and state what the data sheet makes of them: the status register, the result, the bytes read,
// the disk's bytes after a write, and the time of a seek. An item is one case.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const FILES = ['machines/i8271/i8271.ugm'];

// Ticks of 2 MHz; one drive, drive 0.
const BOARD = `component board {
  in a: u2;
  in dack: u1;
  in rd: u1;
  in wr: u1;
  in din: u8;
  in protected: u1;
  out dout: u8;
  out irq: u1;
  inst fdc: i8271(MS = 2000);
  inst drive: sector_drive(CLOCK = 2000000, SIDES = 2);
  comb {
    fdc.a = a;
    fdc.dack = dack;
    fdc.rd = rd;
    fdc.wr = wr;
    fdc.din = din;
    fdc.protected = protected;
    fdc.ready = cat(1'b0, drive.ready);
    fdc.track0 = drive.track0;
    fdc.index = drive.index;
    fdc.cell = drive.cell;
    fdc.byte = drive.byte;
    fdc.mark = drive.mark;
    fdc.bad = 0;
    dout = fdc.dout;
    irq = fdc.irq;
    drive.motor = fdc.load;
    drive.side = fdc.option;
    drive.step = fdc.step;
    drive.inward = fdc.inward;
    drive.write = fdc.write;
    drive.wbyte = fdc.wbyte;
    drive.wmark = fdc.wmark;
  }
}
`;

const MS = 2000;
const TURN = 200 * MS;
const TRACKS = 80;
const at = (track: number, side: number, sector: number): number => (track * 2 + side) * 2560 + sector * 256;
const byteAt = (n: number): number => (n * 7 + (n >> 8) * 29 + (n >> 13)) & 0xff;

class Board {
  readonly s: Session;
  readonly wrong: string[] = [];
  time = 0;
  constructor(design: ReturnType<typeof elaborate>, disk = true) {
    this.s = new Session(design, wasm);
    const m = this.s.machine;
    if (disk) {
      m.writeMemory(m.memSlot('drive.disk'), Uint32Array.from({ length: TRACKS * 2 * 2560 }, (_, n) => byteAt(n)));
      m.setReg('drive.size', BigInt(TRACKS * 2 * 2560));
    }
    this.write(2, 1);
    this.run(20);
    this.write(2, 0);
  }
  run(ticks: number): void { this.s.run(ticks); this.time += ticks; }
  private access(line: 'rd' | 'wr', a: number, dack: number, din = 0): number {
    const s = this.s;
    s.setInput('a', BigInt(a)); s.setInput('dack', BigInt(dack)); s.setInput('din', BigInt(din)); s.setInput(line, 1n);
    s.machine.settle();
    const v = Number(s.machine.signal('dout'));
    this.run(1);
    s.setInput(line, 0n); s.setInput('dack', 0n);
    return v;
  }
  // A write, and the time until a 6502 can make the next access.
  write(a: number, v: number): void { this.access('wr', a, 0, v); this.run(3); }
  read(a: number): number { return this.access('rd', a, 0); }
  irq(): boolean { this.s.machine.settle(); return this.s.machine.signal('irq') === 1n; }
  is(what: string, got: unknown, want: unknown): void {
    const text = (v: unknown): string => (typeof v === 'number' ? `0x${v.toString(16)}` : JSON.stringify(v));
    if (text(got) !== text(want)) this.wrong.push(`${what}: ${text(got)}, not ${text(want)}`.slice(0, 300));
  }
  command(...bytes: number[]): void { bytes.forEach((b, k) => this.write(k === 0 ? 0 : 1, b)); }
  // A command without an interrupt, and its result where it has one.
  tells(...bytes: number[]): number {
    this.command(...bytes);
    this.is(`status after ${bytes[0].toString(16)}`, this.read(0), 0x10);
    return this.read(1);
  }
  // The drive's lines, without the index.
  lines(): number { return this.tells(0x6c) & 0xef; }
  // A command that ends with an interrupt: the bytes that it gives, or takes from `send`, and its result.
  does(bytes: number[], send?: number[], turns = 5): { got: number[]; result: number } {
    this.command(...bytes);
    if (!this.irq()) this.is(`status while ${bytes[0].toString(16)} runs`, this.read(0), 0x80);
    const got: number[] = [];
    const start = this.time;
    for (;;) {
      while (!this.irq() && this.time - start < turns * TURN) this.run(20);
      const status = this.read(0);
      if (status === 0x8c) {
        if (send) this.access('wr', 0, 1, send[got.length] ?? 0);
        got.push(send ? 0 : this.access('rd', 0, 1));
        continue;
      }
      this.is('status at the end', status, 0x18);
      const result = this.read(1);
      this.is('status after the result', this.read(0), 0);
      return { got, result };
    }
  }
  disk(from: number, count: number): number[] {
    const a = new Uint32Array(409600);
    this.s.machine.copyMemory(this.s.machine.memSlot('drive.disk'), a);
    return [...a.subarray(from, from + count)];
  }
  // As a disk system starts: no DMA, steps of 6 ms, 16 ms to settle, the head unloaded after 12 turns, 64 ms to load it.
  begin(): this {
    this.command(0x35, 0x0d, 3, 8, 0xc8);
    this.command(0x35, 0x10, 0xff, 0xff, 0);
    this.command(0x35, 0x18, 0xff, 0xff, 0);
    this.command(0x3a, 0x17, 0xc1);
    this.command(0x3a, 0x23, 0x48);
    this.command(0x2c);
    this.read(1);
    return this;
  }
}

const image = (track: number, side: number, sector: number, count: number): number[] => Array.from({ length: count * 256 }, (_, k) => byteAt(at(track, side, sector) + k));

const CASES: [string, (make: (disk?: boolean) => Board) => Board][] = [
  ['a drive that was not ready reads so once more', (make) => {
    const b = make();
    b.is('at rest', b.read(0), 0);
    b.is('drive status with the head unloaded', b.lines(), 0x02);
    b.command(0x3a, 0x23, 0x48);
    b.is('status after a register was written', b.read(0), 0);
    b.is('drive status, first', b.lines(), 0x02);
    b.is('drive status, second', b.lines(), 0x06);
    return b;
  }],
  ['special registers', (make) => {
    const b = make().begin();
    for (const [r, v] of [[0x10, 0x20], [0x11, 0x21], [0x12, 0x07], [0x18, 0x22], [0x19, 0x23], [0x1a, 0x09], [0x06, 0x05], [0x23, 0x68]]) b.command(0x3a, r, v);
    b.is('mode', b.tells(0x3d, 0x17), 0xc1);
    b.is('registers', [0x10, 0x11, 0x12, 0x18, 0x19, 0x1a, 0x06, 0x23].map((r) => b.tells(0x3d, r)), [0x20, 0x21, 0x07, 0x22, 0x23, 0x09, 0x05, 0x68]);
    return b;
  }],
  ['seeks, with the time that their steps take', (make) => {
    const b = make().begin();
    const seek = (track: number, steps: number): void => {
      const t = b.time;
      b.is(`seek to ${track}`, b.does([0x69, track]).result, 0);
      const ms = Math.round((b.time - t) / MS);
      if (Math.abs(ms - 6 * steps) > 1) b.wrong.push(`the seek to ${track} took ${ms} ms, not ${6 * steps}`);
    };
    seek(20, 20);
    b.is('track', b.tells(0x3d, 0x12), 20);
    b.is('drive status', b.lines(), 0x04);
    seek(15, 5);
    b.command(0x3a, 0x12, 3);
    seek(0, 15);
    b.is('drive status at track 0', b.lines(), 0x06);
    return b;
  }],
  ['one sector read', (make) => {
    const b = make().begin();
    const r = b.does([0x53, 7, 4, 0x21]);
    b.is('result', r.result, 0);
    b.is('bytes', r.got, image(7, 0, 4, 1));
    return b;
  }],
  ['ten sectors read in one turn', (make) => {
    const b = make().begin();
    b.does([0x53, 9, 9, 0x21]);
    const t = b.time;
    const r = b.does([0x57, 9, 0, 0x2a]);
    b.is('result', r.result, 0);
    b.is('bytes', r.got, image(9, 0, 0, 10));
    b.is('within a turn and a half', b.time - t < 1.5 * TURN, true);
    return b;
  }],
  ['the other side, by the optional output', (make) => {
    const b = make().begin();
    b.command(0x3a, 0x23, 0x68);
    b.is('bytes', b.does([0x53, 3, 2, 0x22]).got, image(3, 1, 2, 2));
    return b;
  }],
  ['three sectors written', (make) => {
    const b = make().begin();
    const bytes = Array.from({ length: 768 }, (_, k) => (k * 5 + 1) & 0xff);
    const r = b.does([0x4b, 12, 3, 0x23], bytes);
    b.is('result', r.result, 0);
    b.is('bytes asked for', r.got.length, 768);
    b.is('on the disk', b.disk(at(12, 0, 3), 768), bytes);
    b.is('the sector before', b.disk(at(12, 0, 2), 256), image(12, 0, 2, 1));
    b.is('the sector after', b.disk(at(12, 0, 6), 256), image(12, 0, 6, 1));
    b.is('read back', b.does([0x53, 12, 3, 0x23]).got, bytes);
    return b;
  }],
  ['sectors verified without moving a byte', (make) => {
    const b = make().begin();
    const r = b.does([0x5f, 1, 0, 0x2a]);
    b.is('result', [r.result, r.got.length], [0, 0]);
    return b;
  }],
  ['the IDs of a track', (make) => {
    const b = make().begin();
    const r = b.does([0x5b, 6, 0, 10]);
    b.is('result', r.result, 0);
    b.is('IDs', r.got, Array.from({ length: 10 }, (_, n) => [6, 0, n, 1]).flat());
    return b;
  }],
  ['a sector that the track does not have', (make) => {
    const b = make().begin();
    b.does([0x53, 0, 0, 0x21]);
    const t = b.time;
    b.is('sector 10', b.does([0x53, 0, 10, 0x21]), { got: [], result: 0x18 });
    b.is('looked for through two turns', b.time - t > TURN && b.time - t <= 2.1 * TURN, true);
    b.is('sector 2 of 128 bytes', b.does([0x52, 0, 2]), { got: [], result: 0x18 });
    b.is('after two good sectors', b.does([0x53, 0, 8, 0x23]), { got: image(0, 0, 8, 2), result: 0x18 });
    b.is('the sector\'s number', b.tells(0x3d, 0x06), 10);
    return b;
  }],
  ['a head that is not where the track register says', (make) => {
    const b = make().begin();
    b.does([0x69, 4]);
    b.command(0x3a, 0x12, 6);
    b.is('two tracks short', b.does([0x53, 6, 1, 0x21]).got, image(6, 0, 1, 1));
    b.command(0x3a, 0x12, 9);
    b.is('three tracks short', b.does([0x53, 9, 1, 0x21]).result, 0x18);
    return b;
  }],
  ['bad tracks passed over', (make) => {
    const b = make().begin();
    b.command(0x35, 0x10, 5, 3, 0);
    b.is('an ID of the fifth good track, whose place is the seventh', b.does([0x5b, 4, 0, 1]), { got: [6, 0, 0, 1], result: 0 });
    b.is('a sector of it, whose ID names another track', b.does([0x53, 4, 0, 0x21]).result, 0x18);
    b.does([0x69, 0]);
    b.does([0x69, 4]);
    b.command(0x3a, 0x12, 6);
    b.command(0x3a, 0x10, 0xff);
    b.command(0x3a, 0x11, 0xff);
    b.is('the head is at track 6', b.does([0x53, 6, 0, 0x21]).got, image(6, 0, 0, 1));
    return b;
  }],
  ['a byte not moved in time', (make) => {
    const b = make().begin();
    b.command(0x53, 0, 0, 0x21);
    while (!b.irq()) b.run(20);
    b.is('status', b.read(0), 0x8c);
    b.run(MS);
    b.is('status after a millisecond', b.read(0), 0x18);
    b.is('result', b.read(1), 0x0a);
    return b;
  }],
  ['no disk', (make) => {
    const b = make(false).begin();
    b.is('read', b.does([0x53, 0, 0, 0x21]), { got: [], result: 0x10 });
    b.is('drive status', b.lines(), 0x02);
    return b;
  }],
  ['a protected disk', (make) => {
    const b = make().begin();
    b.s.setInput('protected', 1n);
    b.is('drive status', b.lines(), 0x0e);
    b.is('write', b.does([0x4b, 0, 0, 0x21], []), { got: [], result: 0x12 });
    b.is('format', b.does([0x63, 0, 21, 0x2a, 0, 16], []), { got: [], result: 0x12 });
    b.is('read', b.does([0x53, 0, 0, 0x21]).result, 0);
    b.is('the disk', b.disk(0, 256), image(0, 0, 0, 1));
    return b;
  }],
  ['a track formatted, with its sectors in another order', (make) => {
    const b = make().begin();
    const order = [0, 5, 1, 6, 2, 7, 3, 8, 4, 9];
    const r = b.does([0x63, 2, 21, 0x2a, 0, 16], order.flatMap((n) => [2, 0, n, 1]));
    b.is('result', [r.result, r.got.length], [0, 40]);
    b.is('the track', b.disk(at(2, 0, 0), 2560), Array(2560).fill(0xe5));
    b.is('the track of the other side', b.disk(at(2, 1, 0), 2560), image(2, 1, 0, 10));
    b.is('the track before', b.disk(at(1, 1, 0), 2560), image(1, 1, 0, 10));
    return b;
  }],
  ['the head unloaded after 12 turns at rest', (make) => {
    const b = make().begin();
    b.does([0x53, 0, 0, 0x21]);
    b.run(11 * TURN);
    b.is('after 11', b.tells(0x3d, 0x23), 0x48);
    b.run(1.1 * TURN);
    b.is('after 12', b.tells(0x3d, 0x23), 0);
    return b;
  }],
  ['a reset during a command', (make) => {
    const b = make().begin();
    b.command(0x53, 40, 0, 0x21);
    b.run(MS);
    b.is('status', b.read(0), 0x80);
    b.write(2, 1);
    b.run(20);
    b.write(2, 0);
    b.is('status after it', b.read(0), 0);
    b.is('the mode', b.tells(0x3d, 0x17), 0xc0);
    return b;
  }],
];

export const i8271Disk: Check = {
  id: 'i8271-disk',
  machine: 'i8271',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate([...sources, { file: 'checks/i8271-disk.ts', text: BOARD }], 'board');
    const items = CASES.map(([id, run]): ItemResult => {
      const failures = run((disk) => new Board(design, disk)).wrong;
      return { id, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: 'i8271-disk', unit: 'case', items };
  },
};
