// A reader of MOO files, the binary format of the SingleStepTests corpora of the 8088, 8086, V20, V30, 80186, 80286
// and 80386 (https://github.com/dbalsom/moo, doc/moo_format_v1.md, format version 1.2, MIT licence). A file is a
// sequence of chunks, each a 4-character type, a 32-bit length and that many bytes of payload; a chunk may hold
// further chunks. Every value is little-endian. A chunk of a type that the reader does not know is skipped by its
// length, as the format asks of a reader.
//
// The file: a "MOO " chunk (the format's version, the number of cases, the processor's id), a "META" chunk, an
// optional "RMSK" or "RM32" chunk (masks of the register bits that the cases leave undefined, for every case of the
// file), then one "TEST" chunk per case. A case: "NAME", "BYTS" (the instruction's bytes), "INIT" and "FINA" (the
// state before and after; each holds "REGS" or "RG32", optionally "RMSK" or "RM32", "RAM " and "QUEU"), "CYCL" (the
// bus, cycle by cycle), an optional "EXCP" (the exception or interrupt taken, and the address of the flags it
// pushed) and "HASH" (the SHA-1 that names the case).

// The registers of a "REGS" or "RMSK" chunk, and of a "RG32" or "RM32" chunk, in the order of their bits in the
// chunk's mask.
export const REGS16 = ['ax', 'bx', 'cx', 'dx', 'cs', 'ss', 'ds', 'es', 'sp', 'bp', 'si', 'di', 'ip', 'flags'] as const;
export const REGS32 = ['cr0', 'cr3', 'eax', 'ebx', 'ecx', 'edx', 'esi', 'edi', 'ebp', 'esp', 'cs', 'ds', 'es', 'fs', 'gs', 'ss', 'eip', 'eflags', 'dr6', 'dr7'] as const;

// Registers by name: in an initial state every register of the file's register set; in a final state only those
// that the instruction changed. A segment register of a "RG32" chunk is its low 16 bits.
export type MooRegs = Record<string, number>;

export type MooState = {
  regs: MooRegs;
  masks: MooRegs | null; // the case's own masks of undefined bits ("RMSK" or "RM32"), when it has them
  ram: [number, number][]; // [address, byte]
  queue: number[] | null;
};

// One bus cycle: the "CYCL" record's fields, as the format names them.
export type MooCycle = {
  pins0: number;
  address: number;
  segment: number;
  memory: number;
  io: number;
  pins1: number;
  data: number;
  status: number;
  tState: number;
  queueOp: number;
  queueByte: number;
};

export type MooCase = {
  index: number;
  name: string;
  bytes: number[];
  initial: MooState;
  final: MooState;
  cycles: MooCycle[] | null; // read only when asked for (readMoo's `cycles`)
  exception: { number: number; flagAddress: number } | null;
  hash: string; // the SHA-1 in hexadecimal, as a revocation list names it
};

export type MooFile = {
  version: [number, number];
  cpu: string; // the processor's id, such as "8088" or "386E"
  meta: { opcode: number; mnemonic: string; cpuType: number; cpuMode: number } | null;
  masks: MooRegs | null; // the masks of undefined bits for every case of the file
  cases: MooCase[];
};

class Reader {
  readonly view: DataView;
  readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  u8(at: number): number { return this.view.getUint8(at); }
  u16(at: number): number { return this.view.getUint16(at, true); }
  u32(at: number): number { return this.view.getUint32(at, true); }
  ascii(at: number, n: number): string { return String.fromCharCode(...this.bytes.subarray(at, at + n)); }

  // The chunks from `from` to `to`: their types, and where their payloads begin and end.
  chunks(from: number, to: number): { type: string; at: number; end: number }[] {
    const out: { type: string; at: number; end: number }[] = [];
    for (let p = from; p < to; ) {
      if (p + 8 > to) throw new Error(`MOO: a chunk header at ${p} runs past its container's end ${to}`);
      const type = this.ascii(p, 4);
      const end = p + 8 + this.u32(p + 4);
      if (end > to) throw new Error(`MOO: chunk "${type}" at ${p} runs past its container's end ${to}`);
      out.push({ type, at: p + 8, end });
      p = end;
    }
    return out;
  }

