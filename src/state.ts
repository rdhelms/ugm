// The whole state of a machine, as data: snapshot, restore, hash, and diff, for every Design alike.
//
// The state of a machine is the value of every register, every memory element, and every host input. Signals are
// not state: settling computes them from the state.
//
// Encoding (all integers little-endian): the ASCII bytes "UGM state 0\n", then for each register, each memory,
// and each host input, in Design order: a kind byte (1 register, 2 memory, 3 input), the path as a u32 byte count
// and UTF-8 bytes, the width as a u32, the element count as a u32, and each element in ceil(width / 8) bytes.

import type { Design } from './ir.ts';
import { BLOCK } from './content.ts';
import type { Executor } from './executor.ts';
import { sha256 } from './sha256.ts';
import { allZero } from './zeros.ts';

const MAGIC = new TextEncoder().encode('UGM state 0\n');

type Slot = { kind: 1 | 2 | 3; path: string; width: number; size: number; slot: number };

function layout(design: Design): Slot[] {
  return [
    ...design.regs.map((r, i) => ({ kind: 1 as const, path: r.path, width: r.width, size: 1, slot: i })),
    ...design.mems.map((m, i) => ({ kind: 2 as const, path: m.path, width: m.width, size: m.size, slot: i })),
    ...design.host.inputs.map((s) => ({ kind: 3 as const, path: design.signals[s].path, width: design.signals[s].width, size: 1, slot: s })),
  ];
}

function valueAt(m: Executor, e: Slot, i: number): bigint {
  return e.kind === 1 ? m.regValue(e.slot) : e.kind === 2 ? m.memValue(e.slot, i) : m.signalValue(e.slot);
}

// Whether this host stores typed arrays little-endian, as the encoding is: then a memory's elements reach the encoding
// by copying their bytes, not one by one.
const LITTLE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

// Calls `visit` with the elements of a memory of at most 32 bits, a block at a time and in order, so that a large memory
// does not take several times its size beside it. The array is the same one each time.
const cells32 = new Uint32Array(BLOCK);
const cells16 = new Uint16Array(BLOCK);
function eachBlock(m: Executor, e: Slot, visit: (cells: Uint32Array, at: number) => void): void {
  for (let at = 0; at < e.size; at += BLOCK) {
    const cells = cells32.subarray(0, Math.min(BLOCK, e.size - at));
    m.copyMemory(e.slot, cells, at);
    visit(cells, at);
  }
}

export function encodeState(m: Executor): Uint8Array {
  const enc = new TextEncoder();
  const slots = layout(m.design).map((e) => ({ e, path: enc.encode(e.path), bytes: Math.ceil(e.width / 8) }));
  const out = new Uint8Array(slots.reduce((n, s) => n + 13 + s.path.length + s.e.size * s.bytes, MAGIC.length));
  out.set(MAGIC);
  let n = MAGIC.length;
  const u32 = (v: number): void => { for (let i = 0; i < 4; i++) out[n++] = (v >>> (8 * i)) & 0xff; };
  for (const { e, path, bytes } of slots) {
    out[n++] = e.kind;
    u32(path.length);
    out.set(path, n);
    n += path.length;
    u32(e.width);
    u32(e.size);
    if (e.kind === 2 && e.width <= 32) {
      eachBlock(m, e, (cells, at) => {
        if (allZero(cells)) return;
        const to = n + at * bytes;
        // Each element fits in `bytes` bytes, so converting it to a narrower array keeps its value.
        if (bytes === 1) out.set(cells, to);
        else if (bytes === 2 && LITTLE) {
          const narrow = cells16.subarray(0, cells.length);
          narrow.set(cells);
          out.set(new Uint8Array(narrow.buffer, 0, 2 * cells.length), to);
        } else if (bytes === 4 && LITTLE) out.set(new Uint8Array(cells.buffer, 0, 4 * cells.length), to);
        else for (let i = 0, q = to; i < cells.length; i++) { const x = cells[i]; for (let j = 0; j < bytes; j++) out[q++] = (x >>> (8 * j)) & 0xff; }
      });
      n += e.size * bytes;
    } else {
      for (let i = 0; i < e.size; i++) {
        let v = valueAt(m, e, i);
        if (bytes <= 4) {
          const x = Number(v);
          for (let j = 0; j < bytes; j++) out[n++] = (x >>> (8 * j)) & 0xff;
        } else for (let j = 0; j < bytes; j++) { out[n++] = Number(v & 0xffn); v >>= 8n; }
      }
    }
  }
  return out;
}