  // A "REGS"/"RMSK" (16-bit) or "RG32"/"RM32" (32-bit) chunk.
  regs(at: number, wide: boolean): MooRegs {
    const names: readonly string[] = wide ? REGS32 : REGS16;
    const mask = wide ? this.u32(at) : this.u16(at);
    const out: MooRegs = {};
    let p = at + (wide ? 4 : 2);
    for (let k = 0; k < names.length; k++) {
      if (((mask >>> k) & 1) === 0) continue;
      const v = wide ? this.u32(p) : this.u16(p);
      out[names[k]] = wide && ['cs', 'ds', 'es', 'fs', 'gs', 'ss'].includes(names[k]) ? v & 0xffff : v;
      p += wide ? 4 : 2;
    }
    return out;
  }

  state(at: number, end: number): MooState {
    const s: MooState = { regs: {}, masks: null, ram: [], queue: null };
    for (const c of this.chunks(at, end)) {
      if (c.type === 'REGS' || c.type === 'RG32') s.regs = this.regs(c.at, c.type === 'RG32');
      else if (c.type === 'RMSK' || c.type === 'RM32') s.masks = this.regs(c.at, c.type === 'RM32');
      else if (c.type === 'RAM ') {
        const n = this.u32(c.at);
        for (let k = 0; k < n; k++) s.ram.push([this.u32(c.at + 4 + 5 * k), this.u8(c.at + 8 + 5 * k)]);
      } else if (c.type === 'QUEU') {
        const n = this.u32(c.at);
        s.queue = [...this.bytes.subarray(c.at + 4, c.at + 4 + n)];
      }
    }
    return s;
  }

  cycles(at: number): MooCycle[] {
    const n = this.u32(at);
    const out: MooCycle[] = [];
    for (let k = 0, p = at + 4; k < n; k++, p += 15) {
      out.push({
        pins0: this.u8(p), address: this.u32(p + 1), segment: this.u8(p + 5), memory: this.u8(p + 6), io: this.u8(p + 7),
        pins1: this.u8(p + 8), data: this.u16(p + 9), status: this.u8(p + 11), tState: this.u8(p + 12),
        queueOp: this.u8(p + 13), queueByte: this.u8(p + 14),
      });
    }
    return out;
  }
}

const hexOf = (b: Uint8Array): string => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

// The file in `bytes` (decompressed). With `cycles`, each case's bus cycles are read too.
export function readMoo(bytes: Uint8Array, options: { cycles?: boolean } = {}): MooFile {
  const r = new Reader(bytes);
  const top = r.chunks(0, bytes.length);
  if (top.length === 0 || top[0].type !== 'MOO ') throw new Error('MOO: the file does not begin with a "MOO " chunk');
  const head = top[0];
  const file: MooFile = { version: [r.u8(head.at), r.u8(head.at + 1)], cpu: r.ascii(head.at + 8, 4), meta: null, masks: null, cases: [] };
  const count = r.u32(head.at + 4);
  for (const c of top.slice(1)) {
    if (c.type === 'META') {
      file.meta = { cpuType: r.u8(c.at + 2), opcode: r.u32(c.at + 3), mnemonic: r.ascii(c.at + 7, 8).trimEnd(), cpuMode: r.u8(c.at + 27) };
    } else if (c.type === 'RMSK' || c.type === 'RM32') {
      file.masks = r.regs(c.at, c.type === 'RM32');
    } else if (c.type === 'TEST') {
      const t: MooCase = {
        index: r.u32(c.at), name: '', bytes: [], initial: { regs: {}, masks: null, ram: [], queue: null },
        final: { regs: {}, masks: null, ram: [], queue: null }, cycles: null, exception: null, hash: '',
      };
      for (const s of r.chunks(c.at + 4, c.end)) {
        if (s.type === 'NAME') t.name = r.ascii(s.at + 4, r.u32(s.at));
        else if (s.type === 'BYTS') t.bytes = [...bytes.subarray(s.at + 4, s.at + 4 + r.u32(s.at))];
        else if (s.type === 'INIT') t.initial = r.state(s.at, s.end);
        else if (s.type === 'FINA') t.final = r.state(s.at, s.end);
        else if (s.type === 'CYCL' && options.cycles) t.cycles = r.cycles(s.at);
        else if (s.type === 'EXCP') t.exception = { number: r.u8(s.at), flagAddress: r.u32(s.at + 1) };
        else if (s.type === 'HASH') t.hash = hexOf(bytes.subarray(s.at, s.at + 20));
      }
      file.cases.push(t);
    }
  }
  if (file.cases.length !== count) throw new Error(`MOO: the header gives ${count} cases, the file holds ${file.cases.length}`);
  return file;
}