// The elements of a memory of at most 32 bits, as numbers: a view of the encoded state where each takes a byte there.
type Cells = Uint32Array | Uint8Array;
const isCells = (v: bigint[] | Cells): v is Cells => !Array.isArray(v);
function writeCells(m: Executor, slot: number, cells: Cells): void {
  for (let at = 0; at < cells.length; at += BLOCK) {
    const block = cells.subarray(at, at + BLOCK);
    if (allZero(block)) {
      const now = cells32.subarray(0, block.length);
      m.copyMemory(slot, now, at);
      if (allZero(now)) continue;
    }
    m.writeMemory(slot, block instanceof Uint32Array ? block : Uint32Array.from(block), at);
  }
}

// Reads an encoded state, checking that it has exactly the layout of the Design: each slot's values, a memory of at
// most 32 bits as numbers. With `window`, each memory gives only its elements from `from` to `from + count - 1` (as
// many of them as it has); every element is still checked to fit its width.
function parseState(design: Design, data: Uint8Array, window?: { from: number; count: number }): (bigint[] | Cells)[] {
  let p = 0;
  const fail = (why: string): never => { throw new Error(`not a state of ${design.root}: ${why}`); };
  const u8 = (): number => (p < data.length ? data[p++] : fail('truncated'));
  const u32 = (): number => { let v = 0; for (let i = 0; i < 4; i++) v += u8() * 2 ** (8 * i); return v; };
  for (const b of MAGIC) if (u8() !== b) fail('bad header');
  const dec = new TextDecoder();
  const out: (bigint[] | Cells)[] = [];
  for (const slot of layout(design)) {
    const kind = u8();
    const len = u32();
    if (p + len > data.length) fail('truncated');
    const path = dec.decode(data.subarray(p, p + len));
    p += len;
    const width = u32();
    const size = u32();
    if (kind !== slot.kind || path !== slot.path || width !== slot.width || size !== slot.size) fail(`expected ${slot.path}, found ${path}`);
    const bytes = Math.ceil(width / 8);
    if (p + size * bytes > data.length) fail('truncated');
    const from = window && kind === 2 ? Math.min(window.from, size) : 0;
    const to = window && kind === 2 ? Math.min(size, window.from + window.count) : size;
    if (kind === 2 && width <= 32) {
      const limit = 2 ** width - 1;
      const values = bytes === 1 ? data.subarray(p + from, p + to) : new Uint32Array(to - from);
      let wide = false;
      for (let i = 0, q = p; i < size; i++, q += bytes) {
        const v = bytes === 1 ? data[q] : bytes === 2 ? data[q] | (data[q + 1] << 8) : (data[q] | (data[q + 1] << 8) | (data[q + 2] << 16) | ((bytes === 4 ? data[q + 3] : 0) << 24)) >>> 0;
        if (v > limit) wide = true;
        if (bytes > 1 && i >= from && i < to) values[i - from] = v;
      }
      if (wide) fail(`${path} holds a value wider than u${width}`);
      out.push(values);
    } else {
      const limit = (1n << BigInt(width)) - 1n;
      const values = new Array<bigint>(to - from);
      for (let i = 0; i < size; i++) {
        let v = 0n;
        for (let j = 0; j < bytes; j++) v |= BigInt(data[p + i * bytes + j]) << BigInt(8 * j);
        if (v > limit) fail(`${path} holds a value wider than u${width}`);
        if (i >= from && i < to) values[i - from] = v;
      }
      out.push(values);
    }
    p += size * bytes;
  }
  if (p !== data.length) fail('trailing bytes');
  return out;
}

// Reads an encoded state, checking that it has exactly the layout of the Design: each slot's values. With `window`,
// each memory gives only its elements from `from` to `from + count - 1` (as many of them as it has), so that a tool
// that shows part of a large memory turns only that part into values.
export function decodeState(design: Design, data: Uint8Array, window?: { from: number; count: number }): bigint[][] {
  return parseState(design, data, window).map((v) => (isCells(v) ? Array.from(v, (x) => BigInt(x)) : v));
}

export function snapshot(m: Executor): Uint8Array {
  return encodeState(m);
}

// Sets the state of a machine from an encoded state of the same Design, which may come from any executor.
export function restore(m: Executor, data: Uint8Array): void {
  const values = parseState(m.design, data);
  layout(m.design).forEach((e, k) => {
    const v = values[k];
    if (isCells(v)) writeCells(m, e.slot, v);
    else if (e.kind === 1) m.setRegValue(e.slot, v[0]);
    else if (e.kind === 2) for (let i = 0; i < v.length; i++) m.setMemValue(e.slot, i, v[i]);
    else m.setSignalValue(e.slot, v[0]);
  });
}

// The SHA-256 of the encoded state, as 64 hexadecimal digits.
export function stateHash(m: Executor): string {
  return sha256(encodeState(m));
}

// A 64-bit digest of the same values that the encoded state holds (every register, memory element and host input, in
// Design order), as 16 hexadecimal digits, made without encoding the state: for hosts that compare the states of
// machines often and cheaply, such as browsers playing together (together.ts). It is not a cryptographic hash: two
// different states can share a digest, which only something that searches for one would find. Where a state must be
// named so that no one can forge another with the same name, stateHash names it.
export function stateDigest(m: Executor): string {
  let a = 0x6a09e667 | 0;
  let b = 0x3c6ef372 | 0;
  const mix = (v: number): void => {
    a = Math.imul(a ^ v, 0x85ebca6b);
    a = (a << 13) | (a >>> 19);
    b = Math.imul(b + v, 0xc2b2ae35) ^ (b >>> 16);
  };
  const big = (v: bigint, width: number): void => {
    for (let k = 0; k < width; k += 32) mix(Number((v >> BigInt(k)) & 0xffffffffn));
  };
  for (const e of layout(m.design)) {
    mix(e.size);
    if (e.kind === 2 && e.width <= 32) {
      eachBlock(m, e, (cells) => { [a, b] = digestCells(cells, a, b); });
    } else for (let i = 0; i < e.size; i++) big(valueAt(m, e, i), e.width);
  }
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b) ^ b;
  b = Math.imul(b ^ (b >>> 13), 0xc2b2ae35) ^ a;
  const hex = (x: number) => (x >>> 0).toString(16).padStart(8, '0');
  return hex(a) + hex(b);
}

// The digest's lanes after mixing in each element of `cells` (a function of its own, whose lanes stay in locals, so that
// the engine keeps its loop optimized).
function digestCells(cells: Uint32Array, a: number, b: number): [number, number] {
  for (let i = 0; i < cells.length; i++) {
    const v = cells[i];
    a = Math.imul(a ^ v, 0x85ebca6b);
    a = (a << 13) | (a >>> 19);
    b = Math.imul(b + v, 0xc2b2ae35) ^ (b >>> 16);
  }
  return [a, b];
}

export type Difference = { path: string; index: number | null; a: bigint; b: bigint };

// Every value that differs between two encoded states of one Design. `index` is null for registers and inputs.
export function diffStates(design: Design, a: Uint8Array, b: Uint8Array): Difference[] {
  const va = decodeState(design, a);
  const vb = decodeState(design, b);
  const out: Difference[] = [];
  layout(design).forEach((slot, k) => {
    for (let i = 0; i < slot.size; i++) {
      if (va[k][i] !== vb[k][i]) out.push({ path: slot.path, index: slot.kind === 2 ? i : null, a: va[k][i], b: vb[k][i] });
    }
  });
  return out;
}

// Sets each register and memory of `m` from an encoded state of another Design (`from`) where both have one of the
// same kind, path, width and size, and returns the paths set. Everything else keeps its value in `m`. Tools use it
// to run an edited description on from where the description before the edit was.
export function carryState(from: Design, data: Uint8Array, m: Executor): string[] {
  const values = parseState(from, data);
  const old = new Map(layout(from).map((e, k) => [`${e.kind} ${e.path}`, { e, v: values[k] }]));
  const carried: string[] = [];
  for (const e of layout(m.design)) {
    if (e.kind === 3) continue;
    const o = old.get(`${e.kind} ${e.path}`);
    if (!o || o.e.width !== e.width || o.e.size !== e.size) continue;
    if (isCells(o.v)) writeCells(m, e.slot, o.v);
    else if (e.kind === 1) m.setRegValue(e.slot, o.v[0]);
    else for (let i = 0; i < o.v.length; i++) m.setMemValue(e.slot, i, o.v[i]);
    carried.push(e.path);
  }
  return carried;
}
